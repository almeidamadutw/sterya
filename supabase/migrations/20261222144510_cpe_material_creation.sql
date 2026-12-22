-- Product creation and first purchase unit, valid only in an authorized branch.
-- This is not a unit grant. Catalog edits keep the existing all-unit rule.
set local lock_timeout = '5s';

create table if not exists private.material_creators (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null,
  unit_id uuid not null,
  granted_at timestamptz not null default now(),
  primary key (profile_id, unit_id),
  foreign key (unit_id, tenant_id) references public.units(id, tenant_id) on delete cascade
);
create index if not exists material_creators_unit_idx on private.material_creators(unit_id, tenant_id);
alter table private.material_creators enable row level security;
revoke all on private.material_creators from public, anon, authenticated, service_role;
grant select on private.material_creators to authenticated;
drop policy if exists material_creators_read_self on private.material_creators;
create policy material_creators_read_self on private.material_creators for select to authenticated
  using (profile_id = (select auth.uid())
    and tenant_id = ((select private.current_scope())->>'tenant_id')::uuid
    and (select private.current_scope())->>'role' = 'equipe'
    and private.cpe_unit_allowed((select private.current_scope()), unit_id));

-- Check identity and unit even when called by the privileged write function.
create or replace function public.cpe_can_create_material() returns boolean
language sql stable security invoker set search_path = '' as $$
  select public.cpe_can_manage_catalog() or exists (
    select 1 from private.material_creators c
    where c.profile_id = (select auth.uid())
      and c.tenant_id = ((select private.current_scope())->>'tenant_id')::uuid
      and (select private.current_scope())->>'role' = 'equipe'
      and private.cpe_unit_allowed((select private.current_scope()), c.unit_id)
  )
$$;
revoke all on function public.cpe_can_create_material() from public, anon, authenticated, service_role;
grant execute on function public.cpe_can_create_material() to authenticated;

create or replace function private.save_material(
  p_id uuid, p_category uuid, p_name text, p_variant text, p_measure text, p_clear_review boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := private.material_operator();
  material public.materials;
  measure text := nullif(btrim(p_measure), '');
begin
  -- A measure-only request never uses the general UPDATE, even if the user
  -- has since become an editor. Concurrent submissions cannot replace a value.
  if p_id is not null and p_category is null and p_name is null and p_variant is null
     and p_clear_review is false then
    if not public.cpe_can_create_material() then
      raise exception 'Sem permissão para preencher a unidade de medida.' using errcode='42501';
    end if;
    if measure is null or measure !~ '[^[:space:]]' or length(measure) > 80 then
      raise exception 'Informe uma unidade de medida válida.';
    end if;
    update public.materials m set purchase_unit = measure
      where m.id = p_id and m.tenant_id = actor.tenant_id and m.active and m.purchase_unit is null
        and not exists (select 1 from public.material_stock s where s.material_id = m.id and s.tenant_id = m.tenant_id)
        and not exists (select 1 from public.material_order_items i where i.material_id = m.id and i.tenant_id = m.tenant_id);
    if not found then
      raise exception 'Medida já preenchida ou produto indisponível. Atualize o catálogo.';
    end if;
    return p_id;
  end if;
  if not public.cpe_can_manage_catalog() then
    if p_id is not null or not public.cpe_can_create_material() then
      raise exception 'Sem permissão para alterar o catálogo compartilhado.' using errcode='42501';
    end if;
    if measure is null or measure !~ '[^[:space:]]' then
      raise exception 'Informe a unidade de medida para incluir o produto nos pedidos.';
    end if;
  end if;
  if coalesce(length(btrim(p_name)), 0) not between 2 and 160
    or length(coalesce(p_variant, '')) > 160 or length(coalesce(measure, '')) > 80 then
    raise exception 'Confira o nome, a versão e a unidade do material.';
  end if;
  if not exists (select 1 from public.material_categories where id = p_category and tenant_id = actor.tenant_id) then
    raise exception 'Selecione um grupo do catálogo.';
  end if;
  if p_id is null then
    insert into public.materials(tenant_id, category_id, name, variant, purchase_unit)
    values(actor.tenant_id, p_category, btrim(p_name), btrim(coalesce(p_variant, '')), measure)
    returning id into p_id;
    return p_id;
  end if;
  select * into material from public.materials where id = p_id and tenant_id = actor.tenant_id and active for update;
  if not found then raise exception 'Material não encontrado.'; end if;
  if material.purchase_unit is distinct from measure and (
    exists (select 1 from public.material_stock where material_id = p_id and tenant_id = actor.tenant_id)
    or exists (select 1 from public.material_order_items where material_id = p_id and tenant_id = actor.tenant_id)
  ) then
    raise exception 'A unidade de medida já está em uso no estoque ou em um pedido.';
  end if;
  update public.materials set category_id = p_category, name = btrim(p_name),
    variant = btrim(coalesce(p_variant,'')), purchase_unit = measure,
    review_note = case when p_clear_review then null else review_note end
  where id = p_id and tenant_id = actor.tenant_id;
  return p_id;
end;
$$;

-- Keep the measure-only field mask on the server, separate from the edit form.
create or replace function public.cpe_set_initial_material_measure(p_id uuid, p_measure text)
returns uuid language sql security invoker set search_path = '' as $$
  select private.save_material(p_id, null, null, null, p_measure, false)
$$;
revoke all on function public.cpe_set_initial_material_measure(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.cpe_set_initial_material_measure(uuid,text) to authenticated;

notify pgrst, 'reload schema';
