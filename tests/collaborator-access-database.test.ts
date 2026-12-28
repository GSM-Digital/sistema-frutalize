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

test("o colaborador lê estoque e esteira, e o gestor continua sem o painel administrativo", async (t) => {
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

  await asUser(collaborator);
  const collaboratorRead = await db.query<{ can_read_inventory: boolean }>(
    "select public.can_read_inventory() as can_read_inventory",
  );
  assert.equal(collaboratorRead.rows[0]?.can_read_inventory, true);
  const collaboratorManage = await db.query<{ can_manage_inventory: boolean }>(
    "select public.can_manage_inventory() as can_manage_inventory",
  );
  assert.equal(collaboratorManage.rows[0]?.can_manage_inventory, false);
  const lots = await db.query("select id from public.inventory_lots limit 1");
  assert.equal(Array.isArray(lots.rows), true);
  const board = await db.query<{ production_board_snapshot: unknown }>(
    "select public.production_board_snapshot() as production_board_snapshot",
  );
  assert.equal(typeof board.rows[0]?.production_board_snapshot, "object");
  await assert.rejects(
    db.query(
      "select public.save_catalog('categories', null, '{}'::jsonb, 'teste')",
    ),
    /Acesso não autorizado|permission denied|não autorizado/i,
  );

  await asUser(manager);
  const managerRead = await db.query<{ can_read_inventory: boolean }>(
    "select public.can_read_inventory() as can_read_inventory",
  );
  assert.equal(managerRead.rows[0]?.can_read_inventory, false);
  await assert.rejects(
    db.query("select public.production_board_snapshot()"),
    /Acesso não autorizado|não autorizado/i,
  );

  await asUser(admin);
  const adminBoard = await db.query<{ production_board_snapshot: unknown }>(
    "select public.production_board_snapshot() as production_board_snapshot",
  );
  assert.equal(typeof adminBoard.rows[0]?.production_board_snapshot, "object");
});
