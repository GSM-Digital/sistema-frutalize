-- Seed 100% FICTÍCIO para prototipar o agente de IA (ex.: Gemini free tier).
-- Nenhum dado real da Frutalize: fornecedores, frutas, lotes, custos e preparos
-- abaixo são inventados. Use SOMENTE em projeto Supabase de demonstração ou
-- desenvolvimento, nunca no banco de produção.
--
-- Pré-requisito: um administrador em public.staff_members (crie o usuário no
-- Supabase Auth e cadastre-o como admin). O seed usa o primeiro admin ativo.
-- Idempotente: se os registros DEMO já existem, não faz nada. Para resetar,
-- recrie o banco de demonstração (supabase db reset) e rode de novo.
do $$
declare
  v_admin uuid;
  v_fruits uuid;
  v_freezer uuid;
  v_pulping uuid;
  v_dry uuid;
  v_supplier_a uuid;
  v_supplier_b uuid;
  v_product uuid;
  v_variant uuid;
  v_lot uuid;
  v_batch uuid;
  v_fruit record;
begin
  select user_id into v_admin from public.staff_members
    where role = 'admin' and active order by created_at limit 1;
  if v_admin is null then
    raise exception 'Cadastre um administrador em staff_members antes do seed de demonstração.';
  end if;

  -- O histórico de movimentos é imutável. Por isso o seed roda uma vez por banco;
  -- para "resetar" a demo, recrie o banco de demonstração (supabase db reset).
  if exists (select 1 from public.lots where code like 'DEMO-%') then
    raise notice 'Seed DEMO já aplicado neste banco; nada a fazer.';
    return;
  end if;

  select id into v_fruits from public.categories where name = 'Frutas recebidas';
  select id into v_freezer from public.storage_locations where lower(name) like 'freezer %' and active order by name limit 1;
  select id into v_pulping from public.storage_locations where lower(trim(name)) = 'área de despolpa';
  if v_fruits is null or v_freezer is null or v_pulping is null then
    raise exception 'Aplique todas as migrações antes do seed.';
  end if;

  insert into public.storage_locations(name, description)
    values ('DEMO Câmara seca', 'Local fictício de demonstração') returning id into v_dry;
  insert into public.suppliers(name, contact_name)
    values ('DEMO Sítio Pomar Imaginário', 'Contato Fictício A') returning id into v_supplier_a;
  insert into public.suppliers(name, contact_name)
    values ('DEMO Distribuidora Fruta Inventada', 'Contato Fictício B') returning id into v_supplier_b;

  for v_fruit in
    select * from (values
      ('DEMO Goiaba', 'DEMO-GOI', 40.0, 'kg', 180.00, 3, v_supplier_a, v_dry),
      ('DEMO Manga', 'DEMO-MAN', 25.0, 'kg', 125.00, 1, v_supplier_b, v_dry),
      ('DEMO Tamarindo', 'DEMO-TAM', 2, 'un', 90.00, 8, v_supplier_a, v_dry),
      ('DEMO Acerola', 'DEMO-ACE', 12.5, 'kg', 87.50, 20, v_supplier_b, v_freezer)
    ) as f(name, sku, qty, unit, cost, days, supplier, location)
  loop
    insert into public.products(category_id, name, requires_expiry)
      values (v_fruits, v_fruit.name, true) returning id into v_product;
    insert into public.item_variants(product_id, sku, name, is_default)
      values (v_product, v_fruit.sku, 'Padrão', true) returning id into v_variant;
    insert into public.lots(code, variant_id, location_id, supplier_id, reference, received_at,
      expires_on, expiry_source, unit, initial_quantity, initial_weight_kg, total_cost, quantity,
      inspection_notes, created_by)
    values ('DEMO-' || v_fruit.sku || '-1', v_variant, v_fruit.location, v_fruit.supplier,
      'NF-DEMO-' || v_fruit.sku, now() - interval '1 day',
      (now() at time zone 'America/Sao_Paulo')::date + v_fruit.days, 'supplier', v_fruit.unit,
      v_fruit.qty, case when v_fruit.unit = 'kg' then v_fruit.qty else 20 end, v_fruit.cost, v_fruit.qty,
      'Conferência fictícia de demonstração', v_admin)
    returning id into v_lot;
    insert into public.stock_movements(request_id, lot_id, kind, quantity, balance_after, reason,
      operated_at, created_by, actor_name)
    values (gen_random_uuid(), v_lot, 'receipt', v_fruit.qty, v_fruit.qty,
      'Recebimento fictício de demonstração', now() - interval '1 day', v_admin, 'Seed DEMO');

    if v_fruit.sku = 'DEMO-TAM' then
      -- Guia fictício aprovado e um preparo concluído com 2 baldes.
      insert into public.preparation_guides(product_id, revision, status, steps, created_by,
        approved_by, approved_at)
      values (v_product, 1, 'approved',
        '["Instrução fictícia de demonstração 1","Instrução fictícia de demonstração 2"]'::jsonb,
        v_admin, v_admin, now());
      insert into public.preparation_batches(code, source_lot_id, input_quantity, input_unit,
        input_cost, guide_snapshot, status, started_at, completed_at, processed_quantity,
        bucket_count, destination, location_id, created_by)
      values ('DEMO-PREP-1', v_lot, 1, 'un', 45.00, '{"demo":true}'::jsonb, 'completed',
        now() - interval '3 hours', now() - interval '1 hour', 1, 2, 'pulping', v_pulping, v_admin)
      returning id into v_batch;
      update public.lots set quantity = 1 where id = v_lot;
      insert into public.lots(code, variant_id, location_id, supplier_id, supplier_lot, reference,
        received_at, expires_on, expiry_source, unit, initial_quantity, initial_weight_kg,
        total_cost, quantity, inspection_notes, created_by, preparation_batch_id)
      select 'DEMO-PREP-1-' || n, v_variant, v_pulping, v_supplier_a, '', 'DEMO-DEMO-TAM-1',
        now() - interval '1 hour', (now() at time zone 'America/Sao_Paulo')::date + 8, 'supplier',
        'un', 1, 4.5, 22.50, 1, 'Balde fictício de demonstração', v_admin, v_batch
      from generate_series(1, 2) as n;
    end if;
  end loop;
end;
$$;
