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

const queries: Record<string, string> = {
  lotes:
    "select id, code, variant_id, location_id, expires_on, unit, initial_quantity, quantity, created_at, product_name, variant_name, sku, is_default, location_name, origin, sealer_lot_code, received_by_name from public.inventory_lots limit 1",
  movimentacoes:
    "select id, lot_id, kind, quantity, balance_after, reason, operated_at, actor_name, created_at, product_name, variant_name, is_default, unit, sealer_lot_code from public.inventory_movements limit 1",
  despacho:
    "select id, variant_id, code, quantity, unit, expires_on, location_name, category_name from public.available_inventory_lots limit 1",
  historico:
    "select id, entity, record_id, action, created_at from public.audit_events limit 1",
  contas:
    "select id, name, kind, active from public.financial_accounts limit 1",
  pagamentos:
    "select id, name, kind, active from public.payment_methods limit 1",
  producao:
    "select id, status, started_at from public.inventory_production_runs limit 1",
  producaoStatus:
    "select id, operational_status from public.production_runs limit 1",
  financeiroPrecos:
    "select variant_id, target_margin_pct, sale_price from public.finance_product_prices limit 1",
  financeiroLotes:
    "select id, product_name, category_name, supplier_name, reference, sealer_lot_code from public.inventory_lots limit 1",
  tutorial:
    "select onboarding_state from public.staff_members where user_id = $1",
};

test("as consultas das telas do dashboard não pedem coluna inexistente", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  const manager = randomUUID();
  const collaborator = randomUUID();
  await db.query("insert into auth.users(id) values ($1),($2),($3)", [
    admin,
    manager,
    collaborator,
  ]);
  await db.query(
    `insert into staff_members(user_id,display_name,role,onboarding_completed_at)
     values ($1,'Admin Teste','admin',now()),($2,'Gestor Teste','manager',now()),($3,'Colaborador Teste','collaborator',now())`,
    [admin, manager, collaborator],
  );

  async function asUser(id: string) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
  }

  await asUser(admin);
  for (const [name, sql] of Object.entries(queries)) {
    const result =
      name === "tutorial" ? await db.query(sql, [admin]) : await db.query(sql);
    assert.equal(Array.isArray(result.rows), true, name);
  }
  const finance = await db.query(
    "select public.operations_snapshot('finance') as snapshot",
  );
  assert.ok(finance.rows[0]);
  const staff = await db.query(
    "select public.operations_snapshot('staff') as snapshot",
  );
  assert.ok(staff.rows[0]);

  await asUser(manager);
  for (const name of ["lotes", "despacho", "tutorial"] as const) {
    const result =
      name === "tutorial"
        ? await db.query(queries[name], [manager])
        : await db.query(queries[name]);
    assert.equal(Array.isArray(result.rows), true, name);
  }

  await asUser(collaborator);
  for (const name of ["lotes", "movimentacoes", "tutorial"] as const) {
    const result =
      name === "tutorial"
        ? await db.query(queries[name], [collaborator])
        : await db.query(queries[name]);
    assert.equal(Array.isArray(result.rows), true, name);
  }
});
