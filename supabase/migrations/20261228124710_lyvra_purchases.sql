-- Only the LYVRA worker knows the dedicated 64-hex token. Provision its
-- SHA-256 digest out of band, once per approved unit and Clinicorp business.
set local lock_timeout = '3s';
create table if not exists private.lyvra_purchases_auth (
  tenant_id uuid not null,
  unit_id uuid not null,
  business text not null unique check (business ~ '^[1-9][0-9]{0,31}$'),
  token_sha256 bytea not null check (octet_length(token_sha256) = 32),
  primary key (tenant_id, unit_id),
  foreign key (unit_id, tenant_id) references public.units(id, tenant_id)
);
alter table private.lyvra_purchases_auth enable row level security;
revoke all on private.lyvra_purchases_auth from public, anon, authenticated, service_role;

create or replace function public.lyvra_purchases(p_business text, p_after uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  authorization_key text;
  clinic uuid;
  site uuid;
  result jsonb;
begin
  begin
    authorization_key := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-lyvra-purchases-key';
  exception when invalid_text_representation then
    raise exception using errcode='PT403', message='Consulta não autorizada.';
  end;
  if authorization_key is null or octet_length(authorization_key) <> 64
    or authorization_key !~ '^[a-fA-F0-9]{64}$' or p_business is null
    or p_business !~ '^[1-9][0-9]{0,31}$' then
    raise exception using errcode='PT403', message='Consulta não autorizada.';
  end if;

  -- Fail closed on a changed enterprise mapping or an unprovisioned unit.
  select a.tenant_id, a.unit_id into clinic, site
  from private.lyvra_purchases_auth a
  join public.tenants t on t.id = a.tenant_id and t.slug = 'casal-odonto'
  join public.units u on u.id = a.unit_id and u.tenant_id = a.tenant_id
    and u.clinicorp_business_id = a.business
  where a.business = p_business
    and a.token_sha256 = sha256(convert_to(authorization_key, 'UTF8'));
  if not found then
    raise exception using errcode='PT403', message='Consulta não autorizada.';
  end if;

  -- A purchase is the approved order's comprar event. Receiving goods
  -- cannot create a second purchase, move its date or imply any payment.
  with candidates as materialized (
    select o.id, o.code, o.state, bought.stamp,
      case when btrim(o.purchase_code) ~ '^[a-zA-Z0-9._/-]{1,100}$'
        then btrim(o.purchase_code) end as reference
    from public.material_orders o
    join lateral (
      select e.created_at as stamp from public.material_order_events e
      where e.tenant_id = o.tenant_id and e.order_id = o.id and e.action = 'comprar'
      order by e.created_at limit 1
    ) bought on true
    where o.tenant_id = clinic and o.unit_id = site and o.state in ('comprado', 'recebido')
      and (p_after is null or o.id > p_after)
    order by o.id limit 201
  ), page as (
    select * from candidates order by id limit 200
  )
  select jsonb_build_object(
    'business',p_business,
    'items',coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'code', code, 'reference', reference,
      'date', (stamp at time zone 'America/Sao_Paulo')::date, 'status', state
    ) order by id), '[]'::jsonb),
    'more',(select count(*) > 200 from candidates)
  ) into result from page;
  return result;
end;
$$;
revoke all on function public.lyvra_purchases(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.lyvra_purchases(text,uuid) to anon;
notify pgrst, 'reload schema';
