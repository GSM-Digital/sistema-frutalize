import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  finishedPulpPackagingLabel,
  isStandardFinishedPulpPackage,
  matchingFinishedPulpPackaging,
} from "../src/lib/inventory/finished-pulp";

test("finished pulp helpers keep the 100g label simple and match the fruit in production", () => {
  assert.equal(isStandardFinishedPulpPackage("Pacote 100g"), true);
  assert.equal(isStandardFinishedPulpPackage("Pacote 100 g"), true);
  assert.equal(isStandardFinishedPulpPackage("Pacote 500g"), false);
  assert.equal(
    finishedPulpPackagingLabel("Polpa Goiaba", "Pacote 100g", 1),
    "Polpa Goiaba",
  );
  assert.equal(
    finishedPulpPackagingLabel("Polpa Goiaba", "Pacote 500g", 2),
    "Polpa Goiaba · Pacote 500g",
  );
  const options = [
    {
      id: "g",
      productName: "Polpa Goiaba",
      variantName: "Pacote 100g",
    },
    {
      id: "m",
      productName: "Polpa Maracujá",
      variantName: "Pacote 100g",
    },
  ];
  assert.equal(matchingFinishedPulpPackaging("Fruta Goiaba", options)?.id, "g");
  assert.equal(
    matchingFinishedPulpPackaging("Fruta Manga", options),
    undefined,
  );
});

async function bootDatabase(untilExclusive?: string) {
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
  const files = (await readdir(migrations))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    if (untilExclusive && file >= untilExclusive) break;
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

test("standard 100g packaging is backfilled for existing finished pulps", async (t) => {
  const db = await bootDatabase(
    "20261224220000_finished_pulp_standard_100g.sql",
  );
  t.after(() => db.close());

  const admin = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query(
    "insert into staff_members(user_id,display_name,role) values ($1,'Admin Teste','admin')",
    [admin],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  const category = (
    await db.query<{ id: string }>(
      "select id from categories where name='Polpas prontas'",
    )
  ).rows[0].id;
  const goiaba = (
    await db.query<{ save_catalog: string }>(
      "select save_catalog('products',null,$1,'Cadastro da goiaba')",
      [
        JSON.stringify({
          name: "Polpa Goiaba",
          category_id: category,
          requires_expiry: true,
          has_variants: true,
          frozen_shelf_life_months: 12,
          active: true,
        }),
      ],
    )
  ).rows[0].save_catalog;
  const goiabaPack = (
    await db.query<{ save_catalog: string }>(
      "select save_catalog('variants',null,$1,'Embalagem da goiaba')",
      [
        JSON.stringify({
          name: "Pacote 100g",
          product_id: goiaba,
          sku: "GOIABA-100",
          unit_weight_kg: 0.1,
          active: true,
        }),
      ],
    )
  ).rows[0].save_catalog;
  const maracuja = (
    await db.query<{ save_catalog: string }>(
      "select save_catalog('products',null,$1,'Cadastro do maracujá')",
      [
        JSON.stringify({
          name: "Polpa Maracujá",
          category_id: category,
          requires_expiry: true,
          has_variants: true,
          frozen_shelf_life_months: 12,
          active: true,
        }),
      ],
    )
  ).rows[0].save_catalog;
  await db.exec("reset role");
  await db.query(
    `insert into item_variants(product_id, sku, name, is_default, active)
     values ($1, 'MARACUJA-PADRAO', 'Padrão', true, true)`,
    [maracuja],
  );

  const beforeCategory = await db.query(
    `select id from item_variants
     where category_id=$1 and product_id is null`,
    [category],
  );
  assert.equal(beforeCategory.rows.length, 0);
  const beforeMaracuja = await db.query(
    `select id from item_variants
     where product_id=$1 and not is_default`,
    [maracuja],
  );
  assert.equal(beforeMaracuja.rows.length, 0);

  const migration = await readFile(
    new URL(
      "../supabase/migrations/20261224220000_finished_pulp_standard_100g.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(migration);
  await db.exec(migration);

  const categoryPack = await db.query<{
    id: string;
    unit_weight_kg: number;
    active: boolean;
  }>(
    `select id, unit_weight_kg, active from item_variants
     where category_id=$1 and product_id is null and name='Pacote 100g'`,
    [category],
  );
  assert.equal(categoryPack.rows.length, 1);
  assert.equal(Number(categoryPack.rows[0].unit_weight_kg), 0.1);
  assert.equal(categoryPack.rows[0].active, true);

  const goiabaAfter = await db.query<{
    id: string;
    inherited_from_variant_id: string | null;
    unit_weight_kg: number;
  }>(
    `select id, inherited_from_variant_id, unit_weight_kg
     from item_variants
     where product_id=$1 and name='Pacote 100g' and active`,
    [goiaba],
  );
  assert.equal(goiabaAfter.rows.length, 1);
  assert.equal(goiabaAfter.rows[0].id, goiabaPack);
  assert.equal(goiabaAfter.rows[0].inherited_from_variant_id, null);
  assert.equal(Number(goiabaAfter.rows[0].unit_weight_kg), 0.1);

  const maracujaAfter = await db.query<{
    inherited_from_variant_id: string | null;
    unit_weight_kg: number;
    active: boolean;
  }>(
    `select inherited_from_variant_id, unit_weight_kg, active
     from item_variants
     where product_id=$1 and name='Pacote 100g'`,
    [maracuja],
  );
  assert.equal(maracujaAfter.rows.length, 1);
  assert.equal(
    maracujaAfter.rows[0].inherited_from_variant_id,
    categoryPack.rows[0].id,
  );
  assert.equal(Number(maracujaAfter.rows[0].unit_weight_kg), 0.1);
  assert.equal(maracujaAfter.rows[0].active, true);
});
