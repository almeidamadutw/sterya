import { hubOrigin } from './hub-origin';

export * from '../../supabase/functions/_shared/cpe-hub-protocol';

export const embeddedFlowCookie = '__Host-sterya-hub-embedded-flow';
export const embeddedSessionCookie = '__Host-sterya-hub-embedded-session';

export function hubCookieOptions(embedded: boolean) {
  const base = { httpOnly: true, secure: true, path: '/' } as const;
  return embedded
    ? { ...base, sameSite: 'none' as const, partitioned: true }
    : { ...base, sameSite: 'lax' as const };
}

export function hubUrl(path: '/espaco/' | '/acesso/' | '/api/hub') {
  return new URL(path, hubOrigin());
}
