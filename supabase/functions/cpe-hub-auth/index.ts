import { createHash } from 'node:crypto';
import { createClient as supabaseClient } from 'npm:@supabase/supabase-js@2.119.2';
import { app, identity, nativeClaims, opaque, record, seal, unseal, type HubIdentity } from '../_shared/cpe-hub-protocol.ts';

function digest(token: string) { return createHash('sha256').update(token).digest('hex'); }
function adminSecret() {
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret) throw new Error('STERYA service credentials unavailable');
  return secret;
}

function client(key: string) {
  return supabaseClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: init?.signal ?? AbortSignal.timeout(12000) }) },
  });
}
function adminClient() { return client(adminSecret()); }
function publicClient() {
  const key = Deno.env.get('SUPABASE_ANON_KEY') || JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}').default;
  if (!key || typeof key !== 'string') throw new Error('STERYA public credentials unavailable');
  return client(key);
}

async function callHub(action: 'exchange' | 'introspect', body: object, bearer: string) {
  const url = new URL('/api/hub', Deno.env.get('STERYA_HUB_ORIGIN') ?? 'https://cc-one-hub.vercel.app');
  if (url.protocol !== 'https:') return null;
  url.searchParams.set('action', action);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: bearer },
    body: JSON.stringify({ ...body, app }),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  return response.ok ? record(await response.json()) : null;
}

function profileInput({ user, grant }: HubIdentity) {
  return { p_account: user.id, p_subject: grant.subject, p_role: grant.role, p_units: grant.units,
    p_tenant: grant.provision?.tenantId ?? null, p_laboratory: grant.provision?.laboratoryId ?? null };
}

async function openNativeSession(value: HubIdentity, token: string) {
  const { grant, user } = value;
  const admin = adminClient();
  const input = profileInput(value);
  const [{ data: allowed, error: scopeError }, { data: { user: existing } }] = await Promise.all([
    admin.rpc('cpe_hub_validate_identity', input),
    admin.auth.admin.getUserById(grant.subject),
  ]);
  if (scopeError || allowed !== true) return null;
  let native = existing;
  if (grant.provision) {
    const email = 'hub-' + grant.subject + '@acesso.sterya.app';
    if (!native) {
      await admin.auth.admin.createUser({
        id: grant.subject, email, email_confirm: true, app_metadata: { cpe_hub_account: user.id },
      });
      ({ data: { user: native } } = await admin.auth.admin.getUserById(grant.subject));
    }
    if (native?.email !== email || native.app_metadata.cpe_hub_account !== user.id) return null;
    const { data, error } = await admin.rpc('cpe_hub_provision_identity', { ...input, p_name: user.displayName });
    if (error || data !== true) return null;
  }
  if (!native?.email || native.id !== grant.subject) return null;

  // GoTrue signs the normal Supabase token. Neither an OTP nor native credentials leave this server.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: native.email });
  if (linkError || link.user.id !== native.id || !link.properties.hashed_token) return null;
  const { data: verified, error: verifyError } = await publicClient().auth.verifyOtp({
    token_hash: link.properties.hashed_token, type: 'email',
  });
  const accessToken = verified.session?.access_token;
  if (verifyError || verified.user?.id !== native.id || !accessToken) return null;
  const claims = nativeClaims(accessToken);
  if (!claims || claims.subject !== grant.subject) return null;
  const expiresAt = Math.min(claims.expiresAt, value.expiresAt);
  const { data: registered, error: registerError } = await admin.rpc('cpe_hub_register_session', {
    ...input, p_session: claims.sessionId, p_expires: new Date(expiresAt).toISOString(),
    p_token: digest(token), p_credential: seal(accessToken, adminSecret()),
  });
  return !registerError && registered === true ? { expiresAt } : null;
}

function respond(value: object, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return respond({}, 405);
  // Do not accept refresh tokens, profile IDs or roles from the caller.
  const bearer = request.headers.get('Authorization');
  if (!bearer || !/^Bearer [!-~]{32,10000}$/.test(bearer)) return respond({}, 401);
  if (Number(request.headers.get('content-length')) > 2048) return respond({}, 413);
  try {
    const text = await request.text();
    if (text.length > 2048) return respond({}, 413);
    const body = record(JSON.parse(text));
    if (!body) return respond({}, 400);
    if (body.action === 'exchange') {
      if (typeof body.code !== 'string' || !opaque.test(body.code) ||
          typeof body.verifier !== 'string' || !opaque.test(body.verifier)) return respond({}, 400);
      const response = await callHub('exchange', { code: body.code, verifier: body.verifier }, bearer);
      const current = identity(response);
      if (!current || typeof response?.token !== 'string' || !opaque.test(response.token)) return respond({}, 403);
      const native = await openNativeSession(current, response.token);
      return native ? respond({ token: response.token, expiresAt: native.expiresAt }) : respond({}, 403);
    }
    if (body.action !== 'introspect' && body.action !== 'close') return respond({}, 400);
    if (typeof body.token !== 'string' || !opaque.test(body.token)) return respond({}, 400);
    const current = identity(await callHub('introspect', { token: body.token }, bearer));
    if (!current) return respond({}, 403);
    const admin = adminClient();
    const parameters = { ...profileInput(current), p_token: digest(body.token) };
    if (body.action === 'close') {
      const { error } = await admin.rpc('cpe_hub_close_session', { p_token: parameters.p_token });
      return respond({}, error ? 503 : 200);
    }
    const { data: encrypted, error } = await admin.rpc('cpe_hub_read_session', parameters);
    if (error || typeof encrypted !== 'string') return respond({}, 403);
    const accessToken = unseal(encrypted, adminSecret());
    const native = typeof accessToken === 'string' && nativeClaims(accessToken);
    return native && native.subject === current.grant.subject
      ? respond({ accessToken, subject: native.subject, role: current.grant.role })
      : respond({}, 403);
  } catch {
    return respond({}, 503);
  }
});
