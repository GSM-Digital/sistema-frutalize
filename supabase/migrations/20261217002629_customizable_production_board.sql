create function private.fruit_is_in_stock(p_lot_id uuid, p_quantity numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_manage_inventory() and coalesce((
    select e.to_stage = 1 or (e.to_stage >= 4 and p_quantity > 0)
    from private.stock_board_events e
    where e.source_lot_id = p_lot_id
    order by e.entered_at desc, e.request_id desc limit 1
  ), true);
$$;

create view public.available_inventory_lots with (security_invoker = true) as
select l.* from public.inventory_lots l
where lower(trim(l.category_name)) not in ('frutas', 'frutas recebidas')
  or (l.origin = 'supplier' and l.preparation_batch_id is null
    and private.fruit_is_in_stock(l.id, l.quantity));

revoke all on function private.fruit_is_in_stock(uuid, numeric) from public, anon;
grant execute on function private.fruit_is_in_stock(uuid, numeric) to authenticated;
revoke all on public.available_inventory_lots from public, anon, authenticated;
grant select on public.available_inventory_lots to authenticated;

create table private.production_board_columns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 60),
  stage smallint not null check (stage between 2 and 5),
  position integer not null check (position > 0) unique deferrable,
  is_default boolean not null default false
);

create unique index production_board_default_stage
  on private.production_board_columns (stage) where is_default;

insert into private.production_board_columns (title, stage, position, is_default) values
  ('Preparação', 2, 1, true),
  ('Aguardando produção', 3, 2, true),
  ('Produção', 4, 3, true),
  ('Estoque congelado', 5, 4, true);

create table private.production_board_moves (
  id uuid primary key,
  source_lot_id uuid not null references public.lots(id),
  card_id uuid not null,
  destination_card_id uuid not null,
  from_column uuid not null references private.production_board_columns(id),
  to_column uuid references private.production_board_columns(id),
  from_title text not null,
  to_title text,
  previous_entered_at timestamptz not null,
  entered_at timestamptz not null check (entered_at >= previous_entered_at),
  intent jsonb not null,
  actor_id uuid not null,
  actor_name text not null,
  check (from_column is distinct from to_column)
);

create index production_board_moves_destination
  on private.production_board_moves (destination_card_id, entered_at desc, id desc);
create index production_board_moves_source on private.production_board_moves (source_lot_id);

alter table private.production_board_columns enable row level security;
alter table private.production_board_moves enable row level security;
revoke all on private.production_board_columns, private.production_board_moves
  from public, anon, authenticated;

create view private.production_board_cards with (security_invoker = true) as
select c.*, coalesce(move.to_column, col.id) as column_id,
  coalesce(move.entered_at, c.entered_at) as column_entered_at
from private.stock_board_cards c
join private.production_board_columns col on col.stage = c.stage and col.is_default
left join lateral (
  select m.to_column, m.entered_at from private.production_board_moves m
  join private.production_board_columns target on target.id = m.to_column
  where m.destination_card_id = c.id and target.stage = c.stage and m.entered_at >= c.entered_at
  order by m.entered_at desc, m.id desc limit 1
) move on true;

create view private.production_board_frozen_exits with (security_invoker = true) as
select e.id, coalesce(move.to_column, col.id) as column_id, move.to_title as column_title,
  coalesce(extract(epoch from e.exited_at - move.entered_at), e.seconds) as seconds
from private.stock_board_frozen_exit e
join private.stock_board_frozen f on f.id = e.lot_id
join private.production_board_columns col on col.stage = 5 and col.is_default
left join lateral (
  select m.to_column, m.entered_at, m.to_title from private.production_board_moves m
  join private.production_board_columns target on target.id = m.to_column
  where m.destination_card_id = f.id and target.stage = 5
    and m.entered_at between f.entered_at and e.exited_at
  order by m.entered_at desc, m.id desc limit 1
) move on true;

revoke all on private.production_board_cards, private.production_board_frozen_exits
  from public, anon, authenticated;

create function private.production_board_snapshot()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.stock_board_actor();
  return (
    with visits as (
      select from_column as column_id,
        extract(epoch from entered_at - previous_entered_at) as seconds
      from private.production_board_moves
      union all
      select col.id, extract(epoch from e.entered_at - e.previous_entered_at)
      from private.stock_board_events e
      join private.production_board_columns col on col.stage = e.from_stage and col.is_default
      where not exists (select 1 from private.production_board_moves m where m.id = e.request_id)
      union all
      select column_id, seconds from private.production_board_frozen_exits
    ), stats as (
      select column_id, count(*) as samples, round(avg(seconds)) as average_seconds
      from visits group by column_id
    )
    select jsonb_build_object(
      'server_time', floor(extract(epoch from statement_timestamp()) * 1000),
      'columns', (select jsonb_agg(to_jsonb(c) order by c.position) from private.production_board_columns c),
      'cards', coalesce((select jsonb_agg(
        (to_jsonb(c) - 'column_entered_at') || jsonb_build_object('entered_at', c.column_entered_at)
        order by c.column_entered_at, c.id
      ) from private.production_board_cards c), '[]'),
      'stats', coalesce((select jsonb_agg(to_jsonb(s)) from stats s), '[]')
    )
  );
end;
$$;

create function private.production_board_history(p_lot_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_source_id uuid;
begin
  perform private.stock_board_actor();
  select coalesce(e.source_lot_id, p_lot_id) into v_source_id
  from public.lots l left join private.stock_board_events e on e.output_lot_id = l.id
  where l.id = p_lot_id;
  return (
    with timeline as (
      select event.id, event.from_stage, event.to_stage, event.entered_at,
        coalesce(exit.seconds, event.seconds) as seconds, event.actor_name, event.output_lot_id,
        exit.column_title as from_column_title, null::text as to_column_title
      from jsonb_to_recordset(private.stock_board_history(p_lot_id)) as event(
        id uuid, from_stage smallint, to_stage smallint, entered_at timestamptz,
        seconds numeric, actor_name text, output_lot_id uuid
      )
      left join private.production_board_frozen_exits exit on exit.id = event.id
      where not exists (select 1 from private.production_board_moves m where m.id = event.id)
      union all
      select m.id, origin.stage, coalesce(target.stage, 1), m.entered_at,
        extract(epoch from m.entered_at - m.previous_entered_at), m.actor_name, e.output_lot_id,
        m.from_title, m.to_title
      from private.production_board_moves m
      join private.production_board_columns origin on origin.id = m.from_column
      left join private.production_board_columns target on target.id = m.to_column
      left join private.stock_board_events e on e.request_id = m.id
      where m.source_lot_id = v_source_id
    )
    select coalesce(jsonb_agg(to_jsonb(t) order by t.entered_at desc, t.id), '[]') from timeline t
  );
end;
$$;

create function private.save_production_board_column(
  p_column_id uuid, p_title text, p_stage smallint, p_target_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_position integer;
  v_target_position integer;
begin
  perform private.stock_board_actor();
  perform pg_advisory_xact_lock(hashtextextended('production_board_columns', 0));
  if p_target_id is null and (p_title is null or char_length(trim(p_title)) not between 1 and 60) then
    raise exception 'Informe um título com até 60 caracteres.';
  end if;

  if p_column_id is null then
    if p_stage is null or p_stage not between 2 and 5 or p_target_id is not null then
      raise exception 'Selecione a etapa de produção desta coluna.';
    end if;
    insert into private.production_board_columns (title, stage, position)
    select trim(p_title), p_stage, coalesce(max(position), 0) + 1
    from private.production_board_columns;
    return;
  end if;

  select position into v_position from private.production_board_columns where id = p_column_id;
  if not found then raise exception 'Esta coluna não foi encontrada.'; end if;
  if p_target_id is null then
    update private.production_board_columns set title = trim(p_title) where id = p_column_id;
    return;
  end if;
  select position into v_target_position from private.production_board_columns where id = p_target_id;
  if not found then raise exception 'A coluna de destino não foi encontrada.'; end if;
  if v_position = v_target_position then return; end if;

  update private.production_board_columns
  set position = case when id = p_column_id then v_target_position
                      when v_position < v_target_position then position - 1
                      else position + 1 end
  where position between least(v_position, v_target_position) and greatest(v_position, v_target_position);
end;
$$;

create function private.move_production_board_card(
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
  v_stage smallint := 1;
  v_destination uuid := p_card_id;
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

  -- Lock the underlying lot or order before checking its current placement.
  select * into v_from from private.production_board_columns where id = p_from_column;
  if not found then raise exception 'Esta coluna não foi encontrada.'; end if;
  if v_from.stage = 4 then
    perform 1 from public.production_runs where id = p_card_id for update;
  else
    perform 1 from public.lots where id = p_card_id for update;
  end if;
  select * into v_card from private.production_board_cards
  where id = p_card_id and column_id = p_from_column;
  if not found then raise exception 'O lote mudou de coluna ou saiu do estoque. Atualize o quadro.'; end if;

  if p_to_column is not null then
    select * into v_to from private.production_board_columns where id = p_to_column;
    if not found then raise exception 'A coluna de destino não foi encontrada.'; end if;
    v_stage := v_to.stage;
  end if;

  if v_stage <> v_card.stage then
    v_destination := private.move_stock_board(
      p_request_id, v_card.history_lot_id, v_card.production_id,
      v_card.stage::smallint, v_stage, p_expected_quantity, p_output
    );
    select entered_at into v_entered_at from private.stock_board_events where request_id = p_request_id;
  else
    v_entered_at := clock_timestamp();
  end if;

  insert into private.production_board_moves (
    id, source_lot_id, card_id, destination_card_id, from_column, to_column,
    from_title, to_title, previous_entered_at, entered_at, intent, actor_id, actor_name
  ) values (
    p_request_id, v_card.history_lot_id, v_card.id, v_destination, p_from_column, p_to_column,
    v_from.title, v_to.title, v_card.column_entered_at, v_entered_at, v_intent, auth.uid(), v_actor_name
  );
end;
$$;

create function public.production_board_snapshot()
returns jsonb language sql stable set search_path = '' as $$
  select private.production_board_snapshot();
$$;

create function public.production_board_history(p_lot_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select private.production_board_history(p_lot_id);
$$;

create function public.save_production_board_column(
  p_column_id uuid, p_title text, p_stage smallint, p_target_id uuid
)
returns void language sql set search_path = '' as $$
  select private.save_production_board_column(p_column_id, p_title, p_stage, p_target_id);
$$;

create function public.move_production_board_card(
  p_request_id uuid, p_card_id uuid, p_from_column uuid, p_to_column uuid,
  p_expected_quantity numeric, p_output jsonb
)
returns void language sql set search_path = '' as $$
  select private.move_production_board_card(
    p_request_id, p_card_id, p_from_column, p_to_column, p_expected_quantity, p_output
  );
$$;

revoke all on function private.production_board_snapshot(), private.production_board_history(uuid),
  private.save_production_board_column(uuid, text, smallint, uuid),
  private.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb),
  public.production_board_snapshot(), public.production_board_history(uuid),
  public.save_production_board_column(uuid, text, smallint, uuid),
  public.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb) from public, anon;
grant execute on function private.production_board_snapshot(), private.production_board_history(uuid),
  private.save_production_board_column(uuid, text, smallint, uuid),
  private.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb),
  public.production_board_snapshot(), public.production_board_history(uuid),
  public.save_production_board_column(uuid, text, smallint, uuid),
  public.move_production_board_card(uuid, uuid, uuid, uuid, numeric, jsonb) to authenticated;
