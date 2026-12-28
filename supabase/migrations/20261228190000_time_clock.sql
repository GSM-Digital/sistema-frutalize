-- Registro de ponto com geolocalização, raio da Frutalize e foto obrigatória.
-- staff_members usa user_id como chave; staff_member_id aponta para esse valor.

create table if not exists public.time_clock_settings (
  id boolean primary key default true check (id),
  location_name text not null default 'Frutalize'
    check (length(trim(location_name)) between 2 and 80),
  latitude numeric(10,7),
  longitude numeric(10,7),
  radius_meters integer not null default 50
    check (radius_meters between 1 and 5000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  check (
    (latitude is null and longitude is null)
    or (
      latitude between -90 and 90
      and longitude between -180 and 180
    )
  )
);

insert into public.time_clock_settings (id, location_name, radius_meters)
values (true, 'Frutalize', 50)
on conflict (id) do nothing;

create table if not exists public.time_clock_entries (
  id uuid primary key default gen_random_uuid(),
  staff_member_id uuid not null references public.staff_members(user_id),
  entry_type text not null
    check (entry_type in ('entrada', 'saida_intervalo', 'volta_intervalo', 'saida')),
  recorded_at timestamptz not null default now(),
  latitude numeric(10,7) not null,
  longitude numeric(10,7) not null,
  accuracy_meters numeric(10,2),
  distance_meters numeric(12,2) not null,
  within_radius boolean not null,
  photo_url text not null check (length(trim(photo_url)) between 8 and 400),
  notes text check (notes is null or length(notes) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists time_clock_entries_staff_recorded_idx
  on public.time_clock_entries (staff_member_id, recorded_at desc);
create index if not exists time_clock_entries_recorded_idx
  on public.time_clock_entries (recorded_at desc);

alter table public.time_clock_settings enable row level security;
alter table public.time_clock_entries enable row level security;
revoke all on public.time_clock_settings from anon, authenticated;
revoke all on public.time_clock_entries from anon, authenticated;
grant select on public.time_clock_settings to authenticated;
grant select on public.time_clock_entries to authenticated;

drop policy if exists time_clock_settings_read on public.time_clock_settings;
create policy time_clock_settings_read on public.time_clock_settings
  for select to authenticated
  using (
    exists (
      select 1 from public.staff_members
      where user_id = (select auth.uid()) and active
    )
  );

drop policy if exists time_clock_entries_read on public.time_clock_entries;
create policy time_clock_entries_read on public.time_clock_entries
  for select to authenticated
  using (
    (select public.can_manage_inventory())
    or staff_member_id = (select auth.uid())
  );

create or replace function private.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff_members
    where user_id = auth.uid() and active
  );
$$;

create or replace function private.haversine_meters(
  p_lat1 numeric,
  p_lon1 numeric,
  p_lat2 numeric,
  p_lon2 numeric
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(
    (
      6371000 * 2 * asin(
        least(
          1::numeric,
          sqrt(
            power(sin(radians((p_lat2 - p_lat1) / 2)), 2)
            + cos(radians(p_lat1))
              * cos(radians(p_lat2))
              * power(sin(radians((p_lon2 - p_lon1) / 2)), 2)
          )
        )
      )
    )::numeric,
    2
  );
$$;

create or replace function private.time_clock_photo_owned(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.is_active_staff()
    and p_name ~ (
      '^time-clock/' || auth.uid()::text || '/[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$'
    );
$$;

create or replace function private.save_time_clock_settings(p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lat numeric;
  v_lng numeric;
  v_radius integer;
  v_name text;
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  v_name := coalesce(nullif(trim(p_data->>'location_name'), ''), 'Frutalize');
  v_lat := nullif(p_data->>'latitude', '')::numeric;
  v_lng := nullif(p_data->>'longitude', '')::numeric;
  v_radius := coalesce(nullif(p_data->>'radius_meters', '')::integer, 50);
  if (v_lat is null) <> (v_lng is null) then
    raise exception 'Informe latitude e longitude juntas.';
  end if;
  if v_lat is not null and (v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180) then
    raise exception 'Coordenadas inválidas.';
  end if;
  if v_radius < 1 or v_radius > 5000 then
    raise exception 'Informe um raio entre 1 e 5000 metros.';
  end if;
  update public.time_clock_settings
  set location_name = v_name,
      latitude = v_lat,
      longitude = v_lng,
      radius_meters = v_radius,
      updated_at = now(),
      updated_by = auth.uid()
  where id;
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
begin
  if v_actor is null or not private.is_active_staff() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  select * into v_settings from public.time_clock_settings where id;
  if v_settings.latitude is null or v_settings.longitude is null then
    raise exception 'A localização da Frutalize ainda não foi calibrada. Peça ao administrador para configurar o ponto.';
  end if;
  v_type := p_data->>'entry_type';
  if v_type not in ('entrada', 'saida_intervalo', 'volta_intervalo', 'saida') then
    raise exception 'Selecione o tipo da batida.';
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

create or replace function public.save_time_clock_settings(p_data jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.save_time_clock_settings(p_data);
$$;

create or replace function public.record_time_clock_entry(p_data jsonb)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.record_time_clock_entry(p_data);
$$;

revoke all on function private.is_active_staff() from public, anon;
revoke all on function private.haversine_meters(numeric, numeric, numeric, numeric)
  from public, anon, authenticated;
revoke all on function private.time_clock_photo_owned(text) from public, anon;
revoke all on function private.save_time_clock_settings(jsonb) from public, anon;
revoke all on function private.record_time_clock_entry(jsonb) from public, anon;
grant execute on function private.is_active_staff() to authenticated;
grant execute on function private.time_clock_photo_owned(text) to authenticated;
grant execute on function private.save_time_clock_settings(jsonb) to authenticated;
grant execute on function private.record_time_clock_entry(jsonb) to authenticated;
revoke all on function public.save_time_clock_settings(jsonb) from public, anon;
revoke all on function public.record_time_clock_entry(jsonb) from public, anon;
grant execute on function public.save_time_clock_settings(jsonb) to authenticated;
grant execute on function public.record_time_clock_entry(jsonb) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    execute $policy$
      create policy time_clock_photo_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'frutalize-receipts'
        and private.time_clock_photo_owned(name)
      )
    $policy$;
    execute $policy$
      create policy time_clock_photo_read on storage.objects
      for select to authenticated
      using (
        bucket_id = 'frutalize-receipts'
        and name like 'time-clock/%'
        and (
          (select public.can_manage_inventory())
          or private.time_clock_photo_owned(name)
        )
      )
    $policy$;
  end if;
end $$;
