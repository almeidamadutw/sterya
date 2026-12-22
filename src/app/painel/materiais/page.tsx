import Link from 'next/link';
import { canCreateMaterial, canManageCatalog } from '@/lib/catalog-access';
import { createClient } from '@/lib/supabase/server';
import { EmptyState } from '@/components/empty-state';
import { catalogPage, catalogPageSize, materialBase, materialGroupsByName, materialQuantity, orderBase } from '@/lib/materials';
import { stockFilters, stockQuery } from '@/lib/report-queries';

export const metadata = { title: 'Materiais | STERYA' };

type SearchValue = string | string[] | undefined;
type Material = { id: string; code: string; name: string; variant: string; category_id: string; source_label: string | null; review_note: string | null; purchase_unit: string | null };
const single = (value: SearchValue) => Array.isArray(value) ? value[0] ?? '' : value ?? '';

export default async function Materials({ searchParams }: {
  searchParams: Promise<{ q?: SearchValue; category?: SearchValue; page?: SearchValue; unidade?: SearchValue }>;
}) {
  const params = await searchParams;
  const { q, category } = stockFilters(single(params.q), single(params.category));
  const page = catalogPage(single(params.page));
  const supabase = await createClient();
  const query = stockQuery(supabase, { q, category });
  const [materialsResult, categoriesResult, totalResult, importResult, unitsResult, canEdit, canCreate] = await Promise.all([
    query.range((page - 1) * catalogPageSize, page * catalogPageSize - 1),
    supabase.from('material_categories').select('id,name').order('sort_order'),
    supabase.from('materials').select('id', { count: 'exact', head: true }).eq('active', true),
    supabase.from('material_imports').select('source_filename,source_rows,catalog_items,imported_at').order('imported_at', { ascending: false }).limit(1),
    supabase.from('units').select('id,name').order('name'),
    canManageCatalog(supabase),
    canCreateMaterial(supabase),
  ]);
  const categories = materialGroupsByName(categoriesResult.data ?? []);
  const categoryNames = new Map(categories.map(c => [c.id, c.name]));
  const materials = (materialsResult.data ?? []) as Material[];
  const total = materialsResult.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / catalogPageSize));
  const lastImport = importResult.data?.[0];
  const units = unitsResult.data ?? [];
  const unitId = units.length === 1 ? units[0].id : units.find(unit => unit.id === single(params.unidade))?.id;
  const unitSearch = unitId ? '?unidade=' + unitId : '';
  const visibleUnits = unitId ? units.filter(unit => unit.id === unitId) : units;
  const stock = materials.length ? await supabase.from('material_stock').select('material_id,unit_id,quantity')
    .in('material_id', materials.map(material => material.id)) : null;
  const balances = new Map((stock?.data ?? []).map(item => [item.material_id + ':' + item.unit_id, item.quantity]));
  const failed = Boolean(materialsResult.error || categoriesResult.error || totalResult.error || unitsResult.error || stock?.error);
  const linkToPage = (next: number, path = materialBase) => {
    const search = new URLSearchParams();
    if (q) search.set('q', q);
    if (category) search.set('category', category);
    if (unitId) search.set('unidade', unitId);
    if (next > 1) search.set('page', String(next));
    return `${path}${search.size ? `?${search.toString()}` : ''}`;
  };

  return <>
    <div className="page-heading"><div><span className="eyebrow">ORGANIZAÇÃO DO SETOR</span><h1>Materiais<span className="heading-dot">.</span></h1><p>Catálogo, estoque por unidade e pedidos de compra.</p></div>
      <div className="material-toolbar">
        <a download className="button secondary" href={linkToPage(1, "/painel/relatorios/estoque")}>Baixar PDF do estoque</a>
        <Link className="button secondary" href={orderBase + unitSearch}>Pedidos de compra</Link>
        {canCreate && <Link className="button primary" href={materialBase + '/novo'}>Cadastrar produto</Link>}
      </div>
    </div>
    <section className="panel catalog-origin"><div><h2>Catálogo por especialidade</h2><p>{lastImport ? `${lastImport.source_rows} descrições na lista, organizadas em ${lastImport.catalog_items} cadastros após separar tamanhos e versões.` : 'Encontre o material pelo nome, versão ou código.'}</p></div><span className="badge neutral">{totalResult.count ?? 0} materiais · {categories.length} grupos</span></section>
    <form method="get" action="/painel/materiais" className="catalog-filters">
      {unitId && <input type="hidden" name="unidade" value={unitId} />}
      <div className="field"><label htmlFor="material-q">Pesquisar material</label><input id="material-q" name="q" defaultValue={q} maxLength={120} placeholder="Nome, tamanho, versão ou código" /></div>
      <div className="field"><label htmlFor="material-category">Especialidade / grupo</label><select id="material-category" name="category" defaultValue={category}><option value="">Todos os grupos</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <button className="button primary" type="submit">Pesquisar</button><Link className="button secondary" href={materialBase + unitSearch}>Limpar filtros</Link>
    </form>
    <section className="panel">
      <div className="section-title"><div><h2>Materiais do catálogo</h2><p>{failed ? 'Confira a conexão e tente novamente.' : `${total} resultado(s)${q || category ? ' para os filtros selecionados' : ''}.`}</p></div>
        {unitId && units.length > 1 && <Link className="button secondary" href={materialBase}>Estoque de todas as unidades</Link>}
      </div>
      {failed ? <p className="notice error" role="alert">Não foi possível carregar o catálogo agora. Tente novamente em instantes.</p>
        : materials.length ? <>
          <div className="table-scroll">
            <table className="catalog-table">
              <thead><tr>
                <th>Material</th><th>Tamanho / versão</th><th>Especialidade</th><th>Código</th>
                {visibleUnits.map(unit => <th key={unit.id}>{unit.name}</th>)}
                <th>Ações</th>
              </tr></thead>
              <tbody>{materials.map(material => <tr key={material.id}>
                <td><b title={material.source_label ?? undefined}>{material.name}</b>
                  {material.review_note && <span className="catalog-review">Conferir especificação: {material.review_note}</span>}
                </td>
                <td className="catalog-variant">{material.variant || 'Não especificado'}</td>
                <td><span className="badge">{categoryNames.get(material.category_id) ?? 'Não informada'}</span></td>
                <td><span className="catalog-code">{material.code}</span></td>
                {visibleUnits.map(unit => {
                  const quantity = balances.get(material.id + ':' + unit.id);
                  return <td key={unit.id}>{quantity == null ? 'Não lançado' :
                    materialQuantity.format(quantity) + ' ' + (material.purchase_unit ?? '')}</td>;
                })}
                <td><Link className="button secondary" href={materialBase + '/' + material.id + unitSearch}>{!material.purchase_unit && canCreate && !canEdit ? 'Preencher medida' : canEdit ? 'Estoque e edição' : 'Estoque'}</Link></td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className="catalog-pagination">
            <span>Mostrando {(page - 1) * catalogPageSize + 1}–{Math.min(page * catalogPageSize, total)} de {total}</span>
            <div>{page > 1 && <Link className="button secondary" href={linkToPage(page - 1)}>Anterior</Link>}
              {page < lastPage && <Link className="button secondary" href={linkToPage(page + 1)}>Próxima</Link>}</div>
          </div>
        </>
          : <><EmptyState icon="list" title={q || category ? 'Nenhum material encontrado.' : 'Nenhum material nesta página.'} text="Altere os filtros ou volte ao início do catálogo para continuar." /><Link className="button secondary" href={materialBase + unitSearch}>Ver catálogo completo</Link></>}
    </section>
    {lastImport && <p className="operations-muted">Lista original: {lastImport.source_filename}</p>}
  </>;
}
