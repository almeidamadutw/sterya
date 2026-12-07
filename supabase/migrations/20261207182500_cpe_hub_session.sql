set local lock_timeout = '4s';

create table if not exists private.cpe_hub_cutover (
  singleton boolean primary key default true check (singleton),
  required boolean not null default false
);
insert into private.cpe_hub_cutover default values on conflict do nothing;
alter table private.cpe_hub_cutover enable row level security;
revoke all on private.cpe_hub_cutover from public, anon, authenticated, service_role;

create table if not exists private.cpe_hub_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  credential text not null check (length(credential) between 40 and 3800),
  hub_account uuid not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id),
  role text not null,
  laboratory_id uuid,
  units text[] not null,
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index if not exists cpe_hub_sessions_exp_idx on private.cpe_hub_sessions(expires_at);
alter table private.cpe_hub_sessions enable row level security;
revoke all on private.cpe_hub_sessions from public, anon, authenticated, service_role;

create or replace function public.cpe_hub_only() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select required from private.cpe_hub_cutover where singleton), true);
$$;
revoke all on function public.cpe_hub_only() from public;
grant execute on function public.cpe_hub_only() to anon, authenticated, service_role;

create or replace function private.cpe_hub_match_units(p_tenant uuid, p_units text[])
returns boolean language sql stable security definer set search_path = '' as $$
  with native as (
    select u.id::text as id,
      case when t.slug = 'casal-odonto' then case
        when lower(trim(u.name)) in ('salto', 'salto de pirapora') then 'salto'
        when lower(trim(u.name)) = 'sorocaba' then 'sorocaba' end end as alias
    from public.units u join public.tenants t on t.id = u.tenant_id
    where u.tenant_id = p_tenant
  ),
  granted as (
    select lower(trim(u)) as id,
      case when lower(trim(u)) in ('salto de pirapora','salto_de_pirapora','salto-de-pirapora')
        then 'salto' else lower(trim(u)) end as alias
    from unnest(p_units) as u
  )
  select exists (select 1 from native) and exists (select 1 from granted)
    and not exists (select 1 from native n where not exists (
      select 1 from granted g where n.id = g.id or n.alias = g.alias))
    and not exists (select 1 from granted g where not exists (
      select 1 from native n where n.id = g.id or n.alias = g.alias));
$$;
revoke all on function private.cpe_hub_match_units(uuid, text[]) from public, anon, authenticated, service_role;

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
  return private.cpe_hub_match_units(v_tenant, p_units);
end;
$$;

create or replace function public.cpe_hub_provision_identity(
  p_account uuid, p_subject uuid, p_role text, p_units text[], p_tenant uuid, p_laboratory uuid, p_name text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant is null or p_name is null or length(trim(p_name)) not between 2 and 120 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('cpe.hub.profile.' || p_subject::text, 0));
  if not public.cpe_hub_validate_identity(p_account,p_subject,p_role,p_units,p_tenant,p_laboratory)
    or not exists (select 1 from auth.users u where u.id = p_subject
      and u.email = 'hub-' || p_subject::text || '@acesso.sterya.app'
      and u.raw_app_meta_data->>'cpe_hub_account' = p_account::text) then return false; end if;
  insert into public.profiles (id,tenant_id,username,full_name,role,laboratory_id)
  values (p_subject,p_tenant,'hub-' || p_subject::text,left(trim(p_name),100),p_role,p_laboratory)
  on conflict (id) do nothing;
  return true;
end;
$$;

create or replace function public.cpe_hub_register_session(
  p_account uuid, p_subject uuid, p_role text, p_units text[], p_tenant uuid, p_laboratory uuid,
  p_session uuid, p_expires timestamptz, p_token text, p_credential text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare profile public.profiles%rowtype;
begin
  if p_expires is null or p_expires <= now() or p_expires > now() + interval '8 hours' or
    not public.cpe_hub_validate_identity(p_account,p_subject,p_role,p_units,p_tenant,p_laboratory) then return false; end if;
  select * into profile from public.profiles where id = p_subject;
  if not found or not exists (
    select 1 from auth.sessions s where s.id = p_session and s.user_id = p_subject
      and s.created_at >= profile.sessions_valid_after and (s.not_after is null or s.not_after > now())
  ) then return false; end if;
  delete from private.cpe_hub_sessions where expires_at <= now();
  insert into private.cpe_hub_sessions (session_id,token_hash,credential,hub_account,profile_id,tenant_id,role,laboratory_id,units,expires_at)
  values (p_session,p_token,p_credential,p_account,p_subject,profile.tenant_id,p_role,profile.laboratory_id,p_units,p_expires);
  return true;
end;
$$;

create or replace function public.cpe_hub_read_session(
  p_account uuid, p_subject uuid, p_role text, p_units text[], p_tenant uuid, p_laboratory uuid, p_token text
) returns text language sql stable security definer set search_path = '' as $$
  select h.credential from private.cpe_hub_sessions h
  join public.profiles p on p.id = h.profile_id
  join auth.sessions s on s.id = h.session_id and s.user_id = p.id
  where h.token_hash = p_token and h.hub_account = p_account and h.profile_id = p_subject and h.role = p_role
    and h.tenant_id = p.tenant_id and h.laboratory_id is not distinct from p.laboratory_id
    and h.units @> p_units and p_units @> h.units and h.revoked_at is null and h.expires_at > now()
    and s.created_at >= p.sessions_valid_after and (s.not_after is null or s.not_after > now())
    and public.cpe_hub_validate_identity(p_account,p_subject,p_role,p_units,p_tenant,p_laboratory);
$$;

create or replace function public.cpe_hub_close_session(p_token text) returns void
language sql security definer set search_path = '' as $$
  update private.cpe_hub_sessions set revoked_at = now() where token_hash = p_token and revoked_at is null;
$$;

revoke all on function public.cpe_hub_validate_identity(uuid,uuid,text,text[],uuid,uuid),
  public.cpe_hub_provision_identity(uuid,uuid,text,text[],uuid,uuid,text),
  public.cpe_hub_register_session(uuid,uuid,text,text[],uuid,uuid,uuid,timestamptz,text,text),
  public.cpe_hub_read_session(uuid,uuid,text,text[],uuid,uuid,text),
  public.cpe_hub_close_session(text) from public, anon, authenticated;
grant execute on function public.cpe_hub_validate_identity(uuid,uuid,text,text[],uuid,uuid),
  public.cpe_hub_provision_identity(uuid,uuid,text,text[],uuid,uuid,text),
  public.cpe_hub_register_session(uuid,uuid,text,text[],uuid,uuid,uuid,timestamptz,text,text),
  public.cpe_hub_read_session(uuid,uuid,text,text[],uuid,uuid,text),
  public.cpe_hub_close_session(text) to service_role;

-- CPE continues to use the original users, RLS and audit IDs. After the cutover,
-- a valid GoTrue session must also have been opened through a verified Hub grant.
create or replace function private.current_scope() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('tenant_id', p.tenant_id, 'role', p.role, 'laboratory_id', p.laboratory_id)
  from public.profiles p
  join auth.sessions s on s.id::text = (select auth.jwt()->>'session_id') and s.user_id = p.id
  left join private.cpe_hub_sessions h on h.session_id = s.id
  where p.id = (select auth.uid()) and p.active and s.created_at >= p.sessions_valid_after
    and (s.not_after is null or s.not_after > now())
    and (
      (h.session_id is null and not public.cpe_hub_only())
      or (h.profile_id = p.id and h.tenant_id = p.tenant_id and p.role = h.role
        and h.laboratory_id is not distinct from p.laboratory_id and h.revoked_at is null and h.expires_at > now()
        and private.cpe_hub_match_units(p.tenant_id, h.units)
        and (p.role <> 'laboratorio' or exists (
          select 1 from public.laboratories l where l.id = p.laboratory_id and l.tenant_id = p.tenant_id and l.active
        )))
    );
$$;

notify pgrst, 'reload schema';
