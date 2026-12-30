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

const sampleDays = [
  {
    weekday: 1,
    works: true,
    start_time: "08:00",
    end_time: "17:00",
    break_minutes: 60,
  },
  {
    weekday: 2,
    works: true,
    start_time: "08:00",
    end_time: "17:00",
    break_minutes: 60,
  },
  {
    weekday: 3,
    works: true,
    start_time: "08:00",
    end_time: "17:00",
    break_minutes: 60,
  },
  {
    weekday: 4,
    works: true,
    start_time: "08:00",
    end_time: "17:00",
    break_minutes: 60,
  },
  {
    weekday: 5,
    works: true,
    start_time: "08:00",
    end_time: "17:00",
    break_minutes: 60,
  },
  {
    weekday: 6,
    works: true,
    start_time: "08:00",
    end_time: "12:00",
    break_minutes: 0,
  },
  {
    weekday: 0,
    works: false,
    start_time: null,
    end_time: null,
    break_minutes: 0,
  },
];

test("staff_work_schedules aplica RLS por perfil, valida constraints e é idempotente", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());

  // Reexecutar a migration de jornada deve ser seguro (idempotente)
  const migrationSql = await readFile(
    new URL(
      "../supabase/migrations/20261229120000_staff_work_schedules.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(migrationSql);

  const admin = randomUUID();
  const manager = randomUUID();
  const collabA = randomUUID();
  const collabB = randomUUID();

  for (const id of [admin, manager, collabA, collabB]) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
  }
  await db.query(
    `insert into staff_members(user_id, display_name, role, onboarding_completed_at) values
      ($1, 'Admin Teste', 'admin', now()),
      ($2, 'Gestor Teste', 'manager', now()),
      ($3, 'Colaborador A', 'collaborator', now()),
      ($4, 'Colaborador B', 'collaborator', now())`,
    [admin, manager, collabA, collabB],
  );

  // Admin salva jornada para Colaborador A e Colaborador B
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  await db.query("select save_staff_work_schedule($1, $2)", [
    collabA,
    JSON.stringify(sampleDays),
  ]);
  await db.query("select save_staff_work_schedule($1, $2)", [
    collabB,
    JSON.stringify(sampleDays),
  ]);

  const adminCount = await db.query<{ c: number }>(
    "select count(*)::int as c from staff_work_schedules",
  );
  assert.equal(adminCount.rows[0].c, 14);

  // Rejeita intervalo maior ou igual ao expediente
  await assert.rejects(
    () =>
      db.query("select save_staff_work_schedule($1, $2)", [
        collabA,
        JSON.stringify(
          sampleDays.map((d) =>
            d.weekday === 6 ? { ...d, break_minutes: 240 } : d,
          ),
        ),
      ]),
    /intervalo/,
  );

  // Colaborador A lê apenas a própria jornada e não pode salvar
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    collabA,
  ]);
  const collabARows = await db.query<{ staff_member_id: string }>(
    "select staff_member_id from staff_work_schedules",
  );
  assert.equal(collabARows.rows.length, 7);
  assert.ok(collabARows.rows.every((r) => r.staff_member_id === collabA));

  await assert.rejects(
    () =>
      db.query("select save_staff_work_schedule($1, $2)", [
        collabA,
        JSON.stringify(sampleDays),
      ]),
    /Acesso não autorizado/,
  );

  // Gestor não vê jornada de outros usuários e não pode editar
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    manager,
  ]);
  const managerRows = await db.query<{ c: number }>(
    "select count(*)::int as c from staff_work_schedules",
  );
  assert.equal(managerRows.rows[0].c, 0);

  await assert.rejects(
    () =>
      db.query("select save_staff_work_schedule($1, $2)", [
        collabA,
        JSON.stringify(sampleDays),
      ]),
    /Acesso não autorizado/,
  );

  // Admin pode atualizar e limpar
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    admin,
  ]);
  await db.query("select save_staff_work_schedule($1, $2)", [
    collabB,
    JSON.stringify([]),
  ]);
  const afterClear = await db.query<{ c: number }>(
    "select count(*)::int as c from staff_work_schedules where staff_member_id = $1",
    [collabB],
  );
  assert.equal(afterClear.rows[0].c, 0);
});
