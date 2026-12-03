import type { SupabaseClient } from '@supabase/supabase-js';
import type { Grant } from './hub-server';
import { HubError, matchesUnit } from './hub-contract.mjs';

export async function validateLocalScope(admin: SupabaseClient, grant: Grant) {
  const profile = await admin.from('profiles').select('role,tenant_id,laboratory_id').eq('id', grant.subject).eq('active', true).maybeSingle();
  if (profile.error) throw new HubError(503);
  if (!profile.data || profile.data.role !== grant.role) throw new HubError(403);
  if (grant.provision?.kind === 'new' && (grant.provision.tenantId !== profile.data.tenant_id ||
      (grant.provision.laboratoryId ?? null) !== profile.data.laboratory_id)) throw new HubError(403);
  if (profile.data.role === 'laboratorio') {
    const lab = await admin.from('laboratories').select('id').eq('id',profile.data.laboratory_id)
      .eq('tenant_id',profile.data.tenant_id).eq('active',true).maybeSingle();
    if (lab.error) throw new HubError(503);
    if (!lab.data) throw new HubError(403);
  }
  const result = await admin.from('units').select('id,name').eq('tenant_id', profile.data.tenant_id);
  if (result.error) throw new HubError(503);
  // Native CPE RLS grants tenant-wide access. A narrower Hub grant must fail closed.
  if (!result.data?.length || !result.data.every(row => matchesUnit(grant.units, row.id, row.name))) throw new HubError(403);
}
