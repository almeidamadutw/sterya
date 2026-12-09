export const hubOrigin = 'https://cc-one-hub.vercel.app';

export function supportHref(category?: 'alteracao_senha' | 'codigo' | 'ativacao_acesso', origin = hubOrigin) {
  const params = new URLSearchParams({ novo: '1', sistema: 'sterya' });
  if (category) params.set('categoria', category);
  return origin + '/suporte/?' + params;
}
