alter table public.staff_members
  add column removed_at timestamptz,
  add constraint removed_staff_has_no_access
    check (removed_at is null or (not active and production_pin_hash is null));

-- Keep the historical actor ID while revoking application access atomically.
-- The server then removes the login using the Auth admin API.
create function private.remove_staff_access(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_member public.staff_members;
begin
  perform pg_advisory_xact_lock(hashtextextended('staff-permissions', 0));

  select display_name into v_actor_name
    from public.staff_members
    where user_id = v_actor and active and role = 'admin'
      and onboarding_completed_at is not null;
  if not found then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;

  select * into v_member from public.staff_members where user_id = p_user_id for update;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if v_member.removed_at is not null then return; end if;

  if v_member.active and v_member.role = 'admin'
    and not exists (
      select 1 from public.staff_members
      where active and role = 'admin' and user_id <> p_user_id
        and onboarding_completed_at is not null
    ) then
    raise exception 'Mantenha pelo menos um administrador ativo com o primeiro acesso concluído.';
  end if;

  update public.staff_members
    set active = false, production_pin_hash = null, removed_at = now()
    where user_id = p_user_id;

  insert into public.audit_events (
    entity, record_id, action, before_data, after_data, reason, created_by, actor_name
  ) values (
    'staff_members', p_user_id, 'STAFF_ACCESS_REMOVED',
    jsonb_build_object('active', v_member.active, 'role', v_member.role),
    jsonb_build_object('active', false, 'removed', true),
    'Exclusão de usuário por administrador', v_actor, v_actor_name
  );
end;
$$;

create function public.remove_staff_access(p_user_id uuid)
returns void language sql security invoker set search_path = '' as $$
  select private.remove_staff_access(p_user_id);
$$;

revoke all on function private.remove_staff_access(uuid), public.remove_staff_access(uuid)
  from public, anon, authenticated;
grant execute on function private.remove_staff_access(uuid), public.remove_staff_access(uuid)
  to authenticated;

-- Keep the existing business commands and snapshots. Update their staff branch
-- and the administrative directory without replacing unrelated module logic.
do $$
declare
  v_command text := pg_get_functiondef('private.operations_command(uuid,text,text,jsonb)'::regprocedure);
  v_snapshot text := replace(
    pg_get_functiondef('private.operations_snapshot(text)'::regprocedure),
    chr(13) || chr(10), chr(10)
  );
  v_directory text := pg_get_functiondef('public.admin_staff_directory()'::regprocedure);
  v_command_anchor text := 'select * into v_staff from public.staff_members where user_id = v_id for update;';
  v_snapshot_anchor text := $anchor$into v_rows from public.staff_members where v_role='admin' or role<>'admin';
    v_result:=v_result||jsonb_build_object('members',v_rows);$anchor$;
  v_directory_anchor text := 'join auth.users u on u.id = m.user_id';
begin
  if strpos(v_command, v_command_anchor) = 0 or strpos(v_snapshot, v_snapshot_anchor) = 0
    or strpos(v_directory, v_directory_anchor) = 0 then
    raise exception 'As funções de equipe não correspondem à versão esperada.';
  end if;

  execute replace(v_command, v_command_anchor, v_command_anchor || $change$
    if v_staff.removed_at is not null then
      raise exception 'Conta excluída. Crie um novo convite para liberar acesso.';
    end if;$change$);

  execute replace(v_snapshot, v_snapshot_anchor, $change$into v_rows from public.staff_members
      where removed_at is null and (v_role='admin' or role<>'admin');
    v_result:=v_result||jsonb_build_object('members',v_rows);
    if v_role='admin' then
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.user_id, 'display_name', m.display_name, 'role', m.role
      ) order by m.display_name), '[]'::jsonb) into v_rows
      from public.staff_members m join auth.users u on u.id = m.user_id
      where m.removed_at is not null and u.deleted_at is null;
      v_result:=v_result||jsonb_build_object('pending_removals',v_rows);
    end if;$change$);

  execute replace(v_directory, v_directory_anchor, v_directory_anchor || ' where m.removed_at is null');
end;
$$;

-- Membership checks also apply while a previously issued token is still valid.
alter policy agent_sessions_own_read on public.agent_sessions
  using (user_id = (select auth.uid()) and (select public.can_operate_production()));
alter policy agent_sessions_own_update on public.agent_sessions
  using (user_id = (select auth.uid()) and (select public.can_operate_production()))
  with check (user_id = (select auth.uid()) and (select public.can_operate_production()));
alter policy agent_messages_own_read on public.agent_messages
  using (user_id = (select auth.uid()) and (select public.can_operate_production()));
alter policy agent_messages_own_insert on public.agent_messages
  with check (
    user_id = (select auth.uid()) and (select public.can_operate_production())
    and exists (select 1 from public.agent_sessions s
      where s.id = session_id and s.user_id = (select auth.uid()))
  );
alter policy agent_actions_own_read on public.agent_actions
  using (user_id = (select auth.uid()) and (select public.can_operate_production()));
