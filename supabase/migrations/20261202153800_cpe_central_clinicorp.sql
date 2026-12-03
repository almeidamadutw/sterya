create extension if not exists supabase_vault schema vault;

create table private.central_clinicorp_units (
  unit_id uuid primary key references public.units(id),
  secret_id uuid not null unique,
  revision uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now()
);
alter table private.central_clinicorp_units enable row level security;
revoke all on private.central_clinicorp_units from public, anon, authenticated;

create or replace function public.cpe_central_clinicorp_read(p_clinic_unit uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select (s.decrypted_secret::jsonb || jsonb_build_object('revision', c.revision))
  from private.central_clinicorp_units c join vault.decrypted_secrets s on s.id = c.secret_id
  join public.units u on u.id = c.unit_id join public.tenants t on t.id = u.tenant_id
  where u.id = p_clinic_unit and t.slug = 'casal-odonto' and u.name in ('Salto', 'Sorocaba');
$$;

create or replace function public.cpe_central_clinicorp_update(
  p_clinic_unit uuid, p_actor uuid, p_ticket uuid, p_operation uuid, p_request_hash text,
  p_revision uuid, p_business text, p_credentials jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  tenant uuid;
  settings private.central_clinicorp_units%rowtype;
  previous private.central_support_operations%rowtype;
  new_secret uuid;
begin
  if p_actor is null or p_ticket is null or p_operation is null or coalesce(length(p_request_hash), 0) <> 64
    or coalesce(p_business, '') !~ '^[1-9][0-9]{0,31}$'
    or coalesce(char_length(p_credentials ->> 'username'), 0) not between 1 and 250
    or coalesce(char_length(p_credentials ->> 'token'), 0) not between 1 and 3000
    or coalesce(char_length(p_credentials ->> 'subscriberId'), 0) not between 1 and 250
  then raise exception using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('cpe.central.operation.' || p_operation::text, 0));
  select * into previous from private.central_support_operations where operation_id = p_operation;
  if found then
    if previous.request_hash <> p_request_hash then raise exception using errcode = '23505'; end if;
    return;
  end if;
  select u.tenant_id into tenant from public.units u join public.tenants t on t.id = u.tenant_id
  where u.id = p_clinic_unit and t.slug = 'casal-odonto' and u.name in ('Salto', 'Sorocaba') for update of u;
  if tenant is null then raise exception using errcode = '42501'; end if;
  select * into settings from private.central_clinicorp_units where unit_id = p_clinic_unit;
  if settings.revision is distinct from p_revision then raise exception using errcode = '40001'; end if;
  if settings.secret_id is null then
    new_secret := vault.create_secret(p_credentials::text, 'cpe-central-clinicorp-' || p_clinic_unit::text);
    insert into private.central_clinicorp_units (unit_id, secret_id) values (p_clinic_unit, new_secret);
  else
    perform vault.update_secret(settings.secret_id, p_credentials::text);
    update private.central_clinicorp_units set revision = gen_random_uuid(), updated_at = now() where unit_id = p_clinic_unit;
  end if;
  update public.units set clinicorp_business_id = p_business where id = p_clinic_unit;
  insert into private.central_support_operations (operation_id, tenant_id, unit_id, actor_id, ticket_id, request_hash, action)
  values (p_operation, tenant, p_clinic_unit, p_actor, p_ticket, p_request_hash, 'integration.update');
  insert into private.audit_events (tenant_id, actor_id, action, subject_id)
  values (tenant, p_actor, 'central_integration.update', p_clinic_unit);
end;
$$;

revoke all on function public.cpe_central_clinicorp_read(uuid),
  public.cpe_central_clinicorp_update(uuid, uuid, uuid, uuid, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.cpe_central_clinicorp_read(uuid),
  public.cpe_central_clinicorp_update(uuid, uuid, uuid, uuid, text, uuid, text, jsonb) to service_role;
