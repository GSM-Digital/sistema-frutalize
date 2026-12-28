-- Expõe quem recebeu o lote na consulta de estoque.
drop view if exists public.available_inventory_lots;

create or replace view public.inventory_lots with (security_invoker = true) as
select
  l.id,l.code,l.variant_id,l.location_id,l.supplier_id,l.supplier_lot,l.reference,
  l.received_at,l.manufactured_on,l.expires_on,l.expiry_source,l.unit,
  l.initial_quantity,l.initial_weight_kg,l.total_cost,l.unit_cost,l.quantity,
  l.inspection_notes,l.created_by,l.created_at,l.receipt_id,l.production_run_id,
  p.name as product_name,c.name as category_name,v.name as variant_name,v.sku,
  v.is_default,p.has_variants,s.name as location_name,
  coalesce(f.name,'Produção interna') as supplier_name,
  case when l.preparation_batch_id is not null then 'preparation'
    when l.production_run_id is not null then 'production' else 'supplier' end as origin,
  l.initial_weight_kg * l.quantity / l.initial_quantity as remaining_weight_kg,
  concat_ws(' ',l.code,l.sealer_lot_code,case when l.sealer_lot_code is null then null else 'L ' || l.sealer_lot_code end,
    p.name,case when v.is_default then null else v.name end,
    v.sku,s.name,f.name,case when l.preparation_batch_id is not null then 'fruta preparada descascada' end) as search_text,
  l.preparation_batch_id,
  l.sealer_lot_code,
  coalesce(
    (
      select m.actor_name
      from public.stock_movements m
      where m.lot_id = l.id and m.kind = 'receipt'
      order by m.created_at, m.id
      limit 1
    ),
    (
      select sm.display_name
      from public.staff_members sm
      where sm.user_id = l.created_by
    )
  ) as received_by_name
from public.lots l
join public.item_variants v on v.id=l.variant_id
join public.products p on p.id=v.product_id
join public.categories c on c.id=p.category_id
join public.storage_locations s on s.id=l.location_id
left join public.suppliers f on f.id=l.supplier_id;

create view public.available_inventory_lots with (security_invoker = true) as
select l.* from public.inventory_lots l
where lower(trim(l.category_name)) not in ('frutas', 'frutas recebidas')
  or (l.origin = 'supplier' and l.preparation_batch_id is null
    and private.fruit_is_in_stock(l.id, l.quantity));
revoke all on public.available_inventory_lots from public, anon, authenticated;
grant select on public.available_inventory_lots to authenticated;
grant select on public.inventory_lots to authenticated;
revoke all on public.inventory_lots from anon;
