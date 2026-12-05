-- The account directory exposes only the fields administrators need. Auth
-- credentials and the operational PIN hash never leave the database.
create function public.admin_staff_directory()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.user_id,
      'display_name', m.display_name,
      'email', to_jsonb(u)->>'email',
      'phone', coalesce(to_jsonb(u)->'raw_user_meta_data'->>'phone', ''),
      'role', m.role,
      'active', m.active,
      'created_at', m.created_at,
      'pin_configured', m.production_pin_hash is not null
    ) order by m.display_name, m.user_id), '[]'::jsonb)
    from public.staff_members m
    join auth.users u on u.id = m.user_id
  );
end;
$$;

create function public.admin_set_production_pin(p_user_id uuid, p_pin text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    raise exception 'O PIN deve ter quatro números.';
  end if;
  if exists (
    select 1 from public.staff_members m
    where m.user_id <> p_user_id
      and m.production_pin_hash is not null
      and extensions.crypt(p_pin, m.production_pin_hash) = m.production_pin_hash
  ) then
    raise exception 'Este PIN já pertence a outro colaborador.';
  end if;

  update public.staff_members
  set production_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10))
  where user_id = p_user_id;
  if not found then raise exception 'Colaborador não encontrado.'; end if;

  delete from private.production_pin_attempts
  where authenticated_user_id in (v_actor, p_user_id);

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values (
    'staff_members', p_user_id, 'PRODUCTION_PIN_ADMIN_UPDATED', null,
    jsonb_build_object('configured', true),
    'PIN operacional redefinido por administrador', v_actor,
    (select display_name from public.staff_members where user_id = v_actor)
  );
end;
$$;

create function public.admin_record_auth_change(p_user_id uuid, p_field text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_manage_inventory() then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_field not in ('email', 'phone', 'password') then
    raise exception 'Campo inválido.';
  end if;
  if not exists (select 1 from public.staff_members where user_id = p_user_id) then
    raise exception 'Colaborador não encontrado.';
  end if;
  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values (
    'staff_members', p_user_id, 'AUTH_' || upper(p_field) || '_ADMIN_UPDATED',
    null, jsonb_build_object('field', p_field),
    'Credencial ou contato atualizado por administrador', auth.uid(),
    (select display_name from public.staff_members where user_id = auth.uid())
  );
end;
$$;

revoke all on function public.admin_staff_directory(),
  public.admin_set_production_pin(uuid, text),
  public.admin_record_auth_change(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_staff_directory(),
  public.admin_set_production_pin(uuid, text),
  public.admin_record_auth_change(uuid, text) to authenticated;
