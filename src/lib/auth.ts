import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { hubOnly, getHubSession } from '@/lib/hub-entry';
import { embeddedSessionCookie, hubUrl } from '@/lib/hub-protocol';

export type Profile = { id: string; tenant_id: string; username: string; full_name: string; role: string; laboratory_id: string | null; active: boolean; tenant?: { name: string } | null };
export const getProfile = cache(async () => {
  const session = await getHubSession();
  if (!session && await hubOnly()) return null;
  const supabase = await createClient();
  let subject = session?.subject;
  if (!subject) {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return null;
    subject = user.id;
  }
  const { data } = await supabase.from('profiles').select('id,tenant_id,username,full_name,role,laboratory_id,active,tenant:tenants!profiles_tenant_id_fkey(name)').eq('id', subject).eq('active', true).maybeSingle().overrideTypes<Profile, { merge: false }>();
  return data && (!session || data.role === session.role) ? data : null;
});
export async function requireProfile() {
  const profile = await getProfile();
  if (!profile) {
    if ((await cookies()).has(embeddedSessionCookie) || (await headers()).get('sec-fetch-dest') === 'iframe') {
      redirect('/hub/indisponivel?embed=1');
    }
    if (await hubOnly()) redirect(hubUrl('/espaco/').href);
    redirect('/login');
  }
  return profile;
}
