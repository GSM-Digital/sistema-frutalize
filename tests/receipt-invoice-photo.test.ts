import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationName = "20261224190000_receipt_invoice_photo.sql";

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

test("invoice photo migration backfills attachment kinds despite immutable history", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  await applyMigrations(db, { until: migrationName });

  const admin = randomUUID();
  const supplier = randomUUID();
  const receipt = randomUUID();
  const attachment = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query(
    "insert into suppliers(id,name,active) values ($1,'Fornecedor NF',true)",
    [supplier],
  );
  await db.query(
    `insert into receipts(id,request_id,supplier_id,reference,received_at,item_count,total_cost,created_by)
     values ($1,$2,$3,'NF-LEGADO',now() - interval '1 hour',1,10,$4)`,
    [receipt, randomUUID(), supplier, admin],
  );
  await db.query(
    `insert into private_attachments(id,receipt_id,object_name,mime_type,size_bytes,created_by)
     values ($1,$2,$3,'application/pdf',128,$4)`,
    [attachment, receipt, `${receipt}/${admin}/${attachment}.pdf`, admin],
  );

  const sql = await readFile(
    new URL(`../supabase/migrations/${migrationName}`, import.meta.url),
    "utf8",
  );
  await db.exec(sql);

  assert.equal(
    (
      await db.query<{ kind: string }>(
        "select kind from private_attachments where id=$1",
        [attachment],
      )
    ).rows[0].kind,
    "document",
  );
  await assert.rejects(
    db.query("update private_attachments set size_bytes=256 where id=$1", [
      attachment,
    ]),
    /Histórico imutável/,
  );
});
