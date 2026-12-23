import { notFound } from 'next/navigation';
import { BetaWorkspace } from '@/components/beta-workspace';
import { HubFrameEvent } from '@/components/hub-frame';
import { requireProfile } from '@/lib/auth';
import { hubOrigin } from '@/lib/hub-origin';
import { hasSupportBeta } from '@/lib/support-beta';

export const metadata = { title: 'Modo beta · Suporte', robots: { index: false, follow: false } };

export default async function SupportBeta() {
  const profile = await requireProfile();
  if (!await hasSupportBeta(profile.id)) notFound();
  return <>
    <HubFrameEvent action="ready" origin={hubOrigin()} />
    <BetaWorkspace support />
  </>;
}
