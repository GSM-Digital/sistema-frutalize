-- Links regenerados para quem já confirmou o convite e ainda não concluiu o
-- primeiro acesso usam o token de recuperação/magic link do Auth. A consulta
-- continua só lendo o estado, sem consumir o token de uso único.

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
  v_has_recovery boolean := false;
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
        where token_type::text in ('confirmation_token', 'recovery_token')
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
        where token_type::text in ('confirmation_token', 'recovery_token')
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

  if v_user_id is null then
    select exists (
      select 1
      from information_schema.columns
      where table_schema = 'auth'
        and table_name = 'users'
        and column_name = 'recovery_token'
    ) into v_has_recovery;

    if v_has_recovery then
      execute $query$
        select id
        from auth.users
        where recovery_token in ($1, 'pkce_' || $1)
          and coalesce(recovery_token, '') <> ''
        limit 1
      $query$
      into v_user_id
      using p_token_hash;
    end if;
  end if;

  return v_user_id;
end;
$$;

revoke all on function private.auth_invite_token_user(text)
  from public, anon, authenticated;
