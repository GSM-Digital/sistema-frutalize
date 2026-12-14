-- Administradores autenticados podem supervisionar os chats da equipe.
-- A interface continua somente leitura e verifica o perfil no servidor.
create policy agent_sessions_admin_read on public.agent_sessions
  for select to authenticated using ((select public.can_manage_inventory()));

create policy agent_messages_admin_read on public.agent_messages
  for select to authenticated using ((select public.can_manage_inventory()));

create policy agent_staff_admin_read on public.staff_members
  for select to authenticated using ((select public.can_manage_inventory()));
