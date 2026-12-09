import 'server-only';
import { getVercelOidcToken } from '@vercel/oidc';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { embeddedSessionCookie, hubCookieOptions, nativeClaims, opaque, record, roles, sessionCookie } from './hub-protocol';

const supabase = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publicKey = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export const hubOnly = cache(async () => {
  if (process.env.STERYA_HUB_ONLY === 'true') return true;
  try {
    const response = await fetch(new URL('/rest/v1/rpc/cpe_hub_only', supabase()), {
      headers: { apikey: publicKey() }, cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    // A project without the staged migration still runs the existing production login.
    if (response.status === 404) return false;
    return !response.ok || await response.json() === true;
  } catch {
    return true;
  }
});

export async function callBridge(body: object) {
  const bearer = process.env.HUB_APP_SECRET || await getVercelOidcToken();
  const response = await fetch(new URL('/functions/v1/cpe-hub-auth', supabase()), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: publicKey(), Authorization: 'Bearer ' + bearer },
    body: JSON.stringify(body),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  return response.ok ? record(await response.json()) : null;
}

export const storedHubSession = cache(async () => {
  const store = await cookies();
  const value = (store.get(embeddedSessionCookie) ?? store.get(sessionCookie))?.value;
  return value && opaque.test(value) ? value : null;
});

export const getHubSession = cache(async () => {
  try {
    const token = await storedHubSession();
    if (!token) return null;
    const session = await callBridge({ action: 'introspect', token });
    if (!session || typeof session.accessToken !== 'string' || typeof session.role !== 'string' ||
        !roles.includes(session.role)) return null;
    const native = nativeClaims(session.accessToken);
    return native && native.subject === session.subject
      ? { accessToken: session.accessToken, subject: native.subject, role: session.role }
      : null;
  } catch {
    return null;
  }
});

export async function closeHubSession() {
  const store = await cookies();
  const embedded = store.has(embeddedSessionCookie);
  const token = await storedHubSession();
  if (token) {
    try { await callBridge({ action: 'close', token }); } catch { /* Clear the browser cookie regardless. */ }
  }
  store.set(embedded ? embeddedSessionCookie : sessionCookie, '', { ...hubCookieOptions(embedded), maxAge: 0 });
  return embedded;
}
