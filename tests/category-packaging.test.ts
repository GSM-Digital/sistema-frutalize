import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("category packaging is inherited by every item in the category", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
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

  const save = async (entity: string, values: unknown) => {
    const result = await db.query<{ save_catalog: string }>(
      "select save_catalog($1,null,$2,'Cadastro sintético')",
      [entity, JSON.stringify(values)],
    );
    return result.rows[0].save_catalog;
  };

  const category = (
    await db.query<{ id: string }>(
      "select id from categories where name='Polpas prontas'",
    )
  ).rows[0].id;
  const goiaba = await save("products", {
    name: "Polpa Goiaba",
    category_id: category,
    requires_expiry: true,
    has_variants: true,
    active: true,
  });
  const categoryPack = (
    await db.query<{ id: string }>(
      `select id from item_variants
       where category_id=$1 and product_id is null
         and lower(trim(name)) in ('pacote 100g', 'pacote 100 g')
       order by created_at, id
       limit 1`,
      [category],
    )
  ).rows[0].id;
  const morango = await save("products", {
    name: "Polpa Morango",
    category_id: category,
    requires_expiry: true,
    has_variants: false,
    active: true,
  });
  const morangoFlags = await db.query<{ has_variants: boolean }>(
    "select has_variants from products where id=$1",
    [morango],
  );
  assert.equal(morangoFlags.rows[0].has_variants, true);

  const copies = await db.query<{
    product_id: string;
    inherited_from_variant_id: string | null;
    unit_weight_kg: number;
  }>(
    `select product_id, inherited_from_variant_id, unit_weight_kg
     from item_variants
     where name = 'Pacote 100g' and product_id is not null
     order by product_id`,
  );
  const goiabaRows = copies.rows.filter((row) => row.product_id === goiaba);
  const morangoRows = copies.rows.filter((row) => row.product_id === morango);
  assert.equal(goiabaRows.length, 1);
  assert.equal(goiabaRows[0].inherited_from_variant_id, categoryPack);
  assert.equal(morangoRows.length, 1);
  assert.equal(morangoRows[0].inherited_from_variant_id, categoryPack);
  assert.equal(Number(morangoRows[0].unit_weight_kg), 0.1);

  const extraSize = await save("variants", {
    name: "Pacote 500g",
    category_id: category,
    sku: "PCT-500-CAT",
    unit_weight_kg: 0.5,
    active: true,
  });
  const inheritedExtra = await db.query<{
    inherited_from_variant_id: string | null;
    unit_weight_kg: number;
  }>(
    `select inherited_from_variant_id, unit_weight_kg
     from item_variants
     where product_id=$1 and name='Pacote 500g'`,
    [morango],
  );
  assert.equal(inheritedExtra.rows.length, 1);
  assert.equal(inheritedExtra.rows[0].inherited_from_variant_id, extraSize);
  assert.equal(Number(inheritedExtra.rows[0].unit_weight_kg), 0.5);

  await db.query("select save_catalog('variants',$1,$2,'Peso da categoria')", [
    extraSize,
    JSON.stringify({ unit_weight_kg: 0.48 }),
  ]);
  const updated = await db.query<{ unit_weight_kg: number }>(
    "select unit_weight_kg from item_variants where product_id=$1 and inherited_from_variant_id=$2",
    [morango, extraSize],
  );
  assert.equal(Number(updated.rows[0].unit_weight_kg), 0.48);
});

test("existing finished pulp with direct entry inherits category packaging", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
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
  const apply = async (file: string) => {
    const sql = (await readFile(new URL(file, migrations), "utf8")).replace(
      "create extension if not exists pgcrypto with schema extensions;",
      "",
    );
    await db.exec(
      file === "20261028110000_operations_management.sql"
        ? sql.replaceAll("\n", "\r\n")
        : sql,
    );
  };
  for (const file of files) {
    if (file >= "20261222220000_finished_pulp_category_packaging.sql") break;
    await apply(file);
  }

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
  const categoryPack = (
    await db.query<{ save_catalog: string }>(
      "select save_catalog('variants',null,$1,'Embalagem da categoria')",
      [
        JSON.stringify({
          name: "Pacote 100g",
          category_id: category,
          sku: "PCT-100-CAT",
          unit_weight_kg: 0.1,
          active: true,
        }),
      ],
    )
  ).rows[0].save_catalog;
  const maracuja = (
    await db.query<{ save_catalog: string }>(
      "select save_catalog('products',null,$1,'Cadastro com entrada direta')",
      [
        JSON.stringify({
          name: "Polpa Maracujá",
          category_id: category,
          requires_expiry: true,
          has_variants: false,
          active: true,
        }),
      ],
    )
  ).rows[0].save_catalog;
  const before = await db.query<{ has_variants: boolean }>(
    "select has_variants from products where id=$1",
    [maracuja],
  );
  assert.equal(before.rows[0].has_variants, false);

  await db.exec("reset role");
  await apply("20261222220000_finished_pulp_category_packaging.sql");

  const after = await db.query<{ has_variants: boolean }>(
    "select has_variants from products where id=$1",
    [maracuja],
  );
  assert.equal(after.rows[0].has_variants, true);
  const inherited = await db.query<{
    inherited_from_variant_id: string | null;
    unit_weight_kg: number;
    active: boolean;
  }>(
    `select inherited_from_variant_id, unit_weight_kg, active
     from item_variants
     where product_id=$1 and name='Pacote 100g'`,
    [maracuja],
  );
  assert.equal(inherited.rows.length, 1);
  assert.equal(inherited.rows[0].inherited_from_variant_id, categoryPack);
  assert.equal(Number(inherited.rows[0].unit_weight_kg), 0.1);
  assert.equal(inherited.rows[0].active, true);
});
