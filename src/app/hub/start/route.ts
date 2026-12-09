import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { app, challenge, embeddedFlowCookie, flowCookie, flowSeconds, flowValue, hubCookieOptions, hubUrl } from '@/lib/hub-protocol';

export function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const embedded = searchParams.get('embed') === '1';
  try {
    const url = hubUrl('/api/hub');
    const state = flowValue();
    const verifier = flowValue();
    const proof = challenge(verifier);
    url.search = new URLSearchParams({ action: 'authorize', app, state, challenge: proof }).toString();
    const response = embedded ? embeddedEntry(url.origin, state, proof) : NextResponse.redirect(url, 303);
    if (!embedded) response.headers.set('X-Frame-Options', 'DENY');
    response.cookies.set(embedded ? embeddedFlowCookie : flowCookie, JSON.stringify({
      state, verifier, expiresAt: Date.now() + flowSeconds * 1000,
    }), {
      ...hubCookieOptions(embedded), maxAge: flowSeconds,
    });
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  } catch {
    return NextResponse.redirect(new URL(embedded ? '/hub/indisponivel?embed=1' : '/hub/indisponivel', request.url), 303);
  }
}

function embeddedEntry(origin: string, state: string, proof: string) {
  const nonce = randomBytes(18).toString('base64');
  const message = JSON.stringify({ type: 'ceo-club-hub:authorize', challenge: proof, state });
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Abrindo STERYA</title>
<script nonce="${nonce}">if(window.parent!==window)window.parent.postMessage(${message},${JSON.stringify(origin)});</script></html>`;
  return new NextResponse(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; base-uri 'none'; script-src 'nonce-${nonce}'; frame-ancestors ${origin}`,
  } });
}
