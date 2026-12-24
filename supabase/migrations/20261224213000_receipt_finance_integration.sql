-- Integra o recebimento de mercadoria ao financeiro: cada item com valor
-- gera um título a pagar, quitado ou em aberto, vinculado ao recebimento
-- e à nota fiscal. A migration é idempotente e compatível com a foto da NF.

alter table public.financial_titles
  add column if not exists lot_id uuid references public.lots(id),
  add column if not exists receipt_id uuid references public.receipts(id),
  add column if not exists payment_method text,
  add column if not exists payment_notes text,
  add column if not exists invoice_reference text;

alter table public.financial_titles
  drop constraint if exists financial_titles_source_type_source_id_key;

alter table public.financial_titles
  drop constraint if exists financial_titles_payment_method_check;
alter table public.financial_titles
  add constraint financial_titles_payment_method_check
  check (
    payment_method is null
    or length(trim(payment_method)) between 1 and 80
  );

alter table public.financial_titles
  drop constraint if exists financial_titles_payment_notes_check;
alter table public.financial_titles
  add constraint financial_titles_payment_notes_check
  check (
    payment_notes is null
    or length(trim(payment_notes)) between 1 and 240
  );

alter table public.financial_titles
  drop constraint if exists financial_titles_invoice_reference_check;
alter table public.financial_titles
  add constraint financial_titles_invoice_reference_check
  check (
    invoice_reference is null
    or length(trim(invoice_reference)) between 1 and 80
  );

create unique index if not exists financial_titles_lot_id_key
  on public.financial_titles (lot_id)
  where lot_id is not null;

create unique index if not exists financial_titles_manual_source_key
  on public.financial_titles (source_type, source_id)
  where lot_id is null and source_id is not null;

create index if not exists financial_titles_receipt_id_idx
  on public.financial_titles (receipt_id)
  where receipt_id is not null;

create or replace function private.receipt_invoice_attachment(p_receipt_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.private_attachments a
  where a.receipt_id = p_receipt_id
    and (
      coalesce(to_jsonb(a)->>'kind', '') = 'invoice'
      or (
        a.lot_id is null
        and coalesce(to_jsonb(a)->>'kind', 'document') in ('document', 'invoice')
      )
    )
  order by
    case when coalesce(to_jsonb(a)->>'kind', '') = 'invoice' then 0 else 1 end,
    a.created_at,
    a.id
  limit 1;
$$;
revoke all on function private.receipt_invoice_attachment(uuid) from public, anon;
grant execute on function private.receipt_invoice_attachment(uuid) to authenticated;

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
  order by case when kind = 'cash' then 0 else 1 end, created_at, id
  limit 1;
  if v_account is not null then
    return v_account;
  end if;
  if v_actor is null then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  insert into public.financial_accounts(name, kind, created_by)
  values ('Caixa', 'cash', v_actor)
  on conflict (name) do update set active = true
  returning id into v_account;
  return v_account;
end;
$$;
revoke all on function private.default_finance_account() from public, anon;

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
      v_account := private.default_finance_account();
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

create or replace function private.receive_delivery(p_request_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt_id uuid;
  v_supplier_id uuid;
  v_reference text;
  v_received_at timestamptz;
  v_items jsonb;
  v_item jsonb;
  v_item_count integer;
  v_item_index integer := 0;
  v_total_cost numeric;
  v_variant public.item_variants;
  v_product public.products;
  v_quantity numeric;
  v_unit text;
  v_weight numeric;
  v_expiry date;
  v_manufactured date;
  v_item_cost numeric;
  v_code text;
  v_lot_id uuid;
  v_movement_request uuid;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'Identificador obrigatório.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select id into v_receipt_id
  from public.receipts
  where request_id = p_request_id;
  if found then return v_receipt_id; end if;

  v_supplier_id := (p_data->>'supplier_id')::uuid;
  v_reference := trim(p_data->>'reference');
  v_received_at := (p_data->>'received_at')::timestamptz;
  v_items := p_data->'items';
  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'Confira os itens desta entrega.';
  end if;
  v_item_count := coalesce(jsonb_array_length(v_items), 0);

  if v_reference is null or length(v_reference) not between 1 and 80 then
    raise exception 'Informe a nota fiscal ou referência da entrega.';
  end if;
  if v_received_at is null
    or v_received_at > now()
    or v_received_at < '1900-01-01'::timestamptz
  then
    raise exception 'Confira a data e a hora do recebimento.';
  end if;
  if v_item_count not between 1 and 50 then
    raise exception 'A entrega deve ter entre 1 e 50 itens.';
  end if;
  perform 1 from public.suppliers
  where id = v_supplier_id and active
  for share;
  if not found then raise exception 'Fornecedor indisponível.'; end if;

  select coalesce(sum((item->>'total_cost')::numeric), 0)
  into v_total_cost
  from jsonb_array_elements(v_items) as entries(item);

  if v_total_cost < 0 or v_total_cost > 999999999 or v_total_cost <> round(v_total_cost, 2) then
    raise exception 'Custo total da entrega inválido.';
  end if;

  insert into public.receipts(
    request_id, supplier_id, reference, received_at, item_count, total_cost
  ) values(
    p_request_id, v_supplier_id, v_reference, v_received_at, v_item_count, v_total_cost
  ) returning id into v_receipt_id;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_item_index := v_item_index + 1;

    select * into v_variant
    from public.item_variants
    where id = (v_item->>'variant_id')::uuid and active
    for share;
    if not found then raise exception 'Item % indisponível.', v_item_index; end if;

    select * into v_product
    from public.products
    where id = v_variant.product_id and active
    for share;
    if not found then raise exception 'Produto % indisponível.', v_item_index; end if;

    if (not v_product.has_variants and not v_variant.is_default)
      or (v_product.has_variants and v_variant.is_default)
    then
      raise exception 'Configuração inválida no item %.', v_item_index;
    end if;

    perform 1 from public.categories
    where id = v_product.category_id and active
    for share;
    if not found then raise exception 'Categoria indisponível no item %.', v_item_index; end if;

    perform 1 from public.storage_locations
    where id = (v_item->>'location_id')::uuid and active
    for share;
    if not found then raise exception 'Local indisponível no item %.', v_item_index; end if;

    v_quantity := (v_item->>'quantity')::numeric;
    v_unit := v_item->>'unit';
    v_weight := nullif(v_item->>'net_weight_kg', '')::numeric;
    v_expiry := nullif(v_item->>'expires_on', '')::date;
    v_manufactured := nullif(v_item->>'manufactured_on', '')::date;
    v_item_cost := (v_item->>'total_cost')::numeric;

    if v_quantity is null
      or v_quantity <= 0
      or v_quantity > 999999999
      or v_quantity <> round(v_quantity, 3)
      or v_unit is null
      or v_unit not in ('kg','g','l','un','pct','cx')
      or (v_unit in ('un','pct','cx') and v_quantity <> trunc(v_quantity))
    then
      raise exception 'Quantidade ou unidade inválida no item %.', v_item_index;
    end if;

    if v_product.requires_expiry and v_expiry is null then
      raise exception 'Informe a validade do item %.', v_item_index;
    end if;
    if (v_expiry is null) <> ((v_item->>'expiry_source') = 'not_applicable') then
      raise exception 'Confira a validade e sua origem no item %.', v_item_index;
    end if;
    if coalesce(v_item->>'expiry_source', '') not in ('supplier','internal','not_applicable') then
      raise exception 'Origem da validade inválida no item %.', v_item_index;
    end if;
    if v_expiry is not null
      and (v_expiry < (now() at time zone 'America/Sao_Paulo')::date
        or v_expiry < (v_received_at at time zone 'America/Sao_Paulo')::date)
    then
      raise exception 'Validade inválida no item %.', v_item_index;
    end if;
    if v_manufactured is not null
      and v_manufactured > (v_received_at at time zone 'America/Sao_Paulo')::date
    then
      raise exception 'Data de fabricação inválida no item %.', v_item_index;
    end if;
    if v_item_cost is null
      or v_item_cost < 0
      or v_item_cost > 999999999
      or v_item_cost <> round(v_item_cost, 2)
    then
      raise exception 'Preço total inválido no item %.', v_item_index;
    end if;
    if v_weight is not null
      and (v_weight <= 0 or v_weight > 999999999 or v_weight <> round(v_weight, 6))
    then
      raise exception 'Peso líquido inválido no item %.', v_item_index;
    end if;
    if length(trim(v_item->>'inspection_notes')) not between 3 and 1000 then
      raise exception 'Descreva a conferência do item %.', v_item_index;
    end if;

    -- Somente conversões exatas. Pacotes e caixas nunca são estimados.
    if v_unit = 'kg' then
      v_weight := v_quantity;
    elsif v_unit = 'g' then
      v_weight := v_quantity / 1000;
    elsif v_unit = 'un' and v_variant.unit_weight_kg is not null then
      v_weight := v_quantity * v_variant.unit_weight_kg;
    end if;

    v_code := coalesce(
      nullif(upper(trim(v_item->>'code')), ''),
      v_variant.sku || '-' ||
        to_char(v_received_at at time zone 'America/Sao_Paulo', 'YYYYMMDD') || '-' ||
        nextval('public.lot_code_sequence')::text
    );

    insert into public.lots(
      receipt_id, code, variant_id, location_id, supplier_id, supplier_lot,
      reference, received_at, manufactured_on, expires_on, expiry_source,
      unit, initial_quantity, initial_weight_kg, total_cost, quantity,
      inspection_notes
    ) values(
      v_receipt_id,
      v_code,
      v_variant.id,
      (v_item->>'location_id')::uuid,
      v_supplier_id,
      coalesce(v_item->>'supplier_lot', ''),
      v_reference,
      v_received_at,
      v_manufactured,
      v_expiry,
      v_item->>'expiry_source',
      v_unit,
      v_quantity,
      v_weight,
      v_item_cost,
      v_quantity,
      trim(v_item->>'inspection_notes')
    ) returning id into v_lot_id;

    v_movement_request := md5(p_request_id::text || ':' || v_item_index::text)::uuid;
    insert into public.stock_movements(
      request_id, lot_id, kind, quantity, balance_after, reason,
      operated_at, actor_name
    ) values(
      v_movement_request,
      v_lot_id,
      'receipt',
      v_quantity,
      v_quantity,
      'Recebimento de mercadoria',
      v_received_at,
      (select display_name from public.staff_members where user_id = auth.uid())
    );
  end loop;

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values(
    'receipts',
    v_receipt_id,
    'INSERT',
    null,
    jsonb_build_object(
      'supplier_id', v_supplier_id,
      'reference', v_reference,
      'received_at', v_received_at,
      'item_count', v_item_count,
      'total_cost', v_total_cost
    ),
    'Recebimento de mercadoria',
    auth.uid(),
    (select display_name from public.staff_members where user_id = auth.uid())
  );

  perform private.post_receipt_finance(p_request_id, v_receipt_id, p_data);
  return v_receipt_id;
end;
$$;

do $$
declare
  v_snapshot text := replace(
    pg_get_functiondef('private.operations_snapshot(text)'::regprocedure),
    chr(13) || chr(10),
    chr(10)
  );
  v_titles_anchor text := $anchor$    select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('paid_amount',p.paid,'outstanding_amount',t.amount-p.paid,'remaining_amount',t.amount-p.paid) order by t.due_on),'[]'::jsonb)
      into v_rows from public.financial_titles t cross join lateral
        (select coalesce(sum(case when reversal_of is null then amount else -amount end),0) paid from public.financial_settlements where title_id=t.id) p;
    v_result:=v_result||jsonb_build_object('titles',v_rows);$anchor$;
  v_receipts_anchor text := $anchor$    select coalesce(jsonb_agg(to_jsonb(c) order by created_at desc),'[]'::jsonb) into v_rows from public.receipts c;
    v_result:=v_result||jsonb_build_object('receipts',v_rows);
    select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'account_id',a.id,'name',a.name,'recorded_balance',$anchor$;
begin
  if strpos(v_snapshot, v_titles_anchor) = 0 or strpos(v_snapshot, v_receipts_anchor) = 0 then
    raise exception 'A consulta financeira não corresponde à versão esperada.';
  end if;
  v_snapshot := replace(v_snapshot, v_titles_anchor, $change$    select coalesce(jsonb_agg(
        to_jsonb(t) || jsonb_build_object(
          'paid_amount', p.paid,
          'outstanding_amount', t.amount - p.paid,
          'remaining_amount', t.amount - p.paid,
          'supplier_name', s.name,
          'invoice_attachment_id', private.receipt_invoice_attachment(coalesce(t.receipt_id, case when t.source_type = 'receipt' then t.source_id end)),
          'status', case
            when t.amount - p.paid <= 0 then 'paid'
            when t.due_on < (now() at time zone 'America/Sao_Paulo')::date then 'overdue'
            else 'open'
          end
        ) order by t.due_on, t.created_at
      ), '[]'::jsonb)
      into v_rows
      from public.financial_titles t
      left join public.receipts r on r.id = coalesce(t.receipt_id, case when t.source_type = 'receipt' then t.source_id end)
      left join public.suppliers s on s.id = r.supplier_id
      cross join lateral (
        select coalesce(sum(case when reversal_of is null then amount else -amount end), 0) paid
        from public.financial_settlements where title_id = t.id
      ) p;
    v_result:=v_result||jsonb_build_object('titles',v_rows);$change$);
  v_snapshot := replace(v_snapshot, v_receipts_anchor, $change$    select coalesce(jsonb_agg(to_jsonb(c) order by created_at desc),'[]'::jsonb) into v_rows from public.receipts c;
    v_result:=v_result||jsonb_build_object('receipts',v_rows);
    select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]'::jsonb) into v_rows
      from public.private_attachments a
      where a.receipt_id in (
        select coalesce(t.receipt_id, case when t.source_type = 'receipt' then t.source_id end)
        from public.financial_titles t
      )
      and (
        coalesce(to_jsonb(a)->>'kind', '') = 'invoice'
        or (
          a.lot_id is null
          and coalesce(to_jsonb(a)->>'kind', 'document') in ('document', 'invoice')
        )
      );
    v_result:=v_result||jsonb_build_object('attachments',v_rows);
    select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'account_id',a.id,'name',a.name,'recorded_balance',$change$);
  execute v_snapshot;
end $$;
