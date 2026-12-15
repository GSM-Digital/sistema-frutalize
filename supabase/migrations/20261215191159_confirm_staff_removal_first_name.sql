drop function public.remove_staff_access(uuid);
drop function private.remove_staff_access(uuid);

-- Compare against the locked account before revoking access or retrying deletion.
create function private.remove_staff_access(p_user_id uuid, p_first_name text)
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
  if p_first_name is null or lower(normalize(btrim(p_first_name))) is distinct from
    lower((regexp_match(normalize(v_member.display_name), '[^[:space:]]+'))[1]) then
    raise exception 'Digite o primeiro nome da pessoa que deseja excluir.';
  end if;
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

create function public.remove_staff_access(p_user_id uuid, p_first_name text)
returns void language sql security invoker set search_path = '' as $$
  select private.remove_staff_access(p_user_id, p_first_name);
$$;

revoke all on function private.remove_staff_access(uuid, text), public.remove_staff_access(uuid, text)
  from public, anon, authenticated;
grant execute on function private.remove_staff_access(uuid, text), public.remove_staff_access(uuid, text)
  to authenticated;
