-- Hub-managed team members may operate in a nonempty subset of a clinic.
-- The original full-clinic check still applies to legacy, manager, support and lab grants.
set local lock_timeout = '5s';

-- Only exact unit UUIDs or unambiguous Casal Odonto aliases. Reject the
-- entire grant if any label is unknown, ambiguous or belongs to another tenant.
create or replace function private.cpe_team_units(p_tenant uuid, p_units text[])
returns uuid[] language sql stable security definer set search_path = '' as $$
  with requested as (
    select distinct case when lower(btrim(label)) in ('salto de pirapora','salto_de_pirapora','salto-de-pirapora')
      then 'salto' else lower(btrim(label)) end as label from unnest(p_units) labels(label)
  ), resolved as (
    select r.label, count(u.id) as matches, min(u.id::text)::uuid as unit_id
    from requested r
    join public.tenants t on t.id = p_tenant
    left join public.units u on u.tenant_id=t.id and (
      u.id::text = r.label or (t.slug='casal-odonto' and
        case when lower(btrim(u.name)) in ('salto','salto de pirapora') then 'salto'
             when lower(btrim(u.name))='sorocaba' then 'sorocaba' end = r.label))
    group by r.label
  )
  select case when bool_and(matches = 1) then array_agg(distinct unit_id order by unit_id) end
  from resolved
$$;
revoke all on function private.cpe_team_units(uuid,text[]) from public, anon, authenticated, service_role;

create or replace function public.cpe_hub_validate_identity(
  p_account uuid, p_subject uuid, p_role text, p_units text[], p_tenant uuid, p_laboratory uuid
) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  profile public.profiles%rowtype;
  v_tenant uuid;
  v_laboratory uuid;
begin
  if p_account is null or p_subject is null or p_role is null or p_role not in ('suporte','gestor','equipe','laboratorio')
      or p_units is null or cardinality(p_units) not between 1 and 100 then return false; end if;
  select * into profile from public.profiles where id = p_subject;
  if found then
    if exists (select 1 from auth.users u where u.id = p_subject and u.raw_app_meta_data ? 'cpe_hub_account'
          and (u.raw_app_meta_data->>'cpe_hub_account') is distinct from p_account::text) then return false; end if;
    if not profile.active or profile.role <> p_role or (p_tenant is not null and (
      profile.tenant_id <> p_tenant or profile.laboratory_id is distinct from p_laboratory
      or not exists (select 1 from auth.users u where u.id = p_subject
        and u.raw_app_meta_data->>'cpe_hub_account' = p_account::text))) then return false; end if;
    v_tenant := profile.tenant_id;
    v_laboratory := profile.laboratory_id;
  else
    if p_tenant is null then return false; end if;
    v_tenant := p_tenant;
    v_laboratory := p_laboratory;
  end if;
  if p_role = 'laboratorio' and not exists (
    select 1 from public.laboratories l where l.id = v_laboratory and l.tenant_id = v_tenant and l.active
  ) then return false; end if;
  if p_role <> 'laboratorio' and v_laboratory is not null then return false; end if;
  if p_role = 'equipe' and p_tenant is not null then
    return private.cpe_team_units(v_tenant, p_units) is not null;
  end if;
  return private.cpe_hub_match_units(v_tenant, p_units);
end;
$$;

-- Discard older scopes for this identity on a unit change. Other sessions
-- with exactly the same grant stay valid. This also covers a move A -> B.
create or replace function private.cpe_refresh_team_units()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('cpe.hub.profile.' || new.profile_id::text, 0));
  update private.cpe_hub_sessions h set revoked_at = now()
    where h.profile_id = new.profile_id and h.revoked_at is null
      and not (h.units @> new.units and h.units <@ new.units);
  return new;
end;
$$;
revoke all on function private.cpe_refresh_team_units() from public, anon, authenticated, service_role;
create or replace trigger cpe_refresh_team_units before insert on private.cpe_hub_sessions
  for each row when (new.role = 'equipe') execute function private.cpe_refresh_team_units();

-- Session-scoped access. Hub-created profiles never fall back to all units
-- on an unbound local session, even while legacy login is still enabled.
create or replace function private.current_scope() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('tenant_id',p.tenant_id,'role',p.role,'laboratory_id',p.laboratory_id,
    'all_units',scope.full_access,'unit_ids',scope.unit_ids)
  from public.profiles p
  join auth.users a on a.id = p.id
  join auth.sessions s on s.id::text = (select auth.jwt()->>'session_id') and s.user_id = p.id
  left join private.cpe_hub_sessions h on h.session_id = s.id
  cross join lateral (
    select h.session_id is null or private.cpe_hub_match_units(p.tenant_id,h.units) as full_access,
      case when p.role='equipe' and a.raw_app_meta_data->>'cpe_hub_account'=h.hub_account::text
           then private.cpe_team_units(p.tenant_id,h.units) end as unit_ids
  ) scope
  where p.id = (select auth.uid()) and p.active and s.created_at >= p.sessions_valid_after
    and (s.not_after is null or s.not_after > now())
    and (
      (h.session_id is null and not public.cpe_hub_only()
        and not coalesce(a.raw_app_meta_data ? 'cpe_hub_account', false))
      or (h.profile_id=p.id and h.tenant_id=p.tenant_id and p.role=h.role
        and (not coalesce(a.raw_app_meta_data ? 'cpe_hub_account', false)
          or a.raw_app_meta_data->>'cpe_hub_account'=h.hub_account::text)
        and h.laboratory_id is not distinct from p.laboratory_id and h.revoked_at is null and h.expires_at > now()
        and (scope.full_access or scope.unit_ids is not null)
        and (p.role <> 'laboratorio' or exists (
          select 1 from public.laboratories l where l.id=p.laboratory_id and l.tenant_id=p.tenant_id and l.active
        )))
    );
$$;

create or replace function private.cpe_unit_allowed(scope jsonb, unit_id uuid)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select coalesce((scope->>'all_units')::boolean or (scope->'unit_ids') ? unit_id::text, false)
$$;
revoke all on function private.cpe_unit_allowed(jsonb,uuid) from public, anon, authenticated, service_role;
grant execute on function private.cpe_unit_allowed(jsonb,uuid) to authenticated;

-- The tenant and lab policies remain in force. A null unit on a historical
-- piece is visible only to a full-clinic session. piece_events_read already
-- requires the corresponding piece to be visible through RLS.
create policy cpe_unit_scope on public.units as restrictive for select to authenticated
  using (private.cpe_unit_allowed((select private.current_scope()),id));
create policy cpe_unit_scope on public.pieces as restrictive for select to authenticated
  using (private.cpe_unit_allowed((select private.current_scope()),unit_id));
create policy cpe_unit_scope on public.material_stock as restrictive for select to authenticated
  using (private.cpe_unit_allowed((select private.current_scope()),unit_id));
create policy cpe_unit_scope on public.material_stock_events as restrictive for select to authenticated
  using (private.cpe_unit_allowed((select private.current_scope()),unit_id));
create policy cpe_unit_scope on public.material_orders as restrictive for select to authenticated
  using (private.cpe_unit_allowed((select private.current_scope()),unit_id));
create policy cpe_unit_scope on public.material_order_items as restrictive for select to authenticated
  using (exists (select 1 from public.material_orders o where o.id=order_id and o.tenant_id=material_order_items.tenant_id));
create policy cpe_unit_scope on public.material_order_events as restrictive for select to authenticated
  using (exists (select 1 from public.material_orders o where o.id=order_id and o.tenant_id=material_order_events.tenant_id));

-- The catalog is shared across branches. A restricted team may consult it,
-- order items and change stock in scope but cannot edit a clinic-wide item.
create or replace function public.cpe_can_manage_catalog() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce((s->>'all_units')::boolean and s->>'role' in ('suporte','gestor','equipe'),false)
  from (select private.current_scope() as s) scope
$$;
revoke all on function public.cpe_can_manage_catalog() from public, anon, authenticated;
grant execute on function public.cpe_can_manage_catalog() to authenticated;

-- SECURITY DEFINER operations bypass table RLS. Apply the same scope before
-- inserts and in the SELECT ... FOR UPDATE that finds an existing row. The
-- existing public invoker wrappers, privileges, audit and transitions remain.
-- The four-argument order operation already calls the five-argument overload.
create or replace function private.register_piece(
  p_patient_name text, p_procedure_type text, p_unit_id uuid, p_laboratory_id uuid,
  p_teeth text[] default '{}', p_arch text default null, p_expected_at date default null,
  p_next_appointment_at timestamptz default null, p_priority boolean default false,
  p_note text default null, p_clinicorp_patient_id text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_scope jsonb; v_tenant uuid; v_role text; v_id uuid := gen_random_uuid();
        v_ref text; v_name text := btrim(p_patient_name);
begin
  v_scope := private.current_scope();
  v_tenant := nullif(v_scope->>'tenant_id','')::uuid;
  v_role := v_scope->>'role';
  if auth.uid() is null or v_tenant is null or v_role not in ('suporte','gestor','equipe') then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if not private.cpe_unit_allowed(v_scope,p_unit_id) then
    raise exception 'Acesso negado à unidade.' using errcode='42501';
  end if;
  if v_name is null or char_length(v_name) not between 2 and 160
     or p_procedure_type not in ('ppf_lente','pt','protocolo','ppr','onlay','psi','contencao')
     or p_unit_id is null or p_laboratory_id is null
     or coalesce(array_length(p_teeth,1),0) > 32
     or char_length(coalesce(p_note,'')) > 1000
     or char_length(coalesce(p_clinicorp_patient_id,'')) > 120 then
    raise exception 'Dados da peça inválidos';
  end if;
  if p_arch is not null and p_arch not in ('superior','inferior','ambas') then
    raise exception 'Arcada inválida';
  end if;
  if not exists(select 1 from public.units where id=p_unit_id and tenant_id=v_tenant) then
    raise exception 'Unidade inválida';
  end if;
  if not exists(select 1 from public.laboratories where id=p_laboratory_id and tenant_id=v_tenant and active) then
    raise exception 'Laboratório inválido';
  end if;
  v_ref := 'CO-' || upper(substr(replace(v_id::text,'-',''),1,12));
  insert into public.pieces(id,tenant_id,unit_id,patient_name,clinicorp_patient_id,
     procedure_type,teeth,arch,laboratory_id,reference,status,expected_at,
     next_appointment_at,priority,notes,created_by,updated_by)
  values(v_id,v_tenant,p_unit_id,v_name,nullif(btrim(p_clinicorp_patient_id),''),
     p_procedure_type,coalesce(p_teeth,'{}'),p_arch,p_laboratory_id,v_ref,'aguardando_envio',
     p_expected_at,p_next_appointment_at,p_priority,nullif(btrim(p_note),''),
     auth.uid(),auth.uid());
  insert into public.piece_events(tenant_id,piece_id,actor_id,actor_role,action,new_status,note)
  values(v_tenant,v_id,auth.uid(),v_role,'criar','aguardando_envio',nullif(btrim(p_note),''));
  return v_id;
end;
$$;

create or replace function private.transition_piece(
  p_piece_id uuid, p_action text, p_note text default null,
  p_location text default null, p_laboratory_reference text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_scope jsonb; v_tenant uuid; v_role text; v_lab uuid;
        v_piece public.pieces%rowtype; v_new text; v_note text:=nullif(btrim(p_note),'');
        v_clinic boolean; v_lab_actor boolean;
begin
  v_scope := private.current_scope();
  v_tenant := nullif(v_scope->>'tenant_id','')::uuid;
  v_role := v_scope->>'role';
  v_lab := nullif(v_scope->>'laboratory_id','')::uuid;
  if auth.uid() is null or v_tenant is null then raise exception 'Acesso negado' using errcode='42501'; end if;
  v_clinic := v_role in ('suporte','gestor','equipe');
  v_lab_actor := v_role = 'laboratorio';
  select * into v_piece from public.pieces where id = p_piece_id and tenant_id = v_tenant
    and private.cpe_unit_allowed(v_scope,unit_id) for update;
  if not found or (v_lab_actor and v_piece.laboratory_id is distinct from v_lab) then
     raise exception 'Peça não encontrada ou sem permissão' using errcode='42501';
  end if;
  if char_length(coalesce(v_note,'')) > 1000 or char_length(coalesce(p_location,'')) > 160
     or char_length(coalesce(p_laboratory_reference,'')) > 100 then
     raise exception 'Texto muito longo';
  end if;
  if p_laboratory_reference is not null and not v_lab_actor then
     raise exception 'Código do laboratório só pode ser preenchido por seu responsável' using errcode='42501';
  end if;
  case p_action
    when 'enviar' then
      if not v_clinic or v_piece.status <> 'aguardando_envio' then raise exception 'Transição não permitida'; end if;
      v_new := 'no_laboratorio';
    when 'reenviar' then
      if not v_clinic or v_piece.status <> 'revisao' then raise exception 'Transição não permitida'; end if;
      v_new := 'no_laboratorio';
    when 'receber_laboratorio' then
      if not v_lab_actor or v_piece.status <> 'no_laboratorio' then raise exception 'Transição não permitida'; end if;
      v_new := 'recebido_laboratorio';
    when 'iniciar_producao' then
      if not v_lab_actor or v_piece.status <> 'recebido_laboratorio' then raise exception 'Transição não permitida'; end if;
      v_new := 'em_producao';
    when 'despachar' then
      if not v_lab_actor or v_piece.status not in ('recebido_laboratorio','em_producao') then raise exception 'Transição não permitida'; end if;
      v_new := 'despachada';
    when 'receber_clinica' then
      if not v_clinic or v_piece.status not in ('no_laboratorio','recebido_laboratorio','em_producao','despachada') then
        raise exception 'Transição não permitida';
      end if;
      if length(btrim(coalesce(p_location,''))) < 2 then raise exception 'Informe onde a peça foi guardada'; end if;
      v_new := 'recebida';
    when 'entregar_paciente' then
      if not v_clinic or v_piece.status <> 'recebida' then raise exception 'Transição não permitida'; end if;
      v_new := 'entregue';
    when 'solicitar_revisao' then
      if not v_clinic or v_piece.status not in ('recebida','entregue') then raise exception 'Transição não permitida'; end if;
      if v_note is null then raise exception 'Descreva o motivo da revisão'; end if;
      v_new := 'revisao';
    when 'estornar_entrega' then
      if not v_clinic or v_piece.status <> 'entregue' then raise exception 'Transição não permitida'; end if;
      if v_note is null then raise exception 'Justifique o estorno'; end if;
      v_new := 'recebida';
    when 'estornar_recebimento' then
      if not v_clinic or v_piece.status <> 'recebida' then raise exception 'Transição não permitida'; end if;
      if v_note is null then raise exception 'Justifique o estorno'; end if;
      select old_status into v_new from public.piece_events
        where piece_id=v_piece.id and action='receber_clinica'
        order by id desc limit 1;
      if v_new not in ('no_laboratorio','recebido_laboratorio','em_producao','despachada') then
        raise exception 'Histórico insuficiente para estornar';
      end if;
    when 'cancelar' then
      if not v_clinic or v_piece.status in ('entregue','cancelada') then raise exception 'Transição não permitida'; end if;
      if v_note is null then raise exception 'Descreva o motivo do cancelamento'; end if;
      v_new := 'cancelada';
    else raise exception 'Ação desconhecida';
  end case;
  update public.pieces set
    status = v_new,
    sent_at = case when p_action in ('enviar','reenviar') then now() else sent_at end,
    lab_received_at = case when p_action='receber_laboratorio' then now() when p_action='reenviar' then null else lab_received_at end,
    lab_dispatched_at = case when p_action='despachar' then now() when p_action='reenviar' then null else lab_dispatched_at end,
    received_at = case when p_action='receber_clinica' then now() when p_action in ('reenviar','estornar_recebimento') then null else received_at end,
    delivered_at = case when p_action='entregar_paciente' then now() when p_action in ('reenviar','estornar_entrega') then null else delivered_at end,
    received_by = case when p_action='receber_clinica' then auth.uid() when p_action in ('reenviar','estornar_recebimento') then null else received_by end,
    delivered_by = case when p_action='entregar_paciente' then auth.uid() when p_action in ('reenviar','estornar_entrega') then null else delivered_by end,
    location = case when p_action='receber_clinica' then btrim(p_location) when p_action in ('reenviar','estornar_recebimento') then null else location end,
    laboratory_reference = case when p_laboratory_reference is not null then nullif(btrim(p_laboratory_reference),'') else laboratory_reference end,
    updated_by=auth.uid(), updated_at=now()
  where id = v_piece.id;
  insert into public.piece_events(tenant_id,piece_id,actor_id,actor_role,action,old_status,new_status,note)
  values(v_tenant,v_piece.id,auth.uid(),v_role,p_action,v_piece.status,v_new,v_note);
end;
$$;

create or replace function private.set_piece_priority(
  p_piece_id uuid, p_priority boolean, p_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_scope jsonb; v_tenant uuid; v_role text; v_current boolean;
begin
  v_scope := private.current_scope();
  v_tenant := nullif(v_scope->>'tenant_id','')::uuid;
  v_role := v_scope->>'role';
  if auth.uid() is null or v_tenant is null or v_role not in ('suporte','gestor','equipe') then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  if char_length(coalesce(p_reason,'')) > 500 then raise exception 'Motivo muito longo'; end if;
  select priority into v_current from public.pieces where id=p_piece_id and tenant_id=v_tenant
    and private.cpe_unit_allowed(v_scope,unit_id) for update;
  if not found then raise exception 'Peça não encontrada ou sem permissão' using errcode='42501'; end if;
  update public.pieces set priority=p_priority,
    priority_reason=case when p_priority then nullif(btrim(p_reason),'') else null end,
    updated_by=auth.uid(),updated_at=now() where id=p_piece_id;
  insert into public.piece_events(tenant_id,piece_id,actor_id,actor_role,action,old_status,new_status,note)
  select v_tenant,p_piece_id,auth.uid(),v_role,
    case when p_priority then 'marcar_prioridade' else 'retirar_prioridade' end,
    status,status,nullif(btrim(p_reason),'')
  from public.pieces where id=p_piece_id;
end;
$$;

create or replace function private.save_material(
  p_id uuid, p_category uuid, p_name text, p_variant text, p_measure text, p_clear_review boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := private.material_operator();
  material public.materials;
  measure text := nullif(btrim(p_measure), '');
begin
  if not public.cpe_can_manage_catalog() then
    raise exception 'O catálogo é compartilhado por todas as unidades da clínica.' using errcode='42501';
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

create or replace function private.move_material_stock(
  p_unit uuid, p_material uuid, p_operation uuid, p_kind text, p_quantity numeric, p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := private.material_operator();
  measure text;
begin
  if not private.cpe_unit_allowed(private.current_scope(),p_unit) then
    raise exception 'Acesso negado à unidade.' using errcode='42501';
  end if;
  if p_operation is null or p_kind is null or p_kind not in ('inicial','entrada','baixa') then
    raise exception 'Movimentação inválida.';
  end if;
  if not exists (select 1 from public.units where id = p_unit and tenant_id = actor.tenant_id) then
    raise exception 'Unidade da clínica inválida.';
  end if;
  select purchase_unit into measure from public.materials
    where id = p_material and tenant_id = actor.tenant_id and active for share;
  if not found then raise exception 'Material não encontrado.'; end if;
  if measure is null then raise exception 'Cadastre a unidade de medida antes de movimentar o estoque.'; end if;
  perform private.post_material_stock(actor.tenant_id,p_unit,p_material,p_operation,null,p_kind,p_quantity,p_reason,actor.id,actor.full_name);
end;
$$;

create or replace function private.request_material_order(p_id uuid, p_unit uuid, p_note text, p_items jsonb, p_priority smallint)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := private.material_operator();
  material public.materials;
  item record;
  inserted uuid;
begin
  if not private.cpe_unit_allowed(private.current_scope(),p_unit) then
    raise exception 'Acesso negado à unidade.' using errcode='42501';
  end if;
  if p_priority is null or p_priority not between 1 and 3 then
    raise exception 'Selecione uma prioridade válida.';
  end if;
  if p_id is null or length(coalesce(p_note,'')) > 1000
    or not exists (select 1 from public.units where id = p_unit and tenant_id = actor.tenant_id) then
    raise exception 'Confira a unidade e a observação do pedido.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Selecione os materiais do pedido.'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Inclua de 1 a 50 itens no pedido.'; end if;
  insert into public.material_orders(id,tenant_id,unit_id,note,requested_by,requested_by_name,priority)
    values(p_id,actor.tenant_id,p_unit,nullif(btrim(p_note),''),actor.id,actor.full_name,p_priority)
    on conflict (id) do nothing returning id into inserted;
  if inserted is null then
    if exists (select 1 from public.material_orders where id = p_id and tenant_id = actor.tenant_id and requested_by = actor.id and unit_id = p_unit)
      then return p_id; end if;
    raise exception 'Identificador de pedido inválido.';
  end if;
  for item in select * from jsonb_to_recordset(p_items) as i(material_id uuid, quantity numeric) order by material_id loop
    if item.quantity is null or item.quantity = 'NaN'::numeric or item.quantity <= 0
      or item.quantity > 99999999 or item.quantity <> round(item.quantity,3) then
      raise exception 'Informe uma quantidade válida para cada material.';
    end if;
    select * into material from public.materials
      where id = item.material_id and tenant_id = actor.tenant_id and active for share;
    if not found or material.purchase_unit is null then
      raise exception 'Escolha materiais cadastrados com unidade de medida.';
    end if;
    insert into public.material_order_items(tenant_id,order_id,material_id,material_name,material_variant,measure,quantity)
      values(actor.tenant_id,p_id,material.id,material.name,material.variant,material.purchase_unit,item.quantity);
  end loop;
  insert into public.material_order_events(id,tenant_id,order_id,action,note,actor_id,actor_name)
    values(gen_random_uuid(),actor.tenant_id,p_id,'solicitar',nullif(btrim(p_note),''),actor.id,actor.full_name);
  return p_id;
end;
$$;

create or replace function private.advance_material_order(
  p_id uuid, p_operation uuid, p_action text, p_note text, p_purchase_code text, p_items jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles := private.material_operator();
  request public.material_orders;
  item record;
  next_state text;
  note text := nullif(btrim(p_note),'');
  protocol text := nullif(btrim(p_purchase_code),'');
begin
  if p_operation is null or length(coalesce(note,'')) > 1000 or length(coalesce(protocol,'')) > 100 then
    raise exception 'Confira os dados da movimentação.';
  end if;
  select * into request from public.material_orders where id = p_id and tenant_id = actor.tenant_id
    and private.cpe_unit_allowed(private.current_scope(),unit_id) for update;
  if not found then raise exception 'Pedido não encontrado ou sem permissão.' using errcode='42501'; end if;
  if exists (select 1 from public.material_order_events where id = p_operation and tenant_id = actor.tenant_id
    and order_id = p_id and actor_id = actor.id and action = p_action) then return; end if;
  if p_action in ('aprovar','recusar') and actor.role <> 'gestor' then
    raise exception 'A aprovação de pedidos é exclusiva da gestão.' using errcode = '42501';
  end if;
  next_state := case
    when request.state = 'solicitado' and p_action = 'aprovar' then 'aprovado'
    when request.state = 'solicitado' and p_action = 'recusar' and length(note) >= 2 then 'recusado'
    when request.state = 'aprovado' and p_action = 'comprar' and protocol is not null then 'comprado'
    when request.state = 'comprado' and p_action = 'receber' then 'comprado'
    when p_action = 'cancelar' and length(note) >= 2 and (
      (request.state = 'solicitado' and request.requested_by = actor.id)
      or (request.state in ('solicitado','aprovado') and actor.role = 'gestor')
    ) then 'cancelado'
  end;
  if next_state is null then raise exception 'Ação indisponível nesta etapa. Confira o status e os campos obrigatórios.'; end if;
  insert into public.material_order_events(id,tenant_id,order_id,action,note,actor_id,actor_name)
    values(p_operation,actor.tenant_id,p_id,p_action,case when p_action = 'comprar' then concat_ws(' · ',protocol,note) else note end,actor.id,actor.full_name);
  if p_action = 'receber' then
    if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Informe os itens recebidos.'; end if;
    if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Informe os itens recebidos.'; end if;
    for item in select * from jsonb_to_recordset(p_items) as i(material_id uuid, quantity numeric) order by material_id loop
      if item.quantity is null or item.quantity = 'NaN'::numeric or item.quantity <= 0
        or item.quantity > 99999999 or item.quantity <> round(item.quantity,3) then
        raise exception 'Informe uma quantidade válida para o recebimento.';
      end if;
      update public.material_order_items set received = received + item.quantity
        where tenant_id = actor.tenant_id and order_id = p_id and material_id = item.material_id
          and received + item.quantity <= quantity;
      if not found then raise exception 'O recebimento ultrapassa a quantidade pendente do item.'; end if;
      perform private.post_material_stock(actor.tenant_id,request.unit_id,item.material_id,null,p_operation,'recebimento',
        item.quantity,'Recebimento do pedido ' || request.code,actor.id,actor.full_name);
    end loop;
    if not exists (select 1 from public.material_order_items where order_id = p_id and received < quantity) then
      next_state := 'recebido';
    end if;
  end if;
  update public.material_orders set state = next_state, updated_at = now(),
    purchase_code = case when p_action = 'comprar' then protocol else purchase_code end where id = p_id;
end;
$$;

-- Older installations may have the optional, separately deployed Hub directory.
-- A managed identity cannot be offered for relinking with the tenant's full scope.
do $directory$
declare
  routine regprocedure := to_regprocedure('public.hub_search_legacy_profiles(text,text,text,text)');
  definition text;
  old_clause text := $old$where p.active and scope.matches and (p.role<>'laboratorio' or exists ($old$;
  new_clause text := $new$where p.active and not exists (select 1 from auth.users managed where managed.id=p.id and managed.raw_app_meta_data ? 'cpe_hub_account') and scope.matches and (p.role<>'laboratorio' or exists ($new$;
begin
  if routine is not null then
    definition := pg_get_functiondef(routine);
    if position(old_clause in definition)>0 then
      execute replace(definition, old_clause, new_clause);
    elsif position('cpe_hub_account' in definition) = 0 then
      raise exception 'O diretório legado do STERYA precisa do filtro de contas gerenciadas pelo Hub.';
    end if;
  end if;
end;
$directory$;
notify pgrst, 'reload schema';
