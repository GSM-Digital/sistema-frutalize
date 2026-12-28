-- Contexto estruturado de erros nos relatos de suporte e consulta do e-mail
-- antes de criar um convite. Idempotente.

alter table public.support_reports
  add column if not exists error_context jsonb;

alter table public.support_reports
  drop constraint if exists support_reports_error_context_check;
alter table public.support_reports
  add constraint support_reports_error_context_check
  check (
    error_context is null
    or (
      jsonb_typeof(error_context) = 'object'
      and length(error_context::text) <= 12000
    )
  );

grant insert (error_context) on public.support_reports to authenticated;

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
      and pg_get_constraintdef(con.oid) ilike '%source_path%'
  loop
    execute format(
      'alter table public.support_reports drop constraint if exists %I',
      constraint_name
    );
  end loop;
end $$;

alter table public.support_reports
  drop constraint if exists support_reports_source_path_check;
alter table public.support_reports
  add constraint support_reports_source_path_check
  check (
    source_path is null
    or (
      length(source_path) <= 500
      and source_path ~ '^/(dashboard|terminal|gestao|portal|login|primeiro-acesso|convite|suporte|visualizar)(/[a-zA-Z0-9._-]+)*/?$'
    )
  );

create or replace function private.jsonb_has_secret_key(p_value jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_child jsonb;
begin
  if p_value is null then
    return false;
  end if;
  if jsonb_typeof(p_value) = 'object' then
    for v_key, v_child in select key, value from jsonb_each(p_value)
    loop
      if lower(v_key) ~ '(password|senha|token|secret|authorization|cookie|pin_hash|service_role)' then
        return true;
      end if;
      if private.jsonb_has_secret_key(v_child) then
        return true;
      end if;
    end loop;
  elsif jsonb_typeof(p_value) = 'array' then
    for v_child in select value from jsonb_array_elements(p_value)
    loop
      if private.jsonb_has_secret_key(v_child) then
        return true;
      end if;
    end loop;
  end if;
  return false;
end;
$$;
revoke all on function private.jsonb_has_secret_key(jsonb) from public, anon, authenticated;

create or replace function private.reject_support_error_secrets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.error_context is not null
     and private.jsonb_has_secret_key(new.error_context) then
    raise exception 'O relato não pode incluir senhas, tokens ou outros segredos.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.reject_support_error_secrets() from public, anon, authenticated;

drop trigger if exists support_report_error_secrets on public.support_reports;
create trigger support_report_error_secrets
before insert or update on public.support_reports
for each row execute function private.reject_support_error_secrets();

create or replace function public.staff_invite_email_status(p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user_id uuid;
  v_staff record;
  v_customer_name text;
begin
  select role into v_role
  from public.staff_members
  where user_id = (select auth.uid())
    and active;
  if v_role is null or v_role not in ('admin', 'manager') then
    raise exception 'Seu acesso não permite convidar pessoas.'
      using errcode = '42501';
  end if;

  if v_email = '' or length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(coalesce(to_jsonb(u)->>'email', '')) = v_email
    and coalesce(to_jsonb(u)->>'deleted_at', '') = ''
  limit 1;

  if v_user_id is null then
    return jsonb_build_object('status', 'available');
  end if;

  select m.user_id, m.display_name, m.role, m.active, m.onboarding_completed_at
  into v_staff
  from public.staff_members m
  where m.user_id = v_user_id;

  if found then
    if not v_staff.active then
      return jsonb_build_object(
        'status', 'blocked_staff',
        'display_name', v_staff.display_name
      );
    end if;
    if v_staff.onboarding_completed_at is null then
      return jsonb_build_object(
        'status', 'pending_invite',
        'display_name', v_staff.display_name
      );
    end if;
    return jsonb_build_object(
      'status', 'active_staff',
      'display_name', v_staff.display_name,
      'role', v_staff.role
    );
  end if;

  select nullif(trim(c.name), '') into v_customer_name
  from public.sales_customers c
  where c.user_id = v_user_id;

  if v_customer_name is not null then
    return jsonb_build_object(
      'status', 'customer_account',
      'display_name', v_customer_name
    );
  end if;

  return jsonb_build_object('status', 'existing_account');
end;
$$;
revoke all on function public.staff_invite_email_status(text) from public, anon;
grant execute on function public.staff_invite_email_status(text) to authenticated;
