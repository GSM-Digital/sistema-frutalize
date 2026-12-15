alter table public.agent_reminder_deliveries
  add column snoozed_until timestamptz;

-- The existing row policies restrict reads and updates to the active owner.
grant update (snoozed_until) on public.agent_reminder_deliveries to authenticated;
