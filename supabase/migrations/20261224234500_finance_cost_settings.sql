-- Premissas editáveis do custo completo da polpa: mão de obra, energia e
-- custos fixos operacionais rateados. Migration idempotente.

create table if not exists public.finance_cost_settings (
  id boolean primary key default true check (id),
  labor_hourly_cost numeric(14,4),
  monthly_salary numeric(14,2),
  hours_per_month numeric(14,2),
  minutes_per_pack numeric(14,3),
  packs_per_hour numeric(14,3),
  energy_hourly_cost numeric(14,4),
  monthly_energy numeric(14,2),
  monthly_fixed_costs numeric(14,2),
  monthly_pack_volume numeric(14,3),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint finance_cost_settings_non_negative check (
    (labor_hourly_cost is null or labor_hourly_cost >= 0)
    and (monthly_salary is null or monthly_salary >= 0)
    and (hours_per_month is null or hours_per_month >= 0)
    and (minutes_per_pack is null or minutes_per_pack >= 0)
    and (packs_per_hour is null or packs_per_hour >= 0)
    and (energy_hourly_cost is null or energy_hourly_cost >= 0)
    and (monthly_energy is null or monthly_energy >= 0)
    and (monthly_fixed_costs is null or monthly_fixed_costs >= 0)
    and (monthly_pack_volume is null or monthly_pack_volume >= 0)
  )
);

alter table public.finance_cost_settings enable row level security;
revoke all on public.finance_cost_settings from public, anon, authenticated;
grant select, insert, update on public.finance_cost_settings to authenticated;

drop policy if exists finance_cost_settings_admin_read on public.finance_cost_settings;
create policy finance_cost_settings_admin_read on public.finance_cost_settings
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop policy if exists finance_cost_settings_admin_insert on public.finance_cost_settings;
create policy finance_cost_settings_admin_insert on public.finance_cost_settings
  for insert to authenticated
  with check ((select public.can_manage_inventory()));

drop policy if exists finance_cost_settings_admin_update on public.finance_cost_settings;
create policy finance_cost_settings_admin_update on public.finance_cost_settings
  for update to authenticated
  using ((select public.can_manage_inventory()))
  with check ((select public.can_manage_inventory()));
