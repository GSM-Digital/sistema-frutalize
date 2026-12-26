-- Contas/bancos e métodos de pagamento vinculados, usados nas baixas
-- de recebimento, despacho e financeiro. A migration é idempotente e
-- preserva financial_accounts, financial_settlements e as RPCs atuais.

alter table public.financial_accounts
  add column if not exists institution text not null default '',
  add column if not exists pix_key text not null default '',
  add column if not exists notes text not null default '',
  add column if not exists updated_at timestamptz not null default now();

alter table public.financial_accounts
  drop constraint if exists financial_accounts_kind_check;
alter table public.financial_accounts
  add constraint financial_accounts_kind_check
  check (kind in ('cash', 'bank', 'wallet'));

alter table public.financial_accounts
  drop constraint if exists financial_accounts_institution_check;
alter table public.financial_accounts
  add constraint financial_accounts_institution_check
  check (length(institution) <= 120);

alter table public.financial_accounts
  drop constraint if exists financial_accounts_pix_key_check;
alter table public.financial_accounts
  add constraint financial_accounts_pix_key_check
  check (length(pix_key) <= 120);

alter table public.financial_accounts
  drop constraint if exists financial_accounts_notes_check;
alter table public.financial_accounts
  add constraint financial_accounts_notes_check
  check (length(notes) <= 240);

create unique index if not exists financial_accounts_name_unique
  on public.financial_accounts (lower(trim(name)));

grant select on public.financial_accounts to authenticated;

drop policy if exists financial_accounts_admin_read on public.financial_accounts;
create policy financial_accounts_admin_read on public.financial_accounts
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop trigger if exists audit_change on public.financial_accounts;
create trigger audit_change
  after insert or update on public.financial_accounts
  for each row execute function private.audit_catalog_change();

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null,
  default_account_id uuid references public.financial_accounts(id),
  notes text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_name_check
    check (length(trim(name)) between 2 and 80),
  constraint payment_methods_kind_check
    check (kind in ('pix', 'cash', 'debit', 'credit', 'boleto', 'transfer', 'other')),
  constraint payment_methods_notes_check
    check (length(notes) <= 240)
);

create unique index if not exists payment_methods_name_unique
  on public.payment_methods (lower(trim(name)));
create index if not exists payment_methods_default_account_idx
  on public.payment_methods (default_account_id);

alter table public.payment_methods enable row level security;
revoke all on public.payment_methods from public, anon, authenticated;
grant select on public.payment_methods to authenticated;

drop policy if exists payment_methods_admin_read on public.payment_methods;
create policy payment_methods_admin_read on public.payment_methods
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop trigger if exists audit_change on public.payment_methods;
create trigger audit_change
  after insert or update on public.payment_methods
  for each row execute function private.audit_catalog_change();

do $$
declare
  v_actor uuid;
  v_cash uuid;
begin
  select created_by into v_actor
  from public.financial_accounts
  order by created_at, id
  limit 1;

  if v_actor is null then
    select user_id into v_actor
    from public.staff_members
    where role = 'admin' and active
    order by user_id
    limit 1;
  end if;

  if v_actor is null then
    select id into v_actor from auth.users order by id limit 1;
  end if;

  if v_actor is not null then
    insert into public.financial_accounts(name, kind, created_by)
    select 'Caixa em espécie', 'cash', v_actor
    where not exists (
      select 1
      from public.financial_accounts
      where lower(trim(name)) = lower('Caixa em espécie')
    );
  end if;

  select id into v_cash
  from public.financial_accounts
  where active
    and (
      lower(trim(name)) = lower('Caixa em espécie')
      or kind = 'cash'
    )
  order by
    case when lower(trim(name)) = lower('Caixa em espécie') then 0 else 1 end,
    created_at,
    id
  limit 1;

  insert into public.payment_methods(name, kind, default_account_id)
  select v.name, v.kind, case when v.kind = 'cash' then v_cash else null end
  from (
    values
      ('Pix', 'pix'),
      ('Dinheiro', 'cash'),
      ('Cartão de débito', 'debit'),
      ('Cartão de crédito', 'credit'),
      ('Boleto', 'boleto'),
      ('Transferência', 'transfer')
  ) as v(name, kind)
  where not exists (
    select 1
    from public.payment_methods m
    where lower(trim(m.name)) = lower(v.name)
  );

  if v_cash is not null then
    update public.payment_methods
    set default_account_id = v_cash,
        updated_at = now()
    where lower(trim(name)) = lower('Dinheiro')
      and default_account_id is null;
  end if;
end $$;

create or replace function private.default_finance_account()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_actor uuid := auth.uid();
begin
  select id into v_account
  from public.financial_accounts
  where active
  order by
    case when lower(trim(name)) = lower('Caixa em espécie') then 0 else 1 end,
    case when kind = 'cash' then 0 else 1 end,
    created_at,
    id
  limit 1;
  if v_account is not null then
    return v_account;
  end if;
  if v_actor is null then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  insert into public.financial_accounts(name, kind, created_by)
  values ('Caixa em espécie', 'cash', v_actor)
  on conflict (name) do update set active = true, updated_at = now()
  returning id into v_account;
  return v_account;
end;
$$;
revoke all on function private.default_finance_account() from public, anon;

create or replace function private.resolve_finance_account(
  p_account_id uuid,
  p_method text
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_method text := nullif(trim(coalesce(p_method, '')), '');
begin
  if p_account_id is not null then
    select id into v_account
    from public.financial_accounts
    where id = p_account_id and active;
    if v_account is null then
      raise exception 'Conta indisponível.';
    end if;
    return v_account;
  end if;

  if v_method is not null then
    select a.id into v_account
    from public.payment_methods m
    join public.financial_accounts a on a.id = m.default_account_id
    where m.active
      and a.active
      and lower(trim(m.name)) = lower(v_method)
    limit 1;
    if v_account is not null then
      return v_account;
    end if;
    if exists (
      select 1
      from public.payment_methods m
      where m.active
        and m.kind = 'cash'
        and lower(trim(m.name)) = lower(v_method)
    ) then
      select id into v_account
      from public.financial_accounts
      where active and kind = 'cash'
      order by
        case when lower(trim(name)) = lower('Caixa em espécie') then 0 else 1 end,
        created_at,
        id
      limit 1;
      if v_account is not null then
        return v_account;
      end if;
    end if;
  end if;

  return private.default_finance_account();
end;
$$;
revoke all on function private.resolve_finance_account(uuid, text) from public, anon;

create or replace function private.post_receipt_finance(
  p_request_id uuid,
  p_receipt_id uuid,
  p_data jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_receipt public.receipts;
  v_supplier text;
  v_items jsonb := p_data->'items';
  v_item jsonb;
  v_index integer := 0;
  v_lot public.lots;
  v_product text;
  v_variant text;
  v_paid boolean;
  v_paid_raw text;
  v_paid_on date;
  v_due_on date;
  v_method text;
  v_notes text;
  v_received_on date;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_title uuid;
  v_account uuid;
  v_account_raw text;
  v_description text;
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  select * into v_receipt from public.receipts where id = p_receipt_id;
  if not found then
    raise exception 'Recebimento não encontrado.';
  end if;
  select name into v_supplier from public.suppliers where id = v_receipt.supplier_id;
  v_received_on := (v_receipt.received_at at time zone 'America/Sao_Paulo')::date;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_index := v_index + 1;
    select l.* into v_lot
    from public.stock_movements m
    join public.lots l on l.id = m.lot_id
    where m.request_id = md5(p_request_id::text || ':' || v_index::text)::uuid
      and l.receipt_id = p_receipt_id;
    if not found then
      raise exception 'Não foi possível vincular o financeiro do item %.', v_index;
    end if;
    if v_lot.total_cost <= 0 then
      continue;
    end if;
    if exists (select 1 from public.financial_titles where lot_id = v_lot.id) then
      continue;
    end if;

    v_paid := true;
    if v_item ? 'paid' and jsonb_typeof(v_item->'paid') is distinct from 'null' then
      if jsonb_typeof(v_item->'paid') = 'boolean' then
        v_paid := (v_item->>'paid')::boolean;
      else
        v_paid_raw := lower(trim(v_item->>'paid'));
        if v_paid_raw in ('true', 'sim', '1', 'pago') then
          v_paid := true;
        elsif v_paid_raw in ('false', 'nao', 'não', '0', 'prazo') then
          v_paid := false;
        else
          raise exception 'Informe se o item % já foi pago.', v_index;
        end if;
      end if;
    end if;

    v_method := nullif(trim(coalesce(v_item->>'payment_method', '')), '');
    v_notes := nullif(trim(coalesce(v_item->>'payment_notes', '')), '');
    if v_method is not null and length(v_method) > 80 then
      raise exception 'Forma de pagamento inválida no item %.', v_index;
    end if;
    if v_notes is not null and length(v_notes) > 240 then
      raise exception 'Observação de pagamento inválida no item %.', v_index;
    end if;

    if v_paid then
      v_paid_on := coalesce(nullif(v_item->>'paid_on', '')::date, v_received_on);
      if v_paid_on is null or v_paid_on > v_today or v_paid_on < '1900-01-01'::date then
        raise exception 'Data de pagamento inválida no item %.', v_index;
      end if;
      v_due_on := v_paid_on;
    else
      v_paid_on := null;
      v_due_on := nullif(v_item->>'due_on', '')::date;
      if v_due_on is null or v_due_on < '1900-01-01'::date then
        raise exception 'Informe o vencimento do item % pago a prazo.', v_index;
      end if;
    end if;

    select p.name, case when v.is_default then p.name else p.name || ' · ' || v.name end
      into v_product, v_variant
    from public.item_variants v
    join public.products p on p.id = v.product_id
    where v.id = v_lot.variant_id;

    v_description := left(
      'Recebimento ' || v_receipt.reference || ' · ' ||
      coalesce(v_variant, v_product, 'Item') ||
      coalesce(' · ' || v_supplier, ''),
      240
    );
    if length(v_description) < 3 then
      v_description := 'Recebimento de mercadoria';
    end if;

    insert into public.financial_titles(
      kind, description, amount, competence_on, due_on, source_type, source_id,
      created_by, lot_id, receipt_id, payment_method, payment_notes, invoice_reference
    ) values (
      'payable',
      v_description,
      v_lot.total_cost,
      v_received_on,
      v_due_on,
      'receipt',
      p_receipt_id,
      v_actor,
      v_lot.id,
      p_receipt_id,
      v_method,
      v_notes,
      v_receipt.reference
    ) returning id into v_title;

    if v_paid then
      v_account_raw := nullif(trim(coalesce(v_item->>'account_id', p_data->>'account_id', '')), '');
      begin
        v_account := private.resolve_finance_account(
          case when v_account_raw is null then null else v_account_raw::uuid end,
          v_method
        );
      exception when invalid_text_representation then
        raise exception 'Conta de pagamento inválida no item %.', v_index;
      end;
      insert into public.financial_settlements(
        title_id, account_id, amount, paid_on, created_by
      ) values (
        v_title, v_account, v_lot.total_cost, v_paid_on, v_actor
      );
    end if;
  end loop;
end;
$$;
revoke all on function private.post_receipt_finance(uuid, uuid, jsonb) from public, anon;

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


create or replace function private.dispatch_merchandise(
  p_request_id uuid,
  p_data jsonb,
  p_customer_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_dispatch_id uuid;
  v_destination text;
  v_customer_id uuid;
  v_customer_active boolean;
  v_dispatched_on date;
  v_notes text;
  v_paid boolean;
  v_paid_raw text;
  v_paid_on date;
  v_due_on date;
  v_method text;
  v_payment_notes text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_operated_at timestamptz;
  v_items jsonb := p_data->'items';
  v_item jsonb;
  v_index integer := 0;
  v_item_count integer;
  v_variant public.item_variants;
  v_product public.products;
  v_category text;
  v_quantity numeric;
  v_unit_price numeric;
  v_amount numeric;
  v_total numeric := 0;
  v_available numeric;
  v_remaining numeric;
  v_take numeric;
  v_lot public.lots;
  v_line_id uuid;
  v_title_id uuid;
  v_account uuid;
  v_movement_id uuid;
  v_movement_request uuid;
  v_allocation_index integer;
  v_product_label text;
  v_description text;
  v_reason text;
  v_actor_name text;
  v_seen uuid[] := '{}';
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Identificador obrigatório.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select id into v_dispatch_id
  from public.merchandise_dispatches
  where request_id = p_request_id;
  if found then
    return v_dispatch_id;
  end if;

  v_customer_id := p_customer_id;
  if v_customer_id is null then
    begin
      v_customer_id := nullif(trim(coalesce(p_data->>'customer_id', '')), '')::uuid;
    exception when others then
      raise exception 'Selecione o cliente do despacho.';
    end;
  end if;

  if v_customer_id is not null then
    select c.id, c.name, c.active
      into v_customer_id, v_destination, v_customer_active
    from public.customers c
    where c.id = v_customer_id
    for share;
    if not found or not v_customer_active then
      raise exception 'Cliente indisponível.';
    end if;
  else
    v_destination := trim(coalesce(p_data->>'destination', ''));
    if length(v_destination) < 2 or length(v_destination) > 120 then
      raise exception 'Selecione o cliente do despacho.';
    end if;
    select c.id, c.active
      into v_customer_id, v_customer_active
    from public.customers c
    where lower(trim(c.name)) = lower(v_destination)
    limit 1;
    if found and not v_customer_active then
      raise exception 'Cliente indisponível.';
    end if;
    if not found then
      v_customer_id := null;
    end if;
  end if;

  begin
    v_dispatched_on := (p_data->>'dispatched_on')::date;
  exception when others then
    raise exception 'Informe a data do despacho.';
  end;
  if v_dispatched_on is null
    or v_dispatched_on > v_today
    or v_dispatched_on < '1900-01-01'::date
  then
    raise exception 'A data do despacho não pode estar no futuro.';
  end if;

  v_notes := nullif(trim(coalesce(p_data->>'notes', '')), '');
  if v_notes is not null and length(v_notes) > 240 then
    raise exception 'Observação do despacho inválida.';
  end if;

  v_paid := true;
  if p_data ? 'paid' and jsonb_typeof(p_data->'paid') is distinct from 'null' then
    if jsonb_typeof(p_data->'paid') = 'boolean' then
      v_paid := (p_data->>'paid')::boolean;
    else
      v_paid_raw := lower(trim(p_data->>'paid'));
      if v_paid_raw in ('true', 'sim', '1', 'pago', 'recebido') then
        v_paid := true;
      elsif v_paid_raw in ('false', 'nao', 'não', '0', 'prazo', 'receber') then
        v_paid := false;
      else
        raise exception 'Informe se o despacho já foi recebido.';
      end if;
    end if;
  end if;

  v_method := nullif(trim(coalesce(p_data->>'payment_method', '')), '');
  v_payment_notes := nullif(trim(coalesce(p_data->>'payment_notes', '')), '');
  if v_method is not null and length(v_method) > 80 then
    raise exception 'Forma de pagamento inválida.';
  end if;
  if v_payment_notes is not null and length(v_payment_notes) > 240 then
    raise exception 'Observação de pagamento inválida.';
  end if;

  if v_paid then
    begin
      v_paid_on := coalesce(nullif(p_data->>'paid_on', '')::date, v_dispatched_on);
    exception when others then
      raise exception 'Informe a data do recebimento.';
    end;
    if v_paid_on is null or v_paid_on > v_today or v_paid_on < '1900-01-01'::date then
      raise exception 'A data do recebimento não pode estar no futuro.';
    end if;
    v_due_on := v_paid_on;
  else
    v_paid_on := null;
    begin
      v_due_on := nullif(p_data->>'due_on', '')::date;
    exception when others then
      raise exception 'Informe o vencimento do valor a receber.';
    end;
    if v_due_on is null or v_due_on < '1900-01-01'::date then
      raise exception 'Informe o vencimento do valor a receber.';
    end if;
  end if;

  if v_items is null or jsonb_typeof(v_items) <> 'array' then
    raise exception 'Informe os itens deste despacho.';
  end if;
  v_item_count := jsonb_array_length(v_items);
  if v_item_count < 1 or v_item_count > 50 then
    raise exception 'Informe de 1 a 50 itens por despacho.';
  end if;

  if v_dispatched_on = v_today then
    v_operated_at := now();
  else
    v_operated_at := (v_dispatched_on::timestamp + time '23:59')
      at time zone 'America/Sao_Paulo';
    if v_operated_at > now() then
      v_operated_at := now();
    end if;
  end if;

  v_actor_name := (
    select display_name from public.staff_members where user_id = v_actor
  );
  v_reason := left('Despacho · ' || v_destination, 240);

  -- Trava os lotes das variantes pedidas em ordem estável para evitar deadlock.
  perform 1
  from public.lots l
  where l.variant_id in (
    select distinct (item->>'variant_id')::uuid
    from jsonb_array_elements(v_items) item
  )
  order by l.id
  for update;

  insert into public.merchandise_dispatches(
    request_id, customer_id, destination, dispatched_on, notes, paid, paid_on, due_on,
    payment_method, payment_notes, item_count, total_amount, created_by
  ) values (
    p_request_id, v_customer_id, v_destination, v_dispatched_on, v_notes, v_paid, v_paid_on,
    v_due_on, v_method, v_payment_notes, v_item_count, 0.01, v_actor
  ) returning id into v_dispatch_id;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_index := v_index + 1;
    begin
      select * into v_variant
      from public.item_variants
      where id = (v_item->>'variant_id')::uuid;
    exception when others then
      raise exception 'Selecione o produto do item %.', v_index;
    end;
    if not found or not v_variant.active then
      raise exception 'Produto indisponível no item %.', v_index;
    end if;
    if v_variant.id = any(v_seen) then
      raise exception 'O produto do item % já está neste despacho.', v_index;
    end if;
    v_seen := array_append(v_seen, v_variant.id);

    select * into v_product from public.products where id = v_variant.product_id;
    if not found or not v_product.active then
      raise exception 'Produto indisponível no item %.', v_index;
    end if;
    select name into v_category from public.categories where id = v_product.category_id;
    if lower(trim(coalesce(v_category, ''))) <> 'polpas prontas' then
      raise exception 'Só é possível despachar polpas prontas no item %.', v_index;
    end if;

    begin
      v_quantity := (v_item->>'quantity')::numeric;
    exception when others then
      raise exception 'Informe a quantidade do item %.', v_index;
    end;
    if v_quantity is null
      or v_quantity <= 0
      or v_quantity > 999999999
      or v_quantity <> round(v_quantity, 3)
    then
      raise exception 'Quantidade inválida no item %.', v_index;
    end if;

    begin
      v_unit_price := (v_item->>'unit_price')::numeric;
    exception when others then
      raise exception 'Informe o preço unitário do item %.', v_index;
    end;
    if v_unit_price is null
      or v_unit_price <= 0
      or v_unit_price > 999999999
      or v_unit_price <> round(v_unit_price, 2)
    then
      raise exception 'Preço unitário inválido no item %.', v_index;
    end if;
    v_amount := round(v_quantity * v_unit_price, 2);
    if v_amount <= 0 then
      raise exception 'O valor do item % é inválido.', v_index;
    end if;
    v_total := v_total + v_amount;

    select coalesce(sum(l.quantity), 0) into v_available
    from public.lots l
    where l.variant_id = v_variant.id
      and l.quantity > 0
      and (l.expires_on is null or l.expires_on >= v_today);
    if v_available < v_quantity then
      raise exception 'Saldo insuficiente para o item %.', v_index;
    end if;

    insert into public.merchandise_dispatch_lines(
      dispatch_id, variant_id, quantity, unit, unit_price, amount
    )
    select
      v_dispatch_id,
      v_variant.id,
      v_quantity,
      l.unit,
      v_unit_price,
      v_amount
    from public.lots l
    where l.variant_id = v_variant.id
      and l.quantity > 0
      and (l.expires_on is null or l.expires_on >= v_today)
    order by l.expires_on nulls last, l.received_at, l.id
    limit 1
    returning id into v_line_id;
    if v_line_id is null then
      raise exception 'Saldo insuficiente para o item %.', v_index;
    end if;

    -- Unidade e quantidade inteira conferidas no primeiro lote disponível.
    if exists (
      select 1
      from public.lots l
      where l.variant_id = v_variant.id
        and l.quantity > 0
        and (l.expires_on is null or l.expires_on >= v_today)
        and l.unit in ('un', 'pct', 'cx')
        and v_quantity <> trunc(v_quantity)
    ) then
      raise exception 'Quantidade inválida para a unidade do lote.';
    end if;

    v_remaining := v_quantity;
    v_allocation_index := 0;
    for v_lot in
      select *
      from public.lots l
      where l.variant_id = v_variant.id
        and l.quantity > 0
        and (l.expires_on is null or l.expires_on >= v_today)
      order by l.expires_on nulls last, l.received_at, l.id
    loop
      exit when v_remaining <= 0;
      if v_operated_at < v_lot.received_at then
        raise exception 'Data operacional fora do período do lote.';
      end if;
      v_take := least(v_lot.quantity, v_remaining);
      if v_lot.unit in ('un', 'pct', 'cx') and v_take <> trunc(v_take) then
        raise exception 'Quantidade inválida para a unidade do lote.';
      end if;

      update public.lots
      set quantity = quantity - v_take
      where id = v_lot.id;

      v_allocation_index := v_allocation_index + 1;
      v_movement_request := md5(
        p_request_id::text || ':' || v_index::text || ':' || v_allocation_index::text
      )::uuid;

      insert into public.stock_movements(
        request_id, lot_id, kind, quantity, balance_after, reason,
        operated_at, actor_name
      ) values (
        v_movement_request,
        v_lot.id,
        'external_dispatch',
        -v_take,
        v_lot.quantity - v_take,
        v_reason,
        v_operated_at,
        v_actor_name
      ) returning id into v_movement_id;

      insert into public.merchandise_dispatch_allocations(
        dispatch_id, line_id, lot_id, quantity, movement_id
      ) values (
        v_dispatch_id, v_line_id, v_lot.id, v_take, v_movement_id
      );

      v_remaining := v_remaining - v_take;
    end loop;

    if v_remaining > 0 then
      raise exception 'Saldo insuficiente para o item %.', v_index;
    end if;

    v_product_label := case
      when v_variant.is_default then v_product.name
      else v_product.name || ' · ' || v_variant.name
    end;
    v_description := left(
      'Venda ' || v_destination || ' · ' || v_product_label || ' · ' ||
      trim(to_char(v_quantity, 'FM999999990.###')) || ' un',
      240
    );
    if length(v_description) < 3 then
      v_description := 'Venda de mercadoria despachada';
    end if;

    insert into public.financial_titles(
      kind, description, amount, competence_on, due_on, source_type, source_id,
      created_by, payment_method, payment_notes, sale_variant_id, sale_quantity,
      sale_unit_price, sale_channel
    ) values (
      'receivable',
      v_description,
      v_amount,
      v_dispatched_on,
      v_due_on,
      'dispatch',
      v_line_id,
      v_actor,
      v_method,
      coalesce(v_payment_notes, v_notes),
      v_variant.id,
      v_quantity,
      v_unit_price,
      v_destination
    ) returning id into v_title_id;

    update public.merchandise_dispatch_lines
    set title_id = v_title_id
    where id = v_line_id;

    if v_paid then
      begin
        v_account := private.resolve_finance_account(
          nullif(trim(coalesce(p_data->>'account_id', '')), '')::uuid,
          v_method
        );
      exception when invalid_text_representation then
        raise exception 'Conta de recebimento inválida.';
      end;
      insert into public.financial_settlements(
        title_id, account_id, amount, paid_on, created_by
      ) values (
        v_title_id, v_account, v_amount, v_paid_on, v_actor
      );
    end if;
  end loop;

  if v_total <= 0 or v_total <> round(v_total, 2) then
    raise exception 'O valor total do despacho é inválido.';
  end if;

  update public.merchandise_dispatches
  set total_amount = v_total
  where id = v_dispatch_id;

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values (
    'merchandise_dispatches',
    v_dispatch_id,
    'INSERT',
    null,
    jsonb_build_object(
      'customer_id', v_customer_id,
      'destination', v_destination,
      'dispatched_on', v_dispatched_on,
      'item_count', v_item_count,
      'total_amount', v_total,
      'paid', v_paid
    ),
    'Despacho de mercadoria',
    v_actor,
    v_actor_name
  );

  return v_dispatch_id;
end;
$$;

revoke all on function private.dispatch_merchandise(uuid, jsonb, uuid) from public, anon;
grant execute on function private.dispatch_merchandise(uuid, jsonb, uuid) to authenticated;

create or replace function public.dispatch_merchandise(
  p_request_id uuid,
  p_data jsonb,
  p_customer_id uuid default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.dispatch_merchandise(p_request_id, p_data, p_customer_id);
$$;

revoke all on function public.dispatch_merchandise(uuid, jsonb, uuid) from public, anon;
grant execute on function public.dispatch_merchandise(uuid, jsonb, uuid) to authenticated;


do $$
declare
  v_command text := replace(replace(
    pg_get_functiondef('private.operations_command(uuid,text,text,jsonb)'::regprocedure),
    chr(13) || chr(10), chr(10)
  ), chr(13), chr(10));
  v_create_old text := $old$insert into public.financial_accounts(id,name,kind,created_by) values(v_id,private.operations_text(v_data,'name',2,120),v_data->>'kind',v_actor);$old$;
  v_create_new text := $new$if coalesce(v_data->>'kind','') not in ('cash','bank','wallet') then raise exception 'Informe o tipo da conta.'; end if;
      insert into public.financial_accounts(id,name,kind,institution,pix_key,notes,created_by)
        values(v_id,private.operations_text(v_data,'name',2,120),v_data->>'kind',coalesce(v_data->>'institution',''),coalesce(v_data->>'pix_key',''),coalesce(v_data->>'notes',''),v_actor);$new$;
  v_settle_old text := $old$perform 1 from public.financial_accounts where id=(v_data->>'account_id')::uuid and active;
      if not found then raise exception 'Conta indisponível.'; end if;$old$;
  v_settle_new text := $new$perform private.resolve_finance_account(nullif(v_data->>'account_id','')::uuid, nullif(trim(coalesce(v_data->>'payment_method','')), ''));$new$;
  v_settle_insert_old text := $old$insert into public.financial_settlements(id,title_id,account_id,amount,paid_on,created_by)
        values(v_id,v_title.id,(v_data->>'account_id')::uuid,v_amount,(v_data->>'paid_on')::date,v_actor);$old$;
  v_settle_insert_new text := $new$insert into public.financial_settlements(id,title_id,account_id,amount,paid_on,created_by)
        values(v_id,v_title.id,private.resolve_finance_account(nullif(v_data->>'account_id','')::uuid, coalesce(nullif(trim(coalesce(v_data->>'payment_method','')), ''), v_title.payment_method)),v_amount,(v_data->>'paid_on')::date,v_actor);$new$;
begin
  if strpos(v_command, 'private.resolve_finance_account') = 0 then
    if strpos(v_command, v_create_old) = 0 or strpos(v_command, v_settle_old) = 0 or strpos(v_command, v_settle_insert_old) = 0 then
      raise exception 'O comando financeiro não corresponde à versão esperada.';
    end if;
    v_command := replace(v_command, v_create_old, v_create_new);
    v_command := replace(v_command, v_settle_old, v_settle_new);
    v_command := replace(v_command, v_settle_insert_old, v_settle_insert_new);
    execute v_command;
  end if;
end $$;

do $$
declare
  v_snapshot text := replace(replace(
    pg_get_functiondef('private.operations_snapshot(text)'::regprocedure),
    chr(13) || chr(10), chr(10)
  ), chr(13), chr(10));
  v_anchor text := $anchor$    select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]'::jsonb) into v_rows from public.financial_accounts c;
    v_result:=v_result||jsonb_build_object('accounts',v_rows);$anchor$;
  v_change text := $change$    select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]'::jsonb) into v_rows from public.financial_accounts c;
    v_result:=v_result||jsonb_build_object('accounts',v_rows);
    select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]'::jsonb) into v_rows from public.payment_methods c;
    v_result:=v_result||jsonb_build_object('payment_methods',v_rows);$change$;
begin
  if strpos(v_snapshot, 'payment_methods') = 0 then
    if strpos(v_snapshot, v_anchor) = 0 then
      raise exception 'A consulta financeira não corresponde à versão esperada.';
    end if;
    v_snapshot := replace(v_snapshot, v_anchor, v_change);
    execute v_snapshot;
  end if;
end $$;

do $$
declare
  v_create text;
  v_update text;
begin
  if to_regprocedure('public.finance_agent_create_entry(jsonb)') is not null then
    v_create := pg_get_functiondef('public.finance_agent_create_entry(jsonb)'::regprocedure);
    v_create := replace(v_create,
      $old$if v_account is null then
      v_account := private.default_finance_account();
    else
      perform 1 from public.financial_accounts where id = v_account and active;
      if not found then
        raise exception 'Conta indisponível.';
      end if;
    end if;$old$,
      $new$v_account := private.resolve_finance_account(v_account, v_method);$new$
    );
    execute v_create;
  end if;
  if to_regprocedure('public.finance_agent_correct_entry(jsonb)') is not null then
    v_update := pg_get_functiondef('public.finance_agent_correct_entry(jsonb)'::regprocedure);
    v_update := replace(v_update,
      $old$coalesce(nullif(p_data->>'account_id', '')::uuid, private.default_finance_account())$old$,
      $new$private.resolve_finance_account(nullif(p_data->>'account_id', '')::uuid, coalesce(nullif(trim(p_data->>'payment_method'), ''), v_title.payment_method))$new$
    );
    execute v_update;
  end if;
end $$;
