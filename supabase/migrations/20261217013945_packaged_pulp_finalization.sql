alter table public.products
  add column frozen_shelf_life_days smallint check (frozen_shelf_life_days > 0);

comment on column public.products.frozen_shelf_life_days is
  'Validated shelf life in days for frozen finished pulp. NULL requires an approved expiry date when finalizing the lot.';

create or replace function private.save_catalog(
  p_entity text,
  p_id uuid,
  p_values jsonb,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_table text;
  v_old jsonb;
  v_data jsonb;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_entity is null or p_entity not in ('categories','products','variants','suppliers','locations') then
    raise exception 'Cadastro inválido.';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 240 then
    raise exception 'Informe o motivo da alteração.';
  end if;

  v_table := case p_entity
    when 'variants' then 'item_variants'
    when 'locations' then 'storage_locations'
    else p_entity
  end;

  if p_id is not null then
    execute format(
      'select to_jsonb(t) from public.%I t where id = $1 for update',
      v_table
    ) into v_old using p_id;
    if v_old is null then raise exception 'Cadastro não encontrado.'; end if;
  end if;

  v_data := coalesce(v_old, '{"active":true}'::jsonb) || p_values;
  perform set_config('frutalize.reason', trim(p_reason), true);

  case p_entity
    when 'categories' then
      insert into public.categories(id, name, active)
      values(v_id, trim(v_data->>'name'), (v_data->>'active')::boolean)
      on conflict(id) do update
        set name = excluded.name, active = excluded.active;

    when 'products' then
      insert into public.products(
        id, category_id, name, requires_expiry, has_variants, active, frozen_shelf_life_days
      ) values(
        v_id,
        (v_data->>'category_id')::uuid,
        trim(v_data->>'name'),
        (v_data->>'requires_expiry')::boolean,
        coalesce((v_data->>'has_variants')::boolean, false),
        (v_data->>'active')::boolean,
        case when exists (
          select 1 from public.categories
          where id = (v_data->>'category_id')::uuid
            and lower(trim(name)) = 'polpas prontas'
        ) then (v_data->>'frozen_shelf_life_days')::smallint end
      )
      on conflict(id) do update set
        category_id = excluded.category_id,
        name = excluded.name,
        requires_expiry = excluded.requires_expiry,
        has_variants = excluded.has_variants,
        active = excluded.active,
        frozen_shelf_life_days = excluded.frozen_shelf_life_days;

      if not coalesce((v_data->>'has_variants')::boolean, false) then
        insert into public.item_variants(
          product_id, sku, name, is_default, active
        ) values(
          v_id,
          'ITEM-' || upper(substr(replace(v_id::text, '-', ''), 1, 12)),
          'Padrão',
          true,
          (v_data->>'active')::boolean
        )
        on conflict(product_id) where is_default do update
          set active = excluded.active;
      end if;

    when 'variants' then
      if coalesce((v_old->>'is_default')::boolean, false) then
        raise exception 'A configuração padrão é gerenciada automaticamente.';
      end if;
      if p_id is not null
        and (v_data->>'product_id')::uuid <> (v_old->>'product_id')::uuid
        and exists(select 1 from public.lots where variant_id = p_id)
      then
        raise exception 'Um tamanho com histórico não pode mudar de item.';
      end if;
      if not exists(
        select 1
        from public.products
        where id = (v_data->>'product_id')::uuid and has_variants
      ) then
        raise exception 'Este item recebe entrada direta e não usa tamanhos separados.';
      end if;
      insert into public.item_variants(
        id, product_id, sku, name, unit_weight_kg, is_default, active
      ) values(
        v_id,
        (v_data->>'product_id')::uuid,
        upper(trim(v_data->>'sku')),
        trim(v_data->>'name'),
        nullif(v_data->>'unit_weight_kg', '')::numeric,
        false,
        (v_data->>'active')::boolean
      )
      on conflict(id) do update set
        product_id = excluded.product_id,
        sku = excluded.sku,
        name = excluded.name,
        unit_weight_kg = excluded.unit_weight_kg,
        active = excluded.active;

    when 'suppliers' then
      insert into public.suppliers(
        id, name, cnpj, phone, address, contact_name, active
      ) values(
        v_id,
        trim(v_data->>'name'),
        coalesce(v_data->>'cnpj',''),
        coalesce(v_data->>'phone',''),
        coalesce(v_data->>'address',''),
        coalesce(v_data->>'contact_name',''),
        (v_data->>'active')::boolean
      )
      on conflict(id) do update set
        name = excluded.name,
        cnpj = excluded.cnpj,
        phone = excluded.phone,
        address = excluded.address,
        contact_name = excluded.contact_name,
        active = excluded.active;

    when 'locations' then
      insert into public.storage_locations(id, name, description, active)
      values(
        v_id,
        trim(v_data->>'name'),
        coalesce(v_data->>'description',''),
        (v_data->>'active')::boolean
      )
      on conflict(id) do update set
        name = excluded.name,
        description = excluded.description,
        active = excluded.active;
  end case;

  return v_id;
end;
$$;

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
  v_shelf_life smallint;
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
    select v.unit_weight_kg, p.frozen_shelf_life_days
      into v_package_weight, v_shelf_life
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

    v_expiry := case when v_shelf_life is not null then v_manufactured_on + v_shelf_life
      else nullif(p_output->>'expires_on', '')::date end;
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
