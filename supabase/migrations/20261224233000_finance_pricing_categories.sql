-- Precificação das polpas prontas, categorias de despesa e dados da venda
-- interna no financeiro. A migration é idempotente.

alter table public.financial_titles
  add column if not exists expense_category text,
  add column if not exists sale_variant_id uuid references public.item_variants(id),
  add column if not exists sale_quantity numeric(14,3),
  add column if not exists sale_unit_price numeric(14,2),
  add column if not exists sale_channel text;

alter table public.financial_titles
  drop constraint if exists financial_titles_expense_category_check;
alter table public.financial_titles
  add constraint financial_titles_expense_category_check
  check (
    expense_category is null
    or expense_category in (
      'funcionarios',
      'energia',
      'manutencao',
      'embalagens',
      'materia_prima',
      'outras'
    )
  );

alter table public.financial_titles
  drop constraint if exists financial_titles_sale_quantity_check;
alter table public.financial_titles
  add constraint financial_titles_sale_quantity_check
  check (
    sale_quantity is null
    or (sale_quantity > 0 and sale_quantity = round(sale_quantity, 3))
  );

alter table public.financial_titles
  drop constraint if exists financial_titles_sale_unit_price_check;
alter table public.financial_titles
  add constraint financial_titles_sale_unit_price_check
  check (
    sale_unit_price is null
    or (sale_unit_price > 0 and sale_unit_price = round(sale_unit_price, 2))
  );

alter table public.financial_titles
  drop constraint if exists financial_titles_sale_channel_check;
alter table public.financial_titles
  add constraint financial_titles_sale_channel_check
  check (
    sale_channel is null
    or length(trim(sale_channel)) between 1 and 80
  );

create table if not exists public.finance_product_prices (
  variant_id uuid primary key references public.item_variants(id),
  target_margin_pct numeric(5,2),
  sale_price numeric(14,2),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint finance_product_prices_margin_check
    check (
      target_margin_pct is null
      or (
        target_margin_pct >= 0
        and target_margin_pct < 100
        and target_margin_pct = round(target_margin_pct, 2)
      )
    ),
  constraint finance_product_prices_sale_price_check
    check (
      sale_price is null
      or (sale_price > 0 and sale_price = round(sale_price, 2))
    )
);

alter table public.finance_product_prices enable row level security;
revoke all on public.finance_product_prices from public, anon, authenticated;
grant select, insert, update on public.finance_product_prices to authenticated;

drop policy if exists finance_product_prices_admin_read on public.finance_product_prices;
create policy finance_product_prices_admin_read on public.finance_product_prices
  for select to authenticated
  using ((select public.can_manage_inventory()));

drop policy if exists finance_product_prices_admin_insert on public.finance_product_prices;
create policy finance_product_prices_admin_insert on public.finance_product_prices
  for insert to authenticated
  with check ((select public.can_manage_inventory()));

drop policy if exists finance_product_prices_admin_update on public.finance_product_prices;
create policy finance_product_prices_admin_update on public.finance_product_prices
  for update to authenticated
  using ((select public.can_manage_inventory()))
  with check ((select public.can_manage_inventory()));

do $$
declare
  v_command text := pg_get_functiondef(
    'private.operations_command(uuid,text,text,jsonb)'::regprocedure
  );
  v_pattern text :=
    'insert[[:space:]]+into[[:space:]]+public\.financial_titles[[:space:]]*\([[:space:]]*id[[:space:]]*,[[:space:]]*kind[[:space:]]*,[[:space:]]*description[[:space:]]*,[[:space:]]*amount[[:space:]]*,[[:space:]]*competence_on[[:space:]]*,[[:space:]]*due_on[[:space:]]*,[[:space:]]*source_type[[:space:]]*,[[:space:]]*source_id[[:space:]]*,[[:space:]]*created_by[[:space:]]*\)[[:space:]]*values[[:space:]]*\([[:space:]]*v_id[[:space:]]*,[[:space:]]*v_data->>''kind''[[:space:]]*,[[:space:]]*private\.operations_text\(v_data,''description'',3,240\)[[:space:]]*,[[:space:]]*v_amount[[:space:]]*,[[:space:]]*\(v_data->>''competence_on''\)::date[[:space:]]*,[[:space:]]*\(v_data->>''due_on''\)::date[[:space:]]*,[[:space:]]*nullif\(v_data->>''source_type'',''''\)[[:space:]]*,[[:space:]]*v_source[[:space:]]*,[[:space:]]*v_actor[[:space:]]*\)[[:space:]]*;';
  v_change text := $change$insert into public.financial_titles(
          id, kind, description, amount, competence_on, due_on, source_type, source_id, created_by,
          expense_category, sale_variant_id, sale_quantity, sale_unit_price, sale_channel
        ) values (
          v_id,
          v_data->>'kind',
          private.operations_text(v_data,'description',3,240),
          v_amount,
          (v_data->>'competence_on')::date,
          (v_data->>'due_on')::date,
          nullif(v_data->>'source_type',''),
          v_source,
          v_actor,
          nullif(v_data->>'expense_category',''),
          nullif(v_data->>'sale_variant_id','')::uuid,
          nullif(v_data->>'sale_quantity','')::numeric,
          nullif(v_data->>'sale_unit_price','')::numeric,
          nullif(trim(v_data->>'sale_channel'),'')
        );$change$;
begin
  v_command := replace(replace(v_command, chr(13) || chr(10), chr(10)), chr(13), chr(10));
  if strpos(v_command, 'expense_category') > 0 then
    return;
  end if;
  if v_command !~ v_pattern then
    raise exception 'O comando de título financeiro não corresponde à versão esperada.';
  end if;
  execute regexp_replace(v_command, v_pattern, v_change, 'n');
end $$;
