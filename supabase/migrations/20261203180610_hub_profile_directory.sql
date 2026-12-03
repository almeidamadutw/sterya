-- The Hub support server searches existing operating identities. Never expose this RPC to end users.
create or replace function public.hub_find_profiles(p_search text,p_unit text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with normal as (
    select lower(trim(p_search)) as term, case regexp_replace(lower(trim(p_unit)), '[ -]+','_','g')
      when 'salto_de_pirapora' then 'salto' else regexp_replace(lower(trim(p_unit)), '[ -]+','_','g') end as unit
  ), matches as (
    select candidate.* from normal cross join lateral (
    select p.id as subject, p.full_name as name, p.role, scope.units,
      p.tenant_id as "tenantId", p.laboratory_id as "laboratoryId"
    from public.profiles p
    cross join lateral (
      select array_agg(u.id::text order by u.name,u.id) as units,
        bool_or(normal.unit in (u.id::text, regexp_replace(lower(trim(u.name)), '[ -]+','_','g'),
          case when lower(trim(u.name)) in ('salto','salto de pirapora') then 'salto' else null end)) as matches
      from public.units u where u.tenant_id=p.tenant_id
    ) scope
    where p.active and scope.matches and (p.role<>'laboratorio' or exists (
      select 1 from public.laboratories l where l.id=p.laboratory_id and l.tenant_id=p.tenant_id and l.active
    ))
      and length(normal.term) between 2 and 80 and length(normal.unit) between 1 and 100
      and (strpos(lower(p.full_name),normal.term)>0 or strpos(lower(coalesce(p.username,'')),normal.term)>0)
      order by lower(p.full_name),subject limit 35
    ) candidate
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(matches)) order by lower(name),subject),'[]'::jsonb) from matches;
$$;
revoke all on function public.hub_find_profiles(text,text) from public,anon,authenticated;
grant execute on function public.hub_find_profiles(text,text) to service_role;
