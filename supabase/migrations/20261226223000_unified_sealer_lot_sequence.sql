-- Lote unificado e sequencial do datador: L 0001, L 0002, ...
-- A sequência fica no schema private, começa em 1 e não reinicia no ano.
-- O código é atribuído no recebimento e acompanha o lote até a venda.
-- Se o mesmo lote de fruta for dividido em outra produção, a nova ordem
-- recebe o próximo número para manter a rastreabilidade ANVISA.

create sequence if not exists private.sealer_lot_sequence
  as bigint
  start with 1
  increment by 1
  minvalue 1
  no maxvalue
  cache 1;

revoke all on sequence private.sealer_lot_sequence from public, anon, authenticated;

alter table public.production_runs
  drop constraint if exists production_runs_sealer_lot_code_format;
alter table public.lots
  drop constraint if exists lots_sealer_lot_code_format;

drop index if exists public.production_runs_sealer_lot_day_uidx;

drop function if exists private.format_sealer_lot_code(integer, integer);

create or replace function private.format_sealer_lot_code(p_sequence bigint)
returns text language plpgsql immutable set search_path = '' as $$
begin
  if p_sequence is null or p_sequence < 1 then
    raise exception 'Sequencial inválido para o lote do datador.';
  end if;
  -- lpad corta textos maiores que o tamanho pedido; 10000 precisa continuar 10000.
  return case
    when length(p_sequence::text) >= 4 then p_sequence::text
    else lpad(p_sequence::text, 4, '0')
  end;
end;
$$;

create or replace function private.next_sealer_lot_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
begin
  return private.format_sealer_lot_code(nextval('private.sealer_lot_sequence'));
end;
$$;

create or replace function private.sealer_stamp_payload(p_run_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case
    when r.sealer_lot_code is null then null
    else jsonb_build_object(
      'production_id', r.id,
      'manufactured_on', r.manufactured_on,
      'expires_on', r.expires_on,
      'sealer_lot_code', r.sealer_lot_code,
      'product_name', l.product_name,
      'fruit_lot_code', l.sealer_lot_code,
      'sequence_overflow', length(r.sealer_lot_code) > 4,
      'fab', 'FAB ' || to_char(r.manufactured_on, 'DD MM YY'),
      'val', 'VAL ' || to_char(r.expires_on, 'DD MM YY'),
      'lot', 'L ' || r.sealer_lot_code
    )
  end
  from public.production_runs r
  join public.production_inputs i on i.production_run_id = r.id
  join public.inventory_lots l on l.id = i.source_lot_id
  where r.id = p_run_id
  order by i.created_at, i.id
  limit 1;
$$;

create or replace function private.assign_production_sealer_stamp(p_run_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run public.production_runs;
  v_source_code text;
  v_product_name text;
  v_date date;
  v_code text;
  v_months integer;
  v_expiry date;
begin
  select * into v_run from public.production_runs where id = p_run_id for update;
  if not found then raise exception 'Produção não encontrada.'; end if;
  if v_run.sealer_lot_code is not null
    and v_run.manufactured_on is not null
    and v_run.expires_on is not null
  then
    return;
  end if;

  v_date := coalesce(
    v_run.manufactured_on,
    (v_run.started_at at time zone 'America/Sao_Paulo')::date
  );
  perform pg_advisory_xact_lock(hashtextextended('sealer-lot-sequence', 0));

  select * into v_run from public.production_runs where id = p_run_id for update;
  if v_run.sealer_lot_code is not null
    and v_run.manufactured_on is not null
    and v_run.expires_on is not null
  then
    return;
  end if;

  select lot.sealer_lot_code, product.name
    into v_source_code, v_product_name
  from public.production_inputs input
  join public.lots lot on lot.id = input.source_lot_id
  join public.item_variants variant on variant.id = lot.variant_id
  join public.products product on product.id = variant.product_id
  where input.production_run_id = p_run_id
  order by input.created_at, input.id
  limit 1;

  if v_source_code is not null
    and not exists (
      select 1 from public.production_runs claimed
      where claimed.sealer_lot_code = v_source_code
        and claimed.id <> p_run_id
    )
  then
    v_code := v_source_code;
  else
    v_code := private.next_sealer_lot_code();
  end if;

  v_months := private.finished_pulp_shelf_life_months(v_product_name);
  v_expiry := coalesce(
    v_run.expires_on,
    (v_date + make_interval(months => v_months))::date
  );

  update public.production_runs
  set sealer_lot_code = v_code,
      manufactured_on = v_date,
      expires_on = v_expiry
  where id = p_run_id;
end;
$$;

create or replace function private.assign_lot_sealer_lot_code()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
begin
  if new.sealer_lot_code is not null then
    return new;
  end if;

  if new.production_run_id is not null then
    select sealer_lot_code into v_code
    from public.production_runs
    where id = new.production_run_id;
  elsif new.preparation_batch_id is not null then
    select source.sealer_lot_code into v_code
    from public.preparation_batches batch
    join public.lots source on source.id = batch.source_lot_id
    where batch.id = new.preparation_batch_id;
  end if;

  new.sealer_lot_code := coalesce(v_code, private.next_sealer_lot_code());
  return new;
end;
$$;

drop trigger if exists lots_assign_sealer_lot_code on public.lots;
create trigger lots_assign_sealer_lot_code
before insert on public.lots
for each row
execute function private.assign_lot_sealer_lot_code();

revoke all on function private.format_sealer_lot_code(bigint) from public, anon, authenticated;
revoke all on function private.next_sealer_lot_code() from public, anon, authenticated;
revoke all on function private.sealer_stamp_payload(uuid) from public, anon, authenticated;
revoke all on function private.assign_production_sealer_stamp(uuid) from public, anon, authenticated;
revoke all on function private.assign_lot_sealer_lot_code() from public, anon, authenticated;

-- Recodifica lotes e produções já existentes na ordem cronológica.
do $$
declare
  v_lot record;
  v_run record;
  v_source_code text;
  v_code text;
  v_max bigint;
begin
  if exists (select 1 from public.lots where sealer_lot_code is null)
    or exists (select 1 from public.production_runs where sealer_lot_code is null)
    or not exists (
      select 1 from pg_indexes
      where schemaname = 'public'
        and indexname = 'production_runs_sealer_lot_code_uidx'
    )
  then
    update public.lots set sealer_lot_code = null;
    update public.production_runs set sealer_lot_code = null;
    perform setval('private.sealer_lot_sequence', 1, false);

    for v_lot in
      select id from public.lots
      where production_run_id is null
        and preparation_batch_id is null
      order by received_at, created_at, id
    loop
      update public.lots
      set sealer_lot_code = private.next_sealer_lot_code()
      where id = v_lot.id;
    end loop;

    update public.lots prepared
    set sealer_lot_code = source.sealer_lot_code
    from public.preparation_batches batch
    join public.lots source on source.id = batch.source_lot_id
    where prepared.preparation_batch_id = batch.id
      and source.sealer_lot_code is not null;

    for v_lot in
      select id from public.lots
      where sealer_lot_code is null
        and production_run_id is null
      order by received_at, created_at, id
    loop
      update public.lots
      set sealer_lot_code = private.next_sealer_lot_code()
      where id = v_lot.id;
    end loop;

    for v_run in
      select id from public.production_runs
      order by started_at, id
    loop
      select lot.sealer_lot_code into v_source_code
      from public.production_inputs input
      join public.lots lot on lot.id = input.source_lot_id
      where input.production_run_id = v_run.id
      order by input.created_at, input.id
      limit 1;

      if v_source_code is not null
        and not exists (
          select 1 from public.production_runs claimed
          where claimed.sealer_lot_code = v_source_code
        )
      then
        v_code := v_source_code;
      else
        v_code := private.next_sealer_lot_code();
      end if;

      update public.production_runs
      set sealer_lot_code = v_code
      where id = v_run.id;
    end loop;

    update public.lots lot
    set sealer_lot_code = run.sealer_lot_code,
        manufactured_on = coalesce(run.manufactured_on, lot.manufactured_on),
        expires_on = coalesce(lot.expires_on, run.expires_on)
    from public.production_runs run
    where lot.production_run_id = run.id
      and run.sealer_lot_code is not null;

    for v_lot in
      select id from public.lots
      where sealer_lot_code is null
      order by received_at, created_at, id
    loop
      update public.lots
      set sealer_lot_code = private.next_sealer_lot_code()
      where id = v_lot.id;
    end loop;

    select max(code::bigint) into v_max
    from (
      select sealer_lot_code as code from public.lots
      where sealer_lot_code ~ '^[0-9]+$'
      union all
      select sealer_lot_code from public.production_runs
      where sealer_lot_code ~ '^[0-9]+$'
    ) assigned;
    if v_max is null then
      perform setval('private.sealer_lot_sequence', 1, false);
    else
      perform setval('private.sealer_lot_sequence', v_max, true);
    end if;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'production_runs_sealer_lot_code_format'
      and conrelid = 'public.production_runs'::regclass
  ) then
    alter table public.production_runs
      add constraint production_runs_sealer_lot_code_format
      check (
        sealer_lot_code is null
        or sealer_lot_code ~ '^[0-9]{4,}$'
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'lots_sealer_lot_code_format'
      and conrelid = 'public.lots'::regclass
  ) then
    alter table public.lots
      add constraint lots_sealer_lot_code_format
      check (
        sealer_lot_code is null
        or sealer_lot_code ~ '^[0-9]{4,}$'
      );
  end if;
end $$;

create unique index if not exists production_runs_sealer_lot_code_uidx
  on public.production_runs (sealer_lot_code)
  where sealer_lot_code is not null;

create index if not exists lots_sealer_lot_code_idx
  on public.lots (sealer_lot_code)
  where sealer_lot_code is not null;

comment on column public.production_runs.sealer_lot_code is
  'Código sequencial unificado impresso no datador da seladora, no formato 0001.';
comment on column public.lots.sealer_lot_code is
  'Código sequencial unificado do lote, atribuído no recebimento e mantido até a venda.';

drop view if exists public.available_inventory_lots;

create or replace view public.inventory_lots with (security_invoker = true) as
select
  l.id,l.code,l.variant_id,l.location_id,l.supplier_id,l.supplier_lot,l.reference,
  l.received_at,l.manufactured_on,l.expires_on,l.expiry_source,l.unit,
  l.initial_quantity,l.initial_weight_kg,l.total_cost,l.unit_cost,l.quantity,
  l.inspection_notes,l.created_by,l.created_at,l.receipt_id,l.production_run_id,
  p.name as product_name,c.name as category_name,v.name as variant_name,v.sku,
  v.is_default,p.has_variants,s.name as location_name,
  coalesce(f.name,'Produção interna') as supplier_name,
  case when l.preparation_batch_id is not null then 'preparation'
    when l.production_run_id is not null then 'production' else 'supplier' end as origin,
  l.initial_weight_kg * l.quantity / l.initial_quantity as remaining_weight_kg,
  concat_ws(' ',l.code,l.sealer_lot_code,case when l.sealer_lot_code is null then null else 'L ' || l.sealer_lot_code end,
    p.name,case when v.is_default then null else v.name end,
    v.sku,s.name,f.name,case when l.preparation_batch_id is not null then 'fruta preparada descascada' end) as search_text,
  l.preparation_batch_id,
  l.sealer_lot_code
from public.lots l
join public.item_variants v on v.id=l.variant_id
join public.products p on p.id=v.product_id
join public.categories c on c.id=p.category_id
join public.storage_locations s on s.id=l.location_id
left join public.suppliers f on f.id=l.supplier_id;

create view public.available_inventory_lots with (security_invoker = true) as
select l.* from public.inventory_lots l
where lower(trim(l.category_name)) not in ('frutas', 'frutas recebidas')
  or (l.origin = 'supplier' and l.preparation_batch_id is null
    and private.fruit_is_in_stock(l.id, l.quantity));
revoke all on public.available_inventory_lots from public, anon, authenticated;
grant select on public.available_inventory_lots to authenticated;
grant select on public.inventory_lots to authenticated;
revoke all on public.inventory_lots from anon;

drop view if exists public.inventory_movements;

create view public.inventory_movements
with (security_invoker = true)
as
select
  m.*,
  l.code as lot_code,
  l.unit,
  p.name as product_name,
  v.name as variant_name,
  v.sku,
  v.is_default,
  p.has_variants,
  s.name as location_name,
  concat_ws(
    ' ', l.code, l.sealer_lot_code,
    case when l.sealer_lot_code is null then null else 'L ' || l.sealer_lot_code end,
    p.name,
    case when v.is_default then null else v.name end,
    v.sku, m.reason, m.actor_name
  ) as search_text,
  l.sealer_lot_code
from public.stock_movements m
join public.lots l on l.id = m.lot_id
join public.item_variants v on v.id = l.variant_id
join public.products p on p.id = v.product_id
join public.storage_locations s on s.id = l.location_id;

grant select on public.inventory_movements to authenticated;
revoke all on public.inventory_movements from anon;

drop view if exists public.inventory_production_inputs;

create view public.inventory_production_inputs
with (security_invoker = true)
as
select
  i.*,
  lot.code as source_lot_code,
  product.name as product_name,
  variant.name as variant_name,
  variant.sku,
  variant.is_default,
  location.name as source_location_name,
  lot.sealer_lot_code as source_sealer_lot_code
from public.production_inputs i
join public.lots lot on lot.id = i.source_lot_id
join public.item_variants variant on variant.id = lot.variant_id
join public.products product on product.id = variant.product_id
join public.storage_locations location on location.id = lot.location_id;

grant select on public.inventory_production_inputs to authenticated;
revoke all on public.inventory_production_inputs from anon;

create or replace view private.stock_board_runs with (security_invoker = true) as
select r.id, r.code, i.source_lot_id, i.quantity, i.unit, l.product_name,
  coalesce(start_event.entered_at, r.created_at) as entered_at,
  (
    r.operational_status in ('preparing', 'in_progress') and r.revision = 0
    and r.procedure_version_id is null and r.machine_profile_id is null
    and r.quality_spec_id is null and r.operator_id is null
    and not exists (
      select 1 from public.production_inputs other
      where other.production_run_id = r.id and other.id <> i.id
    )
  ) as can_finish,
  r.sealer_lot_code, r.manufactured_on, r.expires_on
from public.production_runs r
join lateral (
  select p.id, p.source_lot_id, p.quantity, p.unit
  from public.production_inputs p where p.production_run_id = r.id
  order by p.created_at, p.id limit 1
) i on true
join public.inventory_lots l on l.id = i.source_lot_id
left join private.stock_board_events start_event
  on start_event.production_run_id = r.id and start_event.to_stage = 4
where r.status = 'in_progress' and r.operational_status <> 'cancelled';

create or replace view private.stock_board_frozen with (security_invoker = true) as
select l.id, l.code, l.product_name, l.location_name, l.expires_on, l.quantity,
  l.unit, coalesce(e.source_lot_id, l.id) as history_lot_id,
  coalesce(e.entered_at, l.created_at) as entered_at,
  l.sealer_lot_code, l.manufactured_on
from public.inventory_lots l
left join private.stock_board_events e on e.output_lot_id = l.id
where lower(trim(l.category_name)) = 'polpas prontas'
  and lower(trim(l.location_name)) like 'freezer %';

drop view if exists private.production_board_cards;
drop view if exists private.stock_board_cards;

create view private.stock_board_cards with (security_invoker = true) as
select l.id, l.id as history_lot_id, l.id as detail_lot_id,
  null::uuid as production_id, l.code, l.product_name, l.location_name,
  l.expires_on, (l.quantity - coalesce(a.quantity, 0))::numeric(14,3) as quantity,
  l.unit, 1::integer as stage, l.created_at as entered_at,
  true as can_move, true as can_return,
  private.lot_parcel_weight_kg(l.id, l.quantity - coalesce(a.quantity, 0)) as input_weight_kg,
  null::numeric(17,6) as prepared_weight_kg, null::numeric(17,6) as waste_weight_kg,
  l.sealer_lot_code, l.manufactured_on
from public.inventory_lots l
left join lateral (
  select sum(quantity) as quantity from private.production_board_allocations a
  where a.lot_id = l.id and a.quantity > 0
) a on true
where lower(trim(l.category_name)) in ('frutas', 'frutas recebidas')
  and l.production_run_id is null and l.preparation_batch_id is null
  and l.quantity - coalesce(a.quantity, 0) > 0
union all
select a.id, l.id, l.id, null::uuid, l.code, l.product_name, l.location_name,
  l.expires_on,
  (case when a.stage = 3 and a.prepared_weight_kg is not null
    then a.prepared_weight_kg else a.quantity end)::numeric(14,3),
  case when a.stage = 3 and a.prepared_weight_kg is not null
    then 'kg' else l.unit end,
  a.stage::integer, a.entered_at,
  true, l.preparation_batch_id is null,
  coalesce(a.input_weight_kg, private.lot_parcel_weight_kg(l.id, a.source_quantity)),
  a.prepared_weight_kg, a.waste_weight_kg,
  l.sealer_lot_code, l.manufactured_on
from private.production_board_allocations a
join public.inventory_lots l on l.id = a.lot_id
where a.quantity > 0
union all
select l.id, l.id, l.id, null::uuid, l.code, l.product_name,
  l.location_name, l.expires_on, l.quantity, l.unit, 3,
  l.created_at, true, false,
  private.lot_parcel_weight_kg(l.id, l.quantity), null::numeric(17,6), null::numeric(17,6),
  l.sealer_lot_code, l.manufactured_on
from public.inventory_lots l
where l.preparation_batch_id is not null and l.quantity > 0
  and not exists (
    select 1 from private.production_board_allocations a where a.lot_id = l.id
  )
union all
select id, source_lot_id, source_lot_id, id, code, product_name,
  null, expires_on, quantity, unit, 4, entered_at, can_finish, false,
  null::numeric(17,6), null::numeric(17,6), null::numeric(17,6),
  sealer_lot_code, manufactured_on
from private.stock_board_runs
union all
select id, history_lot_id, id, null, code, product_name, location_name,
  expires_on, quantity, unit, 5, entered_at, false, false,
  null::numeric(17,6), null::numeric(17,6), null::numeric(17,6),
  sealer_lot_code, manufactured_on
from private.stock_board_frozen where quantity > 0;

create view private.production_board_cards with (security_invoker = true) as
select c.*, coalesce(move.to_column, allocation.column_id, col.id) as column_id,
  coalesce(move.entered_at, c.entered_at) as column_entered_at
from private.stock_board_cards c
join private.production_board_columns col on col.stage = c.stage and col.is_default
left join private.production_board_allocations allocation on allocation.id = c.id
left join lateral (
  select m.to_column, m.entered_at from private.production_board_moves m
  join private.production_board_columns target on target.id = m.to_column
  where m.destination_card_id = c.id and target.stage = c.stage
    and m.entered_at >= c.entered_at
  order by m.entered_at desc, m.id desc limit 1
) move on true;

revoke all on private.stock_board_cards, private.production_board_cards
  from public, anon, authenticated;

create or replace function private.production_run_snapshot(p_run_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
select jsonb_build_object(
  'id',r.id,'code',r.code,'revision',r.revision,'status',r.status,
  'operational_status',r.operational_status,'phase',r.workflow_phase,'step',r.workflow_step,
  'operator_id',r.operator_id,'operator_name',m.display_name,'started_at',r.started_at,
  'paused_at',r.paused_at,'paused_seconds',r.paused_seconds,
  'procedure_id',r.procedure_version_id,'profile_id',r.machine_profile_id,'quality_spec_id',r.quality_spec_id,
  'procedure',r.procedure_snapshot,'profile',r.profile_snapshot,'qualitySpec',r.quality_snapshot,
  'output_variant_id',r.procedure_snapshot->>'output_variant_id','output_lot_id',r.output_lot_id,
  'updated_at',r.workflow_updated_at,
  'sealer_lot_code', r.sealer_lot_code,
  'manufactured_on', r.manufactured_on,
  'expires_on', r.expires_on,
  'inputs',coalesce((select jsonb_agg(jsonb_build_object('lot_id',l.id,'code',l.code,
    'sealer_lot_code', l.sealer_lot_code,
    'product_name',p.name,'quantity',i.quantity,'unit',i.unit) order by i.created_at,i.id)
    from public.production_inputs i join public.lots l on l.id=i.source_lot_id
    join public.item_variants v on v.id=l.variant_id join public.products p on p.id=v.product_id
    where i.production_run_id=r.id),'[]'::jsonb),
  'qualityChecks',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'net',q.net,'unit',q.unit,
    'passed',q.passed,'created_at',q.created_at,'instrument_name',e.name) order by q.created_at desc,q.id)
    from public.quality_checks q join public.equipment e on e.id=q.equipment_id
    where q.production_run_id=r.id),'[]'::jsonb),
  'nonconformities',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'status',n.status,
    'reason',n.reason,'decision',n.decision) order by n.created_at,n.id)
    from public.nonconformities n where n.production_run_id=r.id),'[]'::jsonb)
)
from public.production_runs r left join public.staff_members m on m.user_id=r.operator_id
where r.id=p_run_id;
$$;

create or replace function private.production_terminal_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_manager boolean;
begin
  if not public.can_operate_production() then raise exception 'Acesso não autorizado.' using errcode='42501'; end if;
  v_manager := exists(select 1 from public.staff_members where user_id=auth.uid() and active and role in ('admin','manager'));
  return jsonb_build_object(
    'actor',(select jsonb_build_object('id',user_id,'name',display_name,'role',role) from public.staff_members where user_id=auth.uid()),
    'serverTime',now(),
    'runs',coalesce((select jsonb_agg(private.production_run_snapshot(r.id) order by r.started_at,r.id)
      from public.production_runs r where r.status='in_progress' and r.operational_status <> 'cancelled'),'[]'::jsonb),
    'locations',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id)
      from public.storage_locations where active and lower(trim(name)) like 'freezer %'),'[]'::jsonb),
    'instruments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id)
      from public.equipment where active and type in ('scale','instrument')),'[]'::jsonb),
    'procedures',coalesce((select jsonb_agg(private.production_procedure_snapshot(p.id) order by p.name,p.revision desc)
      from public.procedure_versions p where p.status='approved'),'[]'::jsonb),
    'profiles',coalesce((select jsonb_agg(to_jsonb(p)-array['created_by','created_at'] order by p.name,p.revision desc)
      from public.machine_profiles p where p.status='approved'),'[]'::jsonb),
    'qualitySpecs',coalesce((select jsonb_agg(to_jsonb(q)-array['created_by','created_at'] order by q.name,q.revision desc)
      from public.quality_specs q where q.status='approved'),'[]'::jsonb),
    'lots',case when v_manager then coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'code',l.code,
      'sealer_lot_code', l.sealer_lot_code,
      'product_id',p.id,'product_name',p.name,'quantity',l.quantity,'unit',l.unit,'location_name',s.name)
      order by l.expires_on nulls last,l.id) from public.lots l join public.item_variants v on v.id=l.variant_id
      join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id
      join public.storage_locations s on s.id=l.location_id where l.quantity>0 and v.active and p.active and c.active and s.active
      and (l.expires_on is null or l.expires_on >= (now() at time zone 'America/Sao_Paulo')::date)),'[]'::jsonb) else '[]'::jsonb end);
end;
$$;

create or replace function private.production_terminal_snapshot_with_preparation() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_base jsonb; v_manager boolean;
begin
  v_base:=private.production_terminal_snapshot();
  v_manager:=exists(select 1 from public.staff_members where user_id=auth.uid()
    and active and role in ('admin','manager'));
  if not v_manager then return v_base; end if;
  return v_base || jsonb_build_object('lots',coalesce((select jsonb_agg(jsonb_build_object(
    'id',l.id,'code',l.code,'sealer_lot_code', l.sealer_lot_code,
    'product_id',p.id,'product_name',p.name,
    'quantity',l.quantity,'unit',l.unit,'location_name',s.name,
    'prepared',l.preparation_batch_id is not null)
    order by l.expires_on nulls last,l.id)
    from public.lots l join public.item_variants v on v.id=l.variant_id
    join public.products p on p.id=v.product_id
    join public.categories c on c.id=p.category_id
    join public.storage_locations s on s.id=l.location_id
    where l.quantity>0 and v.active and p.active and c.active and s.active
      and (l.expires_on is null or l.expires_on>=(now() at time zone 'America/Sao_Paulo')::date)
      and (l.preparation_batch_id is not null or not exists (
        select 1 from public.preparation_guides g where g.product_id=p.id and g.status='approved'))),'[]'::jsonb));
end;
$$;

create or replace function private.preparation_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_admin boolean;
begin
  if not public.can_operate_production() then
    raise exception 'Acesso não autorizado.' using errcode='42501';
  end if;
  v_admin:=public.can_manage_inventory();
  return jsonb_build_object(
    'serverTime',now(),
    'reminders',(select jsonb_build_object('workMinutes',work_minutes,'restMinutes',rest_minutes)
      from private.preparation_settings where singleton),
    'actor',(select jsonb_build_object('id',user_id,'name',display_name,'role',role)
      from public.staff_members where user_id=auth.uid() and active),
    'guides',coalesce((select jsonb_agg(jsonb_build_object(
      'id',g.id,'productId',g.product_id,'productName',p.name,
      'revision',g.revision,'status',g.status,'steps',g.steps)
      order by p.name,g.revision desc)
      from public.preparation_guides g join public.products p on p.id=g.product_id
      where g.status='approved' or (v_admin and g.status='draft')),'[]'::jsonb),
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name)
      from public.products p join public.categories c on c.id=p.category_id
      where p.active and c.active and lower(trim(c.name)) in ('frutas','frutas recebidas')),'[]'::jsonb),
    'rawLots',coalesce((select jsonb_agg(jsonb_build_object(
      'id',l.id,'code',l.code,'sealerLotCode',l.sealer_lot_code,
      'productId',p.id,'productName',p.name,
      'quantity',l.quantity,'unit',l.unit,'locationName',s.name,
      'expiresOn',l.expires_on) order by p.name,l.expires_on nulls last,l.id)
      from public.lots l join public.item_variants v on v.id=l.variant_id
      join public.products p on p.id=v.product_id
      join public.categories c on c.id=p.category_id
      join public.storage_locations s on s.id=l.location_id
      where l.quantity>0 and l.preparation_batch_id is null and l.production_run_id is null
        and v.active and p.active and c.active and s.active
        and lower(trim(c.name)) in ('frutas','frutas recebidas')
        and (l.expires_on is null or l.expires_on>=(now() at time zone 'America/Sao_Paulo')::date)),'[]'::jsonb),
    'locations',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name)
      from public.storage_locations where active),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(jsonb_build_object(
      'id',b.id,'code',b.code,'status',b.status,'sourceLotId',l.id,
      'sourceCode',l.code,'sourceSealerLotCode',l.sealer_lot_code,
      'productName',p.name,'productId',p.id,
      'inputQuantity',b.input_quantity,'inputUnit',b.input_unit,
      'startedAt',b.started_at,'pausedAt',b.paused_at,'pausedSeconds',b.paused_seconds,
      'completedAt',b.completed_at,'processedQuantity',b.processed_quantity,
      'bucketCount',b.bucket_count,'destination',b.destination,
      'locationName',sl.name,'guide',b.guide_snapshot,
      'workers',coalesce((select jsonb_agg(jsonb_build_object(
        'id',w.id,'userId',w.user_id,'name',m.display_name,'startedAt',w.started_at,
        'endedAt',w.ended_at,'pausedAt',w.paused_at,'pausedSeconds',w.paused_seconds)
        order by w.started_at,w.id)
        from public.preparation_workers w join public.staff_members m on m.user_id=w.user_id
        where w.batch_id=b.id),'[]'::jsonb),
      'outputLots',coalesce((select jsonb_agg(jsonb_build_object(
        'id',o.id,'code',o.code,'sealerLotCode',o.sealer_lot_code,
        'quantity',o.quantity,'weightKg',o.initial_weight_kg,
        'locationId',o.location_id) order by o.code)
        from public.lots o where o.preparation_batch_id=b.id),'[]'::jsonb))
      order by b.started_at desc,b.id)
      from (select * from public.preparation_batches
        where status='active' or completed_at>now()-interval '30 days'
        order by started_at desc,id limit 60) b
      join public.lots l on l.id=b.source_lot_id
      join public.item_variants v on v.id=l.variant_id
      join public.products p on p.id=v.product_id
      left join public.storage_locations sl on sl.id=b.location_id),'[]'::jsonb)
  );
end;
$$;

revoke all on function private.production_run_snapshot(uuid) from public, anon, authenticated;
revoke all on function private.production_terminal_snapshot() from public, anon, authenticated;
revoke all on function private.production_terminal_snapshot_with_preparation() from public, anon, authenticated;
revoke all on function private.preparation_snapshot() from public, anon, authenticated;
grant execute on function private.production_terminal_snapshot() to authenticated;
grant execute on function private.production_terminal_snapshot_with_preparation() to authenticated;
grant execute on function private.preparation_snapshot() to authenticated;
