-- Existing staff keep their current access. Every newly linked staff member
-- completes the password and PIN setup before entering an operational area.
alter table public.staff_members
  add column onboarding_completed_at timestamptz;

update public.staff_members
set onboarding_completed_at = now();

grant select(onboarding_completed_at) on public.staff_members to authenticated;
grant update(onboarding_completed_at) on public.staff_members to service_role;

-- A staff member must be able to set their own operational PIN. The original
-- function was restricted to inventory administrators.
create or replace function private.set_own_production_pin(p_pin text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if not exists (
    select 1 from public.staff_members
    where user_id = v_user_id and active
  ) then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    raise exception 'O PIN deve ter quatro números.';
  end if;
  if exists (
    select 1 from public.staff_members member
    where member.active
      and member.user_id <> v_user_id
      and member.production_pin_hash is not null
      and extensions.crypt(p_pin, member.production_pin_hash)
        = member.production_pin_hash
  ) then
    raise exception 'Este PIN já pertence a outro colaborador.';
  end if;

  update public.staff_members
  set production_pin_hash = extensions.crypt(
    p_pin,
    extensions.gen_salt('bf', 10)
  )
  where user_id = v_user_id and active;

  if not found then raise exception 'Colaborador não encontrado.'; end if;

  delete from private.production_pin_attempts
  where authenticated_user_id = v_user_id;

  insert into public.audit_events(
    entity, record_id, action, before_data, after_data, reason,
    created_by, actor_name
  ) values(
    'staff_members',
    v_user_id,
    'PRODUCTION_PIN_UPDATED',
    null,
    jsonb_build_object('configured', true),
    'PIN operacional atualizado',
    v_user_id,
    (select display_name from public.staff_members where user_id = v_user_id)
  );
end;
$$;
