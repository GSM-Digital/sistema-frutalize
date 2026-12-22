-- Iniciar produção depois do preparo consome o peso da balança.
-- Em lotes kg/g, a parcela em Aguardando produção já está nesse peso líquido;
-- converter de novo pelo saldo bruto (ex.: 5 kg) fazia 3 kg parecer maior que o saldo.
create or replace function private.move_production_board_card(
  p_request_id uuid, p_card_id uuid, p_from_column uuid, p_to_column uuid,
  p_expected_quantity numeric, p_output jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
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
end;
$$;
