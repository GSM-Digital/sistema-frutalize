-- A margem de precificação é markup sobre o custo, então 100% ou mais é válido.
-- Também aceita margem negativa quando o preço fica abaixo do custo.
-- A migration é idempotente.

alter table public.finance_product_prices
  alter column target_margin_pct type numeric(10,2);

alter table public.finance_product_prices
  drop constraint if exists finance_product_prices_margin_check;

alter table public.finance_product_prices
  add constraint finance_product_prices_margin_check
  check (
    target_margin_pct is null
    or (
      target_margin_pct > -100
      and target_margin_pct <= 9999.99
      and target_margin_pct = round(target_margin_pct, 2)
    )
  );
