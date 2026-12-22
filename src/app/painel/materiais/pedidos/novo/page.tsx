import Link from 'next/link';
import { MaterialOrderComposer } from '@/components/material-order-composer';
import { orderBase, type PurchaseItem } from '@/lib/materials';
import { canCreateMaterial } from '@/lib/catalog-access';
import { createClient } from '@/lib/supabase/server';

export default async function NewOrderPage({ searchParams }: {
  searchParams: Promise<{ material?: string; cadastro?: string; unidade?: string }>;
}) {
  const { material, cadastro, unidade } = await searchParams;
  const supabase = await createClient();
  const [materials, units, groups, canCreate] = await Promise.all([
    supabase.from('materials').select('id,name,variant,code,purchase_unit').eq('active', true)
      .order('name').order('variant')
      .overrideTypes<(Omit<PurchaseItem, 'purchase_unit'> & { purchase_unit: string | null })[], { merge: false }>(),
    supabase.from('units').select('id,name').order('name'),
    supabase.from('material_categories').select('id,code,name').order('sort_order'),
    canCreateMaterial(supabase),
  ]);
  const ready = materials.data?.filter((item): item is PurchaseItem => Boolean(item.purchase_unit)) ?? [];
  const missing = canCreate ? materials.data?.filter(item => !item.purchase_unit) ?? [] : [];
  const initial = ready.find(item => item.id === material)?.id;
  const initialUnit = units.data?.find(unit => unit.id === unidade)?.id;

  return <>
    <div className="page-heading">
      <div><h1>Novo pedido de compra</h1><p>Monte a lista da unidade e escolha a prioridade para aprovação.</p></div>
      <Link className="button secondary" href={orderBase + (initialUnit ? '?unidade=' + initialUnit : '')}>Voltar aos pedidos</Link>
    </div>
    <section className="panel">
      {materials.error || units.error || groups.error ?
        <p className="notice error" role="alert">Não foi possível carregar o catálogo e as unidades.</p> :
        <MaterialOrderComposer
          materials={ready}
          missingMeasures={missing}
          units={units.data}
          groups={groups.data}
          essentials={groups.data.find(group => group.code === 'essenciais')?.id}
          initial={initial}
          initialUnit={initialUnit ?? (units.data.length === 1 ? units.data[0].id : undefined)}
          canCreate={canCreate}
          startWithRegistration={canCreate && cadastro === '1'}
        />}
    </section>
  </>;
}
