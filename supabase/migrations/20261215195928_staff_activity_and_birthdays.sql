create table private.staff_presence (
  user_id uuid primary key references public.staff_members(user_id) on delete cascade,
  seen_at timestamptz not null
);
revoke all on private.staff_presence from public, anon, authenticated;

create function private.record_staff_presence()
returns void language sql security definer set search_path = '' as $$
  insert into private.staff_presence(user_id, seen_at)
  select user_id, now() from public.staff_members
  where user_id = auth.uid() and active and onboarding_completed_at is not null
  on conflict (user_id) do update set seen_at = excluded.seen_at
    where staff_presence.seen_at < excluded.seen_at - interval '1 minute';
$$;
create function public.record_staff_presence()
returns void language sql security invoker set search_path = '' as $$
  select private.record_staff_presence();
$$;

create index if not exists staff_audit_created_idx on public.audit_events(created_by, created_at desc);
create index if not exists staff_movement_created_idx on public.stock_movements(created_by, created_at desc);
create index if not exists preparation_actor_created_idx on private.preparation_commands(actor_id, created_at desc);
create index if not exists agent_user_message_created_idx on public.agent_messages(user_id, created_at desc)
  where role = 'user';

create function private.admin_staff_activity(p_user_id uuid, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if not exists (
    select 1 from public.staff_members
    where user_id = auth.uid() and active and role = 'admin' and onboarding_completed_at is not null
  ) then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;

  with activities as materialized (
    select id, created_at, entity, action, reason,
      coalesce(after_data->>'reference', after_data->>'code', after_data->>'name',
        after_data->>'display_name', after_data->>'description') as reference
    from public.audit_events where created_by = p_user_id
    union all
    select command_id, created_at, 'preparation', kind, null, null
    from private.preparation_commands
    where actor_id = p_user_id or (actor_id is null and requester_id = p_user_id)
  )
  select jsonb_build_object(
    'last_used_at', greatest(
      (select seen_at from private.staff_presence where user_id = p_user_id),
      (select last_sign_in_at from auth.users where id = p_user_id),
      (select max(created_at) from activities),
      (select max(created_at) from public.stock_movements where created_by = p_user_id),
      (select max(created_at) from public.agent_messages where user_id = p_user_id and role = 'user')
    ),
    'total', (select count(*) from activities),
    'events', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc, a.id), '[]'::jsonb)
      from (select * from activities order by created_at desc, id limit 25 offset greatest(coalesce(p_offset, 0), 0)) a)
  ) into v_result;
  return v_result;
end;
$$;
create function public.admin_staff_activity(p_user_id uuid, p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.admin_staff_activity(p_user_id, p_offset);
$$;

revoke all on function private.record_staff_presence(), public.record_staff_presence(),
  private.admin_staff_activity(uuid, integer), public.admin_staff_activity(uuid, integer) from public, anon, authenticated;
grant execute on function private.record_staff_presence(), public.record_staff_presence(),
  private.admin_staff_activity(uuid, integer), public.admin_staff_activity(uuid, integer) to authenticated;

alter table public.agent_reminder_deliveries add column birthday_of uuid,
  add column birthday_on date,
  add constraint agent_birthday_once unique (user_id, birthday_of, birthday_on),
  add check ((birthday_of is null) = (birthday_on is null));

create function private.deliver_staff_birthdays(p_now timestamptz default now())
returns integer language plpgsql set search_path = '' as $$
declare
  v_local timestamp := p_now at time zone 'America/Sao_Paulo';
  v_day date := v_local::date;
  v_count integer;
begin
  if v_local::time < time '08:00' then return 0; end if;

  with team as materialized (
    select m.user_id, m.display_name, u.raw_user_meta_data->>'birth_date' as birth_date
    from public.staff_members m join auth.users u on u.id = m.user_id
    where m.active and m.onboarding_completed_at is not null
  ), birthdays as (
    select user_id, display_name from team
    where birth_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and birth_date <= v_day::text
      and pg_input_is_valid(birth_date, 'date')
      and (right(birth_date, 5) = to_char(v_day, 'MM-DD')
        or (right(birth_date, 5) = '02-29' and to_char(v_day, 'MM-DD') = '02-28'
          and extract(day from v_day + 1) = 1))
  ), deliveries as (
    insert into public.agent_reminder_deliveries(user_id, birthday_of, birthday_on, title, scheduled_for)
    select t.user_id, b.user_id, v_day,
      case when t.user_id = b.user_id then 'Feliz aniversário, ' || b.display_name || '!'
        else 'Hoje é aniversário de ' || b.display_name || '.' end, p_now
    from team t cross join birthdays b where true
    on conflict (user_id, birthday_of, birthday_on) do nothing
    returning user_id, birthday_of, title
  ), sessions as (
    insert into public.agent_sessions(user_id, title, updated_at)
    select user_id, 'Conversa com o assistente', p_now
    from deliveries where user_id = birthday_of
    on conflict (user_id) do update set updated_at = greatest(agent_sessions.updated_at, excluded.updated_at)
    returning id, user_id
  ), greetings as (
    insert into public.agent_messages(session_id, user_id, role, content, created_at)
    select s.id, d.user_id, 'assistant', jsonb_build_object(
      'text', d.title || ' A equipe da Frutalize deseja um ótimo dia para você.',
      'localOnly', true,
      'standalone', true
    ), p_now
    from sessions s join deliveries d on d.user_id = s.user_id and d.birthday_of = s.user_id
  )
  select count(*) into v_count from deliveries;
  return v_count;
end;
$$;
revoke all on function private.deliver_staff_birthdays(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('frutalize-staff-birthdays', '0 * * * *',
      'select private.deliver_staff_birthdays()');
  end if;
end;
$$;
