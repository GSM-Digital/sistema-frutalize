-- Gera o lote do datador da seladora Cetro ao iniciar a produção.
-- Formato: FAB DD MM AA / VAL DD MM AA / L DDDS, com DDDS = dia do ano + sequencial.

alter table public.production_runs
  add column if not exists sealer_lot_code text,
  add column if not exists manufactured_on date,
  add column if not exists expires_on date;

alter table public.lots
  add column if not exists sealer_lot_code text;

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
        or sealer_lot_code ~ '^[0-9]{3}[1-9][0-9]*$'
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
        or sealer_lot_code ~ '^[0-9]{3}[1-9][0-9]*$'
      );
  end if;
end $$;

create unique index if not exists production_runs_sealer_lot_day_uidx
  on public.production_runs (manufactured_on, sealer_lot_code)
  where sealer_lot_code is not null;

create index if not exists lots_sealer_lot_code_idx
  on public.lots (sealer_lot_code)
  where sealer_lot_code is not null;

comment on column public.production_runs.sealer_lot_code is
  'Código DDDS impresso no datador da seladora ao iniciar a produção.';
comment on column public.production_runs.manufactured_on is
  'Data de fabricação usada no carimbo FAB do datador.';
comment on column public.production_runs.expires_on is
  'Data de validade usada no carimbo VAL do datador.';
comment on column public.lots.sealer_lot_code is
  'Código DDDS do datador copiado da ordem de produção.';

create or replace function private.sealer_day_of_year(p_date date)
returns integer language sql immutable set search_path = '' as $$
  select extract(doy from p_date)::integer;
$$;

create or replace function private.format_sealer_lot_code(p_day integer, p_sequence integer)
returns text language plpgsql immutable set search_path = '' as $$
begin
  if p_day is null or p_day < 1 or p_day > 366 then
    raise exception 'Dia do ano inválido para o lote do datador.';
  end if;
  if p_sequence is null or p_sequence < 1 then
    raise exception 'Sequencial inválido para o lote do datador.';
  end if;
  return lpad(p_day::text, 3, '0') || p_sequence::text;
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
      'fruit_lot_code', l.code,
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

create or replace function private.finished_pulp_shelf_life_months(p_fruit_product_name text)
returns integer language plpgsql stable set search_path = '' as $$
declare
  v_token text := lower(trim(regexp_replace(coalesce(p_fruit_product_name, ''), '^fruta\s+', '', 'i')));
  v_count integer;
  v_months smallint;
  v_days smallint;
begin
  if v_token = '' then return 12; end if;
  select count(*)::integer,
         min(p.frozen_shelf_life_months),
         min(p.frozen_shelf_life_days)
    into v_count, v_months, v_days
  from public.products p
  join public.categories c on c.id = p.category_id
  where p.active
    and c.active
    and lower(trim(c.name)) = 'polpas prontas'
    and position(v_token in lower(p.name)) > 0;
  if v_count <> 1 then return 12; end if;
  if v_months is not null and v_months > 0 then return v_months; end if;
  if v_days is not null and v_days > 0 then
    return greatest(1, round(v_days / 30.0)::integer);
  end if;
  return 12;
end;
$$;

create or replace function private.assign_production_sealer_stamp(p_run_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run public.production_runs;
  v_product_name text;
  v_date date;
  v_day integer;
  v_sequence integer;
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
  perform pg_advisory_xact_lock(hashtextextended('sealer-lot:' || v_date::text, 0));

  select * into v_run from public.production_runs where id = p_run_id for update;
  if v_run.sealer_lot_code is not null
    and v_run.manufactured_on is not null
    and v_run.expires_on is not null
  then
    return;
  end if;

  select product.name into v_product_name
  from public.production_inputs input
  join public.lots lot on lot.id = input.source_lot_id
  join public.item_variants variant on variant.id = lot.variant_id
  join public.products product on product.id = variant.product_id
  where input.production_run_id = p_run_id
  order by input.created_at, input.id
  limit 1;

  v_day := private.sealer_day_of_year(v_date);
  select coalesce(max(substring(sealer_lot_code from 4)::integer), 0) + 1
    into v_sequence
  from public.production_runs
  where manufactured_on = v_date
    and sealer_lot_code is not null
    and sealer_lot_code like lpad(v_day::text, 3, '0') || '%';
  v_code := private.format_sealer_lot_code(v_day, v_sequence);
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

revoke all on function private.sealer_day_of_year(date) from public, anon, authenticated;
revoke all on function private.format_sealer_lot_code(integer, integer) from public, anon, authenticated;
revoke all on function private.sealer_stamp_payload(uuid) from public, anon, authenticated;
revoke all on function private.finished_pulp_shelf_life_months(text) from public, anon, authenticated;
revoke all on function private.assign_production_sealer_stamp(uuid) from public, anon, authenticated;

-- Produções já iniciadas recebem o carimbo na ordem em que começaram.
do $$
declare
  v_run record;
begin
  for v_run in
    select id from public.production_runs
    where sealer_lot_code is null
    order by started_at, id
  loop
    perform private.assign_production_sealer_stamp(v_run.id);
  end loop;
  update public.lots lot
  set sealer_lot_code = run.sealer_lot_code,
      manufactured_on = coalesce(run.manufactured_on, lot.manufactured_on)
  from public.production_runs run
  where lot.production_run_id = run.id
    and run.sealer_lot_code is not null
    and lot.sealer_lot_code is null;
end $$;

create or replace function private.start_production(
  p_request_id uuid,
  p_lot_id uuid,
  p_quantity numeric,
  p_operated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot public.lots;
  v_run_id uuid;
  v_movement_id uuid;
  v_code text;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'Identificador obrigatório.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select id into v_run_id
  from public.production_runs
  where request_id = p_request_id;
  if found then
    perform private.assign_production_sealer_stamp(v_run_id);
    return v_run_id;
  end if;

  select * into v_lot
  from public.lots
  where id = p_lot_id
  for update;
  if not found then raise exception 'Lote não encontrado.'; end if;

  if p_quantity is null
    or p_quantity <= 0
    or p_quantity > 999999999
    or p_quantity <> round(p_quantity, 3)
    or (v_lot.unit in ('un', 'pct', 'cx') and p_quantity <> trunc(p_quantity))
  then
    raise exception 'Quantidade inválida para a unidade do lote.';
  end if;
  if p_quantity > v_lot.quantity then
    raise exception 'Saldo insuficiente neste lote.';
  end if;
  if p_operated_at is null
    or p_operated_at > now()
    or p_operated_at < v_lot.received_at
  then
    raise exception 'Data operacional fora do período do lote.';
  end if;
  if v_lot.expires_on is not null
    and v_lot.expires_on < (now() at time zone 'America/Sao_Paulo')::date
  then
    raise exception 'Lotes vencidos não podem ser enviados para produção.';
  end if;
  perform 1
  from public.item_variants variant
  join public.products product on product.id = variant.product_id
  join public.categories category on category.id = product.category_id
  where variant.id = v_lot.variant_id
    and lower(trim(category.name)) in ('frutas', 'frutas recebidas');
  if not found then
    raise exception 'Somente frutas recebidas podem iniciar esta produção.';
  end if;

  v_code := 'PRD-' ||
    to_char(p_operated_at at time zone 'America/Sao_Paulo', 'YYYYMMDD') || '-' ||
    nextval('public.production_code_sequence')::text;

  insert into public.production_runs(request_id, code, started_at)
  values(p_request_id, v_code, p_operated_at)
  returning id into v_run_id;

  update public.lots
  set quantity = quantity - p_quantity
  where id = p_lot_id;

  insert into public.stock_movements(
    request_id, lot_id, kind, quantity, balance_after, reason,
    operated_at, actor_name
  ) values(
    p_request_id,
    p_lot_id,
    'production_input',
    -p_quantity,
    v_lot.quantity - p_quantity,
    'Envio para produção ' || v_code,
    p_operated_at,
    (select display_name from public.staff_members where user_id = auth.uid())
  ) returning id into v_movement_id;

  insert into public.production_inputs(
    production_run_id, source_lot_id, movement_id, quantity, unit, input_cost
  ) values(
    v_run_id,
    p_lot_id,
    v_movement_id,
    p_quantity,
    v_lot.unit,
    round(v_lot.unit_cost * p_quantity, 2)
  );

  perform private.assign_production_sealer_stamp(v_run_id);

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values(
    'production_runs',
    v_run_id,
    'INSERT',
    null,
    jsonb_build_object(
      'code', v_code,
      'source_lot_id', p_lot_id,
      'quantity', p_quantity,
      'unit', v_lot.unit
    ),
    'Produção iniciada',
    auth.uid(),
    (select display_name from public.staff_members where user_id = auth.uid())
  );

  return v_run_id;
end;
$$;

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
  concat_ws(' ',l.code,p.name,case when v.is_default then null else v.name end,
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

create or replace view public.inventory_production_runs
with(security_invoker = true)
as
select
  r.id,
  r.request_id,
  r.completion_request_id,
  r.code,
  r.status,
  r.started_at,
  r.completed_at,
  r.output_lot_id,
  r.created_by,
  r.completed_by,
  r.created_at,
  coalesce(inputs.input_count, 0) as input_count,
  coalesce(inputs.total_input_cost, 0) as total_input_cost,
  coalesce(inputs.input_summary, '') as input_summary,
  output_lot.code as output_lot_code,
  output_lot.quantity as output_quantity,
  output_lot.unit as output_unit,
  output_product.name as output_product_name,
  output_variant.name as output_variant_name,
  output_variant.is_default as output_is_default,
  output_location.name as output_location_name,
  r.workflow_version,
  r.workflow_phase,
  r.workflow_step,
  r.workflow_data,
  r.workflow_updated_at,
  r.sealer_lot_code,
  r.manufactured_on,
  r.expires_on
from public.production_runs r
left join lateral (
  select
    count(*) as input_count,
    sum(i.input_cost) as total_input_cost,
    string_agg(
      product.name ||
        case when variant.is_default then '' else ' · ' || variant.name end ||
        ' — ' || i.quantity || ' ' || i.unit,
      ', ' order by i.created_at, i.id
    ) as input_summary
  from public.production_inputs i
  join public.lots source_lot on source_lot.id = i.source_lot_id
  join public.item_variants variant on variant.id = source_lot.variant_id
  join public.products product on product.id = variant.product_id
  where i.production_run_id = r.id
) inputs on true
left join public.lots output_lot on output_lot.id = r.output_lot_id
left join public.item_variants output_variant on output_variant.id = output_lot.variant_id
left join public.products output_product on output_product.id = output_variant.product_id
left join public.storage_locations output_location
  on output_location.id = output_lot.location_id;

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
  null::text as sealer_lot_code, l.manufactured_on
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
  null::text, l.manufactured_on
from private.production_board_allocations a
join public.inventory_lots l on l.id = a.lot_id
where a.quantity > 0
union all
select l.id, l.id, l.id, null::uuid, l.code, l.product_name,
  l.location_name, l.expires_on, l.quantity, l.unit, 3,
  l.created_at, true, false,
  private.lot_parcel_weight_kg(l.id, l.quantity), null::numeric(17,6), null::numeric(17,6),
  null::text, l.manufactured_on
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

create or replace function private.move_stock_board(
  p_request_id uuid, p_lot_id uuid, p_production_id uuid,
  p_from_stage smallint, p_to_stage smallint, p_expected_quantity numeric, p_output jsonb
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_fruit private.stock_board_fruit;
  v_run private.stock_board_runs;
  v_saved private.stock_board_events;
  v_production_id uuid;
  v_output_lot_id uuid;
  v_previous_entered_at timestamptz;
  v_finished_variant uuid;
  v_packages numeric;
  v_package_weight numeric;
  v_shelf_life_months smallint;
  v_shelf_life_days smallint;
  v_expiry date;
  v_manufactured_on date := (now() at time zone 'America/Sao_Paulo')::date;
  v_entered_at timestamptz;
  v_intent jsonb;
begin
  v_actor_name := private.stock_board_actor();
  if p_request_id is null or p_lot_id is null or p_from_stage is null or p_to_stage is null
    or not ((p_from_stage = 1 and p_to_stage = 2)
      or (p_from_stage = 2 and p_to_stage in (1, 3))
      or (p_from_stage = 3 and p_to_stage in (2, 4))
      or (p_from_stage = 4 and p_to_stage = 5))
    or (p_from_stage = 4) <> (p_production_id is not null)
  then
    raise exception 'Escolha a etapa anterior ou a próxima etapa disponível.';
  end if;

  v_intent := jsonb_build_array(p_lot_id, p_production_id, p_from_stage, p_to_stage,
    p_expected_quantity, p_output);
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_saved from private.stock_board_events where request_id = p_request_id;
  if found then
    if v_saved.actor_id <> v_actor or v_saved.intent is distinct from v_intent
    then raise exception 'Esta movimentação já foi registrada.'; end if;
    return coalesce(v_saved.output_lot_id, v_saved.production_run_id, v_saved.source_lot_id);
  end if;

  if p_from_stage < 4 then
    perform 1 from public.lots where id = p_lot_id for update;
    select * into v_fruit from private.stock_board_fruit where id = p_lot_id;
    if not found or v_fruit.stage <> p_from_stage then
      raise exception 'O lote mudou de etapa ou está sem saldo. Atualize o quadro.';
    end if;
    if p_to_stage > p_from_stage and v_fruit.expires_on is not null
      and v_fruit.expires_on < (now() at time zone 'America/Sao_Paulo')::date
    then raise exception 'Um lote vencido não pode avançar no quadro.'; end if;
    if v_fruit.preparation_batch_id is not null and p_to_stage < p_from_stage then
      raise exception 'Este lote já foi preparado e aguarda produção.';
    end if;
    if p_to_stage = 4 then
      if v_fruit.quantity is distinct from p_expected_quantity then
        raise exception 'O saldo mudou. Atualize o quadro antes de iniciar a produção.';
      end if;
      if exists (select 1 from public.production_runs where request_id = p_request_id) then
        raise exception 'Identificador de movimentação já utilizado.';
      end if;
      v_production_id := private.start_production(p_request_id, p_lot_id, v_fruit.quantity, now());
      update public.production_runs set operational_status = 'in_progress' where id = v_production_id;
    end if;
    v_previous_entered_at := v_fruit.entered_at;
  else
    perform 1 from public.production_runs where id = p_production_id for update;
    select * into v_run from private.stock_board_runs where id = p_production_id;
    if not found or v_run.source_lot_id <> p_lot_id or not v_run.can_finish then
      raise exception 'Esta ordem não pode ser finalizada pelo quadro. Atualize o estoque.';
    end if;
    if p_output->>'quantity_mode' is distinct from 'packages' then
      raise exception 'Atualize a página para registrar a polpa em pacotes.';
    end if;
    if jsonb_typeof(p_output->'quantity') is distinct from 'number' then
      raise exception 'Informe a quantidade inteira de pacotes produzidos.';
    end if;
    v_packages := (p_output->>'quantity')::numeric;
    if v_packages <= 0 or v_packages > 999999999 or v_packages <> trunc(v_packages) then
      raise exception 'Informe a quantidade inteira de pacotes produzidos.';
    end if;

    v_finished_variant := (p_output->>'variant_id')::uuid;
    select v.unit_weight_kg, p.frozen_shelf_life_months, p.frozen_shelf_life_days
      into v_package_weight, v_shelf_life_months, v_shelf_life_days
      from public.item_variants v
      join public.products p on p.id = v.product_id
      join public.categories c on c.id = p.category_id
      where v.id = v_finished_variant and v.active and not v.is_default
        and p.active and p.has_variants
        and c.active and lower(trim(c.name)) = 'polpas prontas'
      for share of v, p, c;
    if not found then
      raise exception 'Selecione uma embalagem ativa da categoria Polpas prontas.';
    end if;
    if v_package_weight is null or v_package_weight <= 0 then
      raise exception 'Cadastre o peso por pacote em Tamanhos e embalagens.';
    end if;

    v_manufactured_on := coalesce(v_run.manufactured_on, v_manufactured_on);
    v_expiry := coalesce(
      nullif(p_output->>'expires_on', '')::date,
      case
        when v_shelf_life_months is not null then
          (v_manufactured_on + make_interval(months => v_shelf_life_months))::date
        when v_shelf_life_days is not null then
          v_manufactured_on + v_shelf_life_days
        else
          (v_manufactured_on + make_interval(months => 12))::date
      end
    );
    if v_expiry is null then
      raise exception 'Informe a data de validade aprovada para esta polpa.';
    end if;
    if exists (select 1 from public.procedure_versions
                where output_variant_id = v_finished_variant and status = 'approved')
      or exists (select 1 from public.machine_profiles
                  where output_variant_id = v_finished_variant and status = 'approved')
      or exists (select 1 from public.quality_specs
                  where output_variant_id = v_finished_variant and status = 'approved')
    then raise exception 'Esta polpa possui um procedimento ou controle de qualidade aprovado.'; end if;
    if exists (select 1 from public.production_runs where completion_request_id = p_request_id) then
      raise exception 'Identificador de movimentação já utilizado.';
    end if;
    v_production_id := v_run.id;
    v_previous_entered_at := v_run.entered_at;
    v_output_lot_id := private.complete_production_legacy(
      p_request_id, v_run.id, jsonb_build_object(
        'variant_id', v_finished_variant, 'location_id', p_output->>'location_id',
        'quantity', v_packages, 'unit', 'pct',
        'net_weight_kg', v_packages * v_package_weight, 'notes', p_output->>'notes',
        'expires_on', v_expiry, 'completed_at', now()
      )
    );
    update public.lots
    set manufactured_on = v_manufactured_on,
        sealer_lot_code = v_run.sealer_lot_code
    where id = v_output_lot_id;
    update public.production_runs set operational_status = 'completed' where id = v_run.id;
  end if;
  v_entered_at := clock_timestamp();
  insert into private.stock_board_events (
    request_id, source_lot_id, production_run_id, output_lot_id, from_stage,
    to_stage, previous_entered_at, entered_at, intent, actor_id, actor_name
  ) values (
    p_request_id, p_lot_id, v_production_id, v_output_lot_id, p_from_stage, p_to_stage,
    v_previous_entered_at, v_entered_at, v_intent, v_actor, v_actor_name
  );
  insert into public.audit_events (
    entity, record_id, action, before_data, after_data, reason, created_by, actor_name
  ) values (
    'lots', p_lot_id, 'STOCK_STAGE',
    jsonb_build_object('etapa', p_from_stage),
    jsonb_build_object('etapa', p_to_stage, 'ordem', v_production_id, 'lote_pronto', v_output_lot_id),
    'Movimentação no quadro de estoque', v_actor, v_actor_name
  );
  return coalesce(v_output_lot_id, v_production_id, p_lot_id);
end;
$$;


drop function if exists public.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb);
drop function if exists private.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb);

create or replace function private.move_production_board_card(
  p_request_id uuid, p_card_id uuid, p_from_column uuid, p_to_column uuid,
  p_expected_quantity numeric, p_output jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text := private.stock_board_actor();
  v_saved private.production_board_moves;
  v_card private.production_board_cards;
  v_from private.production_board_columns;
  v_to private.production_board_columns;
  v_allocation private.production_board_allocations;
  v_lot public.lots;
  v_stage smallint := 1;
  v_destination uuid := p_card_id;
  v_quantity numeric;
  v_lot_quantity numeric;
  v_production_id uuid;
  v_entered_at timestamptz;
  v_intent jsonb := jsonb_build_array(p_card_id, p_from_column, p_to_column, p_expected_quantity, p_output);
  v_prepared numeric;
  v_input_weight numeric;
  v_waste numeric;
  v_photo_ids uuid[] := '{}'::uuid[];
  v_photo_id uuid;
  v_id_text text;
  v_name text;
  v_object jsonb;
  v_size bigint;
  v_consume numeric;
begin
  if p_request_id is null or p_card_id is null or p_from_column is null
    or p_from_column is not distinct from p_to_column
  then raise exception 'Escolha outra coluna para movimentar o lote.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_saved from private.production_board_moves where id = p_request_id;
  if found then
    if v_saved.actor_id <> v_actor or v_saved.intent is distinct from v_intent
    then raise exception 'Esta movimentação já foi registrada.'; end if;
    return private.sealer_stamp_payload(v_saved.destination_card_id);
  end if;
  if exists (select 1 from private.stock_board_events where request_id = p_request_id) then
    raise exception 'Identificador de movimentação já utilizado.';
  end if;

  select * into v_from from private.production_board_columns where id = p_from_column;
  if not found then raise exception 'Esta coluna não foi encontrada.'; end if;
  if v_from.stage = 4 then
    perform 1 from public.production_runs where id = p_card_id for update;
  elsif v_from.stage in (1, 5) then
    perform 1 from public.lots where id = p_card_id for update;
  else
    select lot_id into v_allocation.lot_id
    from private.production_board_allocations where id = p_card_id;
    if not found then
      select id into v_allocation.lot_id from public.lots
      where id = p_card_id and preparation_batch_id is not null and quantity > 0;
      if not found then raise exception 'Esta parcela não está mais no quadro. Atualize a página.'; end if;
    end if;
    perform 1 from public.lots where id = v_allocation.lot_id for update;
    if not exists (
      select 1 from private.production_board_allocations where id = p_card_id
    ) then
      insert into private.production_board_allocations
        (id, lot_id, stage, quantity, source_quantity, column_id, entered_at)
      select l.id, l.id, 3, l.quantity, l.quantity, p_from_column, l.created_at
      from public.lots l where l.id = p_card_id and l.preparation_batch_id is not null;
    end if;
  end if;
  select * into v_card from private.production_board_cards
  where id = p_card_id and column_id = p_from_column;
  if not found then raise exception 'O lote mudou de coluna ou saiu do estoque. Atualize o quadro.'; end if;

  if p_to_column is not null then
    select * into v_to from private.production_board_columns where id = p_to_column;
    if not found then raise exception 'A coluna de destino não foi encontrada.'; end if;
    v_stage := v_to.stage;
  end if;
  if v_stage <> v_card.stage and not (
    (v_card.stage = 1 and v_stage = 2)
    or (v_card.stage = 2 and v_stage in (1, 3))
    or (v_card.stage = 3 and v_stage in (2, 4))
    or (v_card.stage = 4 and v_stage = 5)
  ) then raise exception 'Escolha a etapa anterior ou a próxima etapa disponível.'; end if;
  if v_card.stage < 4 and v_stage < v_card.stage and not v_card.can_return then
    raise exception 'Este lote já foi preparado e aguarda produção.';
  end if;
  if v_stage > v_card.stage and v_card.expires_on is not null
    and v_card.expires_on < (now() at time zone 'America/Sao_Paulo')::date
  then raise exception 'Um lote vencido não pode avançar no quadro.'; end if;

  if v_card.stage = 2 and v_stage = 3 then
    v_quantity := v_card.quantity;
    if p_expected_quantity is not null and p_expected_quantity <> v_card.quantity then
      raise exception 'Conclua o preparo com toda a quantidade desta parcela.';
    end if;
    if p_output is null or jsonb_typeof(p_output) is distinct from 'object' then
      raise exception 'Informe o peso da balança e a foto do preparo concluído.';
    end if;
    begin
      v_prepared := (p_output->>'prepared_weight_kg')::numeric;
    exception when invalid_text_representation then
      raise exception 'Informe o peso pós-preparo em kg.';
    end;
    if v_prepared is null or v_prepared <= 0 or v_prepared > 999999999
      or v_prepared <> round(v_prepared, 6) then
      raise exception 'Informe o peso pós-preparo em kg.';
    end if;
    if jsonb_typeof(p_output->'photo_ids') is distinct from 'array'
      or jsonb_array_length(p_output->'photo_ids') not between 1 and 10 then
      raise exception 'Adicione de 1 a 10 fotos do preparo concluído.';
    end if;
    for v_id_text in
      select value from jsonb_array_elements_text(p_output->'photo_ids') as entries(value)
    loop
      if v_id_text !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
        raise exception 'Foto inválida do preparo concluído.';
      end if;
      v_photo_ids := array_append(v_photo_ids, v_id_text::uuid);
    end loop;
    if (select count(distinct id) from unnest(v_photo_ids) as photos(id))
      <> cardinality(v_photo_ids) then
      raise exception 'Anexe cada foto uma única vez.';
    end if;
    if to_regclass('storage.objects') is null then
      raise exception 'O armazenamento de fotos está indisponível.';
    end if;
    foreach v_photo_id in array v_photo_ids loop
      v_name := 'quality/' || v_actor::text || '/' || p_request_id::text || '/' || v_photo_id::text || '.jpg';
      execute 'select to_jsonb(o) from storage.objects o
               where bucket_id = $1 and name = $2 and created_at > now() - interval ''24 hours'''
        into v_object using 'frutalize-receipts', v_name;
      v_size := (v_object->'metadata'->>'size')::bigint;
      if coalesce(v_object->>'owner_id', v_object->>'owner') is distinct from v_actor::text
        or v_object->'metadata'->>'mimetype' is distinct from 'image/jpeg'
        or v_size is null or v_size not between 1 and 3145728 then
        raise exception 'Envie novamente a foto do preparo concluído.';
      end if;
    end loop;
    select * into v_allocation from private.production_board_allocations where id = v_card.id;
    v_input_weight := coalesce(
      v_allocation.input_weight_kg,
      private.lot_parcel_weight_kg(v_card.history_lot_id, v_allocation.source_quantity)
    );
    if v_input_weight is not null and v_prepared > v_input_weight then
      raise exception 'O peso pós-preparo não pode ser maior que o peso de entrada.';
    end if;
    v_waste := case when v_input_weight is null then null
      else round(v_input_weight - v_prepared, 6) end;
    p_output := p_output || jsonb_build_object(
      'prepared_weight_kg', v_prepared,
      'input_weight_kg', v_input_weight,
      'waste_weight_kg', v_waste
    );
    v_intent := jsonb_build_array(p_card_id, p_from_column, p_to_column, p_expected_quantity, p_output);
  else
    v_quantity := coalesce(p_expected_quantity, v_card.quantity);
    if v_card.stage < 4 and (
      v_quantity <= 0 or v_quantity > v_card.quantity or
      v_quantity <> round(v_quantity, 3) or
      (v_card.unit in ('un', 'pct', 'cx') and v_quantity <> trunc(v_quantity))
    ) then raise exception 'Informe uma quantidade válida dentro do saldo desta etapa.'; end if;
  end if;
  if v_card.stage = 4 and p_expected_quantity is not null then
    raise exception 'A quantidade da ordem de produção não pode ser alterada.';
  end if;

  v_entered_at := clock_timestamp();
  if v_card.stage = 4 then
    v_destination := private.move_stock_board(
      p_request_id, v_card.history_lot_id, v_card.production_id,
      4::smallint, 5::smallint, null, p_output
    );
    select entered_at into v_entered_at from private.stock_board_events
    where request_id = p_request_id;
  elsif v_stage = 4 then
    select * into v_allocation from private.production_board_allocations where id = v_card.id;
    select * into v_lot from public.lots where id = v_card.history_lot_id;
    if v_allocation.prepared_weight_kg is not null then
      -- Depois do preparo, lotes em kg/g já estão no peso da balança.
      -- A conversão pelo peso bruto só vale para un, pct e cx.
      if v_lot.unit = 'kg' then
        v_consume := v_quantity;
      elsif v_lot.unit = 'g' then
        v_consume := round(v_quantity * 1000, 3);
      else
        v_consume := round(
          v_allocation.source_quantity * v_quantity / v_allocation.prepared_weight_kg,
          3
        );
      end if;
      if v_consume <= 0 or v_consume > v_allocation.quantity
        or (v_lot.unit in ('un', 'pct', 'cx') and v_consume <> trunc(v_consume)) then
        raise exception 'Informe um peso que corresponda ao saldo preparado desta parcela.';
      end if;
      update private.production_board_allocations
      set quantity = quantity - v_consume,
          source_quantity = source_quantity - v_consume,
          prepared_weight_kg = case
            when prepared_weight_kg - v_quantity <= 0 then prepared_weight_kg
            else prepared_weight_kg - v_quantity end,
          input_weight_kg = case
            when input_weight_kg is null then null
            when prepared_weight_kg - v_quantity <= 0 then input_weight_kg
            else round(input_weight_kg * (prepared_weight_kg - v_quantity) / prepared_weight_kg, 6) end,
          waste_weight_kg = case
            when waste_weight_kg is null then null
            when prepared_weight_kg - v_quantity <= 0 then waste_weight_kg
            else round(waste_weight_kg * (prepared_weight_kg - v_quantity) / prepared_weight_kg, 6) end
      where id = v_card.id;
      v_lot_quantity := v_consume;
    else
      update private.production_board_allocations
      set quantity = quantity - v_quantity,
          source_quantity = greatest(source_quantity - v_quantity, 0)
      where id = v_card.id;
      v_lot_quantity := v_quantity;
    end if;
    v_production_id := private.start_production(
      p_request_id, v_card.history_lot_id, v_lot_quantity, now()
    );
    if v_allocation.prepared_weight_kg is not null then
      update public.production_inputs
      set quantity = v_quantity, unit = 'kg'
      where production_run_id = v_production_id;
    end if;
    update public.production_runs set operational_status = 'in_progress'
    where id = v_production_id;
    v_destination := v_production_id;
  elsif v_card.stage = 1 then
    insert into private.production_board_allocations
      (lot_id, stage, quantity, source_quantity, column_id, entered_at)
    values (v_card.history_lot_id, v_stage, v_quantity, v_quantity, p_to_column, v_entered_at)
    returning id into v_destination;
  elsif v_stage = 1 then
    update private.production_board_allocations
    set quantity = quantity - v_quantity,
        source_quantity = greatest(source_quantity - v_quantity, 0)
    where id = v_card.id;
    v_destination := v_card.history_lot_id;
  elsif v_card.stage = 2 and v_stage = 3 then
    select * into v_lot from public.lots where id = v_card.history_lot_id;
    update private.production_board_allocations
    set stage = 3,
        column_id = p_to_column,
        entered_at = v_entered_at,
        input_weight_kg = v_input_weight,
        prepared_weight_kg = v_prepared,
        waste_weight_kg = v_waste,
        quantity = case
          when v_lot.unit = 'kg' then v_prepared
          when v_lot.unit = 'g' then round(v_prepared * 1000, 3)
          else quantity end
    where id = v_card.id;
    if v_waste is not null and v_waste > 0 and v_lot.unit in ('kg', 'g') then
      v_consume := case when v_lot.unit = 'g' then round(v_waste * 1000, 3) else v_waste end;
      update public.lots set quantity = quantity - v_consume where id = v_lot.id;
      insert into public.stock_movements(
        request_id, lot_id, kind, quantity, balance_after, reason,
        operated_at, actor_name
      ) values (
        p_request_id, v_lot.id, 'loss', -v_consume, v_lot.quantity - v_consume,
        'Descarte do preparo', v_entered_at, v_actor_name
      );
    end if;
  elsif v_card.stage = 3 and v_stage = 2 then
    select * into v_allocation from private.production_board_allocations where id = v_card.id;
    select * into v_lot from public.lots where id = v_card.history_lot_id;
    if v_quantity <> v_card.quantity then
      raise exception 'Devolva toda a parcela preparada para a preparação.';
    end if;
    if v_allocation.waste_weight_kg is not null and v_allocation.waste_weight_kg > 0
      and v_lot.unit in ('kg', 'g') then
      v_consume := case when v_lot.unit = 'g'
        then round(v_allocation.waste_weight_kg * 1000, 3)
        else v_allocation.waste_weight_kg end;
      update public.lots set quantity = quantity + v_consume where id = v_lot.id;
      insert into public.stock_movements(
        request_id, lot_id, kind, quantity, balance_after, reason,
        operated_at, actor_name
      ) values (
        p_request_id, v_lot.id, 'compensation', v_consume, v_lot.quantity + v_consume,
        'Estorno do descarte do preparo', v_entered_at, v_actor_name
      );
    end if;
    update private.production_board_allocations
    set stage = 2,
        column_id = p_to_column,
        entered_at = v_entered_at,
        quantity = source_quantity,
        input_weight_kg = null,
        prepared_weight_kg = null,
        waste_weight_kg = null
    where id = v_card.id;
  elsif v_quantity = v_card.quantity then
    update private.production_board_allocations
    set stage = v_stage, column_id = p_to_column, entered_at = v_entered_at
    where id = v_card.id;
  else
    update private.production_board_allocations
    set quantity = quantity - v_quantity,
        source_quantity = greatest(source_quantity - v_quantity, 0)
    where id = v_card.id;
    insert into private.production_board_allocations
      (lot_id, stage, quantity, source_quantity, column_id, entered_at)
    values (v_card.history_lot_id, v_stage, v_quantity, v_quantity, p_to_column, v_entered_at)
    returning id into v_destination;
  end if;

  if v_card.stage <> v_stage and v_card.stage < 4 then
    insert into private.stock_board_events (
      request_id, source_lot_id, production_run_id, from_stage, to_stage,
      previous_entered_at, entered_at, intent, actor_id, actor_name
    ) values (
      p_request_id, v_card.history_lot_id, v_production_id,
      v_card.stage, v_stage, v_card.column_entered_at, v_entered_at,
      jsonb_build_array(v_card.history_lot_id, v_card.stage, v_stage, v_quantity),
      v_actor, v_actor_name
    );
    insert into public.audit_events (
      entity, record_id, action, before_data, after_data, reason, created_by, actor_name
    ) values (
      'lots', v_card.history_lot_id, 'STOCK_STAGE',
      jsonb_build_object('etapa', v_card.stage, 'quantidade', v_card.quantity),
      jsonb_build_object(
        'etapa', v_stage, 'quantidade', v_quantity, 'unidade', v_card.unit,
        'peso_preparado_kg', v_prepared, 'descarte_kg', v_waste
      ),
      'Movimentação parcial na esteira de produção', v_actor, v_actor_name
    );
  end if;

  insert into private.production_board_moves (
    id, source_lot_id, card_id, destination_card_id, from_column, to_column,
    from_title, to_title, previous_entered_at, entered_at, intent, actor_id, actor_name
  ) values (
    p_request_id, v_card.history_lot_id, v_card.id, v_destination,
    p_from_column, p_to_column, v_from.title, v_to.title,
    v_card.column_entered_at, v_entered_at, v_intent, v_actor, v_actor_name
  );

  if v_card.stage = 2 and v_stage = 3 then
    foreach v_photo_id in array v_photo_ids loop
      v_name := 'quality/' || v_actor::text || '/' || p_request_id::text || '/' || v_photo_id::text || '.jpg';
      execute 'select to_jsonb(o) from storage.objects o
               where bucket_id = $1 and name = $2'
        into v_object using 'frutalize-receipts', v_name;
      insert into public.private_attachments(
        id, receipt_id, lot_id, board_move_id, object_name, mime_type, size_bytes, created_by
      ) values (
        v_photo_id, null, v_card.history_lot_id, p_request_id, v_name, 'image/jpeg',
        (v_object->'metadata'->>'size')::bigint, v_actor
      );
    end loop;
  end if;
  return private.sealer_stamp_payload(v_destination);
end;
$$;

create function public.move_production_board_card(
  p_request_id uuid, p_card_id uuid, p_from_column uuid, p_to_column uuid,
  p_expected_quantity numeric, p_output jsonb
)
returns jsonb language sql set search_path = '' as $$
  select private.move_production_board_card(
    p_request_id, p_card_id, p_from_column, p_to_column, p_expected_quantity, p_output
  );
$$;

revoke all on function private.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb),
  public.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function private.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb),
  public.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb) to authenticated;
