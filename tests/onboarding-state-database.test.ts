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

test("o tutorial lê e grava só o próprio estado, sem alterar papel ou outra linha", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  const collaborator = randomUUID();
  await db.query("insert into auth.users(id) values ($1),($2)", [
    admin,
    collaborator,
  ]);
  await db.query(
    `insert into staff_members(user_id,display_name,role,onboarding_completed_at)
     values ($1,'Admin Teste','admin',now()),($2,'Colaborador Teste','collaborator',now())`,
    [admin, collaborator],
  );

  await db.exec("reset role");
  const privileges = await db.query<{
    role_update: boolean;
    state_update: boolean;
    state_select: boolean;
    update_policies: number;
  }>(`select
      has_column_privilege('authenticated', 'public.staff_members', 'role', 'UPDATE') as role_update,
      has_column_privilege('authenticated', 'public.staff_members', 'onboarding_state', 'UPDATE') as state_update,
      has_column_privilege('authenticated', 'public.staff_members', 'onboarding_state', 'SELECT') as state_select,
      (select count(*)::int from pg_policies where tablename = 'staff_members' and cmd = 'UPDATE') as update_policies`);
  assert.equal(privileges.rows[0]?.role_update, false);
  assert.equal(privileges.rows[0]?.state_update, false);
  assert.equal(privileges.rows[0]?.state_select, true);
  assert.equal(privileges.rows[0]?.update_policies, 0);

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    collaborator,
  ]);
  await db.exec("set role authenticated");

  const own = await db.query<{ onboarding_state: unknown; role: string }>(
    "select onboarding_state, role from public.staff_members where user_id = $1",
    [collaborator],
  );
  assert.equal(own.rows[0]?.role, "collaborator");
  assert.deepEqual(own.rows[0]?.onboarding_state, {});

  await assert.rejects(
    db.query(
      "update public.staff_members set role = 'admin' where user_id = $1",
      [collaborator],
    ),
  );
  await assert.rejects(
    db.query(
      'update public.staff_members set onboarding_state = \'{"overview":"done"}\'::jsonb where user_id = $1',
      [collaborator],
    ),
  );
  await assert.rejects(
    db.query(
      "update public.staff_members set active = false where user_id = $1",
      [collaborator],
    ),
  );

  const saved = await db.query<{ save_own_onboarding_state: unknown }>(
    "select public.save_own_onboarding_state($1::jsonb) as save_own_onboarding_state",
    [JSON.stringify({ overview: "done", pages: { stock: "skipped" } })],
  );
  assert.deepEqual(saved.rows[0]?.save_own_onboarding_state, {
    overview: "done",
    pages: { stock: "skipped" },
  });

  const reread = await db.query<{ onboarding_state: unknown; role: string }>(
    "select onboarding_state, role from public.staff_members where user_id = $1",
    [collaborator],
  );
  assert.equal(reread.rows[0]?.role, "collaborator");
  assert.deepEqual(reread.rows[0]?.onboarding_state, {
    overview: "done",
    pages: { stock: "skipped" },
  });

  await db.exec("reset role");
  const adminState = await db.query<{ onboarding_state: unknown }>(
    "select onboarding_state from public.staff_members where user_id = $1",
    [admin],
  );
  assert.deepEqual(adminState.rows[0]?.onboarding_state, {});

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    collaborator,
  ]);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query("select public.save_own_onboarding_state('[]'::jsonb)"),
  );
});
