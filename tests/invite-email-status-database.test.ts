import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

async function bootDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema extensions;
    create table auth.users(
      id uuid primary key,
      email text,
      deleted_at timestamptz
    );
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
    .filter((name) => name.endsWith(".sql"))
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

test("a consulta de convite reconhece e-mail já ativo, pendente ou bloqueado", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  const manager = randomUUID();
  const collaborator = randomUUID();
  const active = randomUUID();
  const pending = randomUUID();
  const blocked = randomUUID();
  await db.query(
    `insert into auth.users(id, email) values
      ($1,'admin@empresa.com'),
      ($2,'gestor@empresa.com'),
      ($3,'colaborador@empresa.com'),
      ($4,'barretosantosthiago@gmail.com'),
      ($5,'pendente@empresa.com'),
      ($6,'bloqueado@empresa.com')`,
    [admin, manager, collaborator, active, pending, blocked],
  );
  await db.query(
    `insert into staff_members(user_id, display_name, role, active, onboarding_completed_at)
     values
       ($1,'Admin Teste','admin',true,now()),
       ($2,'Gestor Teste','manager',true,now()),
       ($3,'Colaborador Teste','collaborator',true,now()),
       ($4,'Thiago Santos Barreto','admin',true,now()),
       ($5,'Pessoa Pendente','collaborator',true,null),
       ($6,'Pessoa Bloqueada','collaborator',false,now())`,
    [admin, manager, collaborator, active, pending, blocked],
  );

  async function asUser(id: string | null) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      id ?? "",
    ]);
    await db.exec(`set role ${id ? "authenticated" : "anon"}`);
  }

  async function status(email: string) {
    const result = await db.query<{ staff_invite_email_status: unknown }>(
      "select public.staff_invite_email_status($1) as staff_invite_email_status",
      [email],
    );
    return result.rows[0]?.staff_invite_email_status as {
      status: string;
      display_name?: string;
    };
  }

  await asUser(admin);
  assert.deepEqual(await status("barretosantosthiago@gmail.com"), {
    status: "active_staff",
    display_name: "Thiago Santos Barreto",
    role: "admin",
  });
  assert.equal((await status("pendente@empresa.com")).status, "pending_invite");
  assert.equal((await status("bloqueado@empresa.com")).status, "blocked_staff");
  assert.equal((await status("livre@empresa.com")).status, "available");
  assert.equal((await status("email-invalido")).status, "invalid");

  await asUser(manager);
  assert.equal(
    (await status("barretosantosthiago@gmail.com")).status,
    "active_staff",
  );

  await asUser(collaborator);
  await assert.rejects(
    () => status("livre@empresa.com"),
    /não permite convidar/,
  );
});

test("o relato de erro grava contexto estruturado e recusa segredos", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const admin = randomUUID();
  const collaborator = randomUUID();
  await db.query(
    `insert into auth.users(id, email) values ($1,'admin@empresa.com'), ($2,'colab@empresa.com')`,
    [admin, collaborator],
  );
  await db.query(
    `insert into staff_members(user_id, display_name, role, onboarding_completed_at)
     values ($1,'Admin Teste','admin',now()), ($2,'Colaborador Teste','collaborator',now())`,
    [admin, collaborator],
  );

  async function asUser(id: string) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
  }

  const reportId = randomUUID();
  await asUser(collaborator);
  await db.query(
    `insert into support_reports(id, category, description, source_path, error_context)
     values ($1,'problem','Relato automático de erro','/dashboard/gestao/staff',$2::jsonb)`,
    [
      reportId,
      JSON.stringify({
        kind: "error_report",
        action: "criar convite",
        error_message:
          "Este e-mail já possui cadastro ativo na equipe. Utilize outro e-mail.",
        path: "/dashboard/gestao/staff",
      }),
    ],
  );
  const stored = await db.query<{ error_context: { action: string } }>(
    "select error_context from support_reports where id=$1",
    [reportId],
  );
  assert.equal(stored.rows[0]?.error_context.action, "criar convite");

  await assert.rejects(
    () =>
      db.query(
        `insert into support_reports(id, category, description, error_context)
         values ($1,'problem','Relato','{"password":"nao"}'::jsonb)`,
        [randomUUID()],
      ),
    /segredos/,
  );

  await asUser(admin);
  const visible = await db.query<{ count: number }>(
    "select count(*)::int as count from support_reports where error_context is not null",
  );
  assert.equal(visible.rows[0]?.count, 1);
});
