'use client';

import { useEffect, type ComponentProps } from 'react';

type HubAction = 'ready' | 'workspace' | 'support' | 'unavailable';

function notifyHub(action: HubAction, origin: string) {
  if (window.parent === window) return false;
  window.parent.postMessage({ type: `ceo-club-hub:${action}` }, origin);
  return true;
}

export function HubLink({ action, href, ...props }: Omit<ComponentProps<'a'>, 'href' | 'onClick'> & {
  action: 'workspace' | 'support';
  href: string;
}) {
  return <a {...props} href={href} onClick={event => {
    if (notifyHub(action, new URL(href).origin)) event.preventDefault();
  }} />;
}

export function HubFrameEvent({ action, origin }: { action: HubAction; origin: string }) {
  useEffect(() => { notifyHub(action, origin); }, [action, origin]);
  return null;
}
