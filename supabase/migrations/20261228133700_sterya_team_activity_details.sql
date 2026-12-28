-- The shared catalogue did not retain a reliable editor or branch. Do not
-- attribute its initial import to staff. Record only new, authenticated edits.
set local lock_timeout = '3s';

create table if not exists private.cpe_catalog_activity (
  tenant_id uuid not null,
  unit_id uuid,
  actor_id uuid not null,
  occurred_at timestamptz not null default clock_timestamp(),
  kind text not null check (kind in ('create','measure','edit','review'))
);
alter table private.cpe_catalog_activity enable row level security;
revoke all on private.cpe_catalog_activity from public, anon, authenticated, service_role;
create index if not exists cpe_catalog_activity_actor
  on private.cpe_catalog_activity (actor_id, occurred_at, unit_id);

create or replace function private.cpe_capture_catalog_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  scope jsonb;
  branch uuid;
  event_kind text;
begin
  if actor is null then return new; end if;
  if tg_op='INSERT' then
    if new.source_import_id is not null then return new; end if;
    event_kind := 'create';
  else
    if old.tenant_id is distinct from new.tenant_id
      or old.source_import_id is distinct from new.source_import_id then return new; end if;
    if (new.name,new.variant,new.category_id) is distinct from (old.name,old.variant,old.category_id) then
      event_kind := 'edit';
    elsif old.purchase_unit is null and new.purchase_unit is not null then
      event_kind := 'measure';
    elsif new.purchase_unit is distinct from old.purchase_unit then
      event_kind := 'edit';
    elsif old.review_note is not null and new.review_note is null then
      event_kind := 'review';
    else
      return new;
    end if;
  end if;

  scope := private.current_scope();
  if scope->>'tenant_id' is distinct from new.tenant_id::text
    or coalesce(scope->>'role','') not in ('gestor','equipe') then return new; end if;

  -- The catalogue is shared. A multi-branch session is not evidence of which
  -- branch owns the action. Keep such entries private and out of branch totals.
  select case when count(*)=1 then min(u.id::text)::uuid end into branch
    from public.units u where u.tenant_id=new.tenant_id and private.cpe_unit_allowed(scope,u.id);
  insert into private.cpe_catalog_activity(tenant_id,unit_id,actor_id,kind)
    values(new.tenant_id,branch,actor,event_kind);
  return new;
end;
$$;
revoke all on function private.cpe_capture_catalog_activity() from public, anon, authenticated, service_role;
create or replace trigger cpe_capture_catalog_activity
  after insert or update of name, variant, category_id, purchase_unit, review_note on public.materials
  for each row execute function private.cpe_capture_catalog_activity();

-- Only the Hub backend holds the directory credential. No account details,
-- business keys, free text or raw audit rows are exposed through this RPC.
create or replace function public.hub_team_metrics(
  p_app text, p_token text, p_units text[], p_subjects uuid[], p_from date, p_until date
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  starts timestamptz;
  ends timestamptz;
  report jsonb;
begin
  if p_app is distinct from 'sterya' or p_token is null or octet_length(p_token)<>43
    or p_token !~ '^[A-Za-z0-9_-]{43}$' or not exists (
      select 1 from hub_legacy_directory.credentials c
      where c.app=p_app and c.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
    ) then raise exception using errcode='PT403', message='Consulta não autorizada.'; end if;
  if p_from is null or p_until is null or not isfinite(p_from) or not isfinite(p_until)
    or (p_until-p_from) not between 1 and 31
    or coalesce(cardinality(p_units),0) not between 1 and 100
    or coalesce(cardinality(p_subjects),0) not between 1 and 1000
  then raise exception using errcode='22023', message='Período ou escopo inválido.'; end if;
  starts := p_from::timestamp at time zone 'America/Sao_Paulo';
  ends := p_until::timestamp at time zone 'America/Sao_Paulo';

  with scope as (
    select u.id,u.tenant_id from public.units u join public.tenants t on t.id=u.tenant_id
    where u.id::text=any(p_units) or (t.slug='casal-odonto' and
      (case lower(trim(u.name)) when 'sorocaba' then 'sorocaba' when 'salto' then 'salto'
        when 'salto de pirapora' then 'salto' end)=any(p_units))
  ), events (subject,unit,area,action,outcome,occurred) as (
    select e.actor_id, p.unit_id::text,
      case
        when e.action in ('receber_laboratorio','iniciar_producao','despachar') then 'Laboratório'
        when e.action in ('receber_clinica','entregar_paciente','estornar_entrega','estornar_recebimento') then 'Entregas'
        else 'Peças' end,
      case e.action
        when 'criar' then 'Peça cadastrada'
        when 'enviar' then 'Peça enviada'
        when 'reenviar' then 'Peça reenviada'
        when 'receber_laboratorio' then 'Peça recebida no laboratório'
        when 'iniciar_producao' then 'Produção iniciada'
        when 'despachar' then 'Peça despachada'
        when 'receber_clinica' then 'Peça recebida na clínica'
        when 'entregar_paciente' then 'Peça entregue'
        when 'solicitar_revisao' then 'Revisão solicitada'
        when 'estornar_entrega' then 'Entrega estornada'
        when 'estornar_recebimento' then 'Recebimento estornado'
        when 'marcar_prioridade' then 'Prioridade registrada'
        when 'retirar_prioridade' then 'Prioridade removida'
        when 'cancelar' then 'Peça cancelada'
      end,
      case when e.new_status is distinct from e.old_status then
        case when e.new_status='revisao' then 'em_revisao'
          when e.new_status in ('em_producao','despachada','recebida','entregue','cancelada') then e.new_status
        end
      end, e.created_at
    from public.piece_events e join public.pieces p on p.id=e.piece_id and p.tenant_id=e.tenant_id
    join scope s on s.id=p.unit_id and s.tenant_id=p.tenant_id
    where e.actor_id=any(p_subjects) and e.created_at>=starts and e.created_at<ends
      and e.actor_role in ('gestor','equipe','laboratorio')

    union all
    select e.actor_id, o.unit_id::text,
      case when e.action in ('comprar','receber') then 'Compras' else 'Pedidos' end,
      case e.action
        when 'solicitar' then 'Pedido criado'
        when 'aprovar' then 'Pedido aprovado'
        when 'recusar' then 'Pedido recusado'
        when 'comprar' then 'Compra registrada'
        when 'receber' then 'Recebimento de pedido'
        when 'cancelar' then 'Pedido cancelado'
      end,
      case e.action
        when 'solicitar' then case o.priority when 1 then 'normal' when 2 then 'alta' when 3 then 'urgente' end
        -- advance_material_order sets updated_at and the event time to now()
        -- in one transaction. A completed order has no further transitions.
        when 'receber' then case
          when o.state='comprado' or (o.state='recebido' and e.created_at<o.updated_at) then 'parcial'
          when o.state='recebido' and e.created_at=o.updated_at and not exists (
            select from public.material_order_events same_time
            where same_time.tenant_id=e.tenant_id and same_time.order_id=e.order_id
              and same_time.action='receber' and same_time.created_at=e.created_at and same_time.id<>e.id
          ) then 'completo'
        end
      end, e.created_at
    from public.material_order_events e join public.material_orders o on o.id=e.order_id and o.tenant_id=e.tenant_id
    join scope s on s.id=o.unit_id and s.tenant_id=o.tenant_id
    where e.actor_id=any(p_subjects) and e.created_at>=starts and e.created_at<ends

    union all
    -- Receipts produce one stock line per item. Count the order action only.
    select e.actor_id, e.unit_id::text, 'Estoque',
      case e.kind when 'inicial' then 'Estoque inicial registrado' when 'entrada' then 'Entrada no estoque'
        when 'baixa' then 'Baixa de estoque' end, null, e.created_at
    from public.material_stock_events e join scope s on s.id=e.unit_id and s.tenant_id=e.tenant_id
    where e.order_event_id is null and e.actor_id=any(p_subjects) and e.created_at>=starts and e.created_at<ends

    union all
    select e.actor_id, e.unit_id::text, 'Catálogo',
      case e.kind when 'create' then 'Produto cadastrado' when 'measure' then 'Unidade de medida preenchida'
        when 'edit' then 'Produto editado' when 'review' then 'Produto conferido' end, null, e.occurred_at
    from private.cpe_catalog_activity e join scope s on s.id=e.unit_id and s.tenant_id=e.tenant_id
    where e.actor_id=any(p_subjects) and e.occurred_at>=starts and e.occurred_at<ends
  ),
  daily as (
    select (occurred at time zone 'America/Sao_Paulo')::date as day, subject, unit, area, action, outcome,
      count(*) as count, max(occurred) as "lastAt"
    from events where action is not null group by 1,2,3,4,5,6
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(daily))
    order by day, subject, unit, area, action, outcome),'[]'::jsonb) into report from daily;
  return report;
end;
$$;
revoke all on function public.hub_team_metrics(text,text,text[],uuid[],date,date) from public, anon, authenticated, service_role;
grant execute on function public.hub_team_metrics(text,text,text[],uuid[],date,date) to anon;
