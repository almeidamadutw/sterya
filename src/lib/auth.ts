import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { HubError } from '@/lib/hub-server';
import { createClient, getHubSession } from '@/lib/supabase/server';
export type Profile = { id: string; tenant_id: string; username: string; full_name: string; role: string; laboratory_id: string | null; active: boolean; tenant?: { name: string } | null };
export const getProfile = cache(async () => {
  let subject: string;
  try { ({subject} = await getHubSession()); }
  catch (error) { if (error instanceof HubError && error.status === 401) return null; throw error; }
  const supabase = await createClient();
  const { data, error: profileError } = await supabase.from('profiles').select('id,tenant_id,username,full_name,role,laboratory_id,active,tenant:tenants!profiles_tenant_id_fkey(name)').eq('id', subject).eq('active', true).maybeSingle().overrideTypes<Profile, { merge: false }>();
  if (profileError || !data) return null;
  return data;
});
export async function requireProfile() {
  const profile = await getProfile();
  if (!profile) redirect('/login');
  return profile;
}
export async function requireManager() {
  const profile = await requireProfile();
  if (!['suporte', 'gestor'].includes(profile.role)) redirect('/painel');
  return profile;
}
