import 'server-only';
import { getVercelOidcToken } from '@vercel/oidc';
import { cache } from 'react';
import { allowsSupportBeta } from './beta-access';
import { storedHubSession } from './hub-entry';
import { app, hubUrl } from './hub-protocol';

// The native "equipe" role stays unchanged. The Hub alone enables the extra
// simulator, regardless of the role selected inside the simulated workspace.
export const hasSupportBeta = cache(async (subject: string) => {
  const token = await storedHubSession();
  if (!token) return false;
  try {
    const url = hubUrl('/api/hub');
    url.searchParams.set('action', 'introspect');
    const key = process.env.HUB_APP_SECRET || await getVercelOidcToken();
    const response = await fetch(url, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ app, token }),
    });
    return response.ok && allowsSupportBeta(await response.json(), subject);
  } catch {
    return false;
  }
});
