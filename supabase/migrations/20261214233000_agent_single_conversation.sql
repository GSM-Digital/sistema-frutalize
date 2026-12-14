-- Um histórico contínuo por usuário. Produção não possui sessões antigas.
-- O índice também evita sessões duplicadas em envios simultâneos.
create unique index if not exists agent_sessions_one_per_user
  on public.agent_sessions(user_id);
