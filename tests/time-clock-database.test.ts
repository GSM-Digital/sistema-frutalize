import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function bootDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema extensions;
    create table auth.users(id uuid primary key, deleted_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function extensions.gen_salt(text,integer default 6) returns text language sql volatile as $$ select 'test'||md5(random()::text) $$;
    create function extensions.crypt(value text,salt text) returns text language sql immutable as $$ select split_part(salt,'$',1)||'$'||md5(value||split_part(salt,'$',1)) $$;
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    create schema storage;
    create table storage.buckets(
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects(
      bucket_id text, name text, owner_id text default auth.uid()::text,
      metadata jsonb, created_at timestamptz default now(), unique(bucket_id,name)
    );
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant insert, select, delete on storage.objects to authenticated;`);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations))
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    const sql = (await readFile(new URL(file, migrations), "utf8")).replace(
      "create extension if not exists pgcrypto with schema extensions;",
      "",
    );
    await db.exec(
      file === "20261028110000_operations_management.sql"
        ? sql.replaceAll("\n", "\r\n")
        : sql,
    );
  }
  return db;
}

test("o ponto recusa batida fora do raio e a produção baixa embalagens usadas e descartadas", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query(
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Teste','admin',now())",
    [admin],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  const scalar = async <T>(sql: string, args: unknown[] = []) => {
    const result = await db.query<Record<string, T>>(sql, args);
    return Object.values(result.rows[0])[0];
  };

  assert.equal(
    await scalar<number>(
      "select count(*)::int from products where name='Pacote com 10 unidades de 100g'",
    ),
    1,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from products where name='Pacote com 10 unidades de 100g'",
    ),
    1,
  );

  await assert.rejects(
    () =>
      db.query("select record_time_clock_entry($1)", [
        JSON.stringify({
          entry_type: "entrada",
          latitude: -23.55,
          longitude: -46.63,
          photo_url: `time-clock/${admin}/${randomUUID()}/${randomUUID()}.jpg`,
        }),
      ]),
    /calibrada/,
  );

  await db.query("select save_time_clock_settings($1)", [
    JSON.stringify({
      location_name: "Frutalize",
      latitude: -23.55,
      longitude: -46.63,
      radius_meters: 50,
    }),
  ]);

  const requestId = randomUUID();
  const photoId = randomUUID();
  const photoUrl = `time-clock/${admin}/${requestId}/${photoId}.jpg`;
  await db.query(
    `insert into storage.objects(bucket_id,name,owner_id,metadata)
     values ('frutalize-receipts',$1,$2,'{"mimetype":"image/jpeg","size":128}')`,
    [photoUrl, admin],
  );

  await assert.rejects(
    () =>
      db.query("select record_time_clock_entry($1)", [
        JSON.stringify({
          entry_type: "entrada",
          latitude: -23.551,
          longitude: -46.63,
          photo_url: photoUrl,
        }),
      ]),
    /Você está a/,
  );

  const entryId = await scalar<string>("select record_time_clock_entry($1)", [
    JSON.stringify({
      entry_type: "entrada",
      latitude: -23.55,
      longitude: -46.63,
      photo_url: photoUrl,
    }),
  ]);
  assert.ok(entryId);
  assert.equal(
    await scalar<boolean>(
      "select within_radius from time_clock_entries where id=$1",
      [entryId],
    ),
    true,
  );

  const save = async (entity: string, values: unknown) => {
    const result = await db.query<{ save_catalog: string }>(
      "select save_catalog($1,null,$2,'Cadastro sintético')",
      [entity, JSON.stringify(values)],
    );
    return result.rows[0].save_catalog;
  };
  const fruitCategory = await scalar<string>(
    "select id from categories where name='Frutas recebidas'",
  );
  const packagingCategory = await scalar<string>(
    "select id from categories where name='Embalagens'",
  );
  const pulpCategory = await scalar<string>(
    "select id from categories where name='Polpas prontas'",
  );
  const freezer = await scalar<string>(
    "select id from storage_locations where name='Freezer 1'",
  );
  const insumos = await scalar<string>(
    "select id from storage_locations where name='Estoque de insumos'",
  );
  const fruit = await save("products", {
    name: "Manga ponto",
    category_id: fruitCategory,
    requires_expiry: true,
    has_variants: false,
  });
  const fruitVariant = await scalar<string>(
    "select id from item_variants where product_id=$1 and is_default",
    [fruit],
  );
  const bags = await save("products", {
    name: "Pacotes de 100g",
    category_id: packagingCategory,
    requires_expiry: false,
    has_variants: false,
  });
  const bagVariant = await scalar<string>(
    "select id from item_variants where product_id=$1 and is_default",
    [bags],
  );
  const bundleVariant = await scalar<string>(
    `select v.id from item_variants v
     join products p on p.id = v.product_id
     where p.name='Pacote com 10 unidades de 100g' and v.is_default`,
  );
  const pulp = await save("products", {
    name: "Polpa Manga ponto",
    category_id: pulpCategory,
    requires_expiry: true,
    has_variants: true,
    frozen_shelf_life_months: 12,
  });
  const pulpVariant = await scalar<string>(
    `select id from item_variants
     where product_id=$1 and not is_default
       and lower(trim(name)) in ('pacote 100g', 'pacote 100 g')
     limit 1`,
    [pulp],
  );
  const supplier = await save("suppliers", { name: "Fornecedor ponto" });
  const later = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const receive = (reference: string, items: unknown[]) =>
    db.query("select receive_delivery($1,$2)", [
      randomUUID(),
      JSON.stringify({
        supplier_id: supplier,
        reference,
        received_at: new Date(Date.now() - 60000).toISOString(),
        items,
      }),
    ]);
  await receive("NF-SACOS-PONTO", [
    {
      variant_id: bagVariant,
      location_id: insumos,
      quantity: 40,
      unit: "un",
      total_cost: 20,
      expires_on: later,
      expiry_source: "supplier",
      inspection_notes: "Saquinhos para envase",
    },
  ]);
  await receive("NF-FARDO-PONTO", [
    {
      variant_id: bundleVariant,
      location_id: insumos,
      quantity: 10,
      unit: "pct",
      total_cost: 15,
      expires_on: later,
      expiry_source: "supplier",
      inspection_notes: "Pacotes com 10 unidades",
    },
  ]);
  await receive("NF-MANGA-PONTO", [
    {
      variant_id: fruitVariant,
      location_id: freezer,
      quantity: 2,
      unit: "kg",
      total_cost: 10,
      expires_on: later,
      expiry_source: "supplier",
      inspection_notes: "Fruta para produção",
    },
  ]);
  await db.query("select save_product_inputs($1,$2,'Ficha da polpa')", [
    pulp,
    JSON.stringify([
      {
        variant_id: null,
        input_variant_id: bagVariant,
        quantity_per_unit: 1,
      },
    ]),
  ]);

  const fruitLot = await scalar<string>(
    "select id from lots where variant_id=$1",
    [fruitVariant],
  );
  assert.equal(
    await scalar<string>(
      "select received_by_name from inventory_lots where id=$1",
      [fruitLot],
    ),
    "Admin Teste",
  );

  const photo = async (prepId: string) => {
    const id = randomUUID();
    await db.query(
      `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
      [`quality/${admin}/${prepId}/${id}.jpg`],
    );
    return id;
  };
  await db.query(
    "select move_stock_board($1,$2,null,1::smallint,2::smallint,null,null)",
    [randomUUID(), fruitLot],
  );
  const prepId = randomUUID();
  await db.query(
    "select move_stock_board($1,$2,null,2::smallint,3::smallint,null,$3)",
    [
      prepId,
      fruitLot,
      JSON.stringify({
        prepared_weight_kg: 2,
        photo_ids: [await photo(prepId)],
      }),
    ],
  );
  const run = await scalar<string>(
    "select move_stock_board($1,$2,null,3::smallint,4::smallint,2,null)",
    [randomUUID(), fruitLot],
  );
  await db.query(
    "select move_stock_board($1,$2,$3,4::smallint,5::smallint,null,$4)",
    [
      randomUUID(),
      fruitLot,
      run,
      JSON.stringify({
        variant_id: pulpVariant,
        location_id: freezer,
        quantity_mode: "packages",
        quantity: 20,
        expires_on: later,
        discarded_packaging: 3,
        bundle_packaging_quantity: 2,
        discarded_bundle_packaging: 1,
      }),
    ],
  );
  assert.equal(
    await scalar<number>(
      "select coalesce(sum(quantity),0)::int from lots where variant_id=$1",
      [bagVariant],
    ),
    17,
  );
  assert.equal(
    await scalar<number>(
      "select coalesce(sum(quantity),0)::int from lots where variant_id=$1",
      [bundleVariant],
    ),
    7,
  );
  const reasons = (
    await db.query<{ reason: string }>(
      "select reason from stock_movements where kind='production_input' order by created_at",
    )
  ).rows.map((row) => row.reason);
  assert.ok(
    reasons.some((reason) => /20\.? usadas na produção/.test(reason)),
    reasons.join(" | "),
  );
  assert.ok(
    reasons.some((reason) => /3 descartadas/.test(reason)),
    reasons.join(" | "),
  );
  assert.ok(
    reasons.some(
      (reason) => /2 usadas/.test(reason) && /1 descartadas/.test(reason),
    ),
    reasons.join(" | "),
  );
});

test("o ponto recusa batida repetida ou fora da sequência do turno", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query(
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Ponto','admin',now())",
    [admin],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  await db.query("select save_time_clock_settings($1)", [
    JSON.stringify({
      location_name: "Frutalize",
      latitude: -23.55,
      longitude: -46.63,
      radius_meters: 50,
    }),
  ]);

  const punch = async (entryType: string) => {
    const photoUrl = `time-clock/${admin}/${randomUUID()}/${randomUUID()}.jpg`;
    await db.query(
      `insert into storage.objects(bucket_id,name,owner_id,metadata)
       values ('frutalize-receipts',$1,$2,'{"mimetype":"image/jpeg","size":128}')`,
      [photoUrl, admin],
    );
    return db.query("select record_time_clock_entry($1)", [
      JSON.stringify({
        entry_type: entryType,
        latitude: -23.55,
        longitude: -46.63,
        photo_url: photoUrl,
      }),
    ]);
  };

  await assert.rejects(() => punch("saida_intervalo"), /entrada/);
  await punch("entrada");
  await assert.rejects(() => punch("entrada"), /já foi registrada/);
  await assert.rejects(() => punch("volta_intervalo"), /saída do intervalo/);
  await punch("saida_intervalo");
  await punch("volta_intervalo");
  await punch("saida");
  await assert.rejects(() => punch("saida"), /já foram concluídas/);
  await assert.rejects(() => punch("entrada"), /já foram concluídas/);
});

test("turno aberto de ontem aceita a saída depois da meia-noite", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query(
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Noturno','admin',now())",
    [admin],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");
  await db.query("select save_time_clock_settings($1)", [
    JSON.stringify({
      location_name: "Frutalize",
      latitude: -23.55,
      longitude: -46.63,
      radius_meters: 50,
    }),
  ]);

  await db.exec("reset role");
  await db.query(
    `insert into time_clock_entries(
       staff_member_id, entry_type, recorded_at, latitude, longitude,
       distance_meters, within_radius, photo_url
     ) values (
       $1, 'entrada',
       ((timezone('America/Sao_Paulo', now()))::date - 1 + time '22:10')
         at time zone 'America/Sao_Paulo',
       -23.55, -46.63, 0, true, $2
     )`,
    [admin, `time-clock/${admin}/${randomUUID()}/${randomUUID()}.jpg`],
  );
  await db.exec("set role authenticated");

  const photoUrl = `time-clock/${admin}/${randomUUID()}/${randomUUID()}.jpg`;
  await db.query(
    `insert into storage.objects(bucket_id,name,owner_id,metadata)
     values ('frutalize-receipts',$1,$2,'{"mimetype":"image/jpeg","size":128}')`,
    [photoUrl, admin],
  );
  await assert.rejects(
    () =>
      db.query("select record_time_clock_entry($1)", [
        JSON.stringify({
          entry_type: "entrada",
          latitude: -23.55,
          longitude: -46.63,
          photo_url: photoUrl,
        }),
      ]),
    /já foi registrada/,
  );
  const closed = await db.query("select record_time_clock_entry($1)", [
    JSON.stringify({
      entry_type: "saida",
      latitude: -23.55,
      longitude: -46.63,
      photo_url: photoUrl,
    }),
  ]);
  assert.ok(closed.rows[0]);
});
