import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { businessDate } from "../src/lib/inventory/validation";

test("contas e métodos de pagamento entram nas baixas financeiras", async (t) => {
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
    "insert into staff_members(user_id,display_name,role,onboarding_completed_at) values ($1,'Admin Contas','admin',now())",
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

  const methods = await db.query<{ name: string }>(
    "select name from payment_methods order by name",
  );
  assert.deepEqual(
    methods.rows.map((row) => row.name),
    [
      "Boleto",
      "Cartão de crédito",
      "Cartão de débito",
      "Dinheiro",
      "Pix",
      "Transferência",
    ],
  );

  const cashId = await save("financial_accounts", {
    name: "Caixa em espécie",
    kind: "cash",
    institution: "",
    pix_key: "",
    notes: "",
    active: true,
  });
  const bankId = await save("financial_accounts", {
    name: "Nubank",
    kind: "bank",
    institution: "Nubank",
    pix_key: "pix@frutalize.test",
    notes: "",
    active: true,
  });
  const pixId = await scalar<string>(
    "select id from payment_methods where name='Pix'",
  );
  await save(
    "payment_methods",
    {
      name: "Pix",
      kind: "pix",
      default_account_id: bankId,
      notes: "",
      active: true,
    },
    pixId,
  );
  await save(
    "payment_methods",
    {
      name: "Dinheiro",
      kind: "cash",
      default_account_id: cashId,
      notes: "",
      active: true,
    },
    await scalar("select id from payment_methods where name='Dinheiro'"),
  );

  await user(outsider);
  await assert.rejects(
    () =>
      save("financial_accounts", {
        name: "Conta indevida",
        kind: "bank",
        active: true,
      }),
    /Acesso não autorizado|permission denied|42501/i,
  );

  await user(admin);
  const category = await save("categories", {
    name: "Frutas contas",
    active: true,
  });
  const product = await save("products", {
    name: "Manga contas",
    category_id: category,
    requires_expiry: true,
    has_variants: false,
    active: true,
  });
  const variant = await scalar<string>(
    "select id from item_variants where product_id=$1 and is_default",
    [product],
  );
  const supplier = await save("suppliers", {
    name: "Sítio das contas",
    active: true,
  });
  const location = await scalar(
    "select id from storage_locations where active order by name limit 1",
  );
  const today = businessDate();
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const receiptId = await scalar<string>("select receive_delivery($1,$2)", [
    randomUUID(),
    JSON.stringify({
      supplier_id: supplier,
      reference: "NF-CONTA",
      received_at: new Date(Date.now() - 3600000).toISOString(),
      items: [
        {
          variant_id: variant,
          location_id: location,
          quantity: 2,
          unit: "kg",
          total_cost: 30,
          expires_on: tomorrow,
          expiry_source: "supplier",
          inspection_notes: "Recebimento pago no Nubank",
          paid: true,
          paid_on: today,
          payment_method: "Pix",
          account_id: cashId,
        },
      ],
    }),
  ]);
  assert.ok(receiptId);
  await db.exec("reset role");
  assert.equal(
    await scalar(
      `select s.account_id from financial_settlements s
       join financial_titles t on t.id = s.title_id
       where t.receipt_id = $1`,
      [receiptId],
    ),
    bankId,
  );

  await user(admin);
  const created = JSON.parse(
    (
      await db.query<{ result: string }>(
        `select operations_command($1,'finance','title_create',$2)::text as result`,
        [
          randomUUID(),
          JSON.stringify({
            kind: "payable",
            description: "Frete pago no caixa",
            amount: 18,
            competence_on: today,
            due_on: today,
            reason: "Lançamento sintético",
          }),
        ],
      )
    ).rows[0].result,
  ) as { id: string };
  await db.query(`select operations_command($1,'finance','settle',$2)`, [
    randomUUID(),
    JSON.stringify({
      title_id: created.id,
      amount: 18,
      paid_on: today,
      payment_method: "Dinheiro",
      reason: "Baixa sintética",
    }),
  ]);
  await db.exec("reset role");
  assert.equal(
    await scalar(
      "select account_id from financial_settlements where title_id=$1",
      [created.id],
    ),
    cashId,
  );

  await user(admin);
  await assert.rejects(
    () =>
      scalar("select receive_delivery($1,$2)", [
        randomUUID(),
        JSON.stringify({
          supplier_id: supplier,
          reference: "NF-SEM-CONTA",
          received_at: new Date(Date.now() - 3600000).toISOString(),
          items: [
            {
              variant_id: variant,
              location_id: location,
              quantity: 1,
              unit: "kg",
              total_cost: 10,
              expires_on: tomorrow,
              expiry_source: "supplier",
              inspection_notes: "Pix ainda sem conta vinculada",
              paid: true,
              paid_on: today,
              payment_method: "Boleto",
            },
          ],
        }),
      ]),
    /não tem conta padrão/,
  );

  const receiptWithoutOptionalDetails = await scalar<string>(
    "select receive_delivery($1,$2)",
    [
      randomUUID(),
      JSON.stringify({
        supplier_id: supplier,
        reference: "NF-SEM-DETALHES",
        received_at: new Date(Date.now() - 3600000).toISOString(),
        items: [
          {
            variant_id: variant,
            location_id: location,
            quantity: 1,
            unit: "kg",
            total_cost: 12,
            expires_on: tomorrow,
            expiry_source: "supplier",
            inspection_notes: "Recebimento sem campos opcionais",
            paid: false,
            due_on: tomorrow,
          },
        ],
      }),
    ],
  );
  assert.ok(receiptWithoutOptionalDetails);
  await db.exec("reset role");
  const generatedLot = await db.query<{
    code: string;
    supplier_lot: string;
    manufactured_on: string | null;
  }>(
    "select code, supplier_lot, manufactured_on from lots where receipt_id=$1",
    [receiptWithoutOptionalDetails],
  );
  assert.match(generatedLot.rows[0].code, /-/);
  assert.equal(generatedLot.rows[0].supplier_lot, "");
  assert.equal(generatedLot.rows[0].manufactured_on, null);
});
