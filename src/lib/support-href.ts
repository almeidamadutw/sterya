export const hubOrigin = 'https://cc-one-hub.vercel.app';

export function supportHref(category?: 'alteracao_senha' | 'codigo' | 'ativacao_acesso') {
  const params = new URLSearchParams({ novo: '1', sistema: 'sterya' });
  if (category) params.set('categoria', category);
  return hubOrigin + '/suporte/?' + params;
}
