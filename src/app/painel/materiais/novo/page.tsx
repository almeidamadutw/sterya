import Link from 'next/link';
import { redirect } from 'next/navigation';
import { saveMaterial } from '@/app/actions/material-operations';
import { MaterialFields } from '@/components/material-fields';
import { MaterialOperationForm } from '@/components/material-operation-form';
import { materialBase } from '@/lib/materials';
import { canCreateMaterial, canManageCatalog } from '@/lib/catalog-access';
import { createClient } from '@/lib/supabase/server';

export default async function NewMaterialPage() {
  const supabase = await createClient();
  const [canCreate, canEdit, { data, error }] = await Promise.all([
    canCreateMaterial(supabase),
    canManageCatalog(supabase),
    supabase.from('material_categories').select('id,name').order('sort_order'),
  ]);
  if (!canCreate) redirect(materialBase);
  return <>
    <div className="page-heading">
      <div><h1>Cadastrar produto</h1><p>O produto ficará no catálogo compartilhado da clínica.</p></div>
      <Link className="button secondary" href={materialBase}>Voltar ao catálogo</Link>
    </div>
    <section className="panel">
      {error ? <p className="notice error" role="alert">Não foi possível carregar os grupos do catálogo.</p> :
        <MaterialOperationForm action={saveMaterial} label="Salvar produto">
          <MaterialFields groups={data ?? []} measureRequired={!canEdit} />
        </MaterialOperationForm>}
    </section>
  </>;
}
