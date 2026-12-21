create function private.block_finished_pulp_receipt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.production_run_id is null and exists (
    select 1
    from public.item_variants v
    join public.products p on p.id = v.product_id
    join public.categories c on c.id = p.category_id
    where v.id = new.variant_id
      and lower(trim(c.name)) = lower('Polpas prontas')
  ) then
    raise exception 'Polpas prontas são registradas na finalização da produção.';
  end if;
  return new;
end;
$$;

create trigger block_finished_pulp_receipt
before insert or update of receipt_id, variant_id, production_run_id on public.lots
for each row execute function private.block_finished_pulp_receipt();
