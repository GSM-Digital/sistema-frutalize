import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { businessDate } from "../src/lib/inventory/validation";
import {
  plannedInputConsumption,
  recipeForProduction,
} from "../src/lib/inventory/product-inputs";
import { productInputsFromForm } from "../src/lib/inventory/validation";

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

test("product input form parsing rejects empty, duplicate and invalid quantities", () => {
  const input = randomUUID();
  const form = new FormData();
  form.set(
    "product_inputs",
    JSON.stringify([
      { variant_id: null, input_variant_id: input, quantity_per_unit: "1,5" },
    ]),
  );
  assert.deepEqual(productInputsFromForm(form), [
    {
      variant_id: null,
      input_variant_id: input,
      quantity_per_unit: 1.5,
    },
  ]);
  form.set(
    "product_inputs",
    JSON.stringify([
      { variant_id: null, input_variant_id: input, quantity_per_unit: 1 },
      { variant_id: null, input_variant_id: input, quantity_per_unit: 2 },
    ]),
  );
  assert.throws(() => productInputsFromForm(form), /uma vez/);
  form.set("product_inputs", "[]");
  assert.deepEqual(productInputsFromForm(form), []);
});

test("production preview prefers a variant recipe and scales by units produced", () => {
  const productId = randomUUID();
  const variantId = randomUUID();
  const recipes = [
    {
      productId,
      variantId: null,
      inputVariantId: "bag",
      inputName: "Pacote 100g",
      quantityPerUnit: 1,
      unit: "un" as const,
      available: 20,
    },
    {
      productId,
      variantId,
      inputVariantId: "bag-special",
      inputName: "Pacote especial",
      quantityPerUnit: 2,
      unit: "un" as const,
      available: 8,
    },
  ];
  assert.equal(
    recipeForProduction(recipes, productId, variantId)[0].inputName,
    "Pacote especial",
  );
  assert.equal(
    plannedInputConsumption(
      recipeForProduction(recipes, productId, randomUUID()),
      10,
    )[0].needed,
    10,
  );
});

test("ficha técnica baixa insumos em FEFO ao finalizar a produção", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  const collaborator = randomUUID();
  await db.query("insert into auth.users(id) values ($1),($2)", [
    admin,
    collaborator,
  ]);
  await db.query(
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Teste','admin',now()),($2,'Colaborador Teste','collaborator',now())",
    [admin, collaborator],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  const save = async (entity: string, values: unknown) => {
    const result = await db.query<{ save_catalog: string }>(
      "select save_catalog($1,null,$2,'Cadastro sintético')",
      [entity, JSON.stringify(values)],
    );
    return result.rows[0].save_catalog;
  };
  const scalar = async <T>(sql: string, args: unknown[] = []) => {
    const result = await db.query<Record<string, T>>(sql, args);
    return Object.values(result.rows[0])[0];
  };

  const fruitCategory = await scalar<string>(
    "select id from categories where name='Frutas recebidas'",
  );
  const pulpCategory = await scalar<string>(
    "select id from categories where name='Polpas prontas'",
  );
  const freezer = await scalar<string>(
    "select id from storage_locations where name='Freezer 1'",
  );
  const insumos = await save("locations", {
    name: "Estoque de insumos BOM",
    description: "Embalagens",
  });
  const fruit = await save("products", {
    name: "Goiaba BOM",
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
    category_id: fruitCategory,
    requires_expiry: false,
    has_variants: false,
  });
  const bagVariant = await scalar<string>(
    "select id from item_variants where product_id=$1 and is_default",
    [bags],
  );
  const pulp = await save("products", {
    name: "Polpa Goiaba",
    category_id: pulpCategory,
    requires_expiry: true,
    has_variants: true,
    frozen_shelf_life_months: 12,
  });
  const pulpVariant = await scalar<string>(
    `select id from item_variants
     where product_id=$1 and not is_default
       and lower(trim(name)) in ('pacote 100g', 'pacote 100 g')
     order by inherited_from_variant_id nulls first, created_at, id
     limit 1`,
    [pulp],
  );
  const supplier = await save("suppliers", { name: "Fornecedor BOM" });
  const today = businessDate();
  const later = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const sooner = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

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
  await assert.rejects(
    () =>
      db.query("select save_product_inputs($1,$2,'Auto consumo')", [
        pulp,
        JSON.stringify([
          {
            variant_id: null,
            input_variant_id: pulpVariant,
            quantity_per_unit: 1,
          },
        ]),
      ]),
    /si mesmo/,
  );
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

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    collaborator,
  ]);
  await assert.rejects(() =>
    db.query("select save_product_inputs($1,'[]'::jsonb,'Sem permissao')", [
      pulp,
    ]),
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);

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

  await receive("NF-SACOS-FEFO", [
    {
      variant_id: bagVariant,
      location_id: insumos,
      quantity: 4,
      unit: "un",
      total_cost: 8,
      expires_on: later,
      expiry_source: "supplier",
      inspection_notes: "Lote com validade mais longa",
    },
    {
      variant_id: bagVariant,
      location_id: insumos,
      quantity: 3,
      unit: "un",
      total_cost: 6,
      expires_on: sooner,
      expiry_source: "supplier",
      inspection_notes: "Lote que vence primeiro",
    },
  ]);
  await receive("NF-GOIABA-BOM", [
    {
      variant_id: fruitVariant,
      location_id: freezer,
      quantity: 2,
      unit: "un",
      total_cost: 10,
      expires_on: later,
      expiry_source: "supplier",
      inspection_notes: "Fruta para produção",
    },
  ]);

  const fruitLot = await scalar<string>(
    "select id from lots where variant_id=$1",
    [fruitVariant],
  );
  const firstBagLot = await scalar<string>(
    "select id from lots where variant_id=$1 and expires_on=$2",
    [bagVariant, sooner],
  );
  const secondBagLot = await scalar<string>(
    "select id from lots where variant_id=$1 and expires_on=$2",
    [bagVariant, later],
  );

  const photo = async (requestId: string) => {
    const photoId = randomUUID();
    await db.query(
      `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
      [`quality/${admin}/${requestId}/${photoId}.jpg`],
    );
    return photoId;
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

  await assert.rejects(
    () =>
      db.query(
        "select move_stock_board($1,$2,$3,4::smallint,5::smallint,null,$4)",
        [
          randomUUID(),
          fruitLot,
          run,
          JSON.stringify({
            variant_id: pulpVariant,
            location_id: freezer,
            quantity_mode: "packages",
            quantity: 8,
            expires_on: today,
          }),
        ],
      ),
    /Estoque insuficiente/,
  );
  assert.equal(
    await scalar<number>("select quantity::int from lots where id=$1", [
      firstBagLot,
    ]),
    3,
  );

  const finished = await scalar<string>(
    "select move_stock_board($1,$2,$3,4::smallint,5::smallint,null,$4)",
    [
      randomUUID(),
      fruitLot,
      run,
      JSON.stringify({
        variant_id: pulpVariant,
        location_id: freezer,
        quantity_mode: "packages",
        quantity: 5,
        expires_on: today,
      }),
    ],
  );
  assert.equal(
    await scalar<number>("select quantity::int from lots where id=$1", [
      firstBagLot,
    ]),
    0,
  );
  assert.equal(
    await scalar<number>("select quantity::int from lots where id=$1", [
      secondBagLot,
    ]),
    2,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from production_inputs where production_run_id=$1",
      [run],
    ),
    3,
  );
  assert.ok(finished);

  const pulpNoBom = await save("products", {
    name: "Polpa sem ficha",
    category_id: pulpCategory,
    requires_expiry: true,
    has_variants: true,
    frozen_shelf_life_months: 12,
  });
  const pulpNoBomVariant = await scalar<string>(
    `select id from item_variants
     where product_id=$1 and not is_default
       and lower(trim(name)) in ('pacote 100g', 'pacote 100 g')
     order by inherited_from_variant_id nulls first, created_at, id
     limit 1`,
    [pulpNoBom],
  );
  await receive("NF-GOIABA-SEM-FICHA", [
    {
      variant_id: fruitVariant,
      location_id: freezer,
      quantity: 1,
      unit: "un",
      total_cost: 5,
      expires_on: later,
      expiry_source: "supplier",
      inspection_notes: "Fruta sem ficha técnica",
    },
  ]);
  const fruitLot2 = await scalar<string>(
    "select id from lots where variant_id=$1 and quantity=1 order by created_at desc limit 1",
    [fruitVariant],
  );
  await db.query(
    "select move_stock_board($1,$2,null,1::smallint,2::smallint,null,null)",
    [randomUUID(), fruitLot2],
  );
  const prepId2 = randomUUID();
  await db.query(
    "select move_stock_board($1,$2,null,2::smallint,3::smallint,null,$3)",
    [
      prepId2,
      fruitLot2,
      JSON.stringify({
        prepared_weight_kg: 1,
        photo_ids: [await photo(prepId2)],
      }),
    ],
  );
  const run2 = await scalar<string>(
    "select move_stock_board($1,$2,null,3::smallint,4::smallint,1,null)",
    [randomUUID(), fruitLot2],
  );
  await db.query(
    "select move_stock_board($1,$2,$3,4::smallint,5::smallint,null,$4)",
    [
      randomUUID(),
      fruitLot2,
      run2,
      JSON.stringify({
        variant_id: pulpNoBomVariant,
        location_id: freezer,
        quantity_mode: "packages",
        quantity: 4,
        expires_on: today,
      }),
    ],
  );
  assert.equal(
    await scalar<number>("select quantity::int from lots where id=$1", [
      secondBagLot,
    ]),
    2,
  );
});
