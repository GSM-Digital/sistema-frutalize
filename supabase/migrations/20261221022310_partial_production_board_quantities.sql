-- Cada parcela do lote pode ocupar uma etapa diferente. O saldo físico continua
-- em lots e só diminui quando a produção efetivamente consome a fruta.
create table private.production_board_allocations (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.lots(id),
  stage smallint not null check (stage in (2, 3)),
  quantity numeric(14,3) not null check (quantity >= 0),
  column_id uuid references private.production_board_columns(id),
  entered_at timestamptz not null default now()
);
create index production_board_allocations_lot_idx
  on private.production_board_allocations (lot_id) where quantity > 0;
alter table private.production_board_allocations enable row level security;
revoke all on private.production_board_allocations from public, anon, authenticated;

-- Preserve positions of cards that were already in preparation or awaiting production.
insert into private.production_board_allocations (lot_id, stage, quantity, column_id, entered_at)
select c.history_lot_id, c.stage, c.quantity, c.column_id, c.column_entered_at
from private.production_board_cards c where c.stage in (2, 3) and c.quantity > 0;

create function private.guard_production_board_balance() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.quantity < coalesce((
    select sum(a.quantity) from private.production_board_allocations a
    where a.lot_id = new.id and a.quantity > 0
  ), 0) then
    raise exception 'Parte deste lote está reservada na esteira de produção.';
  end if;
  return new;
end;
$$;

create function private.production_board_history_with_quantity(p_lot_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    entry.event || jsonb_build_object(
      'quantity', coalesce(
        nullif(move.intent->>3, '')::numeric,
        case when jsonb_array_length(change.intent) = 4
          then (change.intent->>3)::numeric end
      )
    ) order by entry.position
  ), '[]'::jsonb)
  from jsonb_array_elements(private.production_board_history(p_lot_id))
    with ordinality as entry(event, position)
  left join private.production_board_moves move
    on move.id = (entry.event->>'id')::uuid
  left join private.stock_board_events change
    on change.request_id = (entry.event->>'id')::uuid;
$$;

create or replace function public.production_board_history(p_lot_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select private.production_board_history_with_quantity(p_lot_id);
$$;
revoke all on function private.production_board_history_with_quantity(uuid)
  from public, anon, authenticated;
grant execute on function private.production_board_history_with_quantity(uuid)
  to authenticated;
create trigger lots_guard_production_board_balance
  before update of quantity on public.lots for each row
  execute function private.guard_production_board_balance();
revoke all on function private.guard_production_board_balance() from public, anon, authenticated;

create or replace view private.stock_board_cards with (security_invoker = true) as
select l.id, l.id as history_lot_id, l.id as detail_lot_id,
  null::uuid as production_id, l.code, l.product_name, l.location_name,
  l.expires_on, (l.quantity - coalesce(a.quantity, 0))::numeric(14,3) as quantity,
  l.unit, 1::integer as stage, l.created_at as entered_at,
  true as can_move, true as can_return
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
  l.expires_on, a.quantity, l.unit, a.stage::integer, a.entered_at,
  true, l.preparation_batch_id is null
from private.production_board_allocations a
join public.inventory_lots l on l.id = a.lot_id
where a.quantity > 0
union all
select l.id, l.id, l.id, null::uuid, l.code, l.product_name,
  l.location_name, l.expires_on, l.quantity, l.unit, 3,
  l.created_at, true, false
from public.inventory_lots l
where l.preparation_batch_id is not null and l.quantity > 0
  and not exists (
    select 1 from private.production_board_allocations a where a.lot_id = l.id
  )
union all
select id, source_lot_id, source_lot_id, id, code, product_name,
  null, null, quantity, unit, 4, entered_at, can_finish, false
from private.stock_board_runs
union all
select id, history_lot_id, id, null, code, product_name, location_name,
  expires_on, quantity, unit, 5, entered_at, false, false
from private.stock_board_frozen where quantity > 0;

create or replace view private.production_board_cards with (security_invoker = true) as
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

create or replace function private.fruit_is_in_stock(p_lot_id uuid, p_quantity numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_manage_inventory() and p_quantity > coalesce((
    select sum(a.quantity) from private.production_board_allocations a
    where a.lot_id = p_lot_id and a.quantity > 0
  ), 0);
$$;

-- The older RPC resolves a single parcel and delegates to the same board rules.
-- A split lot with multiple parcels must use the card identifier in the board.
create function private.move_stock_board_compat(
  p_request_id uuid, p_lot_id uuid, p_production_id uuid,
  p_from_stage smallint, p_to_stage smallint, p_expected_quantity numeric, p_output jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_card private.production_board_cards;
  v_saved private.production_board_moves;
  v_target uuid;
  v_count integer;
begin
  perform private.stock_board_actor();
  select * into v_saved from private.production_board_moves where id = p_request_id;
  if found then
    perform private.move_production_board_card(
      p_request_id, v_saved.card_id, v_saved.from_column, v_saved.to_column,
      p_expected_quantity, p_output
    );
    return v_saved.destination_card_id;
  end if;
  select count(*), (array_agg(c.id))[1] into v_count, v_card.id
  from private.production_board_cards c
  where c.history_lot_id = p_lot_id and c.stage = p_from_stage
    and (p_production_id is null or c.production_id = p_production_id);
  if v_count <> 1 then
    raise exception 'O lote mudou de etapa ou possui parcelas diferentes. Atualize o quadro.';
  end if;
  select * into v_card from private.production_board_cards where id = v_card.id;
  select id into v_target from private.production_board_columns
  where stage = p_to_stage and is_default;
  if not found then raise exception 'Escolha uma etapa válida.'; end if;
  perform private.move_production_board_card(
    p_request_id, v_card.id, v_card.column_id, v_target,
    p_expected_quantity, p_output
  );
  select destination_card_id into v_target
  from private.production_board_moves where id = p_request_id;
  return v_target;
end;
$$;

create or replace function public.move_stock_board(
  p_request_id uuid, p_lot_id uuid, p_production_id uuid,
  p_from_stage smallint, p_to_stage smallint, p_expected_quantity numeric, p_output jsonb
) returns uuid language sql set search_path = '' as $$
  select private.move_stock_board_compat(
    p_request_id, p_lot_id, p_production_id,
    p_from_stage, p_to_stage, p_expected_quantity, p_output
  );
$$;
revoke all on function private.move_stock_board_compat(uuid, uuid, uuid, smallint, smallint, numeric, jsonb)
  from public, anon, authenticated;
grant execute on function private.move_stock_board_compat(uuid, uuid, uuid, smallint, smallint, numeric, jsonb)
  to authenticated;

create or replace function private.move_production_board_card(
  p_request_id uuid, p_card_id uuid, p_from_column uuid, p_to_column uuid,
  p_expected_quantity numeric, p_output jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor_name text := private.stock_board_actor();
  v_saved private.production_board_moves;
  v_card private.production_board_cards;
  v_from private.production_board_columns;
  v_to private.production_board_columns;
  v_allocation private.production_board_allocations;
  v_stage smallint := 1;
  v_destination uuid := p_card_id;
  v_quantity numeric;
  v_production_id uuid;
  v_entered_at timestamptz;
  v_intent jsonb := jsonb_build_array(p_card_id, p_from_column, p_to_column, p_expected_quantity, p_output);
begin
  if p_request_id is null or p_card_id is null or p_from_column is null
    or p_from_column is not distinct from p_to_column
  then raise exception 'Escolha outra coluna para movimentar o lote.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_saved from private.production_board_moves where id = p_request_id;
  if found then
    if v_saved.actor_id <> auth.uid() or v_saved.intent is distinct from v_intent
    then raise exception 'Esta movimentação já foi registrada.'; end if;
    return;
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
        (id, lot_id, stage, quantity, column_id, entered_at)
      select l.id, l.id, 3, l.quantity, p_from_column, l.created_at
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

  v_quantity := coalesce(p_expected_quantity, v_card.quantity);
  if v_card.stage < 4 and (
    v_quantity <= 0 or v_quantity > v_card.quantity or
    v_quantity <> round(v_quantity, 3) or
    (v_card.unit in ('un', 'pct', 'cx') and v_quantity <> trunc(v_quantity))
  ) then raise exception 'Informe uma quantidade válida dentro do saldo desta etapa.'; end if;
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
    update private.production_board_allocations
    set quantity = quantity - v_quantity where id = v_card.id;
    v_production_id := private.start_production(
      p_request_id, v_card.history_lot_id, v_quantity, now()
    );
    update public.production_runs set operational_status = 'in_progress'
    where id = v_production_id;
    v_destination := v_production_id;
  elsif v_card.stage = 1 then
    insert into private.production_board_allocations
      (lot_id, stage, quantity, column_id, entered_at)
    values (v_card.history_lot_id, v_stage, v_quantity, p_to_column, v_entered_at)
    returning id into v_destination;
  elsif v_stage = 1 then
    update private.production_board_allocations
    set quantity = quantity - v_quantity where id = v_card.id;
    v_destination := v_card.history_lot_id;
  elsif v_quantity = v_card.quantity then
    update private.production_board_allocations
    set stage = v_stage, column_id = p_to_column, entered_at = v_entered_at
    where id = v_card.id;
  else
    update private.production_board_allocations
    set quantity = quantity - v_quantity where id = v_card.id;
    insert into private.production_board_allocations
      (lot_id, stage, quantity, column_id, entered_at)
    values (v_card.history_lot_id, v_stage, v_quantity, p_to_column, v_entered_at)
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
      auth.uid(), v_actor_name
    );
    insert into public.audit_events (
      entity, record_id, action, before_data, after_data, reason, created_by, actor_name
    ) values (
      'lots', v_card.history_lot_id, 'STOCK_STAGE',
      jsonb_build_object('etapa', v_card.stage, 'quantidade', v_card.quantity),
      jsonb_build_object('etapa', v_stage, 'quantidade', v_quantity, 'unidade', v_card.unit),
      'Movimentação parcial na esteira de produção', auth.uid(), v_actor_name
    );
  end if;

  insert into private.production_board_moves (
    id, source_lot_id, card_id, destination_card_id, from_column, to_column,
    from_title, to_title, previous_entered_at, entered_at, intent, actor_id, actor_name
  ) values (
    p_request_id, v_card.history_lot_id, v_card.id, v_destination,
    p_from_column, p_to_column, v_from.title, v_to.title,
    v_card.column_entered_at, v_entered_at, v_intent, auth.uid(), v_actor_name
  );
end;
$$;
