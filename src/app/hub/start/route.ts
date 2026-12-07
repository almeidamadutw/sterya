import { NextResponse } from 'next/server';
import { app, challenge, flowCookie, flowSeconds, flowValue, hubUrl } from '@/lib/hub-protocol';

export function GET(request: Request) {
  try {
    const url = hubUrl('/api/hub');
    const state = flowValue();
    const verifier = flowValue();
    url.search = new URLSearchParams({ action: 'authorize', app, state, challenge: challenge(verifier) }).toString();
    const response = NextResponse.redirect(url, 303);
    response.cookies.set(flowCookie, JSON.stringify({ state, verifier, expiresAt: Date.now() + flowSeconds * 1000 }), {
      httpOnly: true, sameSite: 'lax', secure: true, path: '/', maxAge: flowSeconds,
    });
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  } catch {
    return NextResponse.redirect(new URL('/hub/indisponivel', request.url), 303);
  }
}
