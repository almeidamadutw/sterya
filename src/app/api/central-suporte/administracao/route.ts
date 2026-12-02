import { createHash, createHmac } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { accessCode, asRecord, isId, parseBridgeRequest, validateBridgeSignature, type BridgeRequest } from '@/lib/central-support-bridge';
import { displayUsername, normalizeUsername, roleNames } from '@/lib/validation';
import { managedClinicorpCredentials } from '../../../../../supabase/functions/cpe-clinicorp-lookup/config';
import { checkClinicorpBusiness } from '../../../../../supabase/functions/cpe-clinicorp-lookup/procedures';

export const runtime = 'nodejs';
const maxPayload = 16000;

function respond(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function clinicorpOperation(admin: SupabaseClient, unit: { id: string; clinicorp_business_id: string | null }, input: BridgeRequest, requestHash: string) {
  if (input.action !== 'integrations.list' && input.data.id !== 'clinicorp') return respond({ error: 'Selecione o Clinicorp.' }, 400);
  const { data: stored, error } = await admin.rpc('cpe_central_clinicorp_read', { p_clinic_unit: unit.id });
  const current = managedClinicorpCredentials(stored);
  if (error || (stored !== null && !current)) return respond({ error: 'Não foi possível consultar a configuração do Clinicorp.' }, 503);
  if (input.action === 'integrations.list') {
    return respond({ ok: true, capabilities: ['integration.update', 'integration.check'], integrations: [{
      id: 'clinicorp', name: 'Clinicorp', status: current ? 'configured' : 'not_configured',
      description: 'Configuração e teste do Clinicorp para a unidade selecionada do CPE.',
      fields: [
        { key: 'username', label: 'Usuário da API', secret: true, configured: Boolean(current?.username), actions: ['integration.update'] },
        { key: 'token', label: 'Token da API', secret: true, configured: Boolean(current?.token), actions: ['integration.update'] },
        { key: 'subscriberId', label: 'Identificador do assinante', secret: true, configured: Boolean(current?.subscriberId), actions: ['integration.update'] },
        { key: 'businessId', label: 'Identificador da unidade', value: unit.clinicorp_business_id ?? '', type: 'text', actions: ['integration.update'] },
      ],
    }] });
  }
  const saving = input.action === 'integration.update';
  const fields = saving ? asRecord(input.data.values) : {};
  if (!fields) return respond({ error: 'Confira os campos da integração.' }, 400);
  const resolve = (field: string, fallback?: string | null) => typeof fields[field] === 'string'
    ? fields[field].trim() || (fallback ?? '') : fallback ?? '';
  const businessId = resolve('businessId', unit.clinicorp_business_id);
  const credentials = { username: resolve('username', current?.username), token: resolve('token', current?.token),
    subscriberId: resolve('subscriberId', current?.subscriberId) };
  if (!/^[1-9][0-9]{0,31}$/.test(businessId) || !credentials.username || credentials.username.length > 250 ||
      !credentials.token || credentials.token.length > 3000 || !credentials.subscriberId || credentials.subscriberId.length > 250) {
    return respond({ error: 'Informe o usuário, o token, o assinante e a unidade do Clinicorp.' }, 400);
  }
  const check = await checkClinicorpBusiness(businessId, credentials);
  if (check === 'credentials_rejected' || check === 'unit_unmapped') {
    return respond({ error: 'O Clinicorp recusou a credencial ou não retornou a unidade configurada.' }, 422);
  }
  if (check) return respond({ error: 'Não foi possível validar a conexão com o Clinicorp agora.' }, 503);
  if (!saving) return respond({ ok: true, data: { message: 'Conexão e unidade confirmadas no Clinicorp.' } });
  const { error: saveError } = await admin.rpc('cpe_central_clinicorp_update', {
    p_clinic_unit: unit.id, p_actor: input.actorId, p_ticket: input.ticketId, p_operation: input.operationId,
    p_request_hash: requestHash, p_revision: current?.revision ?? null, p_business: businessId, p_credentials: credentials,
  });
  if (saveError?.code === '40001' || saveError?.code === '23505') return respond({ error: 'A configuração foi alterada ou a unidade já está vinculada.' }, 409);
  if (saveError) return respond({ error: 'Não foi possível salvar a configuração do Clinicorp.' }, 503);
  return respond({ ok: true, data: { message: 'Conexão validada e configuração salva para a unidade.' } });
}

export async function POST(request: Request) {
  const secret = process.env.CENTRAL_SUPPORT_BRIDGE_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!secret || secret.length < 32 || !url || !key) return respond({ error: 'A administração do CPE está indisponível.' }, 503);
  if (Number(request.headers.get('content-length') ?? 0) > maxPayload) return respond({ error: 'Solicitação muito grande.' }, 413);
  const raw = await request.text().catch(() => '');
  if (Buffer.byteLength(raw) > maxPayload) return respond({ error: 'Solicitação muito grande.' }, 413);
  if (!validateBridgeSignature(raw, request.headers, secret)) return respond({ error: 'Solicitação não autorizada.' }, 401);
  const input = parseBridgeRequest(raw);
  if (!input) return respond({ error: 'Solicitação inválida.' }, 400);

  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: tenant, error: tenantError } = await admin.from('tenants').select('id').eq('slug', 'casal-odonto').maybeSingle();
  if (tenantError || !tenant) return respond({ error: 'A clínica do CPE está indisponível.' }, 503);
  const { data: unit, error: unitError } = await admin.from('units').select('id,clinicorp_business_id').eq('tenant_id', tenant.id)
    .eq('name', input.unit === 'salto' ? 'Salto' : 'Sorocaba').maybeSingle();
  if (unitError || !unit) return respond({ error: 'Unidade do CPE indisponível.' }, 503);
  if (input.action === 'accounts.list') {
    const [profiles, laboratories] = await Promise.all([
      admin.from('profiles').select('id,full_name,username,role,active,laboratory_id').eq('tenant_id', tenant.id).order('full_name').order('id'),
      admin.from('laboratories').select('id,name').eq('tenant_id', tenant.id).eq('active', true).order('name'),
    ]);
    if (profiles.error || laboratories.error) return respond({ error: 'Não foi possível carregar os acessos do CPE.' }, 503);
    return respond({ ok: true, accountScope: 'tenant', capabilities: ['account.create', 'account.update', 'account.code'],
      accountLoginLabel: 'Usuário do CPE', accountEditableFields: ['name', 'role', 'status'],
      accountCodeKinds: [{ value: 'reset', label: 'Recuperar acesso' }],
      roles: Object.entries(roleNames).map(([value, label]) => ({ value, label })),
      accountFields: [{ key: 'laboratory_id', label: 'Laboratório', type: 'select', roles: ['laboratorio'], required: true,
        options: laboratories.data.map(({ id, name }) => ({ value: id, label: name })) }],
      accounts: profiles.data.map((account) => ({ id: account.id, name: account.full_name, email: displayUsername(account.username),
        unit: input.unit, role: account.role, status: account.active ? 'active' : 'inactive',
        fields: account.laboratory_id ? { laboratory_id: account.laboratory_id } : {} })),
    });
  }
  const requestHash = createHmac('sha256', secret).update('cpe-operation:' + raw).digest('hex');
  if (input.action === 'integrations.list' || input.action === 'integration.update' || input.action === 'integration.check') {
    return clinicorpOperation(admin, unit, input, requestHash);
  }

  const fields = asRecord(input.data.fields);
  const username = typeof input.data.email === 'string' ? normalizeUsername(input.data.email) : null;
  const name = typeof input.data.name === 'string' ? input.data.name.trim() : null;
  const role = input.data.role;
  const status = input.data.status;
  const id = input.data.id;
  const laboratory = fields?.laboratory_id;
  const issue = input.action !== 'account.update';
  if (input.action !== 'account.create' && !isId(id)) return respond({ error: 'Selecione um usuário.' }, 400);
  if (input.action === 'account.code' && (input.data.identityConfirmed !== true || input.data.kind !== 'reset')) {
    return respond({ error: 'Confirme a identidade para emitir o código de recuperação.' }, 400);
  }
  if (input.action !== 'account.code' && (!name || name.length < 2 || name.length > 100 ||
      typeof role !== 'string' || !Object.hasOwn(roleNames, role) || (role === 'laboratorio' && !isId(laboratory)))) {
    return respond({ error: 'Confira o nome, o perfil e o laboratório.' }, 400);
  }
  if (input.action === 'account.create' && (!username || status === 'inactive')) {
    return respond({ error: 'Informe um login válido e selecione Ativo para emitir o código de primeiro acesso.' }, 400);
  }
  if (input.action === 'account.update' && status !== 'active' && status !== 'inactive') return respond({ error: 'Confira a situação do usuário.' }, 400);
  const code = issue ? accessCode(input, secret) : null;
  const { error } = await admin.rpc('cpe_central_account_action', {
    p_clinic_unit: unit.id, p_actor: input.actorId, p_ticket: input.ticketId, p_operation: input.operationId,
    p_request_hash: requestHash, p_action: input.action,
    p_target: isId(id) ? id : null, p_username: username,
    p_name: name, p_role: typeof role === 'string' ? role : null,
    p_active: status === 'active', p_laboratory: isId(laboratory) ? laboratory : null,
    p_code_hash: code ? createHash('sha256').update(code).digest('hex') : null,
  });
  if (error) {
    if (error.code === '42501') return respond({ error: 'Usuário indisponível neste escopo.' }, 403);
    if (error.code === '23505') return respond({ error: 'O usuário está cadastrado ou a operação já foi usada.' }, 409);
    if (error.code === '22023') return respond({ error: 'Confira os dados do acesso.' }, 400);
    return respond({ error: 'Não foi possível concluir a operação no CPE.' }, 503);
  }
  return respond({ ok: true, data: code
    ? { message: input.action === 'account.create' ? 'Código de ativação válido por 24 horas.' : 'Código de recuperação válido por 15 minutos.', code: code.match(/.{4}/g)?.join('-') }
    : { message: 'Acesso do CPE atualizado.' } });
}
