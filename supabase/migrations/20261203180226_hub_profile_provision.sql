-- Only trusted GoTrue admin metadata marks a Hub signup. Profile creation is atomic with auth.users.
create or replace function private.create_hub_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  props jsonb := new.raw_app_meta_data->'hub_profile';
  tenant uuid := (props->>'tenant')::uuid;
  lab uuid := (props->>'laboratory')::uuid;
  member_role text := props->>'role';
  scope uuid[];
  actual uuid[];
begin
  if new.raw_app_meta_data->>'hub_subject' is distinct from new.id::text
     or (new.raw_app_meta_data->>'hub_account_id')::uuid is null
     or new.email is distinct from (new.id::text || '@profiles.ceoclubhub.invalid')
     or tenant is null or member_role is null or member_role not in ('suporte','gestor','equipe','laboratorio')
     or (member_role='laboratorio') <> (lab is not null)
     or jsonb_typeof(props->'units') is distinct from 'array'
  then raise exception 'Perfil do Hub inválido'; end if;

  perform 1 from public.tenants where id=tenant for share;
  if not found then raise exception 'Clínica indisponível'; end if;
  if lab is not null then
    perform 1 from public.laboratories where id=lab and tenant_id=tenant and active for share;
    if not found then raise exception 'Laboratório indisponível nesta clínica'; end if;
  end if;
  select array_agg(distinct value::uuid order by value::uuid) into scope from jsonb_array_elements_text(props->'units');
  select array_agg(id order by id) into actual from public.units where tenant_id=tenant;
  if actual is null or actual is distinct from scope then raise exception 'Confira todas as unidades desta clínica'; end if;
  insert into public.profiles(id,tenant_id,username,full_name,role,laboratory_id)
    values (new.id,tenant,props->>'username',props->>'name',member_role,lab);
  return new;
end;
$$;
revoke all on function private.create_hub_profile() from public,anon,authenticated;
drop trigger if exists on_hub_user_created on auth.users;
create trigger on_hub_user_created after insert on auth.users for each row
  when ((new.raw_app_meta_data->>'hub_app') = 'sterya') execute function private.create_hub_profile();
-- GoTrue may attach admin-supplied app metadata *after* its initial auth.users
-- insert. Both statements belong to the same admin-create transaction.
drop trigger if exists on_hub_metadata_attached on auth.users;
create trigger on_hub_metadata_attached after update of raw_app_meta_data on auth.users for each row
  when (new.raw_app_meta_data->>'hub_app' = 'sterya' and (old.raw_app_meta_data->>'hub_app') is distinct from 'sterya')
  execute function private.create_hub_profile();
