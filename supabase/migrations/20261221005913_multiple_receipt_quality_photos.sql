alter table public.private_attachments
  drop constraint if exists private_attachments_lot_id_key;
create index if not exists private_attachments_lot_id_idx
  on public.private_attachments(lot_id, created_at, id);

-- Before a receipt is saved, its owner can replace a staged photo immediately.
-- Linked evidence remains immutable.
do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists receipt_quality_photo_cleanup on storage.objects';
    execute $policy$
      create policy receipt_quality_photo_cleanup on storage.objects
      for delete to authenticated
      using (bucket_id = 'frutalize-receipts'
        and private.receipt_quality_upload_unlinked(name))
    $policy$;
  end if;
end $$;

create function private.receive_delivery_with_photos_many(p_request_id uuid, p_data jsonb)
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
        where a.lot_id = v_lot_id and a.receipt_id = v_receipt.id and a.created_by = v_actor;
      if v_lot_id is null or v_existing_ids is distinct from v_expected_ids then
        raise exception 'Este recebimento já foi registrado.';
      end if;
    end loop;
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
        id, receipt_id, lot_id, object_name, mime_type, size_bytes, created_by
      ) values (
        v_photo_id, v_receipt_id, v_lot_id, v_name, 'image/jpeg', v_size, v_actor
      );
    end loop;
  end loop;
  return v_receipt_id;
end;
$$;
revoke all on function private.receive_delivery_with_photos_many(uuid, jsonb) from public, anon;
grant execute on function private.receive_delivery_with_photos_many(uuid, jsonb) to authenticated;

create function public.receive_delivery_with_photos_many(p_request_id uuid, p_data jsonb)
returns uuid language sql set search_path = ''
as $$ select private.receive_delivery_with_photos_many(p_request_id, p_data); $$;
revoke all on function public.receive_delivery_with_photos_many(uuid, jsonb) from public, anon;
grant execute on function public.receive_delivery_with_photos_many(uuid, jsonb) to authenticated;

create or replace function private.receipt_quality_photo(p_lot_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select id from public.private_attachments
  where lot_id = p_lot_id and public.can_manage_inventory()
  order by created_at, id limit 1;
$$;

create function private.receipt_quality_photos(p_lot_id uuid)
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(id order by created_at, id), '{}'::uuid[])
  from public.private_attachments
  where lot_id = p_lot_id and public.can_manage_inventory();
$$;
revoke all on function private.receipt_quality_photos(uuid) from public, anon;
grant execute on function private.receipt_quality_photos(uuid) to authenticated;

create function public.receipt_quality_photos(p_lot_id uuid)
returns uuid[] language sql stable set search_path = ''
as $$ select private.receipt_quality_photos(p_lot_id); $$;
revoke all on function public.receipt_quality_photos(uuid) from public, anon;
grant execute on function public.receipt_quality_photos(uuid) to authenticated;
