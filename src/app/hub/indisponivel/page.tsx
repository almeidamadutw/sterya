import { AuthShell } from '@/components/auth-shell';
import { hubUrl } from '@/lib/hub-protocol';

export const metadata = { title: 'Acesso ao CPE' };
export default function HubAccessUnavailable() {
  return <AuthShell><h2>Acesso indisponível</h2><p className="auth-subtitle">Volte ao CEO Club Hub e abra o CPE novamente. Se continuar, confira seu acesso na Central de Suporte.</p>
    <a className="button primary" href={hubUrl('/espaco/').href}>Voltar ao Hub</a></AuthShell>;
}
