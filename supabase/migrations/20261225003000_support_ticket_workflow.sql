-- Completa o fluxo de suporte: Em análise, nota de resolução, acompanhamento
-- pelo autor e triagem por administradores e gestores. Idempotente.

alter table public.support_reports
  add column if not exists resolution_note text,
  add column if not exists updated_at timestamptz;

update public.support_reports
set updated_at = created_at
where updated_at is null;

alter table public.support_reports
  alter column updated_at set default now();

alter table public.support_reports
  alter column updated_at set not null;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'support_reports'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
      and pg_get_constraintdef(con.oid) ilike '%todo%'
  loop
    execute format(
      'alter table public.support_reports drop constraint if exists %I',
      constraint_name
    );
  end loop;
end $$;

alter table public.support_reports
  drop constraint if exists support_reports_status_check;
alter table public.support_reports
  add constraint support_reports_status_check
  check (status in ('todo', 'in_review', 'in_progress', 'done', 'discarded'));

alter table public.support_reports
  drop constraint if exists support_reports_resolution_note_check;
alter table public.support_reports
  add constraint support_reports_resolution_note_check
  check (
    resolution_note is null
    or length(trim(resolution_note)) between 1 and 4000
  );

create index if not exists support_reports_author_created_idx
  on public.support_reports (author_id, created_at desc, id);
create index if not exists support_reports_status_created_idx
  on public.support_reports (status, created_at, id);

create or replace function private.can_manage_support() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1
    from public.staff_members
    where user_id = (select auth.uid())
      and active
      and role in ('admin', 'manager')
  );
$$;
revoke all on function private.can_manage_support() from public, anon;
grant execute on function private.can_manage_support() to authenticated;

create or replace function private.touch_support_report() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  if new.resolution_note is not null then
    new.resolution_note := nullif(trim(new.resolution_note), '');
  end if;
  return new;
end;
$$;
revoke all on function private.touch_support_report() from public, anon, authenticated;

drop trigger if exists support_report_touch on public.support_reports;
create trigger support_report_touch
before update on public.support_reports
for each row execute function private.touch_support_report();

grant select on public.support_reports to authenticated;
grant update (status, resolution_note) on public.support_reports to authenticated;

drop policy if exists support_admin_read on public.support_reports;
drop policy if exists support_staff_read on public.support_reports;
create policy support_staff_read on public.support_reports
  for select to authenticated
  using ((select private.can_manage_support()));

drop policy if exists support_author_read on public.support_reports;
create policy support_author_read on public.support_reports
  for select to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists support_admin_update on public.support_reports;
drop policy if exists support_staff_update on public.support_reports;
create policy support_staff_update on public.support_reports
  for update to authenticated
  using ((select private.can_manage_support()))
  with check ((select private.can_manage_support()));

create or replace function private.can_read_support_image(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_report_support()
    and split_part(p_name, '/', 1) = (select auth.uid())::text
    and p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[1-5]\.(png|jpg|webp)$'
    and exists (
      select 1
      from public.support_reports
      where author_id = (select auth.uid())
        and id::text = split_part(p_name, '/', 2)
    );
$$;
revoke all on function private.can_read_support_image(text) from public, anon;
grant execute on function private.can_read_support_image(text) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists support_images_read on storage.objects';
    execute $storage$
      create policy support_images_read on storage.objects
        for select to authenticated
        using (
          bucket_id = 'frutalize-support'
          and (
            (select private.can_manage_support())
            or private.support_staged_image(name)
            or private.can_read_support_image(name)
          )
        )
    $storage$;
  end if;
end $$;
