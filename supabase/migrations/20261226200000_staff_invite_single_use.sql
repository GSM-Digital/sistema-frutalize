-- Convites de primeiro acesso passam a ter estado próprio. A consulta do link
-- só lê o estado: não consome o token de uso único do Auth. A conclusão do
-- cadastro, ou o aceite do convite, invalida o mesmo link de forma permanente.
-- Convites já emitidos continuam válidos enquanto o token do Auth existir e o
-- primeiro acesso ainda estiver pendente.

create table if not exists private.staff_invites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token_digest text not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  completed_at timestamptz,
  revoked_at timestamptz,
  constraint staff_invites_token_digest_key unique (token_digest),
  constraint staff_invites_token_digest_format
    check (token_digest ~ '^[a-f0-9]{64}$')
);

create index if not exists staff_invites_user_id_idx
  on private.staff_invites (user_id, created_at desc);

alter table private.staff_invites enable row level security;
revoke all on private.staff_invites from public, anon, authenticated;

create or replace function private.staff_invite_digest(p_token_hash text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_token_hash, 'UTF8')), 'hex');
$$;

create or replace function private.auth_invite_token_user(p_token_hash text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_has_expiry boolean := false;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-zA-Z0-9_-]{32,160}$' then
    return null;
  end if;

  if to_regclass('auth.one_time_tokens') is not null then
    select exists (
      select 1
      from information_schema.columns
      where table_schema = 'auth'
        and table_name = 'one_time_tokens'
        and column_name = 'expires_at'
    ) into v_has_expiry;

    if v_has_expiry then
      execute $query$
        select user_id
        from auth.one_time_tokens
        where token_type::text = 'confirmation_token'
          and token_hash in ($1, 'pkce_' || $1)
          and (expires_at is null or expires_at > now())
        order by created_at desc
        limit 1
      $query$
      into v_user_id
      using p_token_hash;
    else
      execute $query$
        select user_id
        from auth.one_time_tokens
        where token_type::text = 'confirmation_token'
          and token_hash in ($1, 'pkce_' || $1)
        order by created_at desc
        limit 1
      $query$
      into v_user_id
      using p_token_hash;
    end if;
  end if;

  if v_user_id is null and exists (
    select 1
    from information_schema.columns
    where table_schema = 'auth'
      and table_name = 'users'
      and column_name = 'confirmation_token'
  ) then
    execute $query$
      select id
      from auth.users
      where confirmation_token in ($1, 'pkce_' || $1)
        and coalesce(confirmation_token, '') <> ''
      limit 1
    $query$
    into v_user_id
    using p_token_hash;
  end if;

  return v_user_id;
end;
$$;

create or replace function private.staff_invite_is_open(
  p_user_id uuid,
  p_token_digest text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_invite private.staff_invites;
  v_member public.staff_members;
begin
  if p_user_id is null then
    return false;
  end if;

  select * into v_member
  from public.staff_members
  where user_id = p_user_id;

  if not found
    or not v_member.active
    or v_member.onboarding_completed_at is not null
    or v_member.removed_at is not null
  then
    return false;
  end if;

  if p_token_digest is not null then
    select * into v_invite
    from private.staff_invites
    where token_digest = p_token_digest;

    if found then
      return v_invite.user_id = p_user_id
        and v_invite.accepted_at is null
        and v_invite.completed_at is null
        and v_invite.revoked_at is null;
    end if;
  end if;

  -- Convite legado: vale enquanto o Auth ainda tiver o token e o cadastro
  -- inicial não tiver sido concluído.
  return true;
end;
$$;

create or replace function private.inspect_staff_invite(p_token_hash text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_digest text;
  v_invite private.staff_invites;
  v_user_id uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-zA-Z0-9_-]{32,160}$' then
    return false;
  end if;

  v_digest := private.staff_invite_digest(p_token_hash);

  select * into v_invite
  from private.staff_invites
  where token_digest = v_digest;

  if found then
    if v_invite.accepted_at is not null
      or v_invite.completed_at is not null
      or v_invite.revoked_at is not null
    then
      return false;
    end if;
    -- Se o Auth já não tiver o token, o link foi usado ou expirou.
    -- A leitura continua sem consumir um convite ainda pendente.
    if to_regclass('auth.one_time_tokens') is not null
      or exists (
        select 1
        from information_schema.columns
        where table_schema = 'auth'
          and table_name = 'users'
          and column_name = 'confirmation_token'
      )
    then
      v_user_id := private.auth_invite_token_user(p_token_hash);
      if v_user_id is distinct from v_invite.user_id then
        return false;
      end if;
    end if;
    return private.staff_invite_is_open(v_invite.user_id, v_digest);
  end if;

  v_user_id := private.auth_invite_token_user(p_token_hash);
  return private.staff_invite_is_open(v_user_id, v_digest);
end;
$$;

create or replace function private.register_staff_invite(
  p_user_id uuid,
  p_token_hash text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digest text;
begin
  if p_user_id is null
    or p_token_hash is null
    or p_token_hash !~ '^[a-zA-Z0-9_-]{32,160}$'
  then
    raise exception 'Convite inválido.';
  end if;

  v_digest := private.staff_invite_digest(p_token_hash);

  update private.staff_invites
  set revoked_at = coalesce(revoked_at, now())
  where user_id = p_user_id
    and token_digest <> v_digest
    and completed_at is null
    and revoked_at is null;

  insert into private.staff_invites (user_id, token_digest)
  values (p_user_id, v_digest)
  on conflict (token_digest) do update
    set user_id = excluded.user_id,
        revoked_at = null,
        accepted_at = private.staff_invites.accepted_at,
        completed_at = private.staff_invites.completed_at;
end;
$$;

create or replace function private.accept_staff_invite(
  p_user_id uuid,
  p_token_hash text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_digest text;
begin
  if p_user_id is null
    or p_token_hash is null
    or p_token_hash !~ '^[a-zA-Z0-9_-]{32,160}$'
  then
    raise exception 'Convite inválido.';
  end if;

  v_digest := private.staff_invite_digest(p_token_hash);

  insert into private.staff_invites (user_id, token_digest, accepted_at)
  values (p_user_id, v_digest, now())
  on conflict (token_digest) do update
    set accepted_at = coalesce(private.staff_invites.accepted_at, now())
    where private.staff_invites.user_id = p_user_id
      and private.staff_invites.completed_at is null
      and private.staff_invites.revoked_at is null;
end;
$$;

create or replace function private.complete_staff_invite(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'Convite inválido.';
  end if;

  update private.staff_invites
  set completed_at = coalesce(completed_at, now()),
      accepted_at = coalesce(accepted_at, now())
  where user_id = p_user_id
    and completed_at is null;
end;
$$;

create or replace function public.inspect_staff_invite(p_token_hash text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.inspect_staff_invite(p_token_hash);
$$;

create or replace function public.register_staff_invite(
  p_user_id uuid,
  p_token_hash text
)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.register_staff_invite(p_user_id, p_token_hash);
$$;

create or replace function public.accept_staff_invite(
  p_user_id uuid,
  p_token_hash text
)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.accept_staff_invite(p_user_id, p_token_hash);
$$;

create or replace function public.complete_staff_invite(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.complete_staff_invite(p_user_id);
$$;

revoke all on function private.staff_invite_digest(text)
  from public, anon, authenticated;
revoke all on function private.auth_invite_token_user(text)
  from public, anon, authenticated;
revoke all on function private.staff_invite_is_open(uuid, text)
  from public, anon, authenticated;
revoke all on function private.inspect_staff_invite(text)
  from public, anon, authenticated;
revoke all on function private.register_staff_invite(uuid, text)
  from public, anon, authenticated;
revoke all on function private.accept_staff_invite(uuid, text)
  from public, anon, authenticated;
revoke all on function private.complete_staff_invite(uuid)
  from public, anon, authenticated;

revoke all on function public.inspect_staff_invite(text)
  from public, anon, authenticated;
revoke all on function public.register_staff_invite(uuid, text)
  from public, anon, authenticated;
revoke all on function public.accept_staff_invite(uuid, text)
  from public, anon, authenticated;
revoke all on function public.complete_staff_invite(uuid)
  from public, anon, authenticated;

grant execute on function public.inspect_staff_invite(text)
  to anon, authenticated, service_role;
grant execute on function public.register_staff_invite(uuid, text)
  to service_role;
grant execute on function public.accept_staff_invite(uuid, text)
  to service_role;
grant execute on function public.complete_staff_invite(uuid)
  to service_role;
