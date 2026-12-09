import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { embeddedSessionCookie, sessionCookie } from '@/lib/hub-protocol';

export async function proxy(request: NextRequest) {
  if (request.headers.get('sec-fetch-dest') === 'iframe' && request.nextUrl.pathname.startsWith('/painel')
    && !request.cookies.has(embeddedSessionCookie)) {
    const response = NextResponse.redirect(new URL('/hub/indisponivel?embed=1', request.url));
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
  if (process.env.STERYA_HUB_ONLY === 'true' || request.cookies.has(sessionCookie) || request.cookies.has(embeddedSessionCookie)) {
    const response = NextResponse.next({ request });
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        if (headers) Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      }
    }
  });
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims && request.nextUrl.pathname.startsWith('/painel')) {
    const target = request.nextUrl.clone(); target.pathname = '/login'; target.search = '';
    const redirect = NextResponse.redirect(target);
    response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
    redirect.headers.set('Cache-Control', 'private, no-store');
    return redirect;
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = { matcher: ['/painel/:path*', '/login', '/ativar', '/recuperar'] };
