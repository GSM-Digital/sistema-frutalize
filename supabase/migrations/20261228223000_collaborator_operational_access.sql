-- Libera leitura e operação de estoque/esteira/ponto para o colaborador,
-- sem abrir recebimento, financeiro, cadastros ou gestão administrativa.

create or replace function public.can_read_inventory()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_members
    where user_id = (select auth.uid())
      and active
      and role in ('admin', 'collaborator')
  );
$$;
revoke all on function public.can_read_inventory() from public, anon;
grant execute on function public.can_read_inventory() to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'categories','products','item_variants','suppliers','storage_locations',
    'lots','stock_movements','audit_events','production_runs','production_inputs',
    'product_inputs'
  ]
  loop
    execute format('drop policy if exists inventory_admin_read on public.%I', t);
    execute format('drop policy if exists inventory_staff_read on public.%I', t);
    execute format(
      'create policy inventory_staff_read on public.%I for select to authenticated using ((select public.can_read_inventory()))',
      t
    );
  end loop;
end $$;

drop policy if exists staff_self_read on public.staff_members;
drop policy if exists staff_operational_read on public.staff_members;
create policy staff_self_read on public.staff_members
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy staff_operational_read on public.staff_members
  for select to authenticated
  using ((select public.can_read_inventory()) and active);

create or replace function private.stock_board_actor()
returns text language plpgsql stable set search_path = '' as $$
declare
  v_name text;
begin
  select display_name into v_name from public.staff_members
  where user_id = auth.uid()
    and active
    and role in ('admin', 'collaborator')
    and onboarding_completed_at is not null;
  if not found then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  return v_name;
end;
$$;

create or replace function private.fruit_is_in_stock(p_lot_id uuid, p_quantity numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_read_inventory() and p_quantity > coalesce((
    select sum(a.quantity) from private.production_board_allocations a
    where a.lot_id = p_lot_id and a.quantity > 0
  ), 0);
$$;


create or replace function private.start_production(
  p_request_id uuid,
  p_lot_id uuid,
  p_quantity numeric,
  p_operated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot public.lots;
  v_run_id uuid;
  v_movement_id uuid;
  v_code text;
begin
  if not public.can_read_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null then raise exception 'Identificador obrigatório.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select id into v_run_id
  from public.production_runs
  where request_id = p_request_id;
  if found then
    perform private.assign_production_sealer_stamp(v_run_id);
    return v_run_id;
  end if;

  select * into v_lot
  from public.lots
  where id = p_lot_id
  for update;
  if not found then raise exception 'Lote não encontrado.'; end if;

  if p_quantity is null
    or p_quantity <= 0
    or p_quantity > 999999999
    or p_quantity <> round(p_quantity, 3)
    or (v_lot.unit in ('un', 'pct', 'cx') and p_quantity <> trunc(p_quantity))
  then
    raise exception 'Quantidade inválida para a unidade do lote.';
  end if;
  if p_quantity > v_lot.quantity then
    raise exception 'Saldo insuficiente neste lote.';
  end if;
  if p_operated_at is null
    or p_operated_at > now()
    or p_operated_at < v_lot.received_at
  then
    raise exception 'Data operacional fora do período do lote.';
  end if;
  if v_lot.expires_on is not null
    and v_lot.expires_on < (now() at time zone 'America/Sao_Paulo')::date
  then
    raise exception 'Lotes vencidos não podem ser enviados para produção.';
  end if;
  perform 1
  from public.item_variants variant
  join public.products product on product.id = variant.product_id
  join public.categories category on category.id = product.category_id
  where variant.id = v_lot.variant_id
    and lower(trim(category.name)) in ('frutas', 'frutas recebidas');
  if not found then
    raise exception 'Somente frutas recebidas podem iniciar esta produção.';
  end if;

  v_code := 'PRD-' ||
    to_char(p_operated_at at time zone 'America/Sao_Paulo', 'YYYYMMDD') || '-' ||
    nextval('public.production_code_sequence')::text;

  insert into public.production_runs(request_id, code, started_at)
  values(p_request_id, v_code, p_operated_at)
  returning id into v_run_id;

  update public.lots
  set quantity = quantity - p_quantity
  where id = p_lot_id;

  insert into public.stock_movements(
    request_id, lot_id, kind, quantity, balance_after, reason,
    operated_at, actor_name
  ) values(
    p_request_id,
    p_lot_id,
    'production_input',
    -p_quantity,
    v_lot.quantity - p_quantity,
    'Envio para produção ' || v_code,
    p_operated_at,
    (select display_name from public.staff_members where user_id = auth.uid())
  ) returning id into v_movement_id;

  insert into public.production_inputs(
    production_run_id, source_lot_id, movement_id, quantity, unit, input_cost
  ) values(
    v_run_id,
    p_lot_id,
    v_movement_id,
    p_quantity,
    v_lot.unit,
    round(v_lot.unit_cost * p_quantity, 2)
  );

  perform private.assign_production_sealer_stamp(v_run_id);

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values(
    'production_runs',
    v_run_id,
    'INSERT',
    null,
    jsonb_build_object(
      'code', v_code,
      'source_lot_id', p_lot_id,
      'quantity', p_quantity,
      'unit', v_lot.unit
    ),
    'Produção iniciada',
    auth.uid(),
    (select display_name from public.staff_members where user_id = auth.uid())
  );

  return v_run_id;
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
  if not public.can_read_inventory() then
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


create or replace function private.save_production_board_column(
  p_column_id uuid, p_title text, p_stage smallint, p_target_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_position integer;
  v_target_position integer;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('production_board_columns', 0));
  if p_target_id is null and (p_title is null or char_length(trim(p_title)) not between 1 and 60) then
    raise exception 'Informe um título com até 60 caracteres.';
  end if;

  if p_column_id is null then
    if p_stage is null or p_stage not between 2 and 5 or p_target_id is not null then
      raise exception 'Selecione a etapa de produção desta coluna.';
    end if;
    insert into private.production_board_columns (title, stage, position)
    select trim(p_title), p_stage, coalesce(max(position), 0) + 1
    from private.production_board_columns;
    return;
  end if;

  select position into v_position from private.production_board_columns where id = p_column_id;
  if not found then raise exception 'Esta coluna não foi encontrada.'; end if;
  if v_position = 1 then raise exception 'Estoque de frutas é a primeira coluna da esteira.'; end if;
  if p_target_id is null then
    update private.production_board_columns set title = trim(p_title) where id = p_column_id;
    return;
  end if;
  select position into v_target_position from private.production_board_columns where id = p_target_id;
  if not found then raise exception 'A coluna de destino não foi encontrada.'; end if;
  if v_target_position = 1 then raise exception 'Estoque de frutas é a primeira coluna da esteira.'; end if;
  if v_position = v_target_position then return; end if;

  update private.production_board_columns
  set position = case when id = p_column_id then v_target_position
                      when v_position < v_target_position then position - 1
                      else position + 1 end
  where position between least(v_position, v_target_position) and greatest(v_position, v_target_position);
end;
$$;

create or replace function private.receipt_quality_upload_owned(p_name text)
returns boolean
language sql stable set search_path = ''
as $$
  select public.can_read_inventory() and p_name ~ (
    '^quality/' || auth.uid()::text || '/[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$'
  );
$$;

create or replace function private.receipt_quality_photo(p_lot_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select id from public.private_attachments
  where lot_id = p_lot_id and receipt_id is not null
    and kind = 'quality'
    and public.can_read_inventory()
  order by created_at, id limit 1;
$$;

create or replace function private.receipt_quality_photos(p_lot_id uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(id order by created_at, id), '{}'::uuid[])
  from public.private_attachments
  where lot_id = p_lot_id and receipt_id is not null
    and kind = 'quality'
    and public.can_read_inventory();
$$;

create or replace function private.receipt_invoice_photo(p_lot_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.id
  from public.lots l
  join public.private_attachments a
    on a.receipt_id = l.receipt_id and a.kind = 'invoice'
  where l.id = p_lot_id and public.can_read_inventory()
  order by a.created_at, a.id
  limit 1;
$$;

create or replace function private.preparation_completion_photos(p_lot_id uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(a.id order by a.created_at, a.id), '{}'::uuid[])
  from public.private_attachments a
  join private.production_board_moves m on m.id = a.board_move_id
  where m.source_lot_id = p_lot_id and public.can_read_inventory();
$$;

create or replace function public.update_own_display_name(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.can_operate_production() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 120 then
    raise exception 'Informe um nome entre 2 e 120 caracteres.';
  end if;
  update public.staff_members
  set display_name = trim(p_name)
  where user_id = auth.uid() and active;
  if not found then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.update_own_display_name(text) from public, anon;
grant execute on function public.update_own_display_name(text) to authenticated;

create or replace function public.inventory_attachment_for_read(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.private_attachments;
begin
  if not public.can_read_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  select * into v_row
  from public.private_attachments
  where id = p_id
    and kind in ('quality', 'invoice', 'preparation', 'document');
  if not found then
    return null;
  end if;
  -- Documentos financeiros ficam de fora: o colaborador só lê evidências de estoque.
  if v_row.kind = 'document' and v_row.lot_id is null and v_row.receipt_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'object_name', v_row.object_name,
    'mime_type', v_row.mime_type,
    'kind', v_row.kind,
    'lot_id', v_row.lot_id,
    'board_move_id', v_row.board_move_id
  );
end;
$$;
revoke all on function public.inventory_attachment_for_read(uuid) from public, anon;
grant execute on function public.inventory_attachment_for_read(uuid) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists frutalize_receipts_read on storage.objects';
    execute $policy$
      create policy frutalize_receipts_read on storage.objects
      for select to authenticated
      using (
        bucket_id = 'frutalize-receipts'
        and (
          (select public.can_read_inventory())
          or private.time_clock_photo_owned(name)
        )
      )
    $policy$;
  end if;
end $$;
