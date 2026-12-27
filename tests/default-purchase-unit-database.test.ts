import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationName = "20261227213000_default_purchase_unit.sql";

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
  return db;
}

async function applyMigrations(db: PGlite, options?: { until?: string }) {
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations))
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    if (options?.until && file >= options.until) break;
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
}

test("a unidade de compra padrão fica no cadastro e aparece no recebimento", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  await applyMigrations(db, { until: migrationName });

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

  const fruitCategory = (
    await db.query<{ id: string }>(
      "select id from categories where name='Frutas recebidas'",
    )
  ).rows[0].id;
  const packagingCategory = (
    await db.query<{ id: string }>(
      "select id from categories where name='Embalagens'",
    )
  ).rows[0]?.id;

  const legacyItem = (
    await db.query<{ save_catalog: string }>(
      "select save_catalog('products',null,$1,'Cadastro legado')",
      [
        JSON.stringify({
          name: "Fruta Goiaba",
          category_id: fruitCategory,
          requires_expiry: true,
          has_variants: false,
          active: true,
        }),
      ],
    )
  ).rows[0].save_catalog;

  const sql = await readFile(
    new URL(`../supabase/migrations/${migrationName}`, import.meta.url),
    "utf8",
  );
  await db.exec("reset role");
  await db.exec(sql);
  await db.exec(sql);

  const legacy = await db.query<{ default_purchase_unit: string | null }>(
    "select default_purchase_unit from products where id=$1",
    [legacyItem],
  );
  assert.equal(legacy.rows[0].default_purchase_unit, null);

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  await db.query("select save_catalog('products',$1,$2,'Unidade da goiaba')", [
    legacyItem,
    JSON.stringify({ default_purchase_unit: "cx" }),
  ]);
  const updated = await db.query<{ default_purchase_unit: string | null }>(
    "select default_purchase_unit from products where id=$1",
    [legacyItem],
  );
  assert.equal(updated.rows[0].default_purchase_unit, "cx");

  const variantUnit = await db.query<{ default_purchase_unit: string | null }>(
    "select default_purchase_unit from inventory_variants where product_id=$1",
    [legacyItem],
  );
  assert.equal(variantUnit.rows[0].default_purchase_unit, "cx");

  await db.query("select save_catalog('products',$1,$2,'Nome sem unidade')", [
    legacyItem,
    JSON.stringify({ name: "Fruta Goiaba" }),
  ]);
  const preserved = await db.query<{ default_purchase_unit: string | null }>(
    "select default_purchase_unit from products where id=$1",
    [legacyItem],
  );
  assert.equal(preserved.rows[0].default_purchase_unit, "cx");

  await db.query("select save_catalog('products',$1,$2,'Limpar unidade')", [
    legacyItem,
    JSON.stringify({ default_purchase_unit: null }),
  ]);
  const cleared = await db.query<{ default_purchase_unit: string | null }>(
    "select default_purchase_unit from products where id=$1",
    [legacyItem],
  );
  assert.equal(cleared.rows[0].default_purchase_unit, null);

  await assert.rejects(
    db.query("select save_catalog('products',$1,$2,'Unidade inválida')", [
      legacyItem,
      JSON.stringify({ default_purchase_unit: "saco" }),
    ]),
    /unidade de compra válida/,
  );

  if (packagingCategory) {
    const packaging = (
      await db.query<{ save_catalog: string }>(
        "select save_catalog('products',null,$1,'Cadastro da embalagem')",
        [
          JSON.stringify({
            name: "Pacotes de 100g",
            category_id: packagingCategory,
            requires_expiry: false,
            has_variants: false,
            active: true,
            default_purchase_unit: "pct",
          }),
        ],
      )
    ).rows[0].save_catalog;
    const packagingUnit = await db.query<{
      default_purchase_unit: string | null;
    }>(
      "select default_purchase_unit from inventory_variants where product_id=$1",
      [packaging],
    );
    assert.equal(packagingUnit.rows[0].default_purchase_unit, "pct");
  }
});
