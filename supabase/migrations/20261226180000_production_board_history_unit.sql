-- O histórico da esteira precisa da unidade do cartão movimentado.
-- A polpa pronta fica em pct, mas frutas, preparo e aguardando produção
-- continuam na unidade daquela etapa (kg depois do peso da balança).

create function private.production_board_history_unit(
  p_from_stage smallint,
  p_to_stage smallint,
  p_event_id uuid,
  p_output_lot_id uuid
) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
        when p_from_stage = 5 then frozen.unit
        when p_from_stage = 4 then run_input.unit
        when p_from_stage = 3 then coalesce(
          dest_input.unit,
          case
            when allocation.prepared_weight_kg is not null then 'kg'
          end,
          source.unit
        )
        else source.unit
      end
      from private.production_board_moves m
      join public.lots source on source.id = m.source_lot_id
      left join public.lots frozen on frozen.id = m.card_id
      left join private.production_board_allocations allocation
        on allocation.id = m.card_id
      left join lateral (
        select i.unit
        from public.production_inputs i
        where i.production_run_id = m.card_id
        order by i.created_at, i.id
        limit 1
      ) run_input on true
      left join lateral (
        select i.unit
        from public.production_inputs i
        where i.production_run_id = m.destination_card_id
        order by i.created_at, i.id
        limit 1
      ) dest_input on true
      where m.id = p_event_id
    ),
    (
      select case
        when p_from_stage = 5 or p_to_stage is null then frozen.unit
        when p_from_stage = 4 then run_input.unit
        when p_from_stage = 3 then coalesce(run_input.unit, source.unit)
        else source.unit
      end
      from private.stock_board_events e
      join public.lots source on source.id = e.source_lot_id
      left join public.lots frozen
        on frozen.id = coalesce(p_output_lot_id, e.output_lot_id)
      left join lateral (
        select i.unit
        from public.production_inputs i
        where i.production_run_id = e.production_run_id
        order by i.created_at, i.id
        limit 1
      ) run_input on true
      where e.request_id = p_event_id
    ),
    (
      select l.unit
      from public.lots l
      where l.id = coalesce(p_output_lot_id, p_event_id)
    )
  );
$$;

revoke all on function private.production_board_history_unit(smallint, smallint, uuid, uuid)
  from public, anon, authenticated;

create or replace function private.production_board_history_with_quantity(p_lot_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    entry.event || jsonb_build_object(
      'quantity', coalesce(
        nullif(move.intent->>3, '')::numeric,
        case when jsonb_array_length(change.intent) = 4
          then (change.intent->>3)::numeric end
      ),
      'unit', private.production_board_history_unit(
        (entry.event->>'from_stage')::smallint,
        (entry.event->>'to_stage')::smallint,
        (entry.event->>'id')::uuid,
        (entry.event->>'output_lot_id')::uuid
      ),
      'prepared_weight_kg', nullif(move.intent->4->>'prepared_weight_kg', '')::numeric,
      'input_weight_kg', nullif(move.intent->4->>'input_weight_kg', '')::numeric,
      'waste_weight_kg', nullif(move.intent->4->>'waste_weight_kg', '')::numeric,
      'photo_ids', coalesce(move.intent->4->'photo_ids', '[]'::jsonb)
    ) order by entry.position
  ), '[]'::jsonb)
  from jsonb_array_elements(private.production_board_history(p_lot_id))
    with ordinality as entry(event, position)
  left join private.production_board_moves move
    on move.id = (entry.event->>'id')::uuid
  left join private.stock_board_events change
    on change.request_id = (entry.event->>'id')::uuid;
$$;
