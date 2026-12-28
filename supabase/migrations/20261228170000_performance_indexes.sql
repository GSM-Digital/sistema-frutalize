-- Índices aditivos para consultas e filtros já usados pelo sistema.
-- Seguros para reaplicar: CREATE INDEX IF NOT EXISTS, sem alterar regras.

create index if not exists merchandise_dispatch_lines_title_id_idx
  on public.merchandise_dispatch_lines (title_id)
  where title_id is not null;

create index if not exists merchandise_dispatch_allocations_line_id_idx
  on public.merchandise_dispatch_allocations (line_id);

create index if not exists financial_settlements_account_id_idx
  on public.financial_settlements (account_id);

create index if not exists financial_titles_due_on_idx
  on public.financial_titles (due_on);

create index if not exists lots_production_created_idx
  on public.lots (created_at desc)
  where production_run_id is not null;

create index if not exists stock_movements_kind_created_idx
  on public.stock_movements (kind, created_at desc, id);

create index if not exists audit_events_entity_record_action_idx
  on public.audit_events (entity, record_id, action);

create index if not exists sales_orders_customer_idx
  on public.sales_orders (customer_id);
