import { Suspense } from 'react';
import Link from 'next/link';
import { hasSupportBeta } from '@/lib/support-beta';
import { cookies } from 'next/headers';
import { Brand } from '@/components/brand';
import { HubFrameEvent, HubLink } from '@/components/hub-frame';
import { Navigation } from '@/components/navigation';
import { Icon } from '@/components/icon';
import { requireProfile } from '@/lib/auth';
import { roleNames } from '@/lib/validation';
import { embeddedSessionCookie, hubUrl } from '@/lib/hub-protocol';
import { supportHref } from '@/lib/support-href';
import { signOut } from '@/app/actions/auth';
export const dynamic = 'force-dynamic';

async function SupportBetaLink({ subject }: { subject: string }) {
  return await hasSupportBeta(subject)
    ? <Link href="/beta/suporte" prefetch={false} className="support-beta-link">Modo beta</Link>
    : null;
}

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile();
  const embedded = (await cookies()).has(embeddedSessionCookie);
  const hub = hubUrl('/espaco/');
  return <div className="app-shell">
    <HubFrameEvent action="ready" origin={hub.origin} />
    <aside className="sidebar">
      <Brand compact />
      <div className="workspace"><span className="workspace-dot" /><span>{profile.tenant?.name ?? 'Sua clínica'}<small>CONTROLE DE PROCESSOS</small></span></div>
      <span className="nav-caption">SEU ESPAÇO</span>
      <Navigation lab={profile.role === 'laboratorio'} support={embedded ? null : supportHref(undefined, hub.origin)} />
      <div className="sidebar-bottom">
        <div className="sidebar-message"><Icon name="lock" size={17} /><p>Mais clareza para<br />cuidar de cada etapa.</p></div>
        <div className="account">
          <span className="avatar">{profile.full_name.slice(0, 1).toUpperCase()}</span>
          <span>{profile.full_name}<small>{roleNames[profile.role]}</small></span>
          {!embedded && <form action={signOut}><button type="submit" aria-label="Sair da conta" title="Sair da conta"><Icon name="logout" size={18} /></button></form>}
        </div>
      </div>
    </aside>
    <div className="app-main">
      <header className="app-topbar">
        <span className="breadcrumb">CEO Club <b>/</b> CPE</span>
        <Suspense fallback={null}><SupportBetaLink subject={profile.id} /></Suspense>
        {!embedded && <HubLink action="workspace" className="topbar-label" href={hub.href}>Voltar ao Hub</HubLink>}
      </header>
      <main id="conteudo" className="page-content">{children}</main>
      <footer className="app-footer">CEO Club CPE <span>Uma rotina mais conectada.</span></footer>
    </div>
  </div>;
}
