-- Ficha técnica: insumos consumidos por unidade produzida.
-- A baixa ocorre na finalização da produção, em FEFO, sem alterar itens sem receita.

create table if not exists public.product_inputs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  variant_id uuid references public.item_variants(id),
  input_variant_id uuid not null references public.item_variants(id),
  quantity_per_unit numeric(14,3) not null
    check (quantity_per_unit > 0 and quantity_per_unit <= 999999999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_inputs_quantity_scale_check
    check (quantity_per_unit = round(quantity_per_unit, 3))
);

create unique index if not exists product_inputs_scope_input_unique
  on public.product_inputs (
    product_id,
    coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    input_variant_id
  );

create index if not exists product_inputs_product_idx
  on public.product_inputs (product_id);
create index if not exists product_inputs_variant_idx
  on public.product_inputs (variant_id)
  where variant_id is not null;
create index if not exists product_inputs_input_variant_idx
  on public.product_inputs (input_variant_id);

comment on table public.product_inputs is
  'Bill of materials: inputs consumed per finished unit of a product or variant.';
comment on column public.product_inputs.variant_id is
  'When null, the recipe applies to the product and to variants without their own recipe.';
comment on column public.product_inputs.input_variant_id is
  'Stock variant consumed when one unit of the finished product is produced.';

alter table public.product_inputs enable row level security;
revoke all on public.product_inputs from anon, authenticated;
grant select on public.product_inputs to authenticated;

drop policy if exists inventory_admin_read on public.product_inputs;
create policy inventory_admin_read on public.product_inputs
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop trigger if exists audit_change on public.product_inputs;
create trigger audit_change
  after insert or update on public.product_inputs
  for each row execute function private.audit_catalog_change();

create table if not exists private.product_input_consumptions (
  production_run_id uuid primary key references public.production_runs(id),
  consumed_at timestamptz not null default now()
);
revoke all on private.product_input_consumptions from public, anon, authenticated;

create or replace function private.product_input_belongs_to_product(
  p_variant_id uuid,
  p_product_id uuid
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.item_variants
    where id = p_variant_id
      and product_id = p_product_id
      and not is_default
  );
$$;

create or replace function private.product_inputs_have_cycle(p_product_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  with recursive walk as (
    select
      input_variant.product_id as product_id,
      array[p_product_id, input_variant.product_id] as path
    from public.product_inputs recipe
    join public.item_variants input_variant
      on input_variant.id = recipe.input_variant_id
    where recipe.product_id = p_product_id
      and recipe.active
    union all
    select
      input_variant.product_id,
      walk.path || input_variant.product_id
    from walk
    join public.product_inputs recipe
      on recipe.product_id = walk.product_id
     and recipe.active
    join public.item_variants input_variant
      on input_variant.id = recipe.input_variant_id
    where input_variant.product_id = p_product_id
       or not input_variant.product_id = any (walk.path)
  )
  select exists (
    select 1 from walk where product_id = p_product_id
  );
$$;

create or replace function private.save_product_inputs(
  p_product_id uuid,
  p_inputs jsonb,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
  v_item jsonb;
  v_variant_id uuid;
  v_input_variant_id uuid;
  v_quantity numeric;
  v_input_product_id uuid;
  v_seen text[] := '{}';
  v_key text;
  v_before jsonb;
  v_after jsonb;
  v_actor_name text;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_product_id is null then
    raise exception 'Informe o item da ficha técnica.';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 240 then
    raise exception 'Informe o motivo da alteração.';
  end if;
  if p_inputs is null or jsonb_typeof(p_inputs) is distinct from 'array' then
    raise exception 'Informe a lista de insumos da ficha técnica.';
  end if;
  if jsonb_array_length(p_inputs) > 40 then
    raise exception 'A ficha técnica aceita no máximo 40 insumos.';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
  for update;
  if not found then
    raise exception 'Cadastro não encontrado.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(recipe) order by recipe.created_at, recipe.id), '[]'::jsonb)
    into v_before
  from public.product_inputs recipe
  where recipe.product_id = p_product_id;

  perform set_config('frutalize.reason', trim(p_reason), true);

  delete from public.product_inputs where product_id = p_product_id;

  for v_item in select value from jsonb_array_elements(p_inputs)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'Cada insumo da ficha técnica precisa de item e quantidade.';
    end if;
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
    v_input_variant_id := nullif(v_item->>'input_variant_id', '')::uuid;
    begin
      v_quantity := (v_item->>'quantity_per_unit')::numeric;
    exception when invalid_text_representation then
      raise exception 'Informe a quantidade consumida por unidade produzida.';
    end;
    if v_input_variant_id is null then
      raise exception 'Selecione o item de insumo.';
    end if;
    if v_quantity is null
      or v_quantity <= 0
      or v_quantity > 999999999
      or v_quantity <> round(v_quantity, 3)
    then
      raise exception 'Informe a quantidade consumida por unidade produzida.';
    end if;
    if v_variant_id is not null then
      if not v_product.has_variants then
        raise exception 'Este item recebe entrada direta e usa a ficha técnica do produto.';
      end if;
      if not private.product_input_belongs_to_product(v_variant_id, p_product_id) then
        raise exception 'Selecione um tamanho ou embalagem deste item.';
      end if;
    end if;

    select product_id into v_input_product_id
    from public.item_variants
    where id = v_input_variant_id
      and product_id is not null
      and active;
    if v_input_product_id is null then
      raise exception 'Selecione um insumo ativo do estoque.';
    end if;
    if v_input_product_id = p_product_id then
      raise exception 'O item não pode consumir a si mesmo na ficha técnica.';
    end if;
    if v_variant_id is not null and v_input_variant_id = v_variant_id then
      raise exception 'O item não pode consumir a si mesmo na ficha técnica.';
    end if;

    v_key := coalesce(v_variant_id::text, '') || ':' || v_input_variant_id::text;
    if v_key = any (v_seen) then
      raise exception 'Cada insumo pode aparecer uma vez na mesma ficha técnica.';
    end if;
    v_seen := array_append(v_seen, v_key);

    insert into public.product_inputs (
      product_id, variant_id, input_variant_id, quantity_per_unit, active
    ) values (
      p_product_id, v_variant_id, v_input_variant_id, v_quantity, true
    );
  end loop;

  if private.product_inputs_have_cycle(p_product_id) then
    raise exception 'A ficha técnica não pode criar consumo circular entre itens.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(recipe) order by recipe.created_at, recipe.id), '[]'::jsonb)
    into v_after
  from public.product_inputs recipe
  where recipe.product_id = p_product_id;

  if v_before is distinct from v_after then
    select display_name into v_actor_name
    from public.staff_members
    where user_id = auth.uid();
    insert into public.audit_events (
      entity, record_id, action, before_data, after_data, reason, created_by, actor_name
    ) values (
      'product_inputs',
      p_product_id,
      'UPDATE',
      v_before,
      v_after,
      trim(p_reason),
      auth.uid(),
      coalesce(v_actor_name, 'Administrador')
    );
  end if;
end;
$$;

create or replace function public.save_product_inputs(
  p_product_id uuid,
  p_inputs jsonb,
  p_reason text
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.save_product_inputs(p_product_id, p_inputs, p_reason);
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
  v_remaining numeric;
  v_take numeric;
  v_unit text;
  v_available numeric;
  v_lot public.lots;
  v_movement_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_actor_name text;
  v_has_variant_recipe boolean;
  v_input_name text;
  v_claimed uuid;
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
    v_needed := round(v_recipe.quantity_per_unit * p_quantity, 3);
    if v_needed <= 0 then
      raise exception 'A ficha técnica gerou uma quantidade inválida de insumo.';
    end if;
    v_input_name := case
      when v_recipe.is_default then v_recipe.product_name
      else v_recipe.product_name || ' · ' || v_recipe.variant_name
    end;
    v_remaining := v_needed;
    v_unit := null;
    v_available := 0;

    for v_lot in
      select *
      from public.lots
      where variant_id = v_recipe.input_variant_id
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
        'Ficha técnica da produção ' || v_run.code,
        coalesce(p_operated_at, now()),
        v_actor_name
      ) returning id into v_movement_id;
      insert into public.production_inputs (
        production_run_id, source_lot_id, movement_id, quantity, unit, input_cost
      ) values (
        v_run.id,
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
  end loop;
end;
$$;

create or replace function private.consume_product_inputs_on_output()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.production_run_id is null then
    return new;
  end if;
  perform private.consume_product_inputs(
    new.production_run_id,
    new.variant_id,
    new.quantity,
    new.received_at
  );
  select coalesce(sum(input_cost), 0)
    into new.total_cost
  from public.production_inputs
  where production_run_id = new.production_run_id;
  return new;
end;
$$;

drop trigger if exists consume_product_inputs_on_output on public.lots;
create trigger consume_product_inputs_on_output
  before insert on public.lots
  for each row execute function private.consume_product_inputs_on_output();

revoke all on function private.product_input_belongs_to_product(uuid, uuid)
  from public, anon, authenticated;
revoke all on function private.product_inputs_have_cycle(uuid)
  from public, anon, authenticated;
revoke all on function private.save_product_inputs(uuid, jsonb, text)
  from public, anon;
revoke all on function private.consume_product_inputs(uuid, uuid, numeric, timestamptz)
  from public, anon, authenticated;
revoke all on function private.consume_product_inputs_on_output()
  from public, anon, authenticated;
grant execute on function private.save_product_inputs(uuid, jsonb, text)
  to authenticated;

revoke all on function public.save_product_inputs(uuid, jsonb, text)
  from public, anon;
grant execute on function public.save_product_inputs(uuid, jsonb, text)
  to authenticated;
