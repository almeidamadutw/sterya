import { NextResponse, type NextRequest } from 'next/server';
import { embeddedSessionCookie } from '@/lib/hub-protocol';
import { hubOrigin } from '@/lib/hub-origin';
import { hubDestination } from '@/lib/hub-navigation';

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const embedded = request.cookies.has(embeddedSessionCookie);
  const target = hubDestination(path, request.method, request.headers.get('sec-fetch-dest'), embedded);
  const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
  if (target) return NextResponse.redirect(new URL(target, hubOrigin()), { status: 303, headers });
  // Reports check their own permissions and must return PDFs or an HTTP error.
  if (!path.startsWith('/painel/relatorios/') &&
      (!embedded || path === '/' || path === '/login' || path === '/ativar' || path === '/recuperar')) {
    return NextResponse.redirect(new URL('/hub/indisponivel?embed=1', request.url), { status: 303, headers });
  }
  const response = NextResponse.next({ request });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = { matcher: ['/', '/painel/:path*', '/etiquetas/:id', '/login', '/ativar', '/recuperar'] };
