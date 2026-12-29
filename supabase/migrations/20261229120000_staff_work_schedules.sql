-- Jornada semanal de trabalho por usuário (Colaborador e Gestor).
-- weekday segue o padrão EXTRACT(DOW): 0 = domingo, 1 = segunda ... 6 = sábado.
-- Usuário sem registros nesta tabela mantém o lembrete de ponto ativo todos os dias.

create table if not exists public.staff_work_schedules (
  staff_member_id uuid not null
    references public.staff_members(user_id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  works boolean not null default false,
  start_time time,
  end_time time,
  break_minutes integer not null default 0
    check (break_minutes between 0 and 720),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key (staff_member_id, weekday),
  check (
    (
      works = false
      and start_time is null
      and end_time is null
      and break_minutes = 0
    )
    or (
      works = true
      and start_time is not null
      and end_time is not null
      and end_time > start_time
      and (extract(epoch from (end_time - start_time)) / 60) > break_minutes
    )
  )
);

alter table public.staff_work_schedules enable row level security;
revoke all on public.staff_work_schedules from anon, authenticated;
grant select on public.staff_work_schedules to authenticated;

drop policy if exists staff_work_schedules_read on public.staff_work_schedules;
create policy staff_work_schedules_read on public.staff_work_schedules
  for select to authenticated
  using (
    (select public.can_manage_inventory())
    or staff_member_id = (select auth.uid())
  );

create or replace function private.save_staff_work_schedule(
  p_user_id uuid,
  p_days jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_weekday integer;
  v_works boolean;
  v_start time;
  v_end time;
  v_break integer;
  v_seen integer[] := array[]::integer[];
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;

  if p_user_id is null or not exists (
    select 1 from public.staff_members where user_id = p_user_id
  ) then
    raise exception 'Cadastro não encontrado.';
  end if;

  if p_days is null or jsonb_typeof(p_days) <> 'array' then
    raise exception 'Informe os dias da jornada.';
  end if;

  if jsonb_array_length(p_days) = 0 then
    delete from public.staff_work_schedules
    where staff_member_id = p_user_id;
    return;
  end if;

  if jsonb_array_length(p_days) <> 7 then
    raise exception 'Informe todos os 7 dias da semana.';
  end if;

  for v_item in select value from jsonb_array_elements(p_days)
  loop
    begin
      v_weekday := (v_item->>'weekday')::integer;
    exception when invalid_text_representation then
      raise exception 'Dia da semana inválido.';
    end;

    if v_weekday is null or v_weekday < 0 or v_weekday > 6 then
      raise exception 'Dia da semana inválido.';
    end if;

    if v_weekday = any(v_seen) then
      raise exception 'Dia da semana duplicado na jornada.';
    end if;
    v_seen := array_append(v_seen, v_weekday);

    v_works := coalesce((v_item->>'works')::boolean, false);

    if v_works then
      begin
        v_start := nullif(trim(coalesce(v_item->>'start_time', '')), '')::time;
        v_end := nullif(trim(coalesce(v_item->>'end_time', '')), '')::time;
        v_break := coalesce(nullif(trim(coalesce(v_item->>'break_minutes', '')), '')::integer, 0);
      exception when invalid_text_representation or datetime_field_overflow then
        raise exception 'Horário ou intervalo inválido na jornada.';
      end;

      if v_start is null or v_end is null then
        raise exception 'Informe entrada e saída para todos os dias de trabalho.';
      end if;
      if v_end <= v_start then
        raise exception 'O horário de saída precisa ser depois da entrada.';
      end if;
      if v_break < 0 or v_break > 720 then
        raise exception 'Informe um intervalo entre 0 e 720 minutos.';
      end if;
      if (extract(epoch from (v_end - v_start)) / 60) <= v_break then
        raise exception 'O intervalo não pode ser maior ou igual ao expediente.';
      end if;
    else
      v_start := null;
      v_end := null;
      v_break := 0;
    end if;

    insert into public.staff_work_schedules (
      staff_member_id,
      weekday,
      works,
      start_time,
      end_time,
      break_minutes,
      updated_at,
      updated_by
    )
    values (
      p_user_id,
      v_weekday::smallint,
      v_works,
      v_start,
      v_end,
      v_break,
      now(),
      auth.uid()
    )
    on conflict (staff_member_id, weekday) do update set
      works = excluded.works,
      start_time = excluded.start_time,
      end_time = excluded.end_time,
      break_minutes = excluded.break_minutes,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;
  end loop;
end;
$$;

create or replace function public.save_staff_work_schedule(
  p_user_id uuid,
  p_days jsonb
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.save_staff_work_schedule(p_user_id, p_days);
$$;

revoke all on function private.save_staff_work_schedule(uuid, jsonb) from public, anon;
grant execute on function private.save_staff_work_schedule(uuid, jsonb) to authenticated;
revoke all on function public.save_staff_work_schedule(uuid, jsonb) from public, anon;
grant execute on function public.save_staff_work_schedule(uuid, jsonb) to authenticated;
