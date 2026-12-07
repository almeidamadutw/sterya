import { NextResponse, type NextRequest } from 'next/server';
import { callBridge } from '@/lib/hub-entry';
import { flowCookie, flowFrom, opaque, sessionCookie } from '@/lib/hub-protocol';

export async function GET(request: NextRequest) {
  let session: { value: string; maxAge: number } | null = null;
  try {
    const { searchParams } = request.nextUrl;
    const cookie = request.cookies.get(flowCookie)?.value;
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

  const response = NextResponse.redirect(new URL(session ? '/painel' : '/hub/indisponivel', request.url), 303);
  const options = { httpOnly: true, sameSite: 'lax', secure: true, path: '/' } as const;
  response.cookies.set(flowCookie, '', { ...options, maxAge: 0 });
  if (session) response.cookies.set(sessionCookie, session.value, { ...options, maxAge: session.maxAge });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
