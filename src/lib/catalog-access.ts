import 'server-only';
import type { createClient } from '@/lib/supabase/server';

// Catalog edits affect every unit. Database checks still apply at write time.
export async function canManageCatalog(client: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await client.rpc('cpe_can_manage_catalog');
  return !error && data === true;
}

// A buyer can add products without permission to edit the shared catalog.
export async function canCreateMaterial(client: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await client.rpc('cpe_can_create_material');
  return !error && data === true;
}
