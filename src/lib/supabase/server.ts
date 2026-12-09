import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { hubOnly, getHubSession } from '@/lib/hub-entry';
import { embeddedSessionCookie, sessionCookie } from '@/lib/hub-protocol';

export async function createClient() {
  const store = await cookies();
  const session = await getHubSession();
  const allowLegacy = !store.has(embeddedSessionCookie) && !store.has(sessionCookie) && !await hubOnly();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: session ? { headers: { Authorization: 'Bearer ' + session.accessToken } } : undefined,
    cookies: {
      getAll: () => allowLegacy ? store.getAll() : [],
      setAll: (values) => {
        if (allowLegacy) {
          try { values.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* Proxy refreshes cookies. */ }
        }
      },
    },
  });
}
