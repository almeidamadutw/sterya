export function supportHref(category?: 'alteracao_senha' | 'codigo' | 'ativacao_acesso') {
  const parameters = new URLSearchParams({ sistema: 'sterya' });
  if (category) parameters.set('categoria', category);
  return `https://www.ceoclubmentoria.app.br/central-suporte?${parameters}`;
}
