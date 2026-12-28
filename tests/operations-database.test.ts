import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { addMonths } from "../src/lib/inventory/shelf-life";
import { addDays, businessDate } from "../src/lib/inventory/validation";

test("operations: migration replay, atomic business rules and authorization", async (t) => {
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
      // The production snapshot was installed with CRLF line endings.
      await db.exec(
        file === "20261028110000_operations_management.sql"
          ? sql.replaceAll("\n", "\r\n")
          : sql,
      );
    } catch (error) {
      throw new Error(`Migration ${file}: ${String(error)}`, { cause: error });
    }
  }
  const [
    admin,
    approver,
    manager,
    collaborator,
    outsider,
    customerUser,
    otherCustomerUser,
  ] = Array.from({ length: 7 }, () => randomUUID());
  await db.query("insert into auth.users select unnest($1::uuid[])", [
    [
      admin,
      approver,
      manager,
      collaborator,
      outsider,
      customerUser,
      otherCustomerUser,
    ],
  ]);
  await db.query(
    `insert into staff_members(user_id,display_name,role) values
    ($1,'Admin Teste','admin'),($2,'Aprovador Teste','admin'),($3,'Gestor Teste','manager'),($4,'Colaborador Teste','collaborator')`,
    [admin, approver, manager, collaborator],
  );
  async function user(id: string | null) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      id ?? "",
    ]);
    await db.exec(`set role ${id ? "authenticated" : "anon"}`);
  }
  async function scalar<T = string>(
    sql: string,
    args: unknown[] = [],
  ): Promise<T> {
    const result = await db.query<Record<string, T>>(sql, args);
    return Object.values(result.rows[0])[0];
  }
  type Snapshot = Record<string, Record<string, unknown>[]>;
  const snapshot = (module: string) =>
    scalar<Snapshot>("select operations_snapshot($1)", [module]);
  const stagePhoto = async (requestId: string, photoId = randomUUID()) => {
    const actor = await scalar<string>("select auth.uid()");
    await db.query(
      `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
      [`quality/${actor}/${requestId}/${photoId}.jpg`],
    );
    return photoId;
  };
  const completionOutput = async (requestId: string, weight: number) => ({
    prepared_weight_kg: weight,
    photo_ids: [await stagePhoto(requestId)],
  });
  const command = (
    module: string,
    action: string,
    data: Record<string, unknown> = {},
    id = randomUUID(),
  ) =>
    scalar<{ ok: boolean; id: string }>(
      "select operations_command($1,$2,$3,$4)",
      [
        id,
        module,
        action,
        JSON.stringify({
          reason: "Operação sintética de homologação",
          ...data,
        }),
      ],
    );
  await user(admin);
  await t.test(
    "administrator directory and PIN changes stay restricted and audited",
    async () => {
      const directory = await scalar<
        { id: string; display_name: string; pin_configured: boolean }[]
      >("select admin_staff_directory()");
      assert.equal(directory.length, 4);
      assert.equal(
        directory.find((item) => item.id === collaborator)?.pin_configured,
        false,
      );
      await db.query("select admin_set_production_pin($1,$2)", [
        collaborator,
        "1234",
      ]);
      const configured = await scalar<
        { id: string; pin_configured: boolean }[]
      >("select admin_staff_directory()");
      assert.equal(
        configured.find((item) => item.id === collaborator)?.pin_configured,
        true,
      );
      await db.exec("reset role");
      const hash = await scalar<string>(
        "select production_pin_hash from staff_members where user_id=$1",
        [collaborator],
      );
      assert.ok(hash && !hash.includes("1234"));
      await user(admin);
      await assert.rejects(() =>
        db.query("select admin_set_production_pin($1,$2)", [manager, "1234"]),
      );
      await db.query("select admin_record_auth_change($1,'password')", [
        collaborator,
      ]);
      const audit = await scalar<number>(
        "select count(*)::int from audit_events where record_id=$1 and action in ('PRODUCTION_PIN_ADMIN_UPDATED','AUTH_PASSWORD_ADMIN_UPDATED')",
        [collaborator],
      );
      assert.equal(audit, 2);
      await user(manager);
      await assert.rejects(() => db.query("select admin_staff_directory()"));
      await assert.rejects(() =>
        db.query("select admin_set_production_pin($1,$2)", [
          collaborator,
          "4321",
        ]),
      );
      await assert.rejects(() =>
        db.query("select admin_record_auth_change($1,'email')", [collaborator]),
      );
      await user(admin);
    },
  );
  const location = await scalar(
    "select id from storage_locations where name='Freezer 1'",
  );
  const category = await scalar(
    "select id from categories where name='Frutas recebidas'",
  );
  const save = (entity: string, values: unknown) =>
    scalar("select save_catalog($1,null,$2,'Cadastro sintético')", [
      entity,
      JSON.stringify(values),
    ]);
  const product = await save("products", {
    name: "Fruta sintética operações",
    category_id: category,
    requires_expiry: true,
    has_variants: true,
  });
  const variant = await save("variants", {
    name: "Unidade",
    product_id: product,
    sku: "OPS-TEST",
    unit_weight_kg: 1,
  });
  const supplier = await save("suppliers", { name: "Fornecedor sintético" });
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const today = businessDate();
  const receiptId = await scalar("select receive_delivery($1,$2)", [
    randomUUID(),
    JSON.stringify({
      supplier_id: supplier,
      reference: "NF-OPS",
      received_at: new Date(Date.now() - 86400000).toISOString(),
      items: [
        {
          product_id: product,
          variant_id: variant,
          location_id: location,
          quantity: 20,
          unit: "un",
          total_cost: 100,
          expires_on: tomorrow,
          expiry_source: "supplier",
          inspection_notes: "Inspeção sintética",
        },
      ],
    }),
  ]);
  const lot = await scalar("select id from lots where receipt_id=$1", [
    receiptId,
  ]);

  await t.test("polpa pronta não pode entrar pelo recebimento", async () => {
    const pulpCategory = await scalar(
      "select id from categories where name='Polpas prontas'",
    );
    const pulpProduct = await save("products", {
      name: "Polpa sintética para bloqueio",
      category_id: pulpCategory,
      requires_expiry: true,
      has_variants: true,
    });
    const pulpVariant = await save("variants", {
      name: "Pacote 100 g",
      product_id: pulpProduct,
      sku: "PULP-RECEIPT-BLOCK",
      unit_weight_kg: 0.1,
    });
    const request = randomUUID();
    await assert.rejects(
      () =>
        db.query("select receive_delivery($1,$2)", [
          request,
          JSON.stringify({
            supplier_id: supplier,
            reference: "NF-POLPA-BLOQUEADA",
            received_at: new Date(Date.now() - 60000).toISOString(),
            items: [
              {
                variant_id: pulpVariant,
                location_id: location,
                quantity: 1,
                unit: "pct",
                total_cost: 5,
                expires_on: tomorrow,
                expiry_source: "supplier",
                inspection_notes: "Conferência sintética",
              },
            ],
          }),
        ]),
      /Polpas prontas são registradas na finalização da produção/,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from receipts where request_id=$1",
        [request],
      ),
      0,
    );
  });

  await t.test(
    "o quadro rastreia cada etapa, consome a fruta uma vez e registra a polpa no freezer",
    async (boardTest) => {
      boardTest.after(async () => {
        await db.exec("reset role");
        await db.query(
          "update staff_members set onboarding_completed_at = null where user_id in ($1, $2)",
          [admin, approver],
        );
        await user(admin);
      });
      await user(admin);
      await assert.rejects(
        () => db.query("select stock_board_snapshot()"),
        /Acesso não autorizado/,
      );
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = now() where user_id in ($1, $2)",
        [admin, approver],
      );
      await user(admin);
      const boardReceipt = await scalar("select receive_delivery($1,$2)", [
        randomUUID(),
        JSON.stringify({
          supplier_id: supplier,
          reference: "NF-QUADRO",
          received_at: new Date(Date.now() - 60000).toISOString(),
          items: [
            {
              variant_id: variant,
              location_id: location,
              quantity: 3,
              unit: "un",
              total_cost: 12,
              expires_on: tomorrow,
              expiry_source: "supplier",
              inspection_notes: "Conferência do quadro",
            },
          ],
        }),
      ]);
      const source = await scalar("select id from lots where receipt_id=$1", [
        boardReceipt,
      ]);
      const pulpCategory = await scalar(
        "select id from categories where name='Polpas prontas'",
      );
      const pulpProduct = await save("products", {
        name: "Polpa sintética do quadro",
        category_id: pulpCategory,
        requires_expiry: true,
        has_variants: true,
      });
      const pulpVariant = await save("variants", {
        name: "Pacote",
        product_id: pulpProduct,
        sku: "BOARD-PULP",
      });

      type Card = {
        id: string;
        stage: number;
        quantity: number;
        history_lot_id: string;
        input_weight_kg: number | null;
        unit: string;
      };
      const board = () =>
        scalar<{
          cards: Card[];
          stats: { stage: number; samples: number; average_seconds: number }[];
        }>("select stock_board_snapshot()");
      const move = async (
        from: number,
        to: number,
        {
          id = randomUUID(),
          run = null,
          expected = null,
          output = null,
        }: {
          id?: string;
          run?: string | null;
          expected?: number | null;
          output?: object | null;
        } = {},
      ) => {
        const payload =
          from === 2 && to === 3 && output === null
            ? await completionOutput(
                id,
                Number(
                  (await pipeline()).cards.find(
                    (card) =>
                      card.history_lot_id === source && card.stage === 2,
                  )?.input_weight_kg ??
                    (await raw())?.quantity ??
                    1,
                ),
              )
            : output;
        return scalar(
          "select move_stock_board($1,$2,$3,$4::smallint,$5::smallint,$6,$7)",
          [
            id,
            source,
            run,
            from,
            to,
            expected,
            payload && JSON.stringify(payload),
          ],
        );
      };
      const raw = async () =>
        (await board()).cards.find(
          (card) => card.history_lot_id === source && card.stage <= 3,
        );
      assert.equal((await raw())?.stage, 1);

      type Column = { id: string; title: string; stage: number };
      const pipeline = () =>
        scalar<{
          columns: Column[];
          cards: (Card & { column_id: string })[];
          stats: {
            column_id: string;
            samples: number;
            average_seconds: number;
          }[];
        }>("select production_board_snapshot()");
      const saveColumn = (
        id: string | null,
        title: string | null,
        stage: number | null,
        target: string | null = null,
      ) =>
        db.query("select save_production_board_column($1,$2,$3::smallint,$4)", [
          id,
          title,
          stage,
          target,
        ]);
      const transferredCards = new Map<string, string>();
      const transfer = async (
        card: string,
        from: string,
        to: string | null,
        id = randomUUID(),
      ) => {
        const actualCard =
          transferredCards.get(id) ??
          (await pipeline()).cards.find(
            (entry) => entry.history_lot_id === card,
          )?.id ??
          card;
        const columns = (await pipeline()).columns;
        const fromStage = columns.find((column) => column.id === from)?.stage;
        const toStage = columns.find((column) => column.id === to)?.stage;
        const current = (await pipeline()).cards.find(
          (entry) => entry.id === actualCard,
        );
        const output =
          fromStage === 2 && toStage === 3
            ? await completionOutput(
                id,
                Number(current?.input_weight_kg ?? current?.quantity ?? 1),
              )
            : null;
        const result = await db.query(
          "select move_production_board_card($1,$2,$3,$4,null,$5)",
          [id, actualCard, from, to, output && JSON.stringify(output)],
        );
        transferredCards.set(id, actualCard);
        return result;
      };
      const stockCount = () =>
        scalar(
          "select count(*)::int from available_inventory_lots where id=$1",
          [source],
        );
      const listedBalance = (id: string) =>
        scalar<number>("select quantity::int from inventory_lots where id=$1", [
          id,
        ]);
      const [fruitStock, preparation, waiting, production, freezer] = (
        await pipeline()
      ).columns;
      assert.deepEqual(
        (await pipeline()).columns.map((column) => column.stage),
        [1, 2, 3, 4, 5],
      );
      assert.equal(fruitStock.title, "Estoque de frutas");
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === source)
          ?.column_id,
        fruitStock.id,
      );
      assert.equal(await stockCount(), 1);
      assert.equal(await listedBalance(source), 3);

      await user(collaborator);
      await assert.rejects(board, /Acesso não autorizado/);
      await assert.rejects(pipeline, /Acesso não autorizado/);
      await assert.rejects(
        () => saveColumn(null, "Conferência", 2),
        /Acesso não autorizado/,
      );
      await assert.rejects(
        () => transfer(source, preparation.id, waiting.id),
        /Acesso não autorizado/,
      );
      assert.equal(await stockCount(), 1);
      await assert.rejects(() => move(1, 2), /Acesso não autorizado/);
      await user(null);
      await assert.rejects(board);
      await user(admin);
      await assert.rejects(
        () => transfer(source, fruitStock.id, waiting.id),
        /etapa anterior ou a próxima/,
      );
      await assert.rejects(
        () => saveColumn(preparation.id, null, null, fruitStock.id),
        /primeira coluna/,
      );
      await assert.rejects(
        () => saveColumn(fruitStock.id, null, null, preparation.id),
        /primeira coluna/,
      );
      const prepCommand = randomUUID();
      await transfer(source, fruitStock.id, preparation.id, prepCommand);
      await transfer(source, fruitStock.id, preparation.id, prepCommand);
      await assert.rejects(
        () => transfer(source, preparation.id, waiting.id, prepCommand),
        /já foi registrada/,
      );
      await assert.rejects(() => move(1, 2), /lote mudou de etapa/);
      assert.equal((await raw())?.quantity, 3);
      assert.equal(await listedBalance(source), 3);
      assert.equal(await stockCount(), 0);
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === source)
          ?.column_id,
        preparation.id,
      );
      await user(approver);
      await saveColumn(null, " Conferência ", 2);
      const inspection = (await pipeline()).columns.find(
        (column) => column.title === "Conferência",
      )!;
      await saveColumn(inspection.id, null, null, preparation.id);
      assert.equal((await pipeline()).columns[0].id, fruitStock.id);
      assert.equal((await pipeline()).columns[1].id, inspection.id);
      const moveColumn = randomUUID();
      await transfer(source, preparation.id, inspection.id, moveColumn);
      await transfer(source, preparation.id, inspection.id, moveColumn);
      await assert.rejects(
        () => transfer(source, preparation.id, waiting.id, moveColumn),
        /já foi registrada/,
      );
      await assert.rejects(
        () => transfer(source, preparation.id, waiting.id),
        /mudou de coluna/,
      );
      await assert.rejects(
        () => transfer(source, inspection.id, production.id),
        /etapa anterior ou a próxima/,
      );
      await saveColumn(inspection.id, "Em conferência", null);
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === source)
          ?.column_id,
        inspection.id,
      );
      assert.equal((await raw())?.quantity, 3);
      assert.equal(await stockCount(), 0);
      await transfer(source, inspection.id, waiting.id);
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === source)
          ?.column_id,
        waiting.id,
      );
      assert.equal((await raw())?.stage, 3);
      await assert.rejects(
        () => move(3, 4, { expected: 4 }),
        /dentro do saldo/,
      );
      const startCommand = randomUUID();
      const run = await move(3, 4, { id: startCommand, expected: 3 });
      assert.equal(await move(3, 4, { id: startCommand, expected: 3 }), run);
      assert.equal(await raw(), undefined);
      assert.equal(
        (await board()).cards.find((card) => card.id === run)?.stage,
        4,
      );
      assert.equal(await listedBalance(source), 0);

      const output = {
        variant_id: pulpVariant,
        location_id: location,
        quantity_mode: "packages",
        quantity: 1000,
      };
      await assert.rejects(
        () =>
          move(4, 5, {
            run,
            output: { ...output, quantity_mode: undefined, unit: "l" },
          }),
        /Atualize a página/,
      );
      await assert.rejects(
        () => move(4, 5, { run, output: { ...output, quantity: 1.5 } }),
        /quantidade inteira de pacotes/,
      );
      await assert.rejects(
        () => move(4, 5, { run, output }),
        /Cadastre o peso por pacote/,
      );
      await scalar(
        "select save_catalog('variants',$1,$2,'Peso da embalagem')",
        [pulpVariant, JSON.stringify({ unit_weight_kg: 0.1 })],
      );
      await scalar("select save_catalog('products',$1,$2,'Prazo de teste')", [
        pulpProduct,
        JSON.stringify({ frozen_shelf_life_days: 90 }),
      ]);
      assert.equal(
        await scalar<number>(
          "select frozen_shelf_life_months from products where id=$1",
          [pulpProduct],
        ),
        3,
      );
      await assert.rejects(
        () => move(4, 5, { run, output: { ...output, variant_id: variant } }),
        /Polpas prontas/,
      );
      assert.equal(
        (await board()).cards.find((card) => card.id === run)?.stage,
        4,
      );
      const finishCommand = randomUUID();
      const finished = await move(4, 5, { id: finishCommand, run, output });
      assert.equal(
        await move(4, 5, { id: finishCommand, run, output }),
        finished,
      );
      await assert.rejects(
        () =>
          move(4, 5, {
            id: finishCommand,
            run,
            output: { ...output, quantity: 8 },
          }),
        /já foi registrada/,
      );
      const after = await board();
      const finalCard = after.cards.find((card) => card.id === finished);
      assert.equal(finalCard?.stage, 5);
      assert.equal(finalCard?.quantity, 1000);
      const storedPulp = await scalar<{
        unit: string;
        weight: number;
        manufactured_on: string;
        expires_on: string;
      }>(
        "select jsonb_build_object('unit',unit,'weight',initial_weight_kg,'manufactured_on',manufactured_on,'expires_on',expires_on) from lots where id=$1",
        [finished],
      );
      assert.equal(storedPulp.unit, "pct");
      assert.equal(storedPulp.weight, 100);
      assert.equal(
        storedPulp.expires_on,
        addMonths(storedPulp.manufactured_on, 3),
      );
      assert.equal(finalCard?.history_lot_id, source);
      assert.equal(
        after.cards.some((card) => card.id === run),
        false,
      );
      assert.deepEqual(
        after.stats.map((stat) => stat.stage).sort(),
        [1, 2, 3, 4],
      );
      assert.ok(
        after.stats.every(
          (stat) => stat.samples === 1 && stat.average_seconds >= 0,
        ),
      );
      const history = await scalar<
        {
          from_stage: number | null;
          to_stage: number | null;
          actor_name: string;
          seconds: number | null;
        }[]
      >("select stock_board_history($1)", [finished]);
      assert.deepEqual(
        history.map((event) => [event.from_stage, event.to_stage]),
        [
          [4, 5],
          [3, 4],
          [2, 3],
          [1, 2],
          [null, 1],
        ],
      );
      assert.deepEqual(
        history.map((event) => event.actor_name),
        [
          "Aprovador Teste",
          "Aprovador Teste",
          "Aprovador Teste",
          "Admin Teste",
          "Admin Teste",
        ],
      );
      assert.ok(
        history
          .slice(0, 4)
          .every((event) => event.seconds !== null && event.seconds >= 0),
      );
      type PipelineEvent = (typeof history)[number] & {
        from_column_title: string | null;
        to_column_title: string | null;
        quantity: number | null;
        unit: string | null;
      };
      const pipelineHistory = (id: string) =>
        scalar<PipelineEvent[]>("select production_board_history($1)", [id]);
      const timeline = await pipelineHistory(finished);
      assert.equal(timeline.length, 6);
      assert.equal(
        timeline.find((event) => event.from_stage === 1 && event.to_stage === 2)
          ?.unit,
        "un",
      );
      assert.equal(
        timeline.find((event) => event.from_stage === 2 && event.to_stage === 3)
          ?.unit,
        "un",
      );
      assert.equal(
        timeline.find((event) => event.from_stage === 3 && event.to_stage === 4)
          ?.unit,
        "kg",
      );
      assert.equal(timeline[2].from_column_title, "Em conferência");
      assert.equal(timeline[3].to_column_title, "Conferência");
      assert.equal(timeline[3].actor_name, "Aprovador Teste");
      assert.equal(timeline[3].from_stage, 2);
      assert.equal(timeline[3].to_stage, 2);
      assert.equal(timeline[4].from_column_title, "Estoque de frutas");
      assert.equal(timeline[4].to_column_title, "Preparação");
      assert.ok(
        (await pipeline()).stats.some(
          (stat) => stat.column_id === fruitStock.id && stat.samples === 1,
        ),
      );
      assert.ok(
        (await pipeline()).stats.some(
          (stat) =>
            stat.column_id === inspection.id &&
            stat.samples === 1 &&
            stat.average_seconds >= 0,
        ),
      );
      await saveColumn(null, "Freezer conferido", 5);
      const checkedFreezer = (await pipeline()).columns.find(
        (column) => column.title === "Freezer conferido",
      )!;
      await transfer(finished, freezer.id, checkedFreezer.id);
      assert.equal(
        (await pipeline()).cards.find((card) => card.id === finished)
          ?.column_id,
        checkedFreezer.id,
      );
      await assert.rejects(() =>
        db.query("delete from private.stock_board_events"),
      );
      await db.query("select move_stock($1,$2,'loss',1000,'',now())", [
        randomUUID(),
        finished,
      ]);
      const afterExit = await board();
      assert.ok(
        afterExit.stats.some((stat) => stat.stage === 5 && stat.samples === 1),
      );
      const exits = await scalar<typeof history>(
        "select stock_board_history($1)",
        [finished],
      );
      assert.equal(exits[0].from_stage, 5);
      assert.equal(exits[0].to_stage, null);
      assert.equal(exits[0].actor_name, "Aprovador Teste");
      assert.equal(
        (await pipelineHistory(finished))[0].from_column_title,
        "Freezer conferido",
      );
      assert.ok(
        (await pipeline()).stats.some(
          (stat) => stat.column_id === checkedFreezer.id && stat.samples === 1,
        ),
      );
      assert.equal(
        afterExit.cards.some((card) => card.id === finished),
        false,
      );
      await user(admin);
      const remaining = await scalar(
        "select quantity::int from lots where id=$1",
        [lot],
      );
      await db.query(
        "select move_stock_board($1,$2,null,1::smallint,2::smallint,null,null)",
        [randomUUID(), lot],
      );
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === lot)
          ?.column_id,
        preparation.id,
      );
      await transfer(lot, preparation.id, fruitStock.id);
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === lot)
          ?.column_id,
        fruitStock.id,
      );
      assert.equal(await listedBalance(lot), remaining);
      assert.equal(
        await scalar(
          "select quantity::int from available_inventory_lots where id=$1",
          [lot],
        ),
        remaining,
      );
      const [returnEvent] = await pipelineHistory(lot);
      assert.equal(returnEvent.to_stage, 1);
      assert.equal(returnEvent.to_column_title, "Estoque de frutas");
      // Older callers still return the lot using a null destination.
      await transfer(lot, fruitStock.id, preparation.id);
      await transfer(lot, preparation.id, null);
      assert.equal(
        (await pipeline()).cards.find((card) => card.history_lot_id === lot)
          ?.column_id,
        fruitStock.id,
      );
      const overrideExpiry = addDays(businessDate(), 45);
      const overrideReceipt = await scalar<string>(
        "select receive_delivery($1,$2)",
        [
          randomUUID(),
          JSON.stringify({
            supplier_id: supplier,
            reference: "NF-VALIDADE-EDITAVEL",
            received_at: new Date(Date.now() - 60000).toISOString(),
            items: [
              {
                variant_id: variant,
                location_id: location,
                quantity: 1,
                unit: "un",
                total_cost: 5,
                expires_on: addDays(businessDate(), 5),
                expiry_source: "internal",
                inspection_notes: "Conferência sintética",
              },
            ],
          }),
        ],
      );
      const overrideSource = await scalar<string>(
        "select id from lots where receipt_id=$1",
        [overrideReceipt],
      );
      const step = async (
        from: number,
        to: number,
        run: string | null = null,
        expected: number | null = null,
        output: object | null = null,
      ) => {
        const id = randomUUID();
        const payload =
          from === 2 && to === 3 && output === null
            ? await completionOutput(id, 1)
            : output;
        return scalar<string>(
          "select move_stock_board($1,$2,$3,$4::smallint,$5::smallint,$6,$7)",
          [
            id,
            overrideSource,
            run,
            from,
            to,
            expected,
            payload ? JSON.stringify(payload) : null,
          ],
        );
      };
      await step(1, 2);
      await step(2, 3);
      assert.equal(
        (await board()).cards.find(
          (card) => card.history_lot_id === overrideSource && card.stage <= 3,
        )?.stage,
        3,
      );
      const overrideRun = await step(3, 4, null, 1);
      const overridden = await step(4, 5, overrideRun, null, {
        variant_id: pulpVariant,
        location_id: location,
        quantity_mode: "packages",
        quantity: 10,
        expires_on: overrideExpiry,
      });
      assert.equal(
        await scalar<string>("select expires_on::text from lots where id=$1", [
          overridden,
        ]),
        overrideExpiry,
      );

      const partialReceipt = await scalar<string>(
        "select receive_delivery($1,$2)",
        [
          randomUUID(),
          JSON.stringify({
            supplier_id: supplier,
            reference: "NF-PARCIAL-QUADRO",
            received_at: new Date(Date.now() - 60000).toISOString(),
            items: [
              {
                variant_id: variant,
                location_id: location,
                quantity: 10,
                unit: "kg",
                total_cost: 100,
                expires_on: tomorrow,
                expiry_source: "internal",
                inspection_notes: "Dez quilos para teste de parcelas",
              },
            ],
          }),
        ],
      );
      const partialLot = await scalar<string>(
        "select id from lots where receipt_id=$1",
        [partialReceipt],
      );
      const partialCards = async () =>
        (await pipeline()).cards.filter(
          (card) => card.history_lot_id === partialLot,
        );
      const partialMove = async (
        cardId: string,
        from: string,
        to: string,
        amount: number,
        requestId = randomUUID(),
      ) => {
        const columns = (await pipeline()).columns;
        const fromStage = columns.find((column) => column.id === from)?.stage;
        const toStage = columns.find((column) => column.id === to)?.stage;
        const output =
          fromStage === 2 && toStage === 3
            ? await completionOutput(requestId, amount)
            : null;
        await db.query("select move_production_board_card($1,$2,$3,$4,$5,$6)", [
          requestId,
          cardId,
          from,
          to,
          fromStage === 2 && toStage === 3 ? null : amount,
          output && JSON.stringify(output),
        ]);
        return requestId;
      };
      const firstMove = await partialMove(
        partialLot,
        fruitStock.id,
        preparation.id,
        2,
      );
      await partialMove(
        partialLot,
        fruitStock.id,
        preparation.id,
        2,
        firstMove,
      );
      assert.deepEqual(
        (await partialCards())
          .map((card) => [card.stage, Number(card.quantity)])
          .sort(),
        [
          [1, 8],
          [2, 2],
        ],
      );
      assert.equal(await listedBalance(partialLot), 10);
      await assert.rejects(
        () => partialMove(partialLot, fruitStock.id, preparation.id, 9),
        /dentro do saldo/,
      );
      await partialMove(partialLot, fruitStock.id, preparation.id, 5);
      assert.deepEqual(
        (await partialCards())
          .map((card) => [card.stage, Number(card.quantity)])
          .sort(),
        [
          [1, 3],
          [2, 2],
          [2, 5],
        ],
      );
      const fivePrepared = (await partialCards()).find(
        (card) => card.stage === 2 && Number(card.quantity) === 5,
      )!;
      await partialMove(fivePrepared.id, preparation.id, waiting.id, 5);
      await partialMove(fivePrepared.id, waiting.id, production.id, 3);
      assert.deepEqual(
        (await partialCards())
          .filter((card) => card.stage <= 3)
          .map((card) => [card.stage, Number(card.quantity)])
          .sort(),
        [
          [1, 3],
          [2, 2],
          [3, 2],
        ],
      );
      assert.equal(await listedBalance(partialLot), 7);
      await assert.rejects(
        () =>
          db.query("select move_stock($1,$2,'loss',4,'',now())", [
            randomUUID(),
            partialLot,
          ]),
        /reservada na esteira/,
      );
      assert.equal(await listedBalance(partialLot), 7);
      const partialHistory = await scalar<
        { from_stage: number; to_stage: number; quantity: number | null }[]
      >("select production_board_history($1)", [partialLot]);
      assert.ok(
        partialHistory.some(
          (event) =>
            event.from_stage === 1 &&
            event.to_stage === 2 &&
            Number(event.quantity) === 2,
        ),
      );
      assert.ok(
        partialHistory.some(
          (event) =>
            event.from_stage === 3 &&
            event.to_stage === 4 &&
            Number(event.quantity) === 3,
        ),
      );
      assert.equal(
        await scalar<number>(
          "select sum(quantity)::int from production_inputs where source_lot_id=$1",
          [partialLot],
        ),
        3,
      );
      await assert.rejects(
        () => partialMove(fivePrepared.id, waiting.id, production.id, 3),
        /dentro do saldo/,
      );
      assert.equal(
        await scalar<string>(
          "select unit from production_inputs where source_lot_id=$1",
          [partialLot],
        ),
        "kg",
      );
    },
  );

  await t.test(
    "completing preparation keeps the whole parcel, records scale weight and waste",
    async () => {
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = now() where user_id = $1",
        [admin],
      );
      await user(admin);
      const receipt = await scalar<string>("select receive_delivery($1,$2)", [
        randomUUID(),
        JSON.stringify({
          supplier_id: supplier,
          reference: "NF-PREPARO-PESO",
          received_at: new Date(Date.now() - 60000).toISOString(),
          items: [
            {
              variant_id: variant,
              location_id: location,
              quantity: 8,
              unit: "kg",
              total_cost: 40,
              expires_on: tomorrow,
              expiry_source: "internal",
              inspection_notes: "Oito quilos para preparo",
            },
          ],
        }),
      ]);
      const lotId = await scalar<string>(
        "select id from lots where receipt_id=$1",
        [receipt],
      );
      const columns = (
        await scalar<{ columns: { id: string; stage: number }[] }>(
          "select production_board_snapshot()",
        )
      ).columns;
      const preparation = columns.find((column) => column.stage === 2)!;
      const waiting = columns.find((column) => column.stage === 3)!;
      await db.query("select move_production_board_card($1,$2,$3,$4,8,null)", [
        randomUUID(),
        lotId,
        columns.find((column) => column.stage === 1)!.id,
        preparation.id,
      ]);
      const card = (
        await scalar<{
          cards: { id: string; history_lot_id: string; stage: number }[];
        }>("select production_board_snapshot()")
      ).cards.find(
        (entry) => entry.history_lot_id === lotId && entry.stage === 2,
      )!;
      await assert.rejects(
        () =>
          db.query("select move_production_board_card($1,$2,$3,$4,4,null)", [
            randomUUID(),
            card.id,
            preparation.id,
            waiting.id,
          ]),
        /toda a quantidade|peso da balança/,
      );
      const requestId = randomUUID();
      const output = await completionOutput(requestId, 6.5);
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        requestId,
        card.id,
        preparation.id,
        waiting.id,
        JSON.stringify(output),
      ]);
      const prepared = (
        await scalar<{
          cards: {
            history_lot_id: string;
            stage: number;
            quantity: number;
            unit: string;
            prepared_weight_kg: number | null;
            waste_weight_kg: number | null;
          }[];
        }>("select production_board_snapshot()")
      ).cards.find(
        (entry) => entry.history_lot_id === lotId && entry.stage === 3,
      )!;
      assert.equal(Number(prepared.quantity), 6.5);
      assert.equal(prepared.unit, "kg");
      assert.equal(Number(prepared.prepared_weight_kg), 6.5);
      assert.equal(Number(prepared.waste_weight_kg), 1.5);
      assert.equal(
        await scalar<number>("select quantity::float from lots where id=$1", [
          lotId,
        ]),
        6.5,
      );
      assert.deepEqual(
        await scalar<string[]>("select preparation_completion_photos($1)", [
          lotId,
        ]),
        output.photo_ids,
      );
    },
  );

  await t.test(
    "histórico da polpa pronta não mistura produções parciais irmãs",
    async () => {
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = now() where user_id = $1",
        [admin],
      );
      await user(admin);
      const pulpCategory = await scalar(
        "select id from categories where name='Polpas prontas'",
      );
      const pulpProduct = await save("products", {
        name: "Polpa histórico separado",
        category_id: pulpCategory,
        requires_expiry: true,
        has_variants: true,
      });
      const pulpVariant = await save("variants", {
        name: "Pacote 100 g",
        product_id: pulpProduct,
        sku: "PULP-HIST-SPLIT",
        unit_weight_kg: 0.1,
      });
      const receipt = await scalar<string>("select receive_delivery($1,$2)", [
        randomUUID(),
        JSON.stringify({
          supplier_id: supplier,
          reference: "NF-HIST-PARCIAL",
          received_at: new Date(Date.now() - 60000).toISOString(),
          items: [
            {
              variant_id: variant,
              location_id: location,
              quantity: 10,
              unit: "un",
              total_cost: 50,
              expires_on: tomorrow,
              expiry_source: "internal",
              inspection_notes: "Dez unidades para duas produções parciais",
            },
          ],
        }),
      ]);
      const fruitLot = await scalar<string>(
        "select id from lots where receipt_id=$1",
        [receipt],
      );
      const columns = (
        await scalar<{ columns: { id: string; stage: number }[] }>(
          "select production_board_snapshot()",
        )
      ).columns;
      const fruitStock = columns.find((column) => column.stage === 1)!;
      const preparation = columns.find((column) => column.stage === 2)!;
      const waiting = columns.find((column) => column.stage === 3)!;
      const production = columns.find((column) => column.stage === 4)!;
      const freezer = columns.find((column) => column.stage === 5)!;
      const cardsOf = async (lotId: string) =>
        (
          await scalar<{
            cards: {
              id: string;
              history_lot_id: string;
              stage: number;
              quantity: number;
            }[];
          }>("select production_board_snapshot()")
        ).cards.filter((card) => card.history_lot_id === lotId);
      await db.query("select move_production_board_card($1,$2,$3,$4,10,null)", [
        randomUUID(),
        fruitLot,
        fruitStock.id,
        preparation.id,
      ]);
      const prepCard = (await cardsOf(fruitLot)).find(
        (card) => card.stage === 2,
      )!;
      const prepRequest = randomUUID();
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        prepRequest,
        prepCard.id,
        preparation.id,
        waiting.id,
        JSON.stringify(await completionOutput(prepRequest, 10)),
      ]);
      const waitingCard = (await cardsOf(fruitLot)).find(
        (card) => card.stage === 3,
      )!;
      await db.query("select move_production_board_card($1,$2,$3,$4,5,null)", [
        randomUUID(),
        waitingCard.id,
        waiting.id,
        production.id,
      ]);
      const runA = (await cardsOf(fruitLot)).find((card) => card.stage === 4)!;
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        randomUUID(),
        runA.id,
        production.id,
        freezer.id,
        JSON.stringify({
          variant_id: pulpVariant,
          location_id: location,
          quantity_mode: "packages",
          quantity: 50,
        }),
      ]);
      const pulpA = await scalar<string>(
        "select id from lots where production_run_id=$1",
        [runA.id],
      );
      const remaining = (await cardsOf(fruitLot)).find(
        (card) => card.stage === 3,
      )!;
      assert.equal(Number(remaining.quantity), 5);
      await db.query("select move_production_board_card($1,$2,$3,$4,3,null)", [
        randomUUID(),
        remaining.id,
        waiting.id,
        production.id,
      ]);
      const runB = (await cardsOf(fruitLot)).find((card) => card.stage === 4)!;
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        randomUUID(),
        runB.id,
        production.id,
        freezer.id,
        JSON.stringify({
          variant_id: pulpVariant,
          location_id: location,
          quantity_mode: "packages",
          quantity: 30,
        }),
      ]);
      const pulpB = await scalar<string>(
        "select id from lots where production_run_id=$1",
        [runB.id],
      );
      type HistoryEvent = {
        from_stage: number | null;
        to_stage: number | null;
        quantity: number | null;
        unit: string | null;
        output_lot_id: string | null;
      };
      const historyOf = (id: string) =>
        scalar<HistoryEvent[]>("select production_board_history($1)", [id]);
      const historyA = await historyOf(pulpA);
      const historyB = await historyOf(pulpB);
      const fruitHistory = await historyOf(fruitLot);
      assert.deepEqual(
        historyA
          .filter((event) => event.from_stage === 3 && event.to_stage === 4)
          .map((event) => Number(event.quantity)),
        [5],
      );
      assert.deepEqual(
        historyB
          .filter((event) => event.from_stage === 3 && event.to_stage === 4)
          .map((event) => Number(event.quantity)),
        [3],
      );
      assert.equal(
        historyA.find((event) => event.from_stage === 1 && event.to_stage === 2)
          ?.unit,
        "un",
      );
      assert.equal(
        historyA.find((event) => event.from_stage === 2 && event.to_stage === 3)
          ?.unit,
        "un",
      );
      assert.equal(
        historyA.find((event) => event.from_stage === 3 && event.to_stage === 4)
          ?.unit,
        "kg",
      );
      assert.equal(
        await scalar<string>("select unit from lots where id=$1", [pulpA]),
        "pct",
      );
      assert.equal(
        historyA.some((event) => event.output_lot_id === pulpB),
        false,
      );
      assert.equal(
        historyB.some((event) => event.output_lot_id === pulpA),
        false,
      );
      assert.equal(
        historyA.some((event) => event.output_lot_id === pulpA),
        true,
      );
      assert.equal(
        historyB.some((event) => event.output_lot_id === pulpB),
        true,
      );
      assert.ok(
        historyA.some(
          (event) => event.from_stage === 1 && event.to_stage === 2,
        ),
      );
      assert.ok(
        historyA.some(
          (event) => event.from_stage === 2 && event.to_stage === 3,
        ),
      );
      assert.deepEqual(
        fruitHistory
          .filter((event) => event.from_stage === 3 && event.to_stage === 4)
          .map((event) => Number(event.quantity))
          .sort((left, right) => left - right),
        [3, 5],
      );
      assert.equal(
        fruitHistory.some((event) => event.output_lot_id === pulpA),
        true,
      );
      assert.equal(
        fruitHistory.some((event) => event.output_lot_id === pulpB),
        true,
      );
      const pulpAQuantity = await scalar<number>(
        "select quantity::int from lots where id=$1",
        [pulpA],
      );
      await db.query("select move_stock($1,$2,'loss',$3,'',now())", [
        randomUUID(),
        pulpA,
        pulpAQuantity,
      ]);
      const historyAAfterExit = await historyOf(pulpA);
      const historyBAfterExit = await historyOf(pulpB);
      const fruitHistoryAfterExit = await historyOf(fruitLot);
      assert.equal(historyAAfterExit[0]?.to_stage, null);
      assert.equal(
        historyBAfterExit.some((event) => event.to_stage === null),
        false,
      );
      assert.equal(
        fruitHistoryAfterExit.some((event) => event.to_stage === null),
        true,
      );
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = null where user_id = $1",
        [admin],
      );
      await user(admin);
    },
  );

  await t.test(
    "histórico da polpa pronta mantém kg nas etapas anteriores ao produto acabado",
    async () => {
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = now() where user_id = $1",
        [admin],
      );
      await user(admin);
      const pulpCategory = await scalar(
        "select id from categories where name='Polpas prontas'",
      );
      const pulpProduct = await save("products", {
        name: "Polpa histórico unidade",
        category_id: pulpCategory,
        requires_expiry: true,
        has_variants: true,
      });
      const pulpVariant = await save("variants", {
        name: "Pacote 100 g",
        product_id: pulpProduct,
        sku: "PULP-HIST-UNIT",
        unit_weight_kg: 0.1,
      });
      const receipt = await scalar<string>("select receive_delivery($1,$2)", [
        randomUUID(),
        JSON.stringify({
          supplier_id: supplier,
          reference: "NF-HIST-KG",
          received_at: new Date(Date.now() - 60000).toISOString(),
          items: [
            {
              variant_id: variant,
              location_id: location,
              quantity: 50,
              unit: "kg",
              total_cost: 100,
              expires_on: tomorrow,
              expiry_source: "internal",
              inspection_notes: "Cinquenta quilos para o histórico da esteira",
            },
          ],
        }),
      ]);
      const fruitLot = await scalar<string>(
        "select id from lots where receipt_id=$1",
        [receipt],
      );
      const columns = (
        await scalar<{ columns: { id: string; stage: number }[] }>(
          "select production_board_snapshot()",
        )
      ).columns;
      const fruitStock = columns.find((column) => column.stage === 1)!;
      const preparation = columns.find((column) => column.stage === 2)!;
      const waiting = columns.find((column) => column.stage === 3)!;
      const production = columns.find((column) => column.stage === 4)!;
      const freezer = columns.find((column) => column.stage === 5)!;
      const cardsOf = async (lotId: string) =>
        (
          await scalar<{
            cards: {
              id: string;
              history_lot_id: string;
              stage: number;
              quantity: number;
              unit: string;
            }[];
          }>("select production_board_snapshot()")
        ).cards.filter((card) => card.history_lot_id === lotId);
      await db.query("select move_production_board_card($1,$2,$3,$4,50,null)", [
        randomUUID(),
        fruitLot,
        fruitStock.id,
        preparation.id,
      ]);
      const prepCard = (await cardsOf(fruitLot)).find(
        (card) => card.stage === 2,
      )!;
      const prepRequest = randomUUID();
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        prepRequest,
        prepCard.id,
        preparation.id,
        waiting.id,
        JSON.stringify(await completionOutput(prepRequest, 30)),
      ]);
      const waitingCard = (await cardsOf(fruitLot)).find(
        (card) => card.stage === 3,
      )!;
      assert.equal(Number(waitingCard.quantity), 30);
      assert.equal(waitingCard.unit, "kg");
      await db.query("select move_production_board_card($1,$2,$3,$4,30,null)", [
        randomUUID(),
        waitingCard.id,
        waiting.id,
        production.id,
      ]);
      const run = (await cardsOf(fruitLot)).find((card) => card.stage === 4)!;
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        randomUUID(),
        run.id,
        production.id,
        freezer.id,
        JSON.stringify({
          variant_id: pulpVariant,
          location_id: location,
          quantity_mode: "packages",
          quantity: 30,
        }),
      ]);
      const pulpLot = await scalar<string>(
        "select id from lots where production_run_id=$1",
        [run.id],
      );
      assert.equal(
        await scalar<string>("select unit from lots where id=$1", [pulpLot]),
        "pct",
      );
      type HistoryEvent = {
        from_stage: number | null;
        to_stage: number | null;
        quantity: number | null;
        unit: string | null;
      };
      const history = await scalar<HistoryEvent[]>(
        "select production_board_history($1)",
        [pulpLot],
      );
      const moved = (from: number, to: number) =>
        history.find(
          (event) => event.from_stage === from && event.to_stage === to,
        );
      assert.equal(Number(moved(1, 2)?.quantity), 50);
      assert.equal(moved(1, 2)?.unit, "kg");
      assert.equal(Number(moved(2, 3)?.quantity), 50);
      assert.equal(moved(2, 3)?.unit, "kg");
      assert.equal(Number(moved(3, 4)?.quantity), 30);
      assert.equal(moved(3, 4)?.unit, "kg");
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = null where user_id = $1",
        [admin],
      );
      await user(admin);
    },
  );

  await t.test(
    "iniciar produção usa o peso da balança depois do descarte do preparo",
    async () => {
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = now() where user_id = $1",
        [admin],
      );
      await user(admin);
      const pulpCategory = await scalar(
        "select id from categories where name='Polpas prontas'",
      );
      const pulpProduct = await save("products", {
        name: "Polpa maracujá regressão",
        category_id: pulpCategory,
        requires_expiry: true,
        has_variants: true,
      });
      const pulpVariant = await save("variants", {
        name: "Pacote 100 g",
        product_id: pulpProduct,
        sku: "PULP-MARACUJA-3KG",
        unit_weight_kg: 0.1,
      });
      const columns = (
        await scalar<{ columns: { id: string; stage: number }[] }>(
          "select production_board_snapshot()",
        )
      ).columns;
      const fruitStock = columns.find((column) => column.stage === 1)!;
      const preparation = columns.find((column) => column.stage === 2)!;
      const waiting = columns.find((column) => column.stage === 3)!;
      const production = columns.find((column) => column.stage === 4)!;
      const freezer = columns.find((column) => column.stage === 5)!;

      const receiveKg = async (reference: string) => {
        const receipt = await scalar<string>("select receive_delivery($1,$2)", [
          randomUUID(),
          JSON.stringify({
            supplier_id: supplier,
            reference,
            received_at: new Date(Date.now() - 60000).toISOString(),
            items: [
              {
                variant_id: variant,
                location_id: location,
                quantity: 5,
                unit: "kg",
                total_cost: 25,
                expires_on: tomorrow,
                expiry_source: "internal",
                inspection_notes: "Cinco quilos de maracujá",
              },
            ],
          }),
        ]);
        return scalar<string>("select id from lots where receipt_id=$1", [
          receipt,
        ]);
      };
      const prepareLot = async (lotId: string) => {
        await db.query(
          "select move_production_board_card($1,$2,$3,$4,5,null)",
          [randomUUID(), lotId, fruitStock.id, preparation.id],
        );
        const card = (
          await scalar<{
            cards: { id: string; history_lot_id: string; stage: number }[];
          }>("select production_board_snapshot()")
        ).cards.find(
          (entry) => entry.history_lot_id === lotId && entry.stage === 2,
        )!;
        const requestId = randomUUID();
        await db.query(
          "select move_production_board_card($1,$2,$3,$4,null,$5)",
          [
            requestId,
            card.id,
            preparation.id,
            waiting.id,
            JSON.stringify(await completionOutput(requestId, 3)),
          ],
        );
        return (
          await scalar<{
            cards: {
              id: string;
              history_lot_id: string;
              stage: number;
              quantity: number;
              unit: string;
            }[];
          }>("select production_board_snapshot()")
        ).cards.find(
          (entry) => entry.history_lot_id === lotId && entry.stage === 3,
        )!;
      };

      const fullLot = await receiveKg("NF-MARACUJA-5KG");
      const fullCard = await prepareLot(fullLot);
      assert.equal(Number(fullCard.quantity), 3);
      assert.equal(fullCard.unit, "kg");
      await db.query("select move_production_board_card($1,$2,$3,$4,3,null)", [
        randomUUID(),
        fullCard.id,
        waiting.id,
        production.id,
      ]);
      const run = (
        await scalar<{
          cards: { id: string; history_lot_id: string; stage: number }[];
        }>("select production_board_snapshot()")
      ).cards.find(
        (entry) => entry.history_lot_id === fullLot && entry.stage === 4,
      )!;
      assert.equal(
        await scalar<number>("select quantity::float from lots where id=$1", [
          fullLot,
        ]),
        0,
      );
      assert.equal(
        await scalar<string>(
          "select unit from production_inputs where production_run_id=$1",
          [run.id],
        ),
        "kg",
      );
      assert.equal(
        await scalar<number>(
          "select quantity::float from production_inputs where production_run_id=$1",
          [run.id],
        ),
        3,
      );
      await db.query("select move_production_board_card($1,$2,$3,$4,null,$5)", [
        randomUUID(),
        run.id,
        production.id,
        freezer.id,
        JSON.stringify({
          variant_id: pulpVariant,
          location_id: location,
          quantity_mode: "packages",
          quantity: 20,
        }),
      ]);
      assert.equal(
        (
          await scalar<{
            cards: {
              history_lot_id: string;
              stage: number;
              quantity: number;
            }[];
          }>("select production_board_snapshot()")
        ).cards.find(
          (entry) => entry.history_lot_id === fullLot && entry.stage === 5,
        )?.quantity,
        20,
      );

      const partialLot = await receiveKg("NF-MARACUJA-PARCIAL");
      const partialCard = await prepareLot(partialLot);
      await db.query(
        "select move_production_board_card($1,$2,$3,$4,1.5,null)",
        [randomUUID(), partialCard.id, waiting.id, production.id],
      );
      const remaining = (
        await scalar<{
          cards: {
            id: string;
            history_lot_id: string;
            stage: number;
            quantity: number;
            unit: string;
          }[];
        }>("select production_board_snapshot()")
      ).cards.find(
        (entry) => entry.history_lot_id === partialLot && entry.stage === 3,
      )!;
      assert.equal(Number(remaining.quantity), 1.5);
      assert.equal(remaining.unit, "kg");
      await db.query(
        "select move_production_board_card($1,$2,$3,$4,1.5,null)",
        [randomUUID(), remaining.id, waiting.id, production.id],
      );
      assert.equal(
        await scalar<number>("select quantity::float from lots where id=$1", [
          partialLot,
        ]),
        0,
      );
    },
  );

  await t.test(
    "polpa sem prazo cadastrado usa 12 meses na validade do lote",
    async (fallbackTest) => {
      fallbackTest.after(async () => {
        await db.exec("reset role");
        await db.query(
          "update staff_members set onboarding_completed_at = null where user_id = $1",
          [admin],
        );
        await user(admin);
      });
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at = now() where user_id = $1",
        [admin],
      );
      await user(admin);
      const pulpCategory = await scalar(
        "select id from categories where name='Polpas prontas'",
      );
      const fallbackProduct = await save("products", {
        name: "Polpa sem prazo",
        category_id: pulpCategory,
        requires_expiry: true,
        has_variants: true,
      });
      const fallbackVariant = await save("variants", {
        name: "Pacote 100 g",
        product_id: fallbackProduct,
        sku: "PULP-FALLBACK-12",
        unit_weight_kg: 0.1,
      });
      assert.equal(
        await scalar<number | null>(
          "select frozen_shelf_life_months from products where id=$1",
          [fallbackProduct],
        ),
        null,
      );
      const fallbackReceipt = await scalar("select receive_delivery($1,$2)", [
        randomUUID(),
        JSON.stringify({
          supplier_id: supplier,
          reference: "NF-PRAZO-PADRAO",
          received_at: new Date(Date.now() - 60000).toISOString(),
          items: [
            {
              variant_id: variant,
              location_id: location,
              quantity: 1,
              unit: "un",
              total_cost: 4,
              expires_on: tomorrow,
              expiry_source: "supplier",
              inspection_notes: "Conferência do prazo padrão",
            },
          ],
        }),
      ]);
      const fallbackSource = await scalar(
        "select id from lots where receipt_id=$1",
        [fallbackReceipt],
      );
      const step = async (
        from: number,
        to: number,
        run: string | null = null,
        expected: number | null = null,
        output: object | null = null,
      ) => {
        const id = randomUUID();
        const payload =
          from === 2 && to === 3 && output === null
            ? await completionOutput(id, 1)
            : output;
        return scalar<string>(
          "select move_stock_board($1,$2,$3,$4::smallint,$5::smallint,$6,$7)",
          [
            id,
            fallbackSource,
            run,
            from,
            to,
            expected,
            payload ? JSON.stringify(payload) : null,
          ],
        );
      };
      await step(1, 2);
      await step(2, 3);
      const fallbackRun = await step(3, 4, null, 1);
      const fallbackLot = await step(4, 5, fallbackRun, null, {
        variant_id: fallbackVariant,
        location_id: location,
        quantity_mode: "packages",
        quantity: 8,
      });
      const stored = await scalar<{
        manufactured_on: string;
        expires_on: string;
      }>(
        "select jsonb_build_object('manufactured_on',manufactured_on,'expires_on',expires_on) from lots where id=$1",
        [fallbackLot],
      );
      assert.equal(stored.expires_on, addMonths(stored.manufactured_on, 12));
    },
  );

  await t.test(
    "receiving photos are required per item, private and committed with their lots",
    async () => {
      const request = randomUUID();
      const firstPhoto = randomUUID();
      const secondPhoto = randomUUID();
      const baseItem = {
        variant_id: variant,
        location_id: location,
        quantity: 1,
        unit: "un",
        total_cost: 5,
        expires_on: tomorrow,
        expiry_source: "supplier",
        inspection_notes: "Inspeção sintética",
      };
      const first = { ...baseItem, inspection_photo_id: firstPhoto };
      const second = { ...baseItem, inspection_photo_id: secondPhoto };
      const receive = (items: (typeof baseItem | typeof first)[]) =>
        scalar<string>("select receive_delivery_with_photos($1,$2)", [
          request,
          JSON.stringify({
            supplier_id: supplier,
            reference: "NF-FOTOS",
            received_at: new Date(Date.now() - 60000).toISOString(),
            items,
          }),
        ]);
      const stage = (name: string) =>
        db.query(
          'insert into storage.objects(bucket_id,name,metadata) values (\'frutalize-receipts\',$1,\'{"mimetype":"image/jpeg","size":128}\')',
          [name],
        );
      const photoPath = (photo: string, actor = admin) =>
        `quality/${actor}/${request}/${photo}.jpg`;

      await assert.rejects(
        receive([first, baseItem]),
        /foto de conferência ao item 2/,
      );
      await assert.rejects(receive([first, first]), /foto separadamente/);
      await assert.rejects(
        stage(photoPath(firstPhoto, approver)),
        /row-level security/,
      );
      await stage(photoPath(firstPhoto));
      await assert.rejects(
        receive([first, second]),
        /foto de conferência do item 2/,
      );
      assert.equal(
        await scalar<number>(
          "select count(*)::int from receipts where request_id=$1",
          [request],
        ),
        0,
      );
      await stage(photoPath(secondPhoto));
      const registered = await receive([first, second]);
      assert.equal(await receive([first, second]), registered);
      await assert.rejects(receive([second, first]), /já foi registrado/);
      await assert.rejects(receive([first]), /já foi registrado/);
      const { rows: linked } = await db.query<{
        lot_id: string;
        photo: string;
      }>(
        `select m.lot_id, receipt_quality_photo(m.lot_id) as photo
         from generate_series(1,2) as item(position)
         join stock_movements m
           on m.request_id = md5($1::text || ':' || item.position::text)::uuid
         order by item.position`,
        [request],
      );
      assert.deepEqual(
        linked.map(({ photo }) => photo),
        [firstPhoto, secondPhoto],
      );
      assert.equal(
        await scalar("select receipt_quality_photo($1)", [lot]),
        null,
      );
      await user(collaborator);
      await stage(photoPath(randomUUID(), collaborator));
      await assert.rejects(receive([first, second]), /Acesso não autorizado/);
      assert.equal(
        await scalar("select receipt_quality_photo($1)", [linked[0].lot_id]),
        firstPhoto,
      );
      await user(admin);
    },
  );

  await t.test(
    "multiple receipt photos can be replaced before saving and remain linked",
    async () => {
      const request = randomUUID();
      const removed = randomUUID();
      const first = randomUUID();
      const second = randomUUID();
      const path = (id: string) => `quality/${admin}/${request}/${id}.jpg`;
      const stage = (id: string) =>
        db.query(
          `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
          [path(id)],
        );
      await stage(removed);
      await db.query("delete from storage.objects where name=$1", [
        path(removed),
      ]);
      assert.equal(
        await scalar<number>(
          "select count(*)::int from storage.objects where name=$1",
          [path(removed)],
        ),
        0,
      );
      await stage(first);
      await stage(second);
      const item = {
        variant_id: variant,
        location_id: location,
        quantity: 1,
        unit: "un",
        total_cost: 5,
        expires_on: tomorrow,
        expiry_source: "supplier",
        inspection_notes: "Inspeção sintética",
        inspection_photo_ids: [first, second],
      };
      const receive = (photoIds: string[]) =>
        scalar<string>("select receive_delivery_with_photos_many($1,$2)", [
          request,
          JSON.stringify({
            supplier_id: supplier,
            reference: "NF-MULTIPLAS",
            received_at: new Date(Date.now() - 60000).toISOString(),
            items: [{ ...item, inspection_photo_ids: photoIds }],
          }),
        ]);
      await assert.rejects(receive([first, first]), /uma única vez/);
      const receipt = await receive([first, second]);
      assert.equal(await receive([second, first]), receipt);
      await assert.rejects(receive([first]), /já foi registrado/);
      const lotId = await scalar<string>(
        "select lot_id from stock_movements where request_id=md5($1::text || ':1')::uuid",
        [request],
      );
      const photos = await scalar<string[]>(
        "select receipt_quality_photos($1)",
        [lotId],
      );
      assert.deepEqual(new Set(photos), new Set([first, second]));
      await db.query("delete from storage.objects where name=$1", [
        path(first),
      ]);
      assert.equal(
        await scalar<number>(
          "select count(*)::int from storage.objects where name=$1",
          [path(first)],
        ),
        1,
      );
    },
  );

  await t.test(
    "invoice photo is stored on the receipt and visible from each lot",
    async () => {
      const request = randomUUID();
      const itemPhoto = randomUUID();
      const invoicePhoto = randomUUID();
      const qualityPath = `quality/${admin}/${request}/${itemPhoto}.jpg`;
      const invoicePath = `invoice/${admin}/${request}/${invoicePhoto}.jpg`;
      await db.query(
        `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
        [qualityPath],
      );
      await user(collaborator);
      await assert.rejects(
        db.query(
          `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
          [`invoice/${collaborator}/${request}/${randomUUID()}.jpg`],
        ),
        /row-level security/,
      );
      await user(admin);
      await db.query(
        `insert into storage.objects(bucket_id,name,metadata) values ('frutalize-receipts',$1,'{"mimetype":"image/jpeg","size":128}')`,
        [invoicePath],
      );
      const payload = {
        supplier_id: supplier,
        reference: "NF-FOTO-NOTA",
        received_at: new Date(Date.now() - 60000).toISOString(),
        invoice_photo_id: invoicePhoto,
        items: [
          {
            variant_id: variant,
            location_id: location,
            quantity: 1,
            unit: "un",
            total_cost: 5,
            expires_on: tomorrow,
            expiry_source: "supplier",
            inspection_notes: "Inspeção sintética",
            inspection_photo_ids: [itemPhoto],
          },
        ],
      };
      const receipt = await scalar<string>(
        "select receive_delivery_with_photos_many($1,$2)",
        [request, JSON.stringify(payload)],
      );
      assert.equal(
        await scalar("select receive_delivery_with_photos_many($1,$2)", [
          request,
          JSON.stringify(payload),
        ]),
        receipt,
      );
      const lotId = await scalar<string>(
        "select lot_id from stock_movements where request_id=md5($1::text || ':1')::uuid",
        [request],
      );
      assert.equal(
        await scalar("select receipt_invoice_photo($1)", [lotId]),
        invoicePhoto,
      );
      assert.deepEqual(
        await scalar("select receipt_quality_photos($1)", [lotId]),
        [itemPhoto],
      );
      await db.query("delete from storage.objects where name=$1", [
        invoicePath,
      ]);
      assert.equal(
        await scalar<number>(
          "select count(*)::int from storage.objects where name=$1",
          [invoicePath],
        ),
        1,
      );
    },
  );

  await t.test(
    "idempotent command retries cannot change intent or actor",
    async () => {
      const id = randomUUID();
      const payload = { name: "Conta teste", kind: "bank" };
      const first = await command("finance", "account_create", payload, id);
      assert.deepEqual(
        await command("finance", "account_create", payload, id),
        first,
      );
      await assert.rejects(
        command("finance", "account_create", { ...payload, name: "Outra" }, id),
        /Identificador reutilizado/,
      );
      await user(approver);
      await assert.rejects(
        command("finance", "account_create", payload, id),
        /Identificador reutilizado/,
      );
      await user(admin);
    },
  );

  await t.test(
    "counts append compensating adjustments and require independent approval",
    async () => {
      const session = await command("inventory", "count_open", {
        location_id: location,
      });
      await command("inventory", "count_line", {
        session_id: session.id,
        lot_id: lot,
        counted_quantity: 18,
      });
      await assert.rejects(
        command("inventory", "count_approve", { session_id: session.id }),
        /outro aprovador/,
      );
      await user(approver);
      await command("inventory", "count_approve", { session_id: session.id });
      assert.equal(
        Number(await scalar("select quantity from lots where id=$1", [lot])),
        18,
      );
      const adjustment = await scalar(
        "select id from stock_movements where inventory_count_id=$1",
        [session.id],
      );
      await command("inventory", "compensate", { movement_id: adjustment });
      assert.equal(
        Number(await scalar("select quantity from lots where id=$1", [lot])),
        20,
      );
      await assert.rejects(
        command("inventory", "compensate", { movement_id: adjustment }),
        /unique constraint/,
      );
      await user(admin);
      assert.equal(
        Number(
          await scalar(
            "select sum(quantity) from stock_movements where lot_id=$1",
            [lot],
          ),
        ),
        20,
      );
      const stale = await command("inventory", "count_open", {
        location_id: location,
      });
      await command("inventory", "count_line", {
        session_id: stale.id,
        lot_id: lot,
        counted_quantity: 19,
      });
      await db.query(
        "select move_stock($1,$2,'loss',1,'Perda operacional',now())",
        [randomUUID(), lot],
      );
      await user(approver);
      await assert.rejects(
        command("inventory", "count_approve", { session_id: stale.id }),
        /Saldo mudou/,
      );
      await user(admin);
    },
  );

  await t.test(
    "inspection freezes template revision and validates every criterion",
    async () => {
      const template = await command("receiving", "template_create", {
        name: "Conferência NF",
        criteria: [
          {
            key: "packaging",
            label: "Embalagem íntegra",
            type: "boolean",
            required: true,
          },
        ],
      });
      await assert.rejects(
        command("receiving", "inspect", {
          receipt_id: receiptId,
          template_id: template.id,
          decision: "accepted",
          responses: {},
          notes: "",
        }),
        /obrigatório/,
      );
      await assert.rejects(
        command("receiving", "inspect", {
          receipt_id: receiptId,
          template_id: template.id,
          decision: "accepted",
          responses: { packaging: "sim" },
          notes: "",
        }),
        /Tipo inválido/,
      );
      await command("receiving", "inspect", {
        receipt_id: receiptId,
        template_id: template.id,
        decision: "accepted",
        responses: { packaging: true },
        notes: "Sem parâmetro sanitário fictício",
      });
      const next = await command("receiving", "template_create", {
        name: "Conferência NF",
        criteria: [
          {
            key: "invoice",
            label: "Documento conferido",
            type: "boolean",
            required: true,
          },
        ],
      });
      assert.notEqual(next.id, template.id);
      const data = await snapshot("receiving");
      assert.equal(data.inspections[0].template_id, template.id);
      assert.equal(data.templates[0].revision, 2);
      await assert.rejects(
        command("receiving", "attachment_register", {
          receipt_id: receiptId,
          object_name: `${receiptId}/${admin}/${randomUUID()}.pdf`,
          mime_type: "application/pdf",
          size_bytes: 10,
        }),
        /Arquivo ausente/,
      );
    },
  );

  await t.test(
    "manager cannot manage staff, finance or block people, inactive staff loses access immediately",
    async () => {
      await user(manager);
      await assert.rejects(
        command("staff", "save", {
          user_id: outsider,
          display_name: "Admin invasor",
          role: "admin",
        }),
        /Acesso não autorizado/,
      );
      await assert.rejects(
        command("staff", "block", { user_id: admin }),
        /Acesso não autorizado/,
      );
      await assert.rejects(
        command("finance", "account_create", { name: "Negado", kind: "cash" }),
        /Acesso não autorizado/,
      );
      await assert.rejects(snapshot("staff"), /Acesso não autorizado/);
      await assert.rejects(snapshot("finance"), /Acesso não autorizado/);
      await user(admin);
      await command("staff", "save", {
        user_id: outsider,
        display_name: "Novo gestor",
        role: "manager",
        department: " Produção ",
        job_title: " Supervisão ",
      });
      await user(outsider);
      await assert.rejects(
        db.query(
          "update staff_members set department='Outro' where user_id=$1",
          [outsider],
        ),
        /permission denied/,
      );
      await user(admin);
      await command("staff", "save", {
        user_id: outsider,
        display_name: "Gestor atualizado",
        role: "manager",
      });
      await user(outsider);
      assert.equal(
        await scalar("select department from staff_members where user_id=$1", [
          outsider,
        ]),
        "Produção",
      );
      assert.equal(
        await scalar("select job_title from staff_members where user_id=$1", [
          outsider,
        ]),
        "Supervisão",
      );
      await user(admin);
      await command("staff", "block", { user_id: collaborator });
      await user(collaborator);
      await assert.rejects(snapshot("time"), /Acesso não autorizado/);
      await user(admin);
      await command("staff", "reactivate", { user_id: collaborator });
      await user(admin);
    },
  );

  await t.test(
    "support queue lets authors follow reports and staff triage them",
    async () => {
      const id = randomUUID();
      const otherId = randomUUID();
      const submit = () =>
        db.query(
          "insert into support_reports(id,category,description,source_path) values ($1,'suggestion','Relato de teste','/dashboard/lotes')",
          [id],
        );
      await user(null);
      await assert.rejects(submit(), /permission denied/);
      await user(randomUUID());
      await assert.rejects(submit(), /row-level security/);
      await user(collaborator);
      await assert.rejects(
        db.query(
          "insert into support_reports(id,category,description,author_name) values ($1,'problem','Relato','Outro nome')",
          [id],
        ),
        /permission denied/,
      );
      await assert.rejects(
        db.query(
          "insert into support_reports(id,category,description,source_path) values ($1,'problem','Relato','/dashboard?token=teste')",
          [id],
        ),
        /check constraint/,
      );
      await submit();
      assert.equal(
        await scalar("select count(*)::int from support_reports"),
        1,
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "todo",
      );
      await db.query(
        "update support_reports set status='discarded' where id=$1",
        [id],
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "todo",
      );
      await user(manager);
      await db.query(
        "insert into support_reports(id,category,description,source_path) values ($1,'problem','Relato do gestor','/dashboard')",
        [otherId],
      );
      assert.equal(
        await scalar("select count(*)::int from support_reports"),
        1,
      );
      await db.query(
        "update support_reports set status='in_review', resolution_note='Analisando o print' where id=$1",
        [id],
      );
      assert.equal(
        await scalar("select count(*)::int from support_reports where id=$1", [
          id,
        ]),
        0,
      );
      await user(admin);
      await db.query(
        "update support_reports set status='in_review', resolution_note='Analisando o print' where id=$1",
        [id],
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "in_review",
      );
      await user(collaborator);
      assert.equal(
        await scalar("select count(*)::int from support_reports"),
        1,
      );
      assert.equal(
        await scalar(
          "select resolution_note from support_reports where id=$1",
          [id],
        ),
        "Analisando o print",
      );
      await assert.rejects(
        command("time", "correct", { reason: "" }),
        /reason/,
      );
      await user(admin);
      assert.equal(
        await scalar("select author_name from support_reports where id=$1", [
          id,
        ]),
        "Colaborador Teste",
      );
      assert.equal(
        await scalar("select source_path from support_reports where id=$1", [
          id,
        ]),
        "/dashboard/lotes",
      );
      await db.query(
        "update support_reports set status='in_progress' where id=$1",
        [id],
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "in_progress",
      );
      await db.query(
        "update support_reports set status='done', resolution_note='Corrigido no estoque' where id=$1",
        [id],
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "done",
      );
      assert.equal(
        (await command("alerts", "evaluate", { reason: "" })).ok,
        true,
      );
      const workflow = await readFile(
        new URL(
          "../supabase/migrations/20261225003000_support_ticket_workflow.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await db.exec("reset role");
      await db.exec(workflow);
    },
  );

  await t.test(
    "alerts use real readings and deduplicate evaluation",
    async () => {
      await command("alerts", "rule_save", {
        name: "Leitura ausente",
        kind: "missing_reading",
        location_id: location,
        threshold: 2,
        active: true,
      });
      await command("alerts", "evaluate");
      assert.equal(
        (await snapshot("alerts")).events.filter((row) => row.status === "open")
          .length,
        1,
      );
      await command("alerts", "evaluate");
      assert.equal((await snapshot("alerts")).events.length, 1);
      await command("alerts", "reading_record", {
        location_id: location,
        value_c: -12.5,
        measured_at: new Date(Date.now() - 1000).toISOString(),
        equipment: "Termômetro sintético",
      });
      await command("alerts", "evaluate");
      assert.equal((await snapshot("alerts")).events[0].status, "resolved");
      await command("alerts", "rule_save", {
        name: "Limite sintético para teste",
        kind: "temperature",
        location_id: location,
        lower_limit: -30,
        upper_limit: -15,
        active: true,
      });
      await command("alerts", "evaluate");
      assert.equal(
        (await snapshot("alerts")).events.filter((row) => row.status === "open")
          .length,
        1,
      );
    },
  );

  let account: string, title: string;
  await t.test(
    "recebimento lança despesa paga ou conta em aberto sem duplicar o request_id",
    async () => {
      await user(admin);
      const financeAccounts = (await snapshot("finance")).accounts;
      const linkedAccount =
        (financeAccounts[0]?.id as string | undefined) ??
        (
          await command("finance", "account_create", {
            name: "Caixa operações",
            kind: "cash",
          })
        ).id;
      const pixId = await scalar<string>(
        "select id from payment_methods where name='Pix'",
      );
      await scalar("select save_catalog($1,$2,$3,'Cadastro sintético')", [
        "payment_methods",
        pixId,
        JSON.stringify({
          name: "Pix",
          kind: "pix",
          default_account_id: linkedAccount,
          notes: "",
          active: true,
        }),
      ]);
      const finance = await snapshot("finance");
      const autoTitle = finance.titles.find(
        (row) => row.receipt_id === receiptId || row.source_id === receiptId,
      );
      assert.ok(autoTitle);
      assert.equal(autoTitle.kind, "payable");
      assert.equal(Number(autoTitle.amount), 100);
      assert.equal(Number(autoTitle.remaining_amount), 0);
      assert.equal(autoTitle.status, "paid");
      assert.equal(autoTitle.invoice_reference, "NF-OPS");

      const retryRequest = randomUUID();
      const unpaidDue = addDays(today, 10);
      const unpaidPayload = {
        supplier_id: supplier,
        reference: "NF-PRAZO",
        received_at: new Date(Date.now() - 3600000).toISOString(),
        items: [
          {
            variant_id: variant,
            location_id: location,
            quantity: 2,
            unit: "un",
            total_cost: 40,
            expires_on: tomorrow,
            expiry_source: "supplier",
            inspection_notes: "Item a prazo",
            paid: false,
            due_on: unpaidDue,
            payment_notes: "28 dias",
          },
          {
            variant_id: variant,
            location_id: location,
            quantity: 1,
            unit: "un",
            total_cost: 15,
            expires_on: tomorrow,
            expiry_source: "supplier",
            inspection_notes: "Item já pago",
            paid: true,
            paid_on: today,
            payment_method: "Pix",
          },
        ],
      };
      const unpaidReceipt = await scalar<string>(
        "select receive_delivery($1,$2)",
        [retryRequest, JSON.stringify(unpaidPayload)],
      );
      assert.equal(
        await scalar("select receive_delivery($1,$2)", [
          retryRequest,
          JSON.stringify(unpaidPayload),
        ]),
        unpaidReceipt,
      );
      assert.equal(
        (await snapshot("finance")).titles.filter(
          (row) => row.receipt_id === unpaidReceipt,
        ).length,
        2,
      );
      const unpaidTitle = (await snapshot("finance")).titles.find(
        (row) => row.receipt_id === unpaidReceipt && Number(row.amount) === 40,
      );
      const paidTitle = (await snapshot("finance")).titles.find(
        (row) => row.receipt_id === unpaidReceipt && Number(row.amount) === 15,
      );
      assert.equal(Number(unpaidTitle?.remaining_amount), 40);
      assert.equal(unpaidTitle?.status, "open");
      assert.equal(unpaidTitle?.due_on, unpaidDue);
      assert.equal(Number(paidTitle?.remaining_amount), 0);
      assert.equal(paidTitle?.payment_method, "Pix");

      await assert.rejects(
        db.query("select receive_delivery($1,$2)", [
          randomUUID(),
          JSON.stringify({
            ...unpaidPayload,
            reference: "NF-SEM-VENCIMENTO",
            items: [
              {
                ...unpaidPayload.items[0],
                due_on: "",
              },
            ],
          }),
        ]),
        /vencimento/,
      );
    },
  );

  await t.test(
    "financial origin deduplication, partial payments, reconciliation and reversals",
    async () => {
      await user(admin);
      account = (await snapshot("finance")).accounts[0].id as string;
      const cashMethodId = await scalar<string>(
        "select id from payment_methods where name='Dinheiro'",
      );
      await scalar("select save_catalog($1,$2,$3,'Cadastro sintético')", [
        "payment_methods",
        cashMethodId,
        JSON.stringify({
          name: "Dinheiro",
          kind: "cash",
          default_account_id: account,
          notes: "",
          active: true,
        }),
      ]);
      await assert.rejects(
        command("finance", "title_create", {
          kind: "payable",
          description: "Duplicada",
          amount: 100,
          competence_on: today,
          due_on: today,
          source_type: "receipt",
          source_id: receiptId,
        }),
        /Origem já vinculada/,
      );
      title = (
        await command("finance", "title_create", {
          kind: "payable",
          description: "NF sintética",
          amount: 100,
          competence_on: today,
          due_on: today,
        })
      ).id;
      const titleOutstanding = async () =>
        Number(
          (await snapshot("finance")).titles.find((row) => row.id === title)
            ?.outstanding_amount,
        );
      const accountBalance = async () =>
        Number(
          (await snapshot("finance")).balances.find(
            (row) => row.account_id === account || row.id === account,
          )?.recorded_balance,
        );
      const balanceBefore = await accountBalance();
      const settlement = await command("finance", "settle", {
        title_id: title,
        account_id: account,
        payment_method: "Dinheiro",
        amount: 40,
        paid_on: today,
      });
      assert.equal(await titleOutstanding(), 60);
      await assert.rejects(
        command("finance", "settle", {
          title_id: title,
          account_id: account,
          payment_method: "Dinheiro",
          amount: 61,
          paid_on: today,
        }),
        /excede saldo/,
      );
      await command("finance", "reconcile", {
        settlement_id: settlement.id,
        external_reference: "EXTRATO-SINTETICO-1",
      });
      await command("finance", "reverse", { settlement_id: settlement.id });
      assert.equal(await titleOutstanding(), 100);
      assert.equal(await accountBalance(), balanceBefore);
      await assert.rejects(
        command("finance", "reverse", { settlement_id: settlement.id }),
        /já estornada/,
      );
      await assert.rejects(
        command("finance", "settle", {
          title_id: title,
          account_id: account,
          payment_method: "Dinheiro",
          amount: "0.001",
          paid_on: today,
        }),
        /Valor inválido/,
      );
    },
  );

  let customer: string, order: string, shipmentLine: string;
  await t.test(
    "orders reserve logical balance and ship atomically once with exact lot genealogy",
    async () => {
      customer = (
        await command("commercial", "customer_create", {
          name: "Cliente sintético A",
          user_id: customerUser,
        })
      ).id;
      await command("commercial", "customer_create", {
        name: "Cliente sintético B",
        user_id: otherCustomerUser,
      });
      const catalog = (
        await command("commercial", "catalog_save", {
          variant_id: variant,
          name: "Oferta sintética",
          unit: "un",
          price: 10,
          active: true,
        })
      ).id;
      order = (
        await command("commercial", "order_create", {
          customer_id: customer,
          items: [{ catalog_id: catalog, quantity: 5 }],
        })
      ).id;
      const line = (await snapshot("commercial")).lines.find(
        (row) => row.order_id === order,
      )!.id;
      const physicalBefore = Number(
        await scalar("select quantity from lots where id=$1", [lot]),
      );
      await assert.rejects(
        command("commercial", "reserve", {
          order_id: order,
          allocations: [{ line_id: line, lot_id: lot, quantity: 6 }],
        }),
        /exatamente/,
      );
      assert.equal(
        (await snapshot("commercial")).reservations.length,
        0,
        "failed reservation rolled back all inserted rows",
      );
      await command("commercial", "reserve", {
        order_id: order,
        allocations: [{ line_id: line, lot_id: lot, quantity: 5 }],
      });
      assert.equal(
        Number(await scalar("select quantity from lots where id=$1", [lot])),
        physicalBefore,
      );
      await assert.rejects(
        db.query(
          "select move_stock($1,$2,'loss',$3,'Perda operacional',now())",
          [randomUUID(), lot, physicalBefore - 4],
        ),
        /reservas comerciais/,
      );
      const shipId = randomUUID();
      await command("commercial", "ship", { order_id: order }, shipId);
      await command("commercial", "ship", { order_id: order }, shipId);
      assert.equal(
        Number(await scalar("select quantity from lots where id=$1", [lot])),
        physicalBefore - 5,
      );
      assert.equal((await snapshot("commercial")).shipments.length, 1);
      shipmentLine = (await snapshot("commercial")).shipment_lines[0]
        .id as string;
      await command("commercial", "return", {
        shipment_line_id: shipmentLine,
        quantity: 1,
      });
      assert.equal(
        Number(await scalar("select quantity from lots where id=$1", [lot])),
        physicalBefore - 5,
      );
      await assert.rejects(
        command("commercial", "return", {
          shipment_line_id: shipmentLine,
          quantity: 5,
        }),
        /excede quantidade/,
      );
    },
  );

  await t.test(
    "customer portal only exposes the authenticated customer's order and permitted trace",
    async () => {
      await user(customerUser);
      const portal = await snapshot("commercial");
      assert.equal(portal.orders.length, 1);
      assert.equal(portal.orders[0].id, order);
      assert.equal(portal.customers.length, 1);
      assert.equal(portal.shipment_lines[0].id, shipmentLine);
      assert.ok(!JSON.stringify(portal).includes("supplier"));
      assert.ok(!JSON.stringify(portal).includes("total_cost"));
      assert.equal(portal.lots, undefined);
      await assert.rejects(
        command("commercial", "order_create", {
          customer_id: customer,
          items: [],
        }),
        /Acesso não autorizado/,
      );
      await user(otherCustomerUser);
      assert.equal((await snapshot("commercial")).orders.length, 0);
      await user(admin);
    },
  );

  await t.test(
    "time entries are own operational records, corrections append history and no payroll exists",
    async () => {
      await user(collaborator);
      await assert.rejects(
        command("time", "record", {
          kind: "end",
          occurred_at: new Date().toISOString(),
          notes: "",
        }),
        /Sequência/,
      );
      const entry = await command("time", "record", {
        kind: "start",
        occurred_at: new Date(Date.now() - 3600000).toISOString(),
        notes: "Apontamento sintético",
      });
      await command("time", "correct", {
        entry_id: entry.id,
        occurred_at: new Date(Date.now() - 3500000).toISOString(),
      });
      assert.equal((await snapshot("time")).entries.length, 2);
      await user(admin);
      assert.equal((await snapshot("time")).entries.length, 0);
      await assert.rejects(
        command("time", "correct", {
          entry_id: entry.id,
          occurred_at: new Date().toISOString(),
        }),
        /próprio/,
      );
    },
  );

  await t.test(
    "only admins can delete users, and deletion preserves records and supports an Auth retry",
    async () => {
      const remove = (id: string, firstName: string | null) =>
        db.query("select remove_staff_access($1,$2)", [id, firstName]);
      const session = randomUUID();
      await user(collaborator);
      await db.query(
        "insert into agent_sessions(id, user_id) values ($1, $2)",
        [session, collaborator],
      );
      await assert.rejects(remove(manager, "Gestor"), /Acesso não autorizado/);
      await user(manager);
      await assert.rejects(
        remove(collaborator, "Colaborador"),
        /Acesso não autorizado/,
      );

      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at=now() where user_id=$1",
        [admin],
      );
      await db.query(
        "update staff_members set display_name='João Teste' where user_id=$1",
        [collaborator],
      );
      await user(admin);
      await assert.rejects(
        remove(admin, "Admin"),
        /pelo menos um administrador ativo/,
      );
      await assert.rejects(remove(collaborator, null), /primeiro nome/);
      await assert.rejects(remove(collaborator, "Aprovador"), /primeiro nome/);
      await assert.rejects(
        db.query("select remove_staff_access($1::uuid)", [collaborator]),
        /does not exist/,
      );
      assert.ok(
        (await snapshot("staff")).members.some(
          (row) => row.id === collaborator && row.active,
        ),
      );
      await remove(approver, "Aprovador");
      await remove(collaborator, "  JOA\u0303O ");
      await assert.rejects(remove(collaborator, "Aprovador"), /primeiro nome/);
      await remove(collaborator, "João");
      assert.equal(
        (await snapshot("staff")).members.some(
          (row) => row.id === collaborator,
        ),
        false,
      );
      assert.equal(
        (await snapshot("staff")).pending_removals.some(
          (row) => row.id === collaborator,
        ),
        true,
      );
      await assert.rejects(
        command("staff", "reactivate", { user_id: collaborator }),
        /Conta excluída/,
      );
      await user(collaborator);
      assert.equal(
        await scalar<number>(
          "select count(*)::int from agent_sessions where id=$1",
          [session],
        ),
        0,
      );
      await assert.rejects(snapshot("time"), /Acesso não autorizado/);

      await db.exec("reset role");
      await db.query("update auth.users set deleted_at=now() where id=$1", [
        collaborator,
      ]);
      const auditCount = await scalar<number>(
        "select count(*)::int from audit_events where record_id=$1 and action='STAFF_ACCESS_REMOVED'",
        [collaborator],
      );
      assert.equal(auditCount, 1);
      assert.equal(
        await scalar(
          "select production_pin_hash from staff_members where user_id=$1",
          [collaborator],
        ),
        null,
      );
      assert.equal(
        await scalar<number>(
          "select count(*)::int from time_entries where user_id=$1",
          [collaborator],
        ),
        2,
      );
      await user(admin);
      assert.equal(
        (await snapshot("staff")).pending_removals.some(
          (row) => row.id === collaborator,
        ),
        false,
      );
      const directory = await scalar<{ id: string }[]>(
        "select admin_staff_directory()",
      );
      assert.equal(
        directory.some((row) => row.id === collaborator),
        false,
      );
      await user(null);
      await assert.rejects(remove(manager, "Gestor"), /permission denied/);
    },
  );

  await t.test(
    "server completes pending onboarding once without reading the PIN hash",
    async () => {
      const invitee = randomUUID();
      await db.exec("reset role");
      await db.query("insert into auth.users(id) values ($1)", [invitee]);
      await db.query(
        "insert into staff_members(user_id,display_name,role) values ($1,'Convidado Teste','collaborator')",
        [invitee],
      );
      await db.exec("set role service_role");
      const complete = () =>
        db.query(
          `update staff_members set display_name='Cadastro Teste', onboarding_completed_at=now()
           where user_id=$1 and active and onboarding_completed_at is null returning user_id`,
          [invitee],
        );
      assert.deepEqual((await complete()).rows, [{ user_id: invitee }]);
      assert.deepEqual((await complete()).rows, []);
      await assert.rejects(
        db.query(
          "select production_pin_hash from staff_members where user_id=$1",
          [invitee],
        ),
        /permission denied/,
      );
      await user(admin);
    },
  );

  await t.test(
    "direct writes and anonymous calls are denied; history is immutable even to an owner mutation",
    async () => {
      await user(admin);
      await assert.rejects(
        db.query(
          "insert into financial_accounts(name,kind,created_by) values ('Bypass','cash',$1)",
          [admin],
        ),
        /permission denied/,
      );
      await assert.rejects(
        db.query("update staff_members set role='admin' where user_id=$1", [
          collaborator,
        ]),
        /permission denied/,
      );
      await db.exec("reset role");
      await assert.rejects(
        db.exec("delete from audit_events"),
        /Histórico imutável/,
      );
      await assert.rejects(
        db.exec("update financial_titles set amount=0"),
        /Histórico imutável/,
      );
      await user(null);
      await assert.rejects(snapshot("commercial"), /permission denied/);
      await assert.rejects(command("time", "record", {}), /permission denied/);
    },
  );
});
