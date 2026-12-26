import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { businessDate } from "../src/lib/inventory/validation";

test("despacho de mercadoria baixa o estoque e registra a venda", async (t) => {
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
  const outsider = randomUUID();
  await db.query("insert into auth.users(id) values ($1),($2)", [
    admin,
    outsider,
  ]);
  await db.query(
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Despacho','admin',now())",
    [admin],
  );

  async function user(id: string | null) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      id ?? "",
    ]);
    await db.exec(`set role ${id ? "authenticated" : "anon"}`);
  }
  async function scalar<T = string>(sql: string, args: unknown[] = []) {
    const result = await db.query<Record<string, T>>(sql, args);
    return Object.values(result.rows[0])[0];
  }

  await user(admin);
  const save = (entity: string, values: unknown, id: string | null = null) =>
    scalar("select save_catalog($1,$2,$3,'Cadastro sintético')", [
      entity,
      id,
      JSON.stringify(values),
    ]);
  const pulpCategory = await scalar(
    "select id from categories where name='Polpas prontas'",
  );
  const pulpProduct = await save("products", {
    name: "Polpa acerola despacho",
    category_id: pulpCategory,
    requires_expiry: true,
    has_variants: true,
  });
  const pulpVariant = await scalar<string>(
    "select id from item_variants where product_id=$1 order by name limit 1",
    [pulpProduct],
  );
  const otherProduct = await save("products", {
    name: "Polpa manga despacho",
    category_id: pulpCategory,
    requires_expiry: true,
    has_variants: true,
  });
  const otherVariant = await scalar<string>(
    "select id from item_variants where product_id=$1 order by name limit 1",
    [otherProduct],
  );
  const location = await scalar(
    "select id from storage_locations where name='Freezer 1'",
  );
  const today = businessDate();
  const later = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
  const sooner = new Date(Date.now() + 10 * 86400000)
    .toISOString()
    .slice(0, 10);

  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    admin,
  ]);
  await db.exec("alter table lots disable trigger block_finished_pulp_receipt");
  const firstLot = randomUUID();
  const secondLot = randomUUID();
  const otherLot = randomUUID();
  await db.query(
    `insert into lots(
      id, code, variant_id, location_id, supplier_lot, reference, received_at,
      expires_on, expiry_source, unit, initial_quantity, total_cost, quantity,
      inspection_notes, created_by
    ) values
      ($1,'POLPA-CEDO',$2,$3,'','Produção',$4,$5,'internal','pct',6,18,6,'Lote sintético',$6),
      ($7,'POLPA-TARDE',$2,$3,'','Produção',$4,$8,'internal','pct',10,30,10,'Lote sintético',$6),
      ($9,'POLPA-MANGA',$10,$3,'','Produção',$4,$8,'internal','pct',4,12,4,'Lote sintético',$6)`,
    [
      firstLot,
      pulpVariant,
      location,
      new Date(Date.now() - 86400000).toISOString(),
      sooner,
      admin,
      secondLot,
      later,
      otherLot,
      otherVariant,
    ],
  );
  await db.exec("alter table lots enable trigger block_finished_pulp_receipt");

  await user(admin);
  const customerId = await scalar<string>(
    "select id from customers where name='Cantinho Frio'",
  );
  assert.ok(customerId, "Cantinho Frio entra no cadastro inicial de clientes");
  const requestId = randomUUID();
  const payload = {
    customer_id: customerId,
    destination: "Cantinho Frio",
    dispatched_on: today,
    notes: "Entrega da manhã",
    paid: false,
    due_on: today,
    payment_notes: "15 dias",
    items: [
      { variant_id: pulpVariant, quantity: 8, unit_price: 4.5 },
      { variant_id: otherVariant, quantity: 2, unit_price: 5 },
    ],
  };

  const dispatchId = await scalar<string>(
    "select dispatch_merchandise($1,$2,$3)",
    [requestId, JSON.stringify(payload), customerId],
  );
  assert.equal(
    await scalar("select dispatch_merchandise($1,$2,$3)", [
      requestId,
      JSON.stringify(payload),
      customerId,
    ]),
    dispatchId,
    "a repetição do mesmo pedido não duplica o despacho",
  );

  await db.exec("reset role");
  assert.equal(
    Number(await scalar("select quantity from lots where id=$1", [firstLot])),
    0,
  );
  assert.equal(
    Number(await scalar("select quantity from lots where id=$1", [secondLot])),
    8,
  );
  assert.equal(
    Number(await scalar("select quantity from lots where id=$1", [otherLot])),
    2,
  );
  assert.equal(
    Number(
      await scalar(
        "select count(*)::int from stock_movements where kind='external_dispatch' and reason like 'Despacho · Cantinho Frio'",
      ),
    ),
    3,
  );
  assert.equal(
    Number(
      await scalar(
        "select count(*)::int from financial_titles where source_type='dispatch' and sale_channel='Cantinho Frio'",
      ),
    ),
    2,
  );
  assert.equal(
    Number(
      await scalar(
        "select coalesce(sum(amount),0) from financial_titles where source_type='dispatch'",
      ),
    ),
    46,
  );
  assert.equal(
    Number(
      await scalar(
        "select count(*)::int from financial_settlements s join financial_titles t on t.id=s.title_id where t.source_type='dispatch'",
      ),
    ),
    0,
  );
  assert.equal(
    Number(
      await scalar(
        "select total_amount from merchandise_dispatches where id=$1",
        [dispatchId],
      ),
    ),
    46,
  );
  assert.equal(
    await scalar("select customer_id from merchandise_dispatches where id=$1", [
      dispatchId,
    ]),
    customerId,
  );
  assert.equal(
    await scalar("select destination from merchandise_dispatches where id=$1", [
      dispatchId,
    ]),
    "Cantinho Frio",
  );

  await user(admin);
  await assert.rejects(
    () =>
      scalar("select dispatch_merchandise($1,$2,$3)", [
        randomUUID(),
        JSON.stringify({
          ...payload,
          items: [{ variant_id: pulpVariant, quantity: 20, unit_price: 4.5 }],
        }),
        customerId,
      ]),
    /Saldo insuficiente/,
  );

  const extraCustomer = await save("customers", {
    name: "Mercado da Esquina",
    document: "",
    phone: "",
    email: "",
    notes: "",
    active: true,
  });
  await save(
    "customers",
    {
      name: "Mercado da Esquina",
      document: "",
      phone: "",
      email: "",
      notes: "",
      active: false,
    },
    extraCustomer,
  );
  assert.equal(
    await scalar("select active from customers where id=$1", [extraCustomer]),
    false,
  );
  await assert.rejects(
    () =>
      scalar("select dispatch_merchandise($1,$2,$3)", [
        randomUUID(),
        JSON.stringify({
          ...payload,
          items: [{ variant_id: otherVariant, quantity: 1, unit_price: 5 }],
        }),
        extraCustomer,
      ]),
    /Cliente indisponível/,
  );

  const paidRequest = randomUUID();
  await scalar("select dispatch_merchandise($1,$2,$3)", [
    paidRequest,
    JSON.stringify({
      customer_id: customerId,
      destination: "Cantinho Frio",
      dispatched_on: today,
      paid: true,
      paid_on: today,
      items: [{ variant_id: otherVariant, quantity: 1, unit_price: 5 }],
    }),
    customerId,
  ]);
  await db.exec("reset role");
  assert.equal(
    Number(
      await scalar(
        "select count(*)::int from financial_settlements s join financial_titles t on t.id=s.title_id where t.source_type='dispatch'",
      ),
    ),
    1,
  );

  await user(outsider);
  await assert.rejects(
    () =>
      scalar("select dispatch_merchandise($1,$2,$3)", [
        randomUUID(),
        JSON.stringify(payload),
        customerId,
      ]),
    /Acesso não autorizado|permission denied/,
  );
});
