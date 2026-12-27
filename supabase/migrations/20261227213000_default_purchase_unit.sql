-- Unidade de compra padrão dos itens e embalagens.
-- Cadastros antigos permanecem nulos; o recebimento usa kg quando não houver valor.
alter table public.products
  add column if not exists default_purchase_unit text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'products_default_purchase_unit_check'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_default_purchase_unit_check
      check (
        default_purchase_unit is null
        or default_purchase_unit in ('kg', 'g', 'l', 'un', 'pct', 'cx')
      );
  end if;
end $$;

comment on column public.products.default_purchase_unit is
  'Default purchase unit suggested when receiving this item or packaging. NULL keeps the receipt fallback of kg.';

create or replace view public.inventory_variants
with (security_invoker = true)
as
select
  v.id,
  v.product_id,
  v.sku,
  v.name,
  v.unit_weight_kg,
  v.active,
  v.created_at,
  v.is_default,
  p.name as product_name,
  p.requires_expiry,
  p.has_variants,
  p.active as product_active,
  c.name as category_name,
  c.active as category_active,
  concat_ws(
    ' ',
    p.name,
    case when v.is_default then null else v.name end,
    v.sku
  ) as search_text,
  p.default_purchase_unit
from public.item_variants v
join public.products p on p.id = v.product_id
join public.categories c on c.id = p.category_id;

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
  v_default_purchase_unit text;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_entity is null or p_entity not in ('categories','products','variants','suppliers','customers','locations','financial_accounts','payment_methods') then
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

      v_default_purchase_unit := nullif(trim(v_data->>'default_purchase_unit'), '');
      if v_default_purchase_unit is not null
        and v_default_purchase_unit not in ('kg', 'g', 'l', 'un', 'pct', 'cx')
      then
        raise exception 'Selecione uma unidade de compra válida.';
      end if;

      insert into public.products(
        id, category_id, name, requires_expiry, has_variants, active,
        frozen_shelf_life_days, frozen_shelf_life_months, default_purchase_unit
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
        v_shelf_life_months,
        v_default_purchase_unit
      )
      on conflict(id) do update set
        category_id = excluded.category_id,
        name = excluded.name,
        requires_expiry = excluded.requires_expiry,
        has_variants = excluded.has_variants,
        active = excluded.active,
        frozen_shelf_life_days = excluded.frozen_shelf_life_days,
        frozen_shelf_life_months = excluded.frozen_shelf_life_months,
        default_purchase_unit = excluded.default_purchase_unit;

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

    when 'customers' then
      insert into public.customers(
        id, name, document, phone, email, notes, active, updated_at
      ) values(
        v_id,
        trim(v_data->>'name'),
        coalesce(v_data->>'document',''),
        coalesce(v_data->>'phone',''),
        coalesce(v_data->>'email',''),
        coalesce(v_data->>'notes',''),
        (v_data->>'active')::boolean,
        now()
      )
      on conflict(id) do update set
        name = excluded.name,
        document = excluded.document,
        phone = excluded.phone,
        email = excluded.email,
        notes = excluded.notes,
        active = excluded.active,
        updated_at = now();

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

    when 'financial_accounts' then
      if coalesce(v_data->>'kind','') not in ('cash','bank','wallet') then
        raise exception 'Informe o tipo da conta.';
      end if;
      insert into public.financial_accounts(
        id, name, kind, institution, pix_key, notes, active, created_by, updated_at
      ) values(
        v_id,
        trim(v_data->>'name'),
        v_data->>'kind',
        coalesce(v_data->>'institution',''),
        coalesce(v_data->>'pix_key',''),
        coalesce(v_data->>'notes',''),
        (v_data->>'active')::boolean,
        coalesce((v_old->>'created_by')::uuid, auth.uid()),
        now()
      )
      on conflict(id) do update set
        name = excluded.name,
        kind = excluded.kind,
        institution = excluded.institution,
        pix_key = excluded.pix_key,
        notes = excluded.notes,
        active = excluded.active,
        updated_at = now();

    when 'payment_methods' then
      if coalesce(v_data->>'kind','') not in ('pix','cash','debit','credit','boleto','transfer','other') then
        raise exception 'Informe o tipo do método de pagamento.';
      end if;
      if nullif(v_data->>'default_account_id','') is not null then
        perform 1 from public.financial_accounts
        where id = (v_data->>'default_account_id')::uuid;
        if not found then
          raise exception 'Conta padrão indisponível.';
        end if;
      end if;
      insert into public.payment_methods(
        id, name, kind, default_account_id, notes, active, updated_at
      ) values(
        v_id,
        trim(v_data->>'name'),
        v_data->>'kind',
        nullif(v_data->>'default_account_id','')::uuid,
        coalesce(v_data->>'notes',''),
        (v_data->>'active')::boolean,
        now()
      )
      on conflict(id) do update set
        name = excluded.name,
        kind = excluded.kind,
        default_account_id = excluded.default_account_id,
        notes = excluded.notes,
        active = excluded.active,
        updated_at = now();
  end case;

  return v_id;
end;
$$;
