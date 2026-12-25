-- Despacho de mercadoria pronta: baixa o estoque e registra a venda no
-- financeiro na mesma transação. A migration é idempotente.

do $$
declare
  v_name text;
begin
  for v_name in
    select conname
    from pg_constraint
    where conrelid = 'public.financial_titles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%source_type%'
      and pg_get_constraintdef(oid) ilike '%receipt%'
  loop
    execute format(
      'alter table public.financial_titles drop constraint %I',
      v_name
    );
  end loop;
end $$;

alter table public.financial_titles
  drop constraint if exists financial_titles_source_type_check;
alter table public.financial_titles
  add constraint financial_titles_source_type_check
  check (
    source_type is null
    or source_type in ('receipt', 'production', 'order', 'dispatch')
  );

create table if not exists public.merchandise_dispatches (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  destination text not null,
  dispatched_on date not null,
  notes text,
  paid boolean not null,
  paid_on date,
  due_on date not null,
  payment_method text,
  payment_notes text,
  item_count integer not null,
  total_amount numeric(14,2) not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint merchandise_dispatches_destination_check
    check (length(trim(destination)) between 3 and 80),
  constraint merchandise_dispatches_notes_check
    check (notes is null or length(trim(notes)) between 1 and 240),
  constraint merchandise_dispatches_payment_method_check
    check (
      payment_method is null
      or length(trim(payment_method)) between 1 and 80
    ),
  constraint merchandise_dispatches_payment_notes_check
    check (
      payment_notes is null
      or length(trim(payment_notes)) between 1 and 240
    ),
  constraint merchandise_dispatches_item_count_check
    check (item_count between 1 and 50),
  constraint merchandise_dispatches_total_amount_check
    check (total_amount > 0 and total_amount = round(total_amount, 2)),
  constraint merchandise_dispatches_paid_dates_check
    check (
      (paid and paid_on is not null and due_on = paid_on)
      or (not paid and paid_on is null)
    )
);

create table if not exists public.merchandise_dispatch_lines (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.merchandise_dispatches(id),
  variant_id uuid not null references public.item_variants(id),
  quantity numeric(14,3) not null,
  unit text not null,
  unit_price numeric(14,2) not null,
  amount numeric(14,2) not null,
  title_id uuid references public.financial_titles(id),
  constraint merchandise_dispatch_lines_quantity_check
    check (quantity > 0 and quantity = round(quantity, 3)),
  constraint merchandise_dispatch_lines_unit_price_check
    check (unit_price > 0 and unit_price = round(unit_price, 2)),
  constraint merchandise_dispatch_lines_amount_check
    check (amount > 0 and amount = round(amount, 2))
);

create table if not exists public.merchandise_dispatch_allocations (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.merchandise_dispatches(id),
  line_id uuid not null references public.merchandise_dispatch_lines(id),
  lot_id uuid not null references public.lots(id),
  quantity numeric(14,3) not null,
  movement_id uuid not null references public.stock_movements(id),
  constraint merchandise_dispatch_allocations_quantity_check
    check (quantity > 0 and quantity = round(quantity, 3))
);

create index if not exists merchandise_dispatch_lines_dispatch_idx
  on public.merchandise_dispatch_lines (dispatch_id);
create index if not exists merchandise_dispatch_allocations_dispatch_idx
  on public.merchandise_dispatch_allocations (dispatch_id);
create index if not exists merchandise_dispatch_allocations_lot_idx
  on public.merchandise_dispatch_allocations (lot_id);

alter table public.merchandise_dispatches enable row level security;
alter table public.merchandise_dispatch_lines enable row level security;
alter table public.merchandise_dispatch_allocations enable row level security;

revoke all on public.merchandise_dispatches from public, anon, authenticated;
revoke all on public.merchandise_dispatch_lines from public, anon, authenticated;
revoke all on public.merchandise_dispatch_allocations from public, anon, authenticated;

grant select on public.merchandise_dispatches to authenticated;
grant select on public.merchandise_dispatch_lines to authenticated;
grant select on public.merchandise_dispatch_allocations to authenticated;

drop policy if exists merchandise_dispatches_admin_read on public.merchandise_dispatches;
create policy merchandise_dispatches_admin_read on public.merchandise_dispatches
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop policy if exists merchandise_dispatch_lines_admin_read on public.merchandise_dispatch_lines;
create policy merchandise_dispatch_lines_admin_read on public.merchandise_dispatch_lines
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop policy if exists merchandise_dispatch_allocations_admin_read on public.merchandise_dispatch_allocations;
create policy merchandise_dispatch_allocations_admin_read on public.merchandise_dispatch_allocations
  for select to authenticated
  using ((select public.can_manage_inventory()));

create or replace function private.dispatch_merchandise(
  p_request_id uuid,
  p_data jsonb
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

  v_destination := trim(coalesce(p_data->>'destination', ''));
  if length(v_destination) < 3 or length(v_destination) > 80 then
    raise exception 'Informe o cliente ou destino do despacho.';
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
    request_id, destination, dispatched_on, notes, paid, paid_on, due_on,
    payment_method, payment_notes, item_count, total_amount, created_by
  ) values (
    p_request_id, v_destination, v_dispatched_on, v_notes, v_paid, v_paid_on,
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
      v_account := private.default_finance_account();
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

revoke all on function private.dispatch_merchandise(uuid, jsonb) from public, anon;
grant execute on function private.dispatch_merchandise(uuid, jsonb) to authenticated;

create or replace function public.dispatch_merchandise(
  p_request_id uuid,
  p_data jsonb
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.dispatch_merchandise(p_request_id, p_data);
$$;

revoke all on function public.dispatch_merchandise(uuid, jsonb) from public, anon;
grant execute on function public.dispatch_merchandise(uuid, jsonb) to authenticated;
