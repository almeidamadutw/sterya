import type { SupabaseClient } from '@supabase/supabase-js';
import { HubError, type Grant } from './hub-server';

function matchesUnit(units: string[], id: string, value: string) {
  const canonical = value.toLowerCase().trim().replace(/[ -]+/g, '_');
  const code = canonical === 'salto_de_pirapora' ? 'salto' : canonical;
  return units.some(unit => {
    const granted = unit.trim().toLowerCase().replace(/[ -]+/g,'_');
    return granted === id || (granted === 'salto_de_pirapora' ? 'salto' : granted) === code;
  });
}

export async function validateLocalScope(admin: SupabaseClient, grant: Grant) {
  const profile = await admin.from('profiles').select('role,tenant_id').eq('id', grant.subject).eq('active', true).maybeSingle();
  if (profile.error) throw new HubError(503);
  if (!profile.data || profile.data.role !== grant.role) throw new HubError(403);
  const result = await admin.from('units').select('id,name').eq('tenant_id', profile.data.tenant_id);
  if (result.error) throw new HubError(503);
  // Native CPE RLS grants tenant-wide access. A narrower Hub grant must fail closed.
  if (!result.data?.length || !result.data.every(row => matchesUnit(grant.units, row.id, row.name))) throw new HubError(403);
}
