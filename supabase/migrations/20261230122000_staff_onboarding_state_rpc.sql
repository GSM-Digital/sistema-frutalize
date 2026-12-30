-- Endurece bancos que já aplicaram a policy de UPDATE em staff_members.
-- Idempotente: remove a escrita direta e mantém só a função do próprio usuário.
drop policy if exists staff_self_update_onboarding on public.staff_members;
revoke update on public.staff_members from authenticated;
revoke update (onboarding_state) on public.staff_members from authenticated;

grant select (onboarding_state) on public.staff_members to authenticated;

create or replace function public.save_own_onboarding_state(p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    raise exception 'Estado do tutorial inválido.';
  end if;
  update public.staff_members
    set onboarding_state = p_state
    where user_id = v_user
      and active;
  if not found then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  return p_state;
end;
$$;

revoke all on function public.save_own_onboarding_state(jsonb) from public, anon;
grant execute on function public.save_own_onboarding_state(jsonb) to authenticated;
