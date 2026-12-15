create table public.agent_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  starts_on date not null,
  local_time time(0) not null check (local_time < time '24:00' and extract(second from local_time) = 0),
  weekdays smallint[] not null default '{}'
    check (cardinality(weekdays) <= 7 and array_position(weekdays, null) is null
      and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  status text not null default 'scheduled' check (status in ('scheduled', 'paused', 'completed')),
  next_run_at timestamptz,
  created_at timestamptz not null default now()
);
create index agent_reminders_owner_idx on public.agent_reminders(user_id, created_at desc);
create index agent_reminders_due_idx on public.agent_reminders(next_run_at)
  where status = 'scheduled';

create table public.agent_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid references public.agent_reminders(id) on delete set null,
  title text not null,
  scheduled_for timestamptz not null,
  read_at timestamptz,
  unique (reminder_id, scheduled_for)
);
create index agent_reminder_deliveries_owner_idx
  on public.agent_reminder_deliveries(user_id, scheduled_for desc);
create index agent_reminder_deliveries_unread_idx
  on public.agent_reminder_deliveries(user_id) where read_at is null;

alter table public.agent_reminders enable row level security;
alter table public.agent_reminder_deliveries enable row level security;
revoke all on public.agent_reminders, public.agent_reminder_deliveries from public, anon, authenticated;
grant select, delete on public.agent_reminders to authenticated;
grant insert (id, title, starts_on, local_time, weekdays) on public.agent_reminders to authenticated;
grant update (title, starts_on, local_time, weekdays, status)
  on public.agent_reminders to authenticated;
grant select on public.agent_reminder_deliveries to authenticated;
grant update (read_at) on public.agent_reminder_deliveries to authenticated;

create policy agent_reminders_own on public.agent_reminders for all to authenticated
  using (user_id = (select auth.uid()) and (select public.can_operate_production()))
  with check (user_id = (select auth.uid()) and (select public.can_operate_production()));
create policy agent_reminder_deliveries_own_read on public.agent_reminder_deliveries
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.can_operate_production()));
create policy agent_reminder_deliveries_own_update on public.agent_reminder_deliveries
  for update to authenticated
  using (user_id = (select auth.uid()) and (select public.can_operate_production()))
  with check (user_id = (select auth.uid()) and (select public.can_operate_production()));

create function private.next_agent_reminder(
  p_date date, p_time time, p_weekdays smallint[], p_after timestamptz
) returns timestamptz language sql stable set search_path = '' as $$
  select min((days.day + p_time) at time zone 'America/Sao_Paulo')
  from (
    select greatest(p_date, (p_after at time zone 'America/Sao_Paulo')::date) + offsets.n as day
    from generate_series(0, 7) as offsets(n)
  ) as days
  where case when cardinality(p_weekdays) = 0 then days.day = p_date
    else extract(isodow from days.day) = any(p_weekdays) end
    and ((days.day + p_time) at time zone 'America/Sao_Paulo') > p_after;
$$;
revoke all on function private.next_agent_reminder(date,time,smallint[],timestamptz) from public, anon;
grant execute on function private.next_agent_reminder(date,time,smallint[],timestamptz) to authenticated;

create function private.set_agent_reminder_schedule() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'scheduled' then
    new.next_run_at := null;
  elsif tg_op = 'INSERT' or
    (new.starts_on, new.local_time, new.weekdays, new.status) is distinct from
    (old.starts_on, old.local_time, old.weekdays, old.status) then
    new.next_run_at := private.next_agent_reminder(new.starts_on, new.local_time, new.weekdays, now());
    if new.next_run_at is null then
      raise exception 'Escolha uma data e um horário futuros.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.set_agent_reminder_schedule() from public, anon, authenticated;
create trigger set_agent_reminder_schedule before insert or update on public.agent_reminders
  for each row execute function private.set_agent_reminder_schedule();

create function private.deliver_agent_reminders(p_now timestamptz default now())
returns integer language plpgsql set search_path = '' as $$
declare
  reminder public.agent_reminders;
  next_run timestamptz;
  delivered integer := 0;
begin
  for reminder in
    select r.* from public.agent_reminders r
    where r.status = 'scheduled' and r.next_run_at <= p_now
      and exists (select 1 from public.staff_members member
        where member.user_id = r.user_id and member.active and member.onboarding_completed_at is not null
          and member.role in ('admin', 'manager', 'collaborator'))
    order by r.next_run_at
    limit 250 for update of r skip locked
  loop
    insert into public.agent_reminder_deliveries(user_id, reminder_id, title, scheduled_for)
      values (reminder.user_id, reminder.id, reminder.title, reminder.next_run_at)
      on conflict (reminder_id, scheduled_for) do nothing;
    next_run := private.next_agent_reminder(reminder.starts_on, reminder.local_time, reminder.weekdays, p_now);
    update public.agent_reminders
      set next_run_at = next_run, status = case when next_run is null then 'completed' else 'scheduled' end
      where id = reminder.id;
    delivered := delivered + 1;
  end loop;
  return delivered;
end;
$$;
revoke all on function private.deliver_agent_reminders(timestamptz) from public, anon, authenticated;

-- The PGlite test harness calls the delivery function directly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('frutalize-personal-reminders', '* * * * *',
      'select private.deliver_agent_reminders()');
  end if;
end;
$$;
