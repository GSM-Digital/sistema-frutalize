-- Foto da nota fiscal no recebimento, vinculada ao recebimento e consultável
-- a partir de cada lote gerado. As fotos do item continuam em kind = quality.

alter table public.private_attachments
  add column if not exists kind text;

-- O histórico de anexos é imutável; o backfill precisa pausar o trigger.
alter table public.private_attachments disable trigger user;
update public.private_attachments
set kind = case
  when board_move_id is not null then 'preparation'
  when lot_id is not null and receipt_id is not null then 'quality'
  else 'document'
end
where kind is null;
alter table public.private_attachments enable trigger user;

alter table public.private_attachments
  alter column kind set default 'document',
  alter column kind set not null;

alter table public.private_attachments
  drop constraint if exists private_attachments_kind_check;
alter table public.private_attachments
  add constraint private_attachments_kind_check
  check (kind in ('document', 'quality', 'invoice', 'preparation'));

create unique index if not exists private_attachments_invoice_receipt_idx
  on public.private_attachments (receipt_id)
  where kind = 'invoice';

create function private.receipt_invoice_upload_owned(p_name text)
returns boolean
language sql stable set search_path = ''
as $$
  select public.can_manage_inventory() and p_name ~ (
    '^invoice/' || auth.uid()::text || '/[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$'
  );
$$;
revoke all on function private.receipt_invoice_upload_owned(text) from public, anon;
grant execute on function private.receipt_invoice_upload_owned(text) to authenticated;

create function private.receipt_invoice_upload_unlinked(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.receipt_invoice_upload_owned(p_name)
    and not exists (
      select 1 from public.private_attachments where object_name = p_name
    );
$$;
revoke all on function private.receipt_invoice_upload_unlinked(text) from public, anon;
grant execute on function private.receipt_invoice_upload_unlinked(text) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    execute $policy$
      create policy receipt_invoice_photo_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'frutalize-receipts'
        and private.receipt_invoice_upload_owned(name))
    $policy$;
    execute $policy$
      create policy receipt_invoice_photo_cleanup on storage.objects
      for delete to authenticated
      using (bucket_id = 'frutalize-receipts'
        and private.receipt_invoice_upload_unlinked(name))
    $policy$;
  end if;
end $$;

create or replace function private.receipt_quality_photo(p_lot_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select id from public.private_attachments
  where lot_id = p_lot_id and receipt_id is not null
    and kind = 'quality'
    and public.can_manage_inventory()
  order by created_at, id limit 1;
$$;

create or replace function private.receipt_quality_photos(p_lot_id uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(id order by created_at, id), '{}'::uuid[])
  from public.private_attachments
  where lot_id = p_lot_id and receipt_id is not null
    and kind = 'quality'
    and public.can_manage_inventory();
$$;

create function private.receipt_invoice_photo(p_lot_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.id
  from public.lots l
  join public.private_attachments a
    on a.receipt_id = l.receipt_id and a.kind = 'invoice'
  where l.id = p_lot_id and public.can_manage_inventory()
  order by a.created_at, a.id
  limit 1;
$$;
revoke all on function private.receipt_invoice_photo(uuid) from public, anon;
grant execute on function private.receipt_invoice_photo(uuid) to authenticated;

create function public.receipt_invoice_photo(p_lot_id uuid)
returns uuid language sql stable set search_path = ''
as $$ select private.receipt_invoice_photo(p_lot_id); $$;
revoke all on function public.receipt_invoice_photo(uuid) from public, anon;
grant execute on function public.receipt_invoice_photo(uuid) to authenticated;

create or replace function private.receive_delivery_with_photos_many(p_request_id uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_receipt public.receipts;
  v_receipt_id uuid;
  v_items jsonb := p_data->'items';
  v_item jsonb;
  v_ids jsonb;
  v_item_photo_ids uuid[];
  v_all_photo_ids uuid[] := '{}'::uuid[];
  v_existing_ids uuid[];
  v_expected_ids uuid[];
  v_id_text text;
  v_photo_id uuid;
  v_invoice_id uuid;
  v_existing_invoice uuid;
  v_index integer := 0;
  v_lot_id uuid;
  v_name text;
  v_object jsonb;
  v_size bigint;
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null or jsonb_typeof(v_items) is distinct from 'array'
    or jsonb_array_length(v_items) not between 1 and 50 then
    raise exception 'Informe de 1 a 50 itens por recebimento.';
  end if;
  if p_data ? 'invoice_photo_id'
    and jsonb_typeof(p_data->'invoice_photo_id') is distinct from 'null' then
    if jsonb_typeof(p_data->'invoice_photo_id') is distinct from 'string'
      or (p_data->>'invoice_photo_id') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
      raise exception 'Foto da nota fiscal inválida.';
    end if;
    v_invoice_id := (p_data->>'invoice_photo_id')::uuid;
  end if;
  for v_item in select value from jsonb_array_elements(v_items) loop
    v_index := v_index + 1;
    v_ids := v_item->'inspection_photo_ids';
    if jsonb_typeof(v_ids) is distinct from 'array'
      or jsonb_array_length(v_ids) not between 1 and 10 then
      raise exception 'Adicione de 1 a 10 fotos de conferência ao item %.', v_index;
    end if;
    v_item_photo_ids := '{}'::uuid[];
    for v_id_text in select value from jsonb_array_elements_text(v_ids) as entries(value) loop
      if v_id_text !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
        raise exception 'Foto inválida no item %.', v_index;
      end if;
      v_item_photo_ids := array_append(v_item_photo_ids, v_id_text::uuid);
    end loop;
    v_all_photo_ids := v_all_photo_ids || v_item_photo_ids;
  end loop;
  if v_invoice_id is not null then
    v_all_photo_ids := array_append(v_all_photo_ids, v_invoice_id);
  end if;
  if (select count(distinct id) from unnest(v_all_photo_ids) as photos(id))
    <> cardinality(v_all_photo_ids) then
    raise exception 'Anexe cada foto uma única vez por recebimento.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_receipt from public.receipts where request_id = p_request_id;
  if found then
    if v_receipt.created_by <> v_actor or v_receipt.item_count <> jsonb_array_length(v_items) then
      raise exception 'Este recebimento já foi registrado.';
    end if;
    v_index := 0;
    for v_item in select value from jsonb_array_elements(v_items) loop
      v_index := v_index + 1;
      select m.lot_id into v_lot_id from public.stock_movements m
        where m.request_id = md5(p_request_id::text || ':' || v_index::text)::uuid;
      select array_agg(value::uuid order by value::uuid) into v_expected_ids
        from jsonb_array_elements_text(v_item->'inspection_photo_ids') as entries(value);
      select array_agg(a.id order by a.id) into v_existing_ids
        from public.private_attachments a
        where a.lot_id = v_lot_id and a.receipt_id = v_receipt.id
          and a.created_by = v_actor and a.kind = 'quality';
      if v_lot_id is null or v_existing_ids is distinct from v_expected_ids then
        raise exception 'Este recebimento já foi registrado.';
      end if;
    end loop;
    select a.id into v_existing_invoice
      from public.private_attachments a
      where a.receipt_id = v_receipt.id and a.kind = 'invoice' and a.created_by = v_actor;
    if v_existing_invoice is distinct from v_invoice_id then
      raise exception 'Este recebimento já foi registrado.';
    end if;
    return v_receipt.id;
  end if;
  if to_regclass('storage.objects') is null then
    raise exception 'O armazenamento de fotos está indisponível.';
  end if;

  v_receipt_id := private.receive_delivery(p_request_id, p_data);
  v_index := 0;
  for v_item in select value from jsonb_array_elements(v_items) loop
    v_index := v_index + 1;
    select m.lot_id into v_lot_id from public.stock_movements m
      join public.lots l on l.id = m.lot_id and l.receipt_id = v_receipt_id
      where m.request_id = md5(p_request_id::text || ':' || v_index::text)::uuid;
    if v_lot_id is null then
      raise exception 'Não foi possível vincular as fotos do item %.', v_index;
    end if;
    for v_id_text in select value from jsonb_array_elements_text(v_item->'inspection_photo_ids') as entries(value) loop
      v_photo_id := v_id_text::uuid;
      v_name := 'quality/' || v_actor::text || '/' || p_request_id::text || '/' || v_photo_id::text || '.jpg';
      execute 'select to_jsonb(o) from storage.objects o
               where bucket_id = $1 and name = $2 and created_at > now() - interval ''24 hours'''
        into v_object using 'frutalize-receipts', v_name;
      v_size := (v_object->'metadata'->>'size')::bigint;
      if coalesce(v_object->>'owner_id', v_object->>'owner') is distinct from v_actor::text
        or v_object->'metadata'->>'mimetype' is distinct from 'image/jpeg'
        or v_size is null or v_size not between 1 and 3145728 then
        raise exception 'Envie novamente a foto de conferência do item %.', v_index;
      end if;
      insert into public.private_attachments(
        id, receipt_id, lot_id, object_name, mime_type, size_bytes, created_by, kind
      ) values (
        v_photo_id, v_receipt_id, v_lot_id, v_name, 'image/jpeg', v_size, v_actor, 'quality'
      );
    end loop;
  end loop;

  if v_invoice_id is not null then
    v_name := 'invoice/' || v_actor::text || '/' || p_request_id::text || '/' || v_invoice_id::text || '.jpg';
    execute 'select to_jsonb(o) from storage.objects o
             where bucket_id = $1 and name = $2 and created_at > now() - interval ''24 hours'''
      into v_object using 'frutalize-receipts', v_name;
    v_size := (v_object->'metadata'->>'size')::bigint;
    if coalesce(v_object->>'owner_id', v_object->>'owner') is distinct from v_actor::text
      or v_object->'metadata'->>'mimetype' is distinct from 'image/jpeg'
      or v_size is null or v_size not between 1 and 3145728 then
      raise exception 'Envie novamente a foto da nota fiscal.';
    end if;
    insert into public.private_attachments(
      id, receipt_id, lot_id, object_name, mime_type, size_bytes, created_by, kind
    ) values (
      v_invoice_id, v_receipt_id, null, v_name, 'image/jpeg', v_size, v_actor, 'invoice'
    );
  end if;
  return v_receipt_id;
end;
$$;

create or replace function private.receive_delivery_with_photos(p_request_id uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_receipt_id uuid;
  v_receipt public.receipts;
  v_photos uuid[];
  v_saved_photos uuid[];
  v_index integer;
  v_name text;
  v_object jsonb;
  v_size bigint;
begin
  if v_actor is null or not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_request_id is null or jsonb_typeof(p_data->'items') is distinct from 'array' then
    raise exception 'Confira os itens deste recebimento.';
  end if;
  if jsonb_array_length(p_data->'items') not between 1 and 50 then
    raise exception 'Informe de 1 a 50 itens por recebimento.';
  end if;
  select array_agg(
    case when item->>'inspection_photo_id' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
      then (item->>'inspection_photo_id')::uuid end order by position
  ) into v_photos
  from jsonb_array_elements(p_data->'items') with ordinality as entries(item, position);

  v_index := array_position(v_photos, null);
  if v_index is not null then
    raise exception 'Adicione uma foto de conferência ao item %.', v_index;
  end if;
  if (select count(distinct photo) from unnest(v_photos) photo) <> cardinality(v_photos) then
    raise exception 'Anexe uma foto separadamente em cada item.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_receipt from public.receipts where request_id = p_request_id;
  if found then
    if v_receipt.created_by <> v_actor or v_receipt.item_count <> cardinality(v_photos) then
      raise exception 'Este recebimento já foi registrado.';
    end if;
    select array_agg(a.id order by entry.position) into v_saved_photos
    from generate_subscripts(v_photos, 1) as entry(position)
    left join public.stock_movements m
      on m.request_id = md5(p_request_id::text || ':' || entry.position::text)::uuid
    left join public.private_attachments a
      on a.lot_id = m.lot_id and a.receipt_id = v_receipt.id
      and a.created_by = v_actor and a.kind = 'quality';
    if v_saved_photos is distinct from v_photos then
      raise exception 'Este recebimento já foi registrado.';
    end if;
    return v_receipt.id;
  end if;
  if to_regclass('storage.objects') is null then
    raise exception 'O armazenamento de fotos está indisponível.';
  end if;

  v_receipt_id := private.receive_delivery(p_request_id, p_data);
  for v_index in 1 .. cardinality(v_photos) loop
    v_name := 'quality/' || v_actor::text || '/' || p_request_id::text || '/' || v_photos[v_index]::text || '.jpg';
    execute 'select to_jsonb(o) from storage.objects o
             where bucket_id = $1 and name = $2 and created_at > now() - interval ''24 hours'''
      into v_object using 'frutalize-receipts', v_name;
    v_size := (v_object->'metadata'->>'size')::bigint;
    if coalesce(v_object->>'owner_id', v_object->>'owner') is distinct from v_actor::text
      or v_object->'metadata'->>'mimetype' is distinct from 'image/jpeg'
      or v_size is null or v_size not between 1 and 3145728 then
      raise exception 'Envie novamente a foto de conferência do item %.', v_index;
    end if;
    insert into public.private_attachments(
      id, receipt_id, lot_id, object_name, mime_type, size_bytes, created_by, kind
    )
    select v_photos[v_index], v_receipt_id, m.lot_id, v_name, 'image/jpeg', v_size, v_actor, 'quality'
    from public.stock_movements m
    join public.lots l on l.id = m.lot_id and l.receipt_id = v_receipt_id
    where m.request_id = md5(p_request_id::text || ':' || v_index::text)::uuid;
    if not found then
      raise exception 'Não foi possível vincular a foto do item %.', v_index;
    end if;
  end loop;
  return v_receipt_id;
end;
$$;
