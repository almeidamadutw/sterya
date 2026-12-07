import { hubOnly } from '@/lib/hub-entry';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { getProfile } from '@/lib/auth';
import { hubUrl } from '@/lib/hub-protocol';

export default async function Home() {
  if (!await hubOnly()) redirect('/login');
  if (await getProfile()) redirect('/painel');
  return <AuthShell><h2>CEO Club CPE</h2><p className="auth-subtitle">Abra o STERYA na área de trabalho do CEO Club Hub.</p>
    <a className="button primary" href={hubUrl('/espaco/').href}>Ir para o Hub</a></AuthShell>;
}
