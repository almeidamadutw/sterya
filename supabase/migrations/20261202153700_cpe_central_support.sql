create table private.central_support_operations (
  operation_id uuid primary key,
  tenant_id uuid not null references public.tenants(id),
  unit_id uuid not null references public.units(id),
  actor_id uuid not null,
  ticket_id uuid not null,
  request_hash text not null check (length(request_hash) = 64),
  action text not null,
  target_id uuid,
  created_at timestamptz not null default now()
);

alter table private.central_support_operations enable row level security;
revoke all on private.central_support_operations from public, anon, authenticated;

create or replace function public.cpe_central_account_action(
  p_clinic_unit uuid, p_actor uuid, p_ticket uuid, p_operation uuid, p_request_hash text, p_action text,
  p_target uuid, p_username text, p_name text, p_role text, p_active boolean, p_laboratory uuid, p_code_hash text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  tenant uuid;
  target public.profiles%rowtype;
  v_username text := p_username;
  v_kind text;
  previous private.central_support_operations%rowtype;
begin
  select u.tenant_id into tenant from public.units u join public.tenants t on t.id = u.tenant_id
  where u.id = p_clinic_unit and t.slug = 'casal-odonto' and u.name in ('Salto', 'Sorocaba');
  if tenant is null then raise exception using errcode = '42501'; end if;
  if p_action not in ('account.create', 'account.update', 'account.code') or p_actor is null or p_ticket is null
    or p_operation is null or coalesce(length(p_request_hash), 0) <> 64 then raise exception using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('cpe.central.operation.' || p_operation::text, 0));
  select * into previous from private.central_support_operations where operation_id = p_operation;
  if found then
    if previous.request_hash <> p_request_hash then raise exception using errcode = '23505'; end if;
    return;
  end if;

  if p_action = 'account.create' then
    if coalesce(p_username, '') !~ '^[a-z0-9][a-z0-9._-]{2,39}$' then raise exception using errcode = '22023'; end if;
  else
    select * into target from public.profiles where id = p_target and tenant_id = tenant;
    if not found then raise exception using errcode = '42501'; end if;
    v_username := target.username;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_username, 0));
  if p_action <> 'account.create' then
    select * into target from public.profiles where id = p_target and tenant_id = tenant for update;
    if not found then raise exception using errcode = '42501'; end if;
  end if;

  if p_action in ('account.create', 'account.update') then
    if coalesce(p_role, '') not in ('suporte', 'gestor', 'equipe', 'laboratorio')
      or coalesce(char_length(btrim(p_name)), 0) not between 2 and 100
      or (p_role = 'laboratorio' and not exists (
        select 1 from public.laboratories where id = p_laboratory and tenant_id = tenant and active
      )) then raise exception using errcode = '22023'; end if;
  end if;

  if p_action = 'account.update' then
    if p_active is null then raise exception using errcode = '22023'; end if;
    update public.profiles set full_name = btrim(p_name), role = p_role, active = p_active,
      laboratory_id = case when p_role = 'laboratorio' then p_laboratory end,
      sessions_valid_after = case when target.active is distinct from p_active or target.role is distinct from p_role
        or target.laboratory_id is distinct from case when p_role = 'laboratorio' then p_laboratory end
        then clock_timestamp() else target.sessions_valid_after end
    where id = target.id;
    if not p_active then
      update private.access_codes set status = 'revoked'
      where target_user_id = target.id and kind = 'reset' and status in ('available', 'processing');
    end if;
  else
    if coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$' then raise exception using errcode = '22023'; end if;
    if p_action = 'account.create' then
      if exists (select 1 from public.profiles where profiles.username = p_username) then
        raise exception using errcode = '23505';
      end if;
      v_kind := 'activate';
    else
      if not target.active then raise exception using errcode = '42501'; end if;
      v_kind := 'reset';
    end if;
    update private.access_codes c set status = 'revoked'
    where c.username = v_username and c.kind = v_kind and c.tenant_id = tenant and c.status in ('available', 'processing');
    insert into private.access_codes (code_hash, kind, tenant_id, username, full_name, role, laboratory_id, target_user_id, expires_at)
    values (p_code_hash, v_kind, tenant, v_username, coalesce(target.full_name, btrim(p_name)), coalesce(target.role, p_role),
      case when v_kind = 'reset' then target.laboratory_id when p_role = 'laboratorio' then p_laboratory end,
      target.id, now() + case when v_kind = 'activate' then interval '24 hours' else interval '15 minutes' end);
  end if;

  insert into private.central_support_operations (operation_id, tenant_id, unit_id, actor_id, ticket_id, request_hash, action, target_id)
  values (p_operation, tenant, p_clinic_unit, p_actor, p_ticket, p_request_hash, p_action, target.id);
  insert into private.audit_events (tenant_id, actor_id, action, subject_id)
  values (tenant, p_actor, 'central_' || p_action, target.id);
end;
$$;

revoke all on function public.cpe_central_account_action(uuid, uuid, uuid, uuid, text, text, uuid, text, text, text, boolean, uuid, text)
  from public, anon, authenticated;
grant execute on function public.cpe_central_account_action(uuid, uuid, uuid, uuid, text, text, uuid, text, text, text, boolean, uuid, text)
  to service_role;
