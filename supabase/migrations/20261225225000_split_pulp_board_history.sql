-- Cada lote de polpa pronta mostra só o ramo da esteira que o gerou.
-- O lote da fruta ou do preparo continua com o histórico completo, inclusive
-- as produções parciais irmãs.

create function private.production_board_branch_move_ids(p_lot_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  with recursive finish as (
    select e.source_lot_id, e.production_run_id, e.output_lot_id
    from private.stock_board_events e
    where e.output_lot_id = p_lot_id
  ),
  params as (
    select
      f.source_lot_id,
      f.production_run_id,
      f.output_lot_id,
      exists (
        select 1 from public.lots l
        where l.id = f.source_lot_id and l.preparation_batch_id is not null
      ) as expand_source
    from finish f
  ),
  seed as (
    select m.id, m.card_id, m.destination_card_id, m.entered_at
    from private.production_board_moves m
    join params p on m.source_lot_id = p.source_lot_id
    where m.card_id in (p.production_run_id, p.output_lot_id)
       or m.destination_card_id in (p.production_run_id, p.output_lot_id)
       or m.id in (
         select e.request_id
         from private.stock_board_events e
         where e.production_run_id = p.production_run_id
       )
  ),
  lineage as (
    select s.id, s.card_id, s.destination_card_id, s.entered_at
    from seed s
    union
    select parent.id, parent.card_id, parent.destination_card_id, parent.entered_at
    from lineage child
    join params p on true
    join private.production_board_moves parent
      on parent.source_lot_id = p.source_lot_id
     and parent.destination_card_id = child.card_id
     and parent.id <> child.id
     and (parent.entered_at, parent.id) < (child.entered_at, child.id)
    where child.card_id is distinct from p.source_lot_id
       or p.expand_source
  )
  select coalesce(array_agg(distinct id), '{}'::uuid[])
  from lineage;
$$;

revoke all on function private.production_board_branch_move_ids(uuid)
  from public, anon, authenticated;

create or replace function private.stock_board_history(p_lot_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_source_id uuid;
  v_run_id uuid;
  v_branch_moves uuid[] := '{}'::uuid[];
begin
  perform private.stock_board_actor();
  select e.source_lot_id, e.production_run_id
    into v_source_id, v_run_id
  from private.stock_board_events e
  where e.output_lot_id = p_lot_id;
  if v_source_id is null then
    v_source_id := p_lot_id;
  else
    v_branch_moves := private.production_board_branch_move_ids(p_lot_id);
  end if;
  return (
    with timeline as (
      select l.id, null::smallint as from_stage,
        case when l.preparation_batch_id is not null then 3
             when lower(trim(l.category_name)) = 'polpas prontas'
               and lower(trim(l.location_name)) like 'freezer %' then 5
             else 1 end as to_stage,
        l.created_at as entered_at, null::numeric as seconds,
        coalesce(m.actor_name, s.display_name, 'Usuário não identificado') as actor_name,
        null::uuid as output_lot_id
      from public.inventory_lots l
      left join lateral (
        select actor_name from public.stock_movements
        where lot_id = l.id and kind in ('receipt', 'production_output', 'preparation_output')
        order by created_at, id limit 1
      ) m on true
      left join public.staff_members s on s.user_id = l.created_by
      where l.id = v_source_id and (
        lower(trim(l.category_name)) in ('frutas', 'frutas recebidas')
        or (lower(trim(l.category_name)) = 'polpas prontas'
          and lower(trim(l.location_name)) like 'freezer %')
      )
      union all
      select e.request_id, e.from_stage, e.to_stage, e.entered_at,
        extract(epoch from e.entered_at - e.previous_entered_at),
        e.actor_name, e.output_lot_id
      from private.stock_board_events e
      where e.source_lot_id = v_source_id
        and (
          v_run_id is null
          or e.request_id = any(v_branch_moves)
          or e.production_run_id is not distinct from v_run_id
          or e.output_lot_id is not distinct from p_lot_id
          or (
            cardinality(v_branch_moves) = 0
            and e.production_run_id is null
            and e.output_lot_id is null
          )
        )
      union all
      select r.id, null, 4, r.created_at, null,
        coalesce(m.actor_name, 'Usuário não identificado'), null
      from public.production_runs r
      join public.production_inputs i on i.production_run_id = r.id
      join public.stock_movements m on m.id = i.movement_id
      where i.source_lot_id = v_source_id
        and (v_run_id is null or r.id = v_run_id)
        and not exists (
          select 1 from private.stock_board_events e
          where e.production_run_id = r.id and e.to_stage = 4
        )
      union all
      select e.id, 5, null, e.exited_at, e.seconds, e.actor_name, e.lot_id
      from private.stock_board_frozen_exit e
      where e.history_lot_id = v_source_id
        and (v_run_id is null or e.lot_id = p_lot_id)
    )
    select coalesce(jsonb_agg(to_jsonb(t) order by t.entered_at desc, t.id), '[]')
    from timeline t
  );
end;
$$;

create or replace function private.production_board_history(p_lot_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_source_id uuid;
  v_run_id uuid;
  v_branch_moves uuid[] := '{}'::uuid[];
begin
  perform private.stock_board_actor();
  select e.source_lot_id, e.production_run_id
    into v_source_id, v_run_id
  from private.stock_board_events e
  where e.output_lot_id = p_lot_id;
  if v_source_id is null then
    v_source_id := p_lot_id;
  else
    v_branch_moves := private.production_board_branch_move_ids(p_lot_id);
  end if;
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
        and (v_run_id is null or m.id = any(v_branch_moves))
    )
    select coalesce(jsonb_agg(to_jsonb(t) order by t.entered_at desc, t.id), '[]') from timeline t
  );
end;
$$;
