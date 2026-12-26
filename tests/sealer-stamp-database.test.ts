import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { addMonths } from "../src/lib/inventory/shelf-life";
import {
  formatSealerLotCode,
  sealerStampLines,
} from "../src/lib/inventory/sealer-stamp";
import { businessDate } from "../src/lib/inventory/validation";

test("o lote sequencial nasce no recebimento e segue até o estoque congelado", async (t) => {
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
    try {
      await db.exec(
        file === "20261028110000_operations_management.sql"
          ? sql.replaceAll("\n", "\r\n")
          : sql,
      );
    } catch (error) {
      throw new Error(`Migration ${file}: ${String(error)}`, { cause: error });
    }
  }

  const admin = randomUUID();
  await db.query("insert into auth.users(id) values ($1)", [admin]);
  await db.query(
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Datador','admin',now())",
    [admin],
  );
  async function value<T>(sql: string, params: unknown[] = []) {
    const result = await db.query<Record<string, T>>(sql, params);
    return Object.values(result.rows[0])[0];
  }

  await db.exec("reset role");
  assert.equal(
    await value<string>("select private.format_sealer_lot_code(1)"),
    "0001",
  );
  assert.equal(
    await value<string>("select private.format_sealer_lot_code(10)"),
    "0010",
  );
  assert.equal(
    await value<string>("select private.format_sealer_lot_code(10000)"),
    "10000",
  );

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("set role authenticated");

  const save = (entity: string, values: unknown) =>
    value<string>("select save_catalog($1,null,$2,'Cadastro sintético')", [
      entity,
      JSON.stringify(values),
    ]);
  const fruitCategory = await value<string>(
    "select id from categories where name='Frutas recebidas'",
  );
  const pulpCategory = await value<string>(
    "select id from categories where name='Polpas prontas'",
  );
  const location = await value<string>(
    "select id from storage_locations where name='Freezer 1'",
  );
  const fruitProduct = await save("products", {
    name: "Manga",
    category_id: fruitCategory,
    requires_expiry: true,
    has_variants: true,
  });
  const fruitVariant = await save("variants", {
    name: "Unidade",
    product_id: fruitProduct,
    sku: "MANGA-DATADOR",
    unit_weight_kg: 1,
  });
  const pulpProduct = await save("products", {
    name: "Polpa Manga",
    category_id: pulpCategory,
    requires_expiry: true,
    has_variants: true,
    frozen_shelf_life_months: 12,
  });
  const pulpVariant = await save("variants", {
    name: "Pacote 100 g",
    product_id: pulpProduct,
    sku: "POLPA-MANGA-100",
    unit_weight_kg: 0.1,
  });
  const supplier = await save("suppliers", { name: "Fornecedor datador" });
  const today = businessDate();
  const receipt = await value<string>("select receive_delivery($1,$2)", [
    randomUUID(),
    JSON.stringify({
      supplier_id: supplier,
      reference: "NF-DATADOR",
      received_at: new Date(Date.now() - 60000).toISOString(),
      items: [
        {
          variant_id: fruitVariant,
          location_id: location,
          quantity: 4,
          unit: "un",
          total_cost: 20,
          expires_on: addMonths(today, 1),
          expiry_source: "supplier",
          inspection_notes: "Fruta para o datador",
        },
      ],
    }),
  ]);
  const lotId = await value<string>("select id from lots where receipt_id=$1", [
    receipt,
  ]);
  const receivedCode = await value<string>(
    "select sealer_lot_code from lots where id=$1",
    [lotId],
  );
  assert.equal(receivedCode, formatSealerLotCode(1));

  const columns = (
    await value<{ columns: { id: string; stage: number }[] }>(
      "select production_board_snapshot()",
    )
  ).columns;
  const fruitCards = (
    await value<{
      cards: {
        id: string;
        history_lot_id: string;
        stage: number;
        sealer_lot_code: string | null;
      }[];
    }>("select production_board_snapshot()")
  ).cards;
  assert.equal(
    fruitCards.find((card) => card.history_lot_id === lotId && card.stage === 1)
      ?.sealer_lot_code,
    receivedCode,
  );

  const preparation = columns.find((column) => column.stage === 2)!;
  const waiting = columns.find((column) => column.stage === 3)!;
  const production = columns.find((column) => column.stage === 4)!;
  const frozen = columns.find((column) => column.stage === 5)!;
  await db.query("select move_production_board_card($1,$2,$3,$4,4,null)", [
    randomUUID(),
    lotId,
    columns.find((column) => column.stage === 1)!.id,
    preparation.id,
  ]);
  const prepCard = (
    await value<{
      cards: {
        id: string;
        history_lot_id: string;
        stage: number;
        sealer_lot_code: string | null;
      }[];
    }>("select production_board_snapshot()")
  ).cards.find((card) => card.history_lot_id === lotId && card.stage === 2)!;
  assert.equal(prepCard.sealer_lot_code, receivedCode);
  const photoId = randomUUID();
  const completionId = randomUUID();
  await db.query(
    `insert into storage.objects(bucket_id,name,metadata)
     values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
    [`quality/${admin}/${completionId}/${photoId}.jpg`],
  );
  await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
    completionId,
    prepCard.id,
    preparation.id,
    waiting.id,
    JSON.stringify({ prepared_weight_kg: 4, photo_ids: [photoId] }),
  ]);
  const waitCard = (
    await value<{
      cards: {
        id: string;
        history_lot_id: string;
        stage: number;
        sealer_lot_code: string | null;
      }[];
    }>("select production_board_snapshot()")
  ).cards.find((card) => card.history_lot_id === lotId && card.stage === 3)!;
  assert.equal(waitCard.sealer_lot_code, receivedCode);

  const firstRequest = randomUUID();
  const firstStamp = await value<{
    sealer_lot_code: string;
    manufactured_on: string;
    expires_on: string;
    product_name: string;
    lot: string;
  }>("select move_production_board_card($1,$2,$3,$4,2,null)", [
    firstRequest,
    waitCard.id,
    waiting.id,
    production.id,
  ]);
  assert.equal(firstStamp.manufactured_on, today);
  assert.equal(firstStamp.expires_on, addMonths(today, 12));
  assert.equal(firstStamp.sealer_lot_code, receivedCode);
  assert.equal(firstStamp.lot, "L 0001");
  assert.deepEqual(
    sealerStampLines({
      manufacturedOn: firstStamp.manufactured_on,
      expiresOn: firstStamp.expires_on,
      lotCode: firstStamp.sealer_lot_code,
    })[2],
    "L 0001",
  );
  const replay = await value<{ sealer_lot_code: string }>(
    "select move_production_board_card($1,$2,$3,$4,2,null)",
    [firstRequest, waitCard.id, waiting.id, production.id],
  );
  assert.equal(replay.sealer_lot_code, firstStamp.sealer_lot_code);

  const remaining = (
    await value<{
      cards: {
        id: string;
        stage: number;
        sealer_lot_code: string | null;
        manufactured_on: string | null;
        expires_on: string | null;
      }[];
    }>("select production_board_snapshot()")
  ).cards;
  const productionCard = remaining.find((card) => card.stage === 4)!;
  assert.equal(productionCard.sealer_lot_code, firstStamp.sealer_lot_code);
  assert.equal(productionCard.manufactured_on, today);
  assert.equal(productionCard.expires_on, addMonths(today, 12));

  const waitAgain = remaining.find((card) => card.stage === 3)!;
  const secondStamp = await value<{ sealer_lot_code: string }>(
    "select move_production_board_card($1,$2,$3,$4,2,null)",
    [randomUUID(), waitAgain.id, waiting.id, production.id],
  );
  assert.equal(secondStamp.sealer_lot_code, formatSealerLotCode(2));
  assert.notEqual(secondStamp.sealer_lot_code, firstStamp.sealer_lot_code);

  const productionCards = (
    await value<{
      cards: { id: string; stage: number; sealer_lot_code: string | null }[];
    }>("select production_board_snapshot()")
  ).cards.filter((card) => card.stage === 4);
  const firstRun = productionCards.find(
    (card) => card.sealer_lot_code === firstStamp.sealer_lot_code,
  )!;
  await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
    randomUUID(),
    firstRun.id,
    production.id,
    frozen.id,
    JSON.stringify({
      variant_id: pulpVariant,
      location_id: location,
      quantity_mode: "packages",
      quantity: 10,
    }),
  ]);
  const frozenLot = (
    await db.query<{
      sealer_lot_code: string;
      manufactured_on: string;
      expires_on: string;
    }>(
      "select sealer_lot_code, manufactured_on::text, expires_on::text from lots where production_run_id=(select id from production_runs where sealer_lot_code=$1)",
      [firstStamp.sealer_lot_code],
    )
  ).rows[0];
  assert.equal(frozenLot.sealer_lot_code, firstStamp.sealer_lot_code);
  assert.equal(frozenLot.manufactured_on, today);
  assert.equal(frozenLot.expires_on, addMonths(today, 12));

  const codes = (
    await db.query<{ sealer_lot_code: string }>(
      "select sealer_lot_code from production_runs order by sealer_lot_code",
    )
  ).rows.map((row) => row.sealer_lot_code);
  assert.deepEqual(codes, [formatSealerLotCode(1), formatSealerLotCode(2)]);
});
