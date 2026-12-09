import { AuthShell } from '@/components/auth-shell';
import { HubFrameEvent, HubLink } from '@/components/hub-frame';
import { hubUrl } from '@/lib/hub-protocol';

export const metadata = { title: 'Acesso ao CPE' };
export default async function HubAccessUnavailable({ searchParams }: {
  searchParams: Promise<{ embed?: string; saida?: string }>;
}) {
  const { embed, saida } = await searchParams;
  const hub = hubUrl('/espaco/');
  const signedOut = embed === '1' && saida === '1';
  return <AuthShell>
    {embed === '1' && <HubFrameEvent action={signedOut ? 'workspace' : 'unavailable'} origin={hub.origin} />}
    <h2>{signedOut ? 'Sessão encerrada' : 'Acesso indisponível'}</h2>
    {!signedOut && <p className="auth-subtitle">Volte ao CEO Club Hub e abra o CPE novamente. Se continuar, confira seu acesso na Central de Suporte.</p>}
    <HubLink action="workspace" className="button primary" href={hub.href}>Voltar ao Hub</HubLink>
  </AuthShell>;
}
