-- Descarte de embalagens na finalização e pacote secundário com 10 unidades de 100g.

alter table public.production_runs
  add column if not exists discarded_packaging integer not null default 0,
  add column if not exists bundle_packaging_quantity integer,
  add column if not exists discarded_bundle_packaging integer not null default 0;

alter table public.production_runs
  drop constraint if exists production_runs_discarded_packaging_check;
alter table public.production_runs
  add constraint production_runs_discarded_packaging_check
  check (discarded_packaging >= 0 and discarded_packaging <= 999999999);

alter table public.production_runs
  drop constraint if exists production_runs_bundle_packaging_quantity_check;
alter table public.production_runs
  add constraint production_runs_bundle_packaging_quantity_check
  check (
    bundle_packaging_quantity is null
    or (bundle_packaging_quantity >= 0 and bundle_packaging_quantity <= 999999999)
  );

alter table public.production_runs
  drop constraint if exists production_runs_discarded_bundle_packaging_check;
alter table public.production_runs
  add constraint production_runs_discarded_bundle_packaging_check
  check (
    discarded_bundle_packaging >= 0
    and discarded_bundle_packaging <= 999999999
  );

create or replace function private.is_bundle_10x100g_package(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'))
      = 'pacote com 10 unidades de 100g'
    or (
      lower(coalesce(p_name, '')) ~ '(^|[^0-9])10([^0-9]|$)'
      and lower(coalesce(p_name, '')) ~ '100\s*g'
      and lower(coalesce(p_name, '')) ~ '(pacote|fardo|embalag)'
    );
$$;

create or replace function private.is_primary_100g_packaging(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    not private.is_bundle_10x100g_package(p_name)
    and (
      lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'))
        in ('pacote 100g', 'pacote 100 g', 'pacotes de 100g', 'pacotes de 100 g')
      or (
        lower(coalesce(p_name, '')) ~ '100\s*g'
        and lower(coalesce(p_name, '')) ~ '(pacote|embalag|saquinho)'
      )
    );
$$;

create or replace function private.ensure_bundle_10x100g_packaging()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
begin
  select id into v_category_id
  from public.categories
  where lower(trim(name)) in ('embalagens', 'embalagem')
  order by active desc, created_at, id
  limit 1;

  if v_category_id is null then
    select c.id into v_category_id
    from public.categories c
    where lower(c.name) like '%embalag%'
    order by c.active desc, c.created_at, c.id
    limit 1;
  end if;

  if v_category_id is null then
    insert into public.categories(name, active)
    values ('Embalagens', true)
    returning id into v_category_id;
  end if;

  select id into v_product_id
  from public.products
  where lower(trim(name)) = 'pacote com 10 unidades de 100g'
  order by active desc, created_at, id
  limit 1;

  if v_product_id is null then
    insert into public.products(
      category_id, name, requires_expiry, has_variants, active, default_purchase_unit
    ) values (
      v_category_id,
      'Pacote com 10 unidades de 100g',
      false,
      false,
      true,
      'pct'
    )
    returning id into v_product_id;
  else
    update public.products
    set active = true,
        requires_expiry = false,
        default_purchase_unit = coalesce(default_purchase_unit, 'pct')
    where id = v_product_id
      and (
        not active
        or requires_expiry
        or default_purchase_unit is null
      );
  end if;

  insert into public.item_variants(
    product_id, sku, name, is_default, active, unit_weight_kg
  ) values (
    v_product_id,
    'ITEM-' || upper(substr(replace(v_product_id::text, '-', ''), 1, 12)),
    'Padrão',
    true,
    true,
    1.0
  )
  on conflict (product_id) where is_default do update
    set active = true,
        unit_weight_kg = coalesce(public.item_variants.unit_weight_kg, 1.0);

  select id into v_variant_id
  from public.item_variants
  where product_id = v_product_id and is_default
  limit 1;

  return v_variant_id;
end;
$$;

select set_config(
  'frutalize.reason',
  'Cadastro da embalagem Pacote com 10 unidades de 100g',
  false
);
select private.ensure_bundle_10x100g_packaging();

create or replace function private.consume_variant_stock(
  p_run public.production_runs,
  p_variant_id uuid,
  p_needed numeric,
  p_reason text,
  p_operated_at timestamptz,
  p_actor_name text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_needed numeric := p_needed;
  v_remaining numeric;
  v_take numeric;
  v_unit text;
  v_available numeric := 0;
  v_lot public.lots;
  v_movement_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_input_name text;
  v_variant public.item_variants;
  v_product public.products;
begin
  if v_needed is null or v_needed <= 0 then
    return;
  end if;
  select * into v_variant from public.item_variants where id = p_variant_id;
  select * into v_product from public.products where id = v_variant.product_id;
  v_input_name := case
    when v_variant.is_default then v_product.name
    else v_product.name || ' · ' || v_variant.name
  end;
  v_remaining := v_needed;

  for v_lot in
    select *
    from public.lots
    where variant_id = p_variant_id
      and quantity > 0
      and (expires_on is null or expires_on >= v_today)
    order by expires_on nulls last, received_at, id
    for update
  loop
    if v_unit is null then
      v_unit := v_lot.unit;
    elsif v_unit is distinct from v_lot.unit then
      raise exception 'Os lotes de % usam unidades diferentes. Unifique o estoque antes de produzir.', v_input_name;
    end if;
    v_available := v_available + v_lot.quantity;
    if v_remaining <= 0 then
      continue;
    end if;
    v_take := least(v_lot.quantity, v_remaining);
    if v_lot.unit in ('un', 'pct', 'cx') and v_take <> trunc(v_take) then
      raise exception 'A quantidade de % precisa ser inteira para a unidade do estoque.', v_input_name;
    end if;
    update public.lots
    set quantity = quantity - v_take
    where id = v_lot.id;
    insert into public.stock_movements (
      request_id, lot_id, kind, quantity, balance_after, reason, operated_at, actor_name
    ) values (
      gen_random_uuid(),
      v_lot.id,
      'production_input',
      -v_take,
      v_lot.quantity - v_take,
      left(p_reason, 240),
      coalesce(p_operated_at, now()),
      p_actor_name
    ) returning id into v_movement_id;
    insert into public.production_inputs (
      production_run_id, source_lot_id, movement_id, quantity, unit, input_cost
    ) values (
      p_run.id,
      v_lot.id,
      v_movement_id,
      v_take,
      v_lot.unit,
      round(v_lot.unit_cost * v_take, 2)
    );
    v_remaining := round(v_remaining - v_take, 3);
  end loop;

  if v_unit in ('un', 'pct', 'cx') and v_needed <> trunc(v_needed) then
    raise exception 'A quantidade de % precisa ser inteira para a unidade do estoque.', v_input_name;
  end if;
  if v_remaining > 0 then
    raise exception 'Estoque insuficiente de % para esta produção. Necessário: %. Disponível: %.',
      v_input_name,
      trim(to_char(v_needed, 'FM999999990.999')),
      trim(to_char(v_available, 'FM999999990.999'));
  end if;
end;
$$;

create or replace function private.consume_product_inputs(
  p_production_id uuid,
  p_variant_id uuid,
  p_quantity numeric,
  p_operated_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.production_runs;
  v_variant public.item_variants;
  v_product public.products;
  v_recipe record;
  v_needed numeric;
  v_used numeric;
  v_discarded numeric;
  v_actor_name text;
  v_has_variant_recipe boolean;
  v_input_name text;
  v_claimed uuid;
  v_bundle_variant uuid;
  v_bundle_needed numeric;
  v_seen_bundle boolean := false;
  v_reason text;
begin
  if p_production_id is null or p_variant_id is null or p_quantity is null or p_quantity <= 0 then
    raise exception 'Não foi possível calcular os insumos da produção.';
  end if;

  insert into private.product_input_consumptions (production_run_id)
  values (p_production_id)
  on conflict (production_run_id) do nothing
  returning production_run_id into v_claimed;
  if v_claimed is null then
    return;
  end if;

  select * into v_run from public.production_runs where id = p_production_id;
  if not found then
    raise exception 'Produção não encontrada.';
  end if;
  select * into v_variant from public.item_variants where id = p_variant_id;
  if not found or v_variant.product_id is null then
    raise exception 'Produto final indisponível.';
  end if;
  select * into v_product from public.products where id = v_variant.product_id;
  if not found then
    raise exception 'Produto final indisponível.';
  end if;

  select exists (
    select 1
    from public.product_inputs
    where product_id = v_product.id
      and variant_id = p_variant_id
      and active
  ) into v_has_variant_recipe;

  select display_name into v_actor_name
  from public.staff_members
  where user_id = auth.uid();
  v_actor_name := coalesce(
    v_actor_name,
    (select display_name from public.staff_members where user_id = v_run.created_by),
    'Produção'
  );

  for v_recipe in
    select
      recipe.input_variant_id,
      recipe.quantity_per_unit,
      product.name as product_name,
      variant.name as variant_name,
      variant.is_default
    from public.product_inputs recipe
    join public.item_variants variant on variant.id = recipe.input_variant_id
    join public.products product on product.id = variant.product_id
    where recipe.product_id = v_product.id
      and recipe.active
      and (
        (v_has_variant_recipe and recipe.variant_id = p_variant_id)
        or (not v_has_variant_recipe and recipe.variant_id is null)
      )
    order by product.name, variant.name, recipe.id
  loop
    v_input_name := case
      when v_recipe.is_default then v_recipe.product_name
      else v_recipe.product_name || ' · ' || v_recipe.variant_name
    end;
    if private.is_bundle_10x100g_package(v_recipe.product_name)
      or private.is_bundle_10x100g_package(v_recipe.variant_name)
      or private.is_bundle_10x100g_package(v_input_name)
    then
      v_seen_bundle := true;
      v_used := coalesce(
        v_run.bundle_packaging_quantity,
        floor(p_quantity / 10)
      );
      v_discarded := coalesce(v_run.discarded_bundle_packaging, 0);
      v_needed := v_used + v_discarded;
      v_reason := 'Embalagem de 10 pacotes de 100g da produção ' || v_run.code
        || ' · ' || trim(to_char(v_used, 'FM999999990')) || ' usadas'
        || ' · ' || trim(to_char(v_discarded, 'FM999999990')) || ' descartadas';
    else
      v_used := round(v_recipe.quantity_per_unit * p_quantity, 3);
      v_discarded := 0;
      if (
        private.is_primary_100g_packaging(v_recipe.product_name)
        or private.is_primary_100g_packaging(v_input_name)
      ) then
        v_discarded := coalesce(v_run.discarded_packaging, 0);
      end if;
      v_needed := round(v_used + v_discarded, 3);
      v_reason := 'Ficha técnica da produção ' || v_run.code
        || ' · ' || trim(trailing '.' from trim(to_char(v_used, 'FM999999990.999'))) || ' usadas na produção'
        || case
          when v_discarded > 0 then
            ' · ' || trim(to_char(v_discarded, 'FM999999990')) || ' descartadas'
          else ''
        end;
    end if;
    if v_needed <= 0 then
      continue;
    end if;
    perform private.consume_variant_stock(
      v_run, v_recipe.input_variant_id, v_needed, v_reason, p_operated_at, v_actor_name
    );
  end loop;

  if not v_seen_bundle and v_run.bundle_packaging_quantity is not null then
    v_bundle_variant := private.ensure_bundle_10x100g_packaging();
    v_used := v_run.bundle_packaging_quantity;
    v_discarded := coalesce(v_run.discarded_bundle_packaging, 0);
    v_bundle_needed := v_used + v_discarded;
    if v_bundle_variant is not null and v_bundle_needed > 0 then
      v_reason := 'Embalagem de 10 pacotes de 100g da produção ' || v_run.code
        || ' · ' || trim(to_char(v_used, 'FM999999990')) || ' usadas'
        || ' · ' || trim(to_char(v_discarded, 'FM999999990')) || ' descartadas';
      perform private.consume_variant_stock(
        v_run, v_bundle_variant, v_bundle_needed, v_reason, p_operated_at, v_actor_name
      );
    end if;
  end if;
end;
$$;

create or replace function private.complete_production_legacy(
  p_request_id uuid,
  p_production_id uuid,
  p_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.production_runs;
  v_variant public.item_variants;
  v_product public.products;
  v_quantity numeric;
  v_unit text;
  v_weight numeric;
  v_completed_at timestamptz;
  v_expiry date;
  v_location_id uuid;
  v_total_cost numeric;
  v_lot_id uuid;
  v_code text;
  v_notes text;
  v_discarded integer;
  v_bundle integer;
  v_discarded_bundle integer;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'Identificador obrigatório.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select output_lot_id into v_lot_id
  from public.production_runs
  where completion_request_id = p_request_id;
  if found then return v_lot_id; end if;

  select * into v_run
  from public.production_runs
  where id = p_production_id
  for update;
  if not found then raise exception 'Produção não encontrada.'; end if;
  if v_run.status <> 'in_progress' then
    raise exception 'Esta produção já foi finalizada.';
  end if;

  select * into v_variant
  from public.item_variants
  where id = (p_data->>'variant_id')::uuid and active
  for share;
  if not found then raise exception 'Produto final indisponível.'; end if;

  select * into v_product
  from public.products
  where id = v_variant.product_id and active
  for share;
  if not found then raise exception 'Produto final indisponível.'; end if;

  perform 1
  from public.categories
  where id = v_product.category_id
    and active
    and lower(trim(name)) = 'polpas prontas'
  for share;
  if not found then
    raise exception 'Selecione um item da categoria Polpas prontas.';
  end if;

  if (not v_product.has_variants and not v_variant.is_default)
    or (v_product.has_variants and v_variant.is_default)
  then
    raise exception 'Configuração inválida do produto final.';
  end if;

  v_location_id := (p_data->>'location_id')::uuid;
  perform 1
  from public.storage_locations
  where id = v_location_id
    and active
    and lower(trim(name)) like 'freezer %'
  for share;
  if not found then raise exception 'Selecione um freezer ativo.'; end if;

  v_quantity := (p_data->>'quantity')::numeric;
  v_unit := p_data->>'unit';
  v_weight := nullif(p_data->>'net_weight_kg', '')::numeric;
  v_completed_at := (p_data->>'completed_at')::timestamptz;
  v_expiry := nullif(p_data->>'expires_on', '')::date;
  v_notes := coalesce(
    nullif(trim(p_data->>'notes'), ''),
    'Produção interna finalizada'
  );
  v_discarded := coalesce(nullif(p_data->>'discarded_packaging', '')::integer, 0);
  v_bundle := nullif(p_data->>'bundle_packaging_quantity', '')::integer;
  v_discarded_bundle := coalesce(
    nullif(p_data->>'discarded_bundle_packaging', '')::integer,
    0
  );

  if v_quantity is null
    or v_quantity <= 0
    or v_quantity > 999999999
    or v_quantity <> round(v_quantity, 3)
    or v_unit is null
    or v_unit not in ('kg','g','l','un','pct','cx')
    or (v_unit in ('un','pct','cx') and v_quantity <> trunc(v_quantity))
  then
    raise exception 'Quantidade ou unidade inválida para o produto final.';
  end if;
  if v_discarded < 0 or v_discarded > 999999999
    or v_discarded_bundle < 0 or v_discarded_bundle > 999999999
    or (v_bundle is not null and (v_bundle < 0 or v_bundle > 999999999))
  then
    raise exception 'Informe quantidades inteiras de embalagens descartadas e do pacote com 10 unidades.';
  end if;
  if v_weight is not null
    and (v_weight <= 0 or v_weight > 999999999 or v_weight <> round(v_weight, 6))
  then
    raise exception 'Peso líquido inválido.';
  end if;
  if v_completed_at is null
    or v_completed_at > now()
    or v_completed_at < v_run.started_at
  then
    raise exception 'Data de finalização fora do período da produção.';
  end if;
  if v_product.requires_expiry and v_expiry is null then
    raise exception 'Informe a validade do produto final.';
  end if;
  if v_expiry is not null
    and v_expiry < (v_completed_at at time zone 'America/Sao_Paulo')::date
  then
    raise exception 'A validade não pode anteceder a fabricação.';
  end if;
  if length(v_notes) > 1000 then
    raise exception 'Observações acima do limite permitido.';
  end if;

  if v_unit = 'kg' then
    v_weight := v_quantity;
  elsif v_unit = 'g' then
    v_weight := v_quantity / 1000;
  elsif v_unit = 'un' and v_variant.unit_weight_kg is not null then
    v_weight := v_quantity * v_variant.unit_weight_kg;
  end if;

  update public.production_runs
  set discarded_packaging = v_discarded,
      bundle_packaging_quantity = v_bundle,
      discarded_bundle_packaging = v_discarded_bundle
  where id = v_run.id;

  select coalesce(sum(input_cost), 0)
  into v_total_cost
  from public.production_inputs
  where production_run_id = v_run.id;

  v_code := v_variant.sku || '-' ||
    to_char(v_completed_at at time zone 'America/Sao_Paulo', 'YYYYMMDD') || '-' ||
    nextval('public.lot_code_sequence')::text;

  insert into public.lots(
    production_run_id, code, variant_id, location_id, supplier_id,
    supplier_lot, reference, received_at, manufactured_on, expires_on,
    expiry_source, unit, initial_quantity, initial_weight_kg, total_cost,
    quantity, inspection_notes
  ) values(
    v_run.id,
    v_code,
    v_variant.id,
    v_location_id,
    null,
    '',
    v_run.code,
    v_completed_at,
    (v_completed_at at time zone 'America/Sao_Paulo')::date,
    v_expiry,
    case when v_expiry is null then 'not_applicable' else 'internal' end,
    v_unit,
    v_quantity,
    v_weight,
    v_total_cost,
    v_quantity,
    v_notes
  ) returning id into v_lot_id;

  insert into public.stock_movements(
    request_id, lot_id, kind, quantity, balance_after, reason,
    operated_at, actor_name
  ) values(
    p_request_id,
    v_lot_id,
    'production_output',
    v_quantity,
    v_quantity,
    left(
      'Produção finalizada ' || v_run.code
        || ' · embalagens usadas ' || trim(to_char(v_quantity, 'FM999999990'))
        || ' · descartadas ' || v_discarded::text
        || case
          when v_bundle is null then ''
          else ' · pacotes de 10 un. ' || v_bundle::text
        end,
      240
    ),
    v_completed_at,
    (select display_name from public.staff_members where user_id = auth.uid())
  );

  update public.production_runs
  set
    completion_request_id = p_request_id,
    status = 'completed',
    completed_at = v_completed_at,
    output_lot_id = v_lot_id,
    completed_by = auth.uid()
  where id = v_run.id;

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values(
    'production_runs',
    v_run.id,
    'COMPLETE',
    jsonb_build_object('status', 'in_progress'),
    jsonb_build_object(
      'status', 'completed',
      'output_lot_id', v_lot_id,
      'quantity', v_quantity,
      'unit', v_unit,
      'discarded_packaging', v_discarded,
      'bundle_packaging_quantity', v_bundle,
      'discarded_bundle_packaging', v_discarded_bundle
    ),
    'Produção finalizada',
    auth.uid(),
    (select display_name from public.staff_members where user_id = auth.uid())
  );

  return v_lot_id;
end;
$$;

revoke all on function private.is_bundle_10x100g_package(text)
  from public, anon, authenticated;
revoke all on function private.is_primary_100g_packaging(text)
  from public, anon, authenticated;
revoke all on function private.ensure_bundle_10x100g_packaging()
  from public, anon, authenticated;
revoke all on function private.consume_variant_stock(
  public.production_runs, uuid, numeric, text, timestamptz, text
) from public, anon, authenticated;
revoke all on function private.consume_product_inputs(uuid, uuid, numeric, timestamptz)
  from public, anon, authenticated;
revoke all on function private.complete_production_legacy(uuid, uuid, jsonb)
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
        'expires_on', v_expiry, 'completed_at', now(),
        'discarded_packaging', coalesce(nullif(p_output->>'discarded_packaging', ''), '0'),
        'bundle_packaging_quantity', p_output->>'bundle_packaging_quantity',
        'discarded_bundle_packaging', coalesce(nullif(p_output->>'discarded_bundle_packaging', ''), '0')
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

revoke all on function private.move_stock_board(uuid, uuid, uuid, smallint, smallint, numeric, jsonb)
  from public, anon, authenticated;
grant execute on function private.move_stock_board(uuid, uuid, uuid, smallint, smallint, numeric, jsonb)
  to authenticated;
