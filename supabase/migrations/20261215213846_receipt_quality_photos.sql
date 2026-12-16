alter table public.private_attachments
  add column lot_id uuid unique references public.lots(id);

create function private.receipt_quality_upload_owned(p_name text)
returns boolean
language sql stable set search_path = ''
as $$
  select public.can_manage_inventory() and p_name ~ (
    '^quality/' || auth.uid()::text || '/[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$'
  );
$$;
revoke all on function private.receipt_quality_upload_owned(text) from public, anon;
grant execute on function private.receipt_quality_upload_owned(text) to authenticated;

create function private.receipt_quality_upload_unlinked(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.receipt_quality_upload_owned(p_name)
    and not exists (
      select 1 from public.private_attachments where object_name = p_name
    );
$$;
revoke all on function private.receipt_quality_upload_unlinked(text) from public, anon;
grant execute on function private.receipt_quality_upload_unlinked(text) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    execute $policy$
      create policy receipt_quality_photo_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'frutalize-receipts'
        and private.receipt_quality_upload_owned(name))
    $policy$;
    -- As fotos só podem ser vinculadas nas primeiras 24 horas.
    -- Arquivos vinculados ficam imutáveis e fora da limpeza de rascunhos.
    execute $policy$
      create policy receipt_quality_photo_cleanup on storage.objects
      for delete to authenticated
      using (bucket_id = 'frutalize-receipts'
        and created_at < now() - interval '48 hours'
        and private.receipt_quality_upload_unlinked(name))
    $policy$;
  end if;
end $$;

create function private.receive_delivery_with_photos(p_request_id uuid, p_data jsonb)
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
      on a.lot_id = m.lot_id and a.receipt_id = v_receipt.id and a.created_by = v_actor;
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
      id, receipt_id, lot_id, object_name, mime_type, size_bytes, created_by
    )
    select v_photos[v_index], v_receipt_id, m.lot_id, v_name, 'image/jpeg', v_size, v_actor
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
revoke all on function private.receive_delivery_with_photos(uuid, jsonb) from public, anon;
grant execute on function private.receive_delivery_with_photos(uuid, jsonb) to authenticated;

create function public.receive_delivery_with_photos(p_request_id uuid, p_data jsonb)
returns uuid language sql set search_path = ''
as $$ select private.receive_delivery_with_photos(p_request_id, p_data); $$;
revoke all on function public.receive_delivery_with_photos(uuid, jsonb) from public, anon;
grant execute on function public.receive_delivery_with_photos(uuid, jsonb) to authenticated;

create function private.receipt_quality_photo(p_lot_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select id from public.private_attachments
  where lot_id = p_lot_id and public.can_manage_inventory();
$$;
revoke all on function private.receipt_quality_photo(uuid) from public, anon;
grant execute on function private.receipt_quality_photo(uuid) to authenticated;

create function public.receipt_quality_photo(p_lot_id uuid)
returns uuid language sql stable set search_path = ''
as $$ select private.receipt_quality_photo(p_lot_id); $$;
revoke all on function public.receipt_quality_photo(uuid) from public, anon;
grant execute on function public.receipt_quality_photo(uuid) to authenticated;
