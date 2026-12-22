/** Navigation is independent of the database migration for legacy accounts. */
export function hubDestination(path: string, method: string, destination: string | null, embedded: boolean) {
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (path === '/ativar') return '/acesso/?modo=ativar&next=%2Fespaco%2F%3Fapp%3Dsterya';
  if (path === '/recuperar') return '/acesso/?modo=senha&next=%2Fespaco%2F%3Fapp%3Dsterya';
  if (path.startsWith('/painel/relatorios/')) return null;
  if (destination === 'iframe' || (embedded && destination !== 'document')) return null;
  return '/espaco/?app=sterya';
}
