-- Estado do tutorial de primeiro acesso e dos mini-guias por tela.
-- Aditivo: o aplicativo continua funcionando se esta coluna ainda não existir.
alter table public.staff_members
  add column if not exists onboarding_state jsonb not null default '{}'::jsonb;

alter table public.staff_members
  drop constraint if exists staff_members_onboarding_state_object;

alter table public.staff_members
  add constraint staff_members_onboarding_state_object
  check (jsonb_typeof(onboarding_state) = 'object');

grant select (onboarding_state) on public.staff_members to authenticated;
grant update (onboarding_state) on public.staff_members to authenticated;

drop policy if exists staff_self_update_onboarding on public.staff_members;
create policy staff_self_update_onboarding
  on public.staff_members
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
