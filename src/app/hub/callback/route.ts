import { NextResponse, type NextRequest } from 'next/server';
import { callBridge } from '@/lib/hub-entry';
import { embeddedFlowCookie, embeddedSessionCookie, flowCookie, flowFrom, hubCookieOptions, opaque, sessionCookie } from '@/lib/hub-protocol';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const embedded = searchParams.get('embed') === '1';
  const stateCookie = embedded ? embeddedFlowCookie : flowCookie;
  let session: { value: string; maxAge: number } | null = null;
  try {
    const cookie = request.cookies.get(stateCookie)?.value;
    const flow = cookie && cookie.length <= 200 ? flowFrom(JSON.parse(cookie), searchParams.get('state')) : null;
    const code = searchParams.get('code');
    if (flow && code && opaque.test(code)) {
      const result = await callBridge({ action: 'exchange', code, verifier: flow.verifier });
      if (typeof result?.token === 'string' && opaque.test(result.token) && typeof result.expiresAt === 'number') {
        const maxAge = Math.floor((result.expiresAt - Date.now()) / 1000);
        if (maxAge > 0) session = { value: result.token, maxAge };
      }
    }
  } catch { /* Return a safe retry page for invalid or unavailable access. */ }

  const target = new URL(session ? '/painel' : '/hub/indisponivel', request.url);
  if (!session && embedded) target.searchParams.set('embed', '1');
  const response = NextResponse.redirect(target, 303);
  const options = hubCookieOptions(embedded);
  response.cookies.set(stateCookie, '', { ...options, maxAge: 0 });
  if (session) {
    response.cookies.set(embedded ? embeddedSessionCookie : sessionCookie, session.value, {
      ...options, maxAge: session.maxAge,
    });
  }
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
