-- Polpas prontas passam a usar o padrão único Pacote 100g (0,1 kg).
-- A estrutura de variantes permanece para outros tamanhos no futuro.

select set_config(
  'frutalize.reason',
  'Padroniza polpas prontas em Pacote 100g',
  false
);

create or replace function private.is_standard_finished_pulp_package(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'))
    in ('pacote 100g', 'pacote 100 g');
$$;

create or replace function private.ensure_finished_pulp_category_packaging()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category_id uuid;
  v_variant_id uuid;
  v_sku text;
begin
  select id into v_category_id
  from public.categories
  where lower(trim(name)) = 'polpas prontas'
  order by active desc, created_at, id
  limit 1;
  if v_category_id is null then
    return null;
  end if;

  select id into v_variant_id
  from public.item_variants
  where category_id = v_category_id
    and product_id is null
    and inherited_from_variant_id is null
    and not is_default
    and private.is_standard_finished_pulp_package(name)
  order by active desc, created_at, id
  limit 1;

  if v_variant_id is null then
    v_sku := 'PCT-100G-CAT';
    if exists(select 1 from public.item_variants where sku = v_sku) then
      v_sku := 'PCT100G' || upper(substr(replace(v_category_id::text, '-', ''), 1, 12));
    end if;
    insert into public.item_variants(
      product_id, category_id, sku, name, unit_weight_kg, is_default, active
    ) values (
      null,
      v_category_id,
      v_sku,
      'Pacote 100g',
      0.1,
      false,
      true
    )
    returning id into v_variant_id;
  else
    update public.item_variants
    set name = 'Pacote 100g',
        unit_weight_kg = 0.1,
        active = true
    where id = v_variant_id
      and (
        name is distinct from 'Pacote 100g'
        or unit_weight_kg is distinct from 0.1
        or not active
      );
  end if;

  perform private.sync_category_packaging(v_category_id);
  return v_variant_id;
end;
$$;

create or replace function private.ensure_finished_pulp_product_packaging(
  p_product_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products;
  v_variant_id uuid;
begin
  select * into v_product from public.products where id = p_product_id;
  if not found then
    return null;
  end if;
  if not exists (
    select 1
    from public.categories
    where id = v_product.category_id
      and lower(trim(name)) = 'polpas prontas'
  ) then
    perform private.sync_product_category_packaging(p_product_id);
    return null;
  end if;

  if not v_product.has_variants then
    update public.products
    set has_variants = true
    where id = p_product_id;
  end if;

  perform private.ensure_finished_pulp_category_packaging();

  select id into v_variant_id
  from public.item_variants
  where product_id = p_product_id
    and not is_default
    and private.is_standard_finished_pulp_package(name)
  order by
    active desc,
    inherited_from_variant_id nulls first,
    created_at,
    id
  limit 1;

  if v_variant_id is not null then
    update public.item_variants
    set unit_weight_kg = 0.1,
        active = true
    where id = v_variant_id
      and (unit_weight_kg is distinct from 0.1 or not active);
  end if;

  perform private.sync_product_category_packaging(p_product_id);

  select id into v_variant_id
  from public.item_variants
  where product_id = p_product_id
    and not is_default
    and active
    and private.is_standard_finished_pulp_package(name)
  order by inherited_from_variant_id nulls first, created_at, id
  limit 1;

  return v_variant_id;
end;
$$;

do $$
declare
  v_product_id uuid;
begin
  perform private.ensure_finished_pulp_category_packaging();
  for v_product_id in
    select p.id
    from public.products p
    join public.categories c on c.id = p.category_id
    where lower(trim(c.name)) = 'polpas prontas'
  loop
    perform private.ensure_finished_pulp_product_packaging(v_product_id);
  end loop;
end;
$$;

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
  v_is_finished_pulp boolean;
  v_shelf_life_months smallint;
  v_category_id uuid;
  v_product_id uuid;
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
      v_is_finished_pulp := exists (
        select 1 from public.categories
        where id = (v_data->>'category_id')::uuid
          and lower(trim(name)) = 'polpas prontas'
      );
      if v_is_finished_pulp then
        if p_values ? 'frozen_shelf_life_months'
          or p_values ? 'frozen_shelf_life_days'
        then
          v_shelf_life_months := private.frozen_shelf_life_months_from_values(p_values);
        else
          v_shelf_life_months := coalesce(
            nullif(v_old->>'frozen_shelf_life_months', '')::smallint,
            case
              when nullif(v_old->>'frozen_shelf_life_days', '') is not null then
                greatest(
                  1,
                  round((v_old->>'frozen_shelf_life_days')::numeric / 30.0)::smallint
                )
            end
          );
        end if;
      end if;

      insert into public.products(
        id, category_id, name, requires_expiry, has_variants, active,
        frozen_shelf_life_days, frozen_shelf_life_months
      ) values(
        v_id,
        (v_data->>'category_id')::uuid,
        trim(v_data->>'name'),
        (v_data->>'requires_expiry')::boolean,
        case
          when v_is_finished_pulp then true
          else coalesce((v_data->>'has_variants')::boolean, false)
        end,
        (v_data->>'active')::boolean,
        case
          when v_is_finished_pulp then
            nullif(v_data->>'frozen_shelf_life_days', '')::smallint
        end,
        v_shelf_life_months
      )
      on conflict(id) do update set
        category_id = excluded.category_id,
        name = excluded.name,
        requires_expiry = excluded.requires_expiry,
        has_variants = excluded.has_variants,
        active = excluded.active,
        frozen_shelf_life_days = excluded.frozen_shelf_life_days,
        frozen_shelf_life_months = excluded.frozen_shelf_life_months;

      if not v_is_finished_pulp
        and not coalesce((v_data->>'has_variants')::boolean, false)
      then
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
      if v_is_finished_pulp then
        perform private.ensure_finished_pulp_product_packaging(v_id);
      else
        perform private.sync_product_category_packaging(v_id);
      end if;

    when 'variants' then
      if coalesce((v_old->>'is_default')::boolean, false) then
        raise exception 'A configuração padrão é gerenciada automaticamente.';
      end if;
      if v_old->>'inherited_from_variant_id' is not null then
        raise exception 'Esta embalagem é herdada da categoria e deve ser alterada no cadastro da categoria.';
      end if;

      v_category_id := nullif(v_data->>'category_id', '')::uuid;
      v_product_id := nullif(v_data->>'product_id', '')::uuid;
      if (v_category_id is null) = (v_product_id is null) then
        raise exception 'Vincule a embalagem a uma categoria ou a um item.';
      end if;

      if p_id is not null
        and exists(select 1 from public.lots where variant_id = p_id)
        and (
          (v_old->>'product_id') is distinct from v_product_id::text
          or (v_old->>'category_id') is distinct from v_category_id::text
        )
      then
        raise exception 'Um tamanho com histórico não pode mudar de item.';
      end if;

      if v_category_id is not null then
        if not exists(select 1 from public.categories where id = v_category_id) then
          raise exception 'Selecione uma categoria válida.';
        end if;
        insert into public.item_variants(
          id, product_id, category_id, sku, name, unit_weight_kg, is_default, active
        ) values(
          v_id,
          null,
          v_category_id,
          upper(trim(v_data->>'sku')),
          trim(v_data->>'name'),
          nullif(v_data->>'unit_weight_kg', '')::numeric,
          false,
          (v_data->>'active')::boolean
        )
        on conflict(id) do update set
          product_id = null,
          category_id = excluded.category_id,
          sku = excluded.sku,
          name = excluded.name,
          unit_weight_kg = excluded.unit_weight_kg,
          active = excluded.active;
        perform private.sync_category_packaging(v_category_id);
        if v_old->>'category_id' is not null
          and (v_old->>'category_id')::uuid is distinct from v_category_id
        then
          perform private.sync_category_packaging((v_old->>'category_id')::uuid);
        end if;
      else
        if p_id is not null
          and (v_old->>'product_id')::uuid <> v_product_id
          and exists(select 1 from public.lots where variant_id = p_id)
        then
          raise exception 'Um tamanho com histórico não pode mudar de item.';
        end if;
        if not exists(
          select 1
          from public.products
          where id = v_product_id and has_variants
        ) then
          raise exception 'Este item recebe entrada direta e não usa tamanhos separados.';
        end if;
        insert into public.item_variants(
          id, product_id, category_id, sku, name, unit_weight_kg, is_default, active
        ) values(
          v_id,
          v_product_id,
          null,
          upper(trim(v_data->>'sku')),
          trim(v_data->>'name'),
          nullif(v_data->>'unit_weight_kg', '')::numeric,
          false,
          (v_data->>'active')::boolean
        )
        on conflict(id) do update set
          product_id = excluded.product_id,
          category_id = null,
          sku = excluded.sku,
          name = excluded.name,
          unit_weight_kg = excluded.unit_weight_kg,
          active = excluded.active;
        perform private.sync_product_category_packaging(v_product_id);
      end if;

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

revoke all on function private.is_standard_finished_pulp_package(text)
  from public, anon, authenticated;
revoke all on function private.ensure_finished_pulp_category_packaging()
  from public, anon, authenticated;
revoke all on function private.ensure_finished_pulp_product_packaging(uuid)
  from public, anon, authenticated;
