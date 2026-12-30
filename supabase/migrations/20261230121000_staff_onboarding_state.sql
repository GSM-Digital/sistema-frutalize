-- Estado do tutorial de primeiro acesso e dos mini-guias por tela.
-- Aditivo: o aplicativo continua funcionando se esta coluna ainda não existir.
-- A gravação passa por função própria: authenticated não recebe UPDATE em staff_members.
alter table public.staff_members
  add column if not exists onboarding_state jsonb not null default '{}'::jsonb;

alter table public.staff_members
  drop constraint if exists staff_members_onboarding_state_object;

alter table public.staff_members
  add constraint staff_members_onboarding_state_object
  check (jsonb_typeof(onboarding_state) = 'object');

grant select (onboarding_state) on public.staff_members to authenticated;

drop policy if exists staff_self_update_onboarding on public.staff_members;
revoke update on public.staff_members from authenticated;
revoke update (onboarding_state) on public.staff_members from authenticated;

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
