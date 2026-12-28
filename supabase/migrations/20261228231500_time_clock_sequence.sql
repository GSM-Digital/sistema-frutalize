-- Sequência diária do ponto: Entrada → Saída intervalo → Volta intervalo → Saída.
-- Cada tipo vale uma vez por turno. A Saída pode ocorrer sem intervalo.
-- Turno que cruza a meia-noite: se o dia civil anterior em America/Sao_Paulo
-- tiver Entrada sem Saída, as batidas seguintes continuam esse turno até a
-- Saída. Depois disso, um novo turno pode começar no mesmo dia civil.
-- A continuação considera só o dia civil imediatamente anterior.

create or replace function private.time_clock_local_date(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select (timezone('America/Sao_Paulo', p_at))::date;
$$;

create or replace function private.time_clock_active_shift_types(p_staff uuid)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today date := private.time_clock_local_date(now());
  v_yesterday date := v_today - 1;
  v_yesterday_types text[];
  v_today_types text[];
  v_close timestamptz;
begin
  select coalesce(array_agg(entry_type order by recorded_at), '{}')
    into v_yesterday_types
  from public.time_clock_entries
  where staff_member_id = p_staff
    and private.time_clock_local_date(recorded_at) = v_yesterday;

  select coalesce(array_agg(entry_type order by recorded_at), '{}')
    into v_today_types
  from public.time_clock_entries
  where staff_member_id = p_staff
    and private.time_clock_local_date(recorded_at) = v_today;

  if 'entrada' = any (v_yesterday_types) and not ('saida' = any (v_yesterday_types)) then
    if 'saida' = any (v_today_types) then
      select recorded_at into v_close
      from public.time_clock_entries
      where staff_member_id = p_staff
        and entry_type = 'saida'
        and private.time_clock_local_date(recorded_at) = v_today
      order by recorded_at
      limit 1;
      select coalesce(array_agg(entry_type order by recorded_at), '{}')
        into v_today_types
      from public.time_clock_entries
      where staff_member_id = p_staff
        and recorded_at > v_close;
      return v_today_types;
    end if;
    return v_yesterday_types || v_today_types;
  end if;

  return v_today_types;
end;
$$;

create or replace function private.time_clock_sequence_error(p_done text[], p_next text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_done text[] := coalesce(p_done, '{}');
begin
  if p_next not in ('entrada', 'saida_intervalo', 'volta_intervalo', 'saida') then
    return 'Selecione o tipo da batida.';
  end if;
  if 'saida' = any (v_done) then
    return 'As batidas de hoje já foram concluídas. Não é possível registrar outro ponto neste turno.';
  end if;
  if p_next = any (v_done) then
    return case p_next
      when 'entrada' then 'Entrada já foi registrada neste turno. Essa batida não pode ser repetida hoje.'
      when 'saida_intervalo' then 'Saída intervalo já foi registrada neste turno. Essa batida não pode ser repetida hoje.'
      when 'volta_intervalo' then 'Volta intervalo já foi registrada neste turno. Essa batida não pode ser repetida hoje.'
      else 'Saída já foi registrada neste turno. Essa batida não pode ser repetida hoje.'
    end;
  end if;
  if not ('entrada' = any (v_done)) then
    if p_next = 'entrada' then
      return null;
    end if;
    return 'Registre a entrada antes das outras batidas.';
  end if;
  if p_next = 'entrada' then
    return 'Entrada já foi registrada neste turno. Essa batida não pode ser repetida hoje.';
  end if;
  if not ('saida_intervalo' = any (v_done)) then
    if p_next in ('saida_intervalo', 'saida') then
      return null;
    end if;
    return 'Registre a saída do intervalo antes da volta do intervalo.';
  end if;
  if not ('volta_intervalo' = any (v_done)) then
    if p_next in ('volta_intervalo', 'saida') then
      return null;
    end if;
  end if;
  if p_next = 'saida' then
    return null;
  end if;
  return 'Esta batida não está disponível agora.';
end;
$$;

create or replace function private.record_time_clock_entry(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_settings public.time_clock_settings;
  v_type text;
  v_lat numeric;
  v_lng numeric;
  v_accuracy numeric;
  v_distance numeric;
  v_photo text;
  v_notes text;
  v_object jsonb;
  v_size bigint;
  v_id uuid;
  v_done text[];
  v_sequence_error text;
begin
  if v_actor is null or not private.is_active_staff() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  perform 1 from public.staff_members where user_id = v_actor for update;
  select * into v_settings from public.time_clock_settings where id;
  if v_settings.latitude is null or v_settings.longitude is null then
    raise exception 'A localização da Frutalize ainda não foi calibrada. Peça ao administrador para configurar o ponto.';
  end if;
  v_type := p_data->>'entry_type';
  if v_type not in ('entrada', 'saida_intervalo', 'volta_intervalo', 'saida') then
    raise exception 'Selecione o tipo da batida.';
  end if;
  v_done := private.time_clock_active_shift_types(v_actor);
  v_sequence_error := private.time_clock_sequence_error(v_done, v_type);
  if v_sequence_error is not null then
    raise exception '%', v_sequence_error;
  end if;
  begin
    v_lat := (p_data->>'latitude')::numeric;
    v_lng := (p_data->>'longitude')::numeric;
  exception when invalid_text_representation then
    raise exception 'Não foi possível ler a localização. Ative o GPS e tente de novo.';
  end;
  if v_lat is null or v_lng is null or v_lat < -90 or v_lat > 90
    or v_lng < -180 or v_lng > 180 then
    raise exception 'Não foi possível ler a localização. Ative o GPS e tente de novo.';
  end if;
  v_accuracy := nullif(p_data->>'accuracy_meters', '')::numeric;
  v_photo := trim(coalesce(p_data->>'photo_url', ''));
  v_notes := nullif(trim(coalesce(p_data->>'notes', '')), '');
  if v_photo = '' then
    raise exception 'A foto é obrigatória para bater o ponto.';
  end if;
  if v_photo !~ (
    '^time-clock/' || v_actor::text || '/[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$'
  ) then
    raise exception 'Envie novamente a foto do ponto.';
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'select to_jsonb(o) from storage.objects o
             where bucket_id = $1 and name = $2'
      into v_object using 'frutalize-receipts', v_photo;
    v_size := (v_object->'metadata'->>'size')::bigint;
    if v_object is null
      or coalesce(v_object->>'owner_id', v_object->>'owner') is distinct from v_actor::text
      or v_object->'metadata'->>'mimetype' is distinct from 'image/jpeg'
      or v_size is null or v_size not between 1 and 3145728 then
      raise exception 'Envie novamente a foto do ponto.';
    end if;
  end if;
  v_distance := private.haversine_meters(
    v_lat, v_lng, v_settings.latitude, v_settings.longitude
  );
  if v_distance > v_settings.radius_meters then
    raise exception
      'Você está a % m da %. O ponto só pode ser registrado em até % m.',
      trim(to_char(v_distance, 'FM999999990.00')),
      v_settings.location_name,
      v_settings.radius_meters;
  end if;
  insert into public.time_clock_entries (
    staff_member_id, entry_type, latitude, longitude, accuracy_meters,
    distance_meters, within_radius, photo_url, notes
  ) values (
    v_actor, v_type, v_lat, v_lng, v_accuracy,
    v_distance, true, v_photo, v_notes
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function private.time_clock_local_date(timestamptz) from public, anon, authenticated;
revoke all on function private.time_clock_active_shift_types(uuid) from public, anon, authenticated;
revoke all on function private.time_clock_sequence_error(text[], text) from public, anon, authenticated;
revoke all on function private.record_time_clock_entry(jsonb) from public, anon;
grant execute on function private.record_time_clock_entry(jsonb) to authenticated;
