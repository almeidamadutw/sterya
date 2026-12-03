import 'server-only';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cache } from 'react';
import { authorizedSession, databaseConfig } from '@/lib/hub-server';

export const getHubSession = cache(authorizedSession);
export const createClient = cache(async () => {
  const { native } = await getHubSession();
  const { url, publicKey } = databaseConfig();
  return createSupabaseClient(url, publicKey, {accessToken: async () => native});
});
