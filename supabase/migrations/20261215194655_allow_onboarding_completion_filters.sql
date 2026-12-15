-- The conditional first-access UPDATE reads its filters and returned user ID.
grant select (user_id, active, onboarding_completed_at)
  on public.staff_members to service_role;
