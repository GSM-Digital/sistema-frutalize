import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("RPCs da Liza lançam, listam, corrigem e agregam a esteira com permissão", async (t) => {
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

  const admin = randomUUID();
  const collaborator = randomUUID();
  await db.query("insert into auth.users(id) values ($1), ($2)", [
    admin,
    collaborator,
  ]);
  await db.query(
    `insert into staff_members(user_id,display_name,role,onboarding_completed_at)
     values ($1,'Admin','admin',now()), ($2,'Colab','collaborator',now())`,
    [admin, collaborator],
  );

  async function asUser(id: string) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
  }

  await asUser(collaborator);
  await assert.rejects(
    db.query("select finance_agent_create_entry($1::jsonb)", [
      JSON.stringify({
        kind: "payable",
        description: "Energia",
        amount: 10,
        paid: true,
        expense_category: "energia",
      }),
    ]),
    /não autorizado/i,
  );

  await asUser(admin);
  const created = await db.query<{
    finance_agent_create_entry: { id: string };
  }>(
    "select finance_agent_create_entry($1::jsonb) as finance_agent_create_entry",
    [
      JSON.stringify({
        kind: "payable",
        description: "Conta de energia",
        amount: 150.5,
        paid: true,
        expense_category: "energia",
        invoice_reference: "NF-1",
      }),
    ],
  );
  const titleId = created.rows[0].finance_agent_create_entry.id;
  assert.ok(titleId);

  const listed = await db.query<{
    finance_agent_list_recent: { id: string }[];
  }>("select finance_agent_list_recent(5) as finance_agent_list_recent");
  assert.equal(listed.rows[0].finance_agent_list_recent[0].id, titleId);

  await db.query("select finance_agent_correct_entry($1::jsonb)", [
    JSON.stringify({ title_id: titleId, amount: 160, paid: true }),
  ]);
  await db.query("select finance_agent_correct_entry($1::jsonb)", [
    JSON.stringify({ title_id: titleId, void: true }),
  ]);
  const afterVoid = await db.query<{ finance_agent_list_recent: unknown[] }>(
    "select finance_agent_list_recent(5) as finance_agent_list_recent",
  );
  assert.equal(afterVoid.rows[0].finance_agent_list_recent.length, 0);

  const facts = await db.query<{
    finance_production_cost_facts: { sample_count: number };
  }>("select finance_production_cost_facts() as finance_production_cost_facts");
  assert.equal(facts.rows[0].finance_production_cost_facts.sample_count, 0);
});
