import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { businessDate } from "../src/lib/inventory/validation";

test("operations: migration replay, atomic business rules and authorization", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema extensions;
    create table auth.users(id uuid primary key, deleted_at timestamptz, last_sign_in_at timestamptz, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function extensions.gen_salt(text,integer default 6) returns text language sql volatile as $$ select 'test'||md5(random()::text) $$;
    create function extensions.crypt(value text,salt text) returns text language sql immutable as $$ select split_part(salt,'$',1)||'$'||md5(value||split_part(salt,'$',1)) $$;
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;`);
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
        /Storage privado não disponível/,
      );
    },
  );

  await t.test(
    "manager can edit collaborators and cannot create or change privileged accounts",
    async () => {
      await user(manager);
      for (const role of ["admin", "manager"]) {
        await assert.rejects(
          command("staff", "save", {
            user_id: outsider,
            display_name: "Novo usuário sintético",
            role,
          }),
          /Gestor só vincula colaboradores/,
        );
      }
      for (const user_id of [admin, manager]) {
        await assert.rejects(
          command("staff", "edit_collaborator", {
            user_id,
            display_name: "Alteração sintética",
          }),
          { code: "42501" },
        );
        await assert.rejects(command("staff", "block", { user_id }), {
          code: "42501",
        });
      }
      await assert.rejects(
        command("staff", "edit_collaborator", {
          user_id: collaborator,
          display_name: "Alteração inválida",
          role: "admin",
        }),
        { code: "42501" },
      );
      await command("staff", "edit_collaborator", {
        user_id: collaborator,
        display_name: "Colaborador atualizado",
        department: "Estoque",
      });
      const edited = (await snapshot("staff")).members.find(
        ({ id }) => id === collaborator,
      );
      assert.equal(edited?.display_name, "Colaborador atualizado");
      assert.equal(edited?.department, "Estoque");
      assert.equal(edited?.role, "collaborator");
      await command("staff", "save", {
        user_id: manager,
        display_name: "Gestor Teste",
        role: "manager",
      });
      await assert.rejects(
        command("staff", "save", {
          user_id: outsider,
          display_name: "Novo colaborador",
          role: "collaborator",
          department: " Produção ",
        }),
        /Campo inválido: job_title/,
      );
      await command("staff", "save", {
        user_id: outsider,
        display_name: "Novo colaborador",
        role: "collaborator",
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
      await user(manager);
      await command("staff", "block", { user_id: collaborator });
      await user(collaborator);
      await assert.rejects(snapshot("time"), /Acesso não autorizado/);
      await user(manager);
      await command("staff", "reactivate", { user_id: collaborator });
      await user(admin);
    },
  );

  await t.test(
    "support queue is admin-only and audit reasons are optional only for admins",
    async () => {
      const id = randomUUID();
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
        0,
      );
      await db.query(
        "update support_reports set status='discarded' where id=$1",
        [id],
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
        "Colaborador atualizado",
      );
      assert.equal(
        await scalar("select source_path from support_reports where id=$1", [
          id,
        ]),
        "/dashboard/lotes",
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "todo",
      );
      await db.query(
        "update support_reports set status='in_progress' where id=$1",
        [id],
      );
      assert.equal(
        await scalar("select status from support_reports where id=$1", [id]),
        "in_progress",
      );
      assert.equal(
        (await command("alerts", "evaluate", { reason: "" })).ok,
        true,
      );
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
    "financial origin deduplication, partial payments, reconciliation and reversals",
    async () => {
      account = (await snapshot("finance")).accounts[0].id as string;
      title = (
        await command("finance", "title_create", {
          kind: "payable",
          description: "NF sintética",
          amount: 100,
          competence_on: today,
          due_on: today,
          source_type: "receipt",
          source_id: receiptId,
        })
      ).id;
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
      const settlement = await command("finance", "settle", {
        title_id: title,
        account_id: account,
        amount: 40,
        paid_on: today,
      });
      assert.equal(
        Number((await snapshot("finance")).titles[0].outstanding_amount),
        60,
      );
      await assert.rejects(
        command("finance", "settle", {
          title_id: title,
          account_id: account,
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
      assert.equal(
        Number((await snapshot("finance")).titles[0].outstanding_amount),
        100,
      );
      assert.equal(
        Number((await snapshot("finance")).balances[0].recorded_balance),
        0,
      );
      await assert.rejects(
        command("finance", "reverse", { settlement_id: settlement.id }),
        /já estornada/,
      );
      await assert.rejects(
        command("finance", "settle", {
          title_id: title,
          account_id: account,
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
    "manager operates receipts, stock, production, sales and finance with private administration protected",
    async () => {
      await user(admin);
      const chat = await scalar<string>(
        "insert into agent_sessions(title) values('Conversa fictícia do administrador') returning id",
      );
      await db.query(
        "insert into agent_messages(session_id,role,content) values($1,'user','{}')",
        [chat],
      );

      await user(manager);
      assert.ok(await scalar("select can_manage_inventory()"));
      for (const moduleName of [
        "receiving",
        "inventory",
        "commercial",
        "finance",
        "alerts",
        "staff",
        "time",
      ]) {
        assert.ok(await snapshot(moduleName), moduleName);
      }
      assert.ok(await scalar("select production_admin_snapshot()"));
      assert.ok(await scalar("select production_terminal_snapshot()"));
      const managedReceipt = await scalar<string>(
        "select receive_delivery($1,$2)",
        [
          randomUUID(),
          JSON.stringify({
            supplier_id: supplier,
            reference: "NF-OPS-GESTOR",
            received_at: new Date(Date.now() - 60_000).toISOString(),
            items: [
              {
                product_id: product,
                variant_id: variant,
                location_id: location,
                quantity: 2,
                unit: "un",
                total_cost: 10,
                expires_on: tomorrow,
                expiry_source: "supplier",
                inspection_notes: "Inspeção sintética do gestor",
              },
            ],
          }),
        ],
      );
      assert.equal(
        await scalar("select created_by from receipts where id=$1", [
          managedReceipt,
        ]),
        manager,
      );
      assert.ok(
        await scalar("select private.receipt_object_allowed($1)", [
          `${managedReceipt}/${manager}/${randomUUID()}.pdf`,
        ]),
      );
      assert.equal(
        await scalar("select private.receipt_object_allowed($1)", [
          `${managedReceipt}/${admin}/${randomUUID()}.pdf`,
        ]),
        false,
      );
      assert.ok(
        (
          await command("finance", "title_create", {
            kind: "payable",
            description: "Despesa sintética do gestor",
            amount: 10,
            competence_on: today,
            due_on: today,
          })
        ).ok,
      );
      const customer = await command("commercial", "customer_create", {
        name: "Cliente sintético do gestor",
      });
      const catalog = await command("commercial", "catalog_save", {
        name: "Apresentação sintética do gestor",
        variant_id: variant,
        unit: "un",
        price: 5,
        active: true,
      });
      const order = await command("commercial", "order_create", {
        customer_id: customer.id,
        items: [{ catalog_id: catalog.id, quantity: 1 }],
      });
      assert.ok(
        (await snapshot("commercial")).orders.some(({ id }) => id === order.id),
      );
      assert.ok(
        (await command("inventory", "count_open", { location_id: location }))
          .ok,
      );

      assert.equal(
        await scalar("select count(*)::int from agent_sessions where id=$1", [
          chat,
        ]),
        0,
      );
      assert.equal(
        await scalar(
          "select count(*)::int from agent_messages where session_id=$1",
          [chat],
        ),
        0,
      );
      assert.equal(
        await scalar("select count(*)::int from support_reports"),
        0,
      );
      assert.equal(
        await scalar(
          "select count(*)::int from audit_events where entity in ('staff_members','operations_staff')",
        ),
        0,
      );
      await assert.rejects(
        db.query("select admin_staff_activity($1)", [collaborator]),
        { code: "42501" },
      );
      await assert.rejects(db.query("select admin_staff_directory()"), {
        code: "42501",
      });

      await user(collaborator);
      assert.equal(await scalar("select can_manage_inventory()"), false);
      assert.equal(
        await scalar("select count(*)::int from receipts where id=$1", [
          managedReceipt,
        ]),
        0,
      );
      await assert.rejects(snapshot("finance"), { code: "42501" });
      await assert.rejects(
        command("staff", "edit_collaborator", {
          user_id: collaborator,
          display_name: "Nome proibido",
        }),
        { code: "42501" },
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
