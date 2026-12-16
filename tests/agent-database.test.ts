import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

type Result = {
  ok: boolean;
  status: string;
  error?: string;
  result?: Record<string, string>;
};

test("agent proposals stay pending, confirm idempotently and audit the agent channel", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions;
    create table auth.users(
      id uuid primary key,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      last_sign_in_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function extensions.gen_salt(text,integer default 6) returns text language sql volatile as $$ select 'test'||md5(random()::text) $$;
    create function extensions.crypt(value text,salt text) returns text language sql immutable as $$ select split_part(salt,'$',1)||'$'||md5(value||split_part(salt,'$',1)) $$;
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;`);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const sql = (await readFile(new URL(file, migrations), "utf8")).replace(
      "create extension if not exists pgcrypto with schema extensions;",
      "",
    );
    await db.exec(sql);
  }

  const [admin, helper, outsider] = [randomUUID(), randomUUID(), randomUUID()];
  const product = randomUUID(),
    variant = randomUUID(),
    supplier = randomUUID();
  const category = (
    await db.query<{ id: string }>(
      "select id from categories where name='Frutas recebidas'",
    )
  ).rows[0].id;
  const location = (
    await db.query<{ id: string }>(
      "select id from storage_locations where name='Freezer 1'",
    )
  ).rows[0].id;
  await db.query("insert into auth.users(id) select unnest($1::uuid[])", [
    [admin, helper, outsider],
  ]);
  await db.query(
    `insert into staff_members(user_id,display_name,role)
    values($1,'Admin Agente','admin'),($2,'Colaborador Agente','collaborator')`,
    [admin, helper],
  );
  await db.query(
    "insert into products(id,category_id,name,requires_expiry) values($1,$2,'Goiaba Fictícia',true)",
    [product, category],
  );
  await db.query(
    "insert into item_variants(id,product_id,sku,name,is_default) values($1,$2,'AG-GOI','Padrão',true)",
    [variant, product],
  );
  await db.query(
    "insert into suppliers(id,name) values($1,'Sítio Exemplo Fictício')",
    [supplier],
  );

  async function user(id: string | null) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      id ?? "",
    ]);
    await db.exec(`set role ${id ? "authenticated" : "anon"}`);
  }
  const expires = new Date(Date.now() + 10 * 86400000)
    .toISOString()
    .slice(0, 10);
  const delivery = {
    supplier_id: supplier,
    reference: "NF-FICTICIA-1",
    received_at: new Date(Date.now() - 60000).toISOString(),
    items: [
      {
        variant_id: variant,
        location_id: location,
        quantity: 10,
        unit: "kg",
        net_weight_kg: "",
        total_cost: 100,
        expires_on: expires,
        expiry_source: "supplier",
        manufactured_on: "",
        supplier_lot: "",
        inspection_notes: "Conferido pelo usuário no recebimento",
      },
    ],
  };
  async function propose(tool: string, args: unknown, session: string | null) {
    return (
      await db.query<{ r: { id: string; request_id: string; status: string } }>(
        "select agent_propose_action($1,$2,$3,$4) as r",
        [
          session,
          tool,
          JSON.stringify(args),
          JSON.stringify({ title: "teste" }),
        ],
      )
    ).rows[0].r;
  }
  async function confirm(id: string, pin: string | null = null) {
    return (
      await db.query<{ r: Result }>("select agent_confirm_action($1,$2) as r", [
        id,
        pin,
      ])
    ).rows[0].r;
  }

  // Sessões e mensagens: RLS estrita por usuário.
  await user(admin);
  const session = (
    await db.query<{ id: string }>(
      "insert into agent_sessions(title) values('Recebimento') returning id",
    )
  ).rows[0].id;
  await db.query(
    "insert into agent_messages(session_id,role,content) values($1,'user',$2)",
    [session, JSON.stringify({ text: "adiciona 10 kg de goiaba" })],
  );
  await user(helper);
  assert.equal(
    (await db.query("select * from agent_sessions")).rows.length,
    0,
    "um usuário não vê conversas de outro",
  );
  assert.equal((await db.query("select * from agent_messages")).rows.length, 0);
  await assert.rejects(() =>
    db.query(
      "insert into agent_messages(session_id,role,content) values($1,'user','{}')",
      [session],
    ),
  );
  await user(outsider);
  await assert.rejects(() =>
    db.query("insert into agent_sessions(title) values('Intruso')"),
  );
  await user(null);
  await assert.rejects(() => db.query("select * from agent_actions"));

  // Permissões: colaborador não propõe recebimento; PIN nunca entra na proposta.
  await user(helper);
  await assert.rejects(
    () => propose("receive_delivery", delivery, null),
    /permite/,
  );
  await assert.rejects(
    () =>
      propose(
        "preparation_start",
        { lotId: randomUUID(), quantity: 1, pin: "1234" },
        null,
      ),
    /PIN/,
  );
  await user(admin);
  await assert.rejects(() => propose("sql_livre", {}, null), /não reconhecida/);

  // Proposta pendente não executa nada.
  const proposal = await propose("receive_delivery", delivery, session);
  assert.equal(proposal.status, "pending");
  await db.exec("reset role");
  assert.equal(
    (await db.query("select * from receipts")).rows.length,
    0,
    "a proposta não cria recebimento antes da confirmação",
  );
  await user(admin);
  assert.equal(
    (await db.query("select * from agent_actions where status='pending'")).rows
      .length,
    1,
  );
  await user(helper);
  assert.equal((await db.query("select * from agent_actions")).rows.length, 0);
  await assert.rejects(() => confirm(proposal.id), /não encontrada/);
  await assert.rejects(() =>
    db.query("update agent_actions set status='confirmed'"),
  );

  // Confirmação idempotente.
  await user(admin);
  await assert.rejects(() => confirm(proposal.id, "1234"), /não usa PIN/);
  const first = await confirm(proposal.id);
  assert.equal(first.ok, true);
  assert.equal(first.status, "confirmed");
  const second = await confirm(proposal.id);
  assert.deepEqual(second, first);
  await db.exec("reset role");
  const receipts = await db.query<{ id: string; request_id: string }>(
    "select id,request_id from receipts",
  );
  assert.equal(receipts.rows.length, 1);
  assert.equal(receipts.rows[0].request_id, proposal.request_id);
  assert.equal(receipts.rows[0].id, first.result?.receipt_id);
  const lots = await db.query<{ quantity: string; total_cost: string }>(
    "select quantity,total_cost from lots where receipt_id=$1",
    [receipts.rows[0].id],
  );
  assert.equal(lots.rows.length, 1);
  assert.equal(Number(lots.rows[0].quantity), 10);
  assert.equal(Number(lots.rows[0].total_cost), 100);

  // Auditoria: a RPC de negócio e a confirmação ficam marcadas como 'agent'.
  const audit = await db.query<{
    entity: string;
    channel: string;
    agent_run_id: string;
  }>(
    "select entity,channel,agent_run_id from audit_events where agent_run_id=$1 order by entity",
    [proposal.id],
  );
  assert.deepEqual(
    audit.rows.map((row) => [row.entity, row.channel]),
    [
      ["agent_actions", "agent"],
      ["receipts", "agent"],
    ],
  );
  const appAudit = await db.query<{ channel: string }>(
    "select distinct channel from audit_events where agent_run_id is null",
  );
  assert.deepEqual(
    appAudit.rows.map((row) => row.channel),
    ["app"],
    "auditoria fora do agente continua no canal app",
  );

  // Movimentação: proposta pendente, falha registrada, cancelamento registrado.
  await user(admin);
  const lotId = (
    await db.query<{ id: string }>("select id from lots where receipt_id=$1", [
      receipts.rows[0].id,
    ])
  ).rows[0].id;
  const tooMuch = await propose(
    "move_stock",
    { lot_id: lotId, kind: "loss", quantity: 99, reason: "Perda operacional" },
    session,
  );
  const failed = await confirm(tooMuch.id);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, "failed");
  assert.match(failed.error ?? "", /Saldo insuficiente/);
  const loss = await propose(
    "move_stock",
    { lot_id: lotId, kind: "loss", quantity: 2, reason: "Perda operacional" },
    session,
  );
  const cancelled = (
    await db.query<{ r: Result }>("select agent_cancel_action($1,$2) as r", [
      loss.id,
      "Usuário desistiu",
    ])
  ).rows[0].r;
  assert.equal(cancelled.status, "cancelled");
  const afterCancel = await confirm(loss.id);
  assert.equal(afterCancel.ok, false);
  assert.equal(afterCancel.status, "cancelled");
  const statuses = await db.query<{ status: string; error: string | null }>(
    "select status,error from agent_actions where tool='move_stock' order by created_at",
  );
  assert.deepEqual(statuses.rows.map((row) => row.status).sort(), [
    "cancelled",
    "failed",
  ]);
  await db.exec("reset role");
  assert.equal(
    Number(
      (
        await db.query<{ quantity: string }>(
          "select quantity from lots where id=$1",
          [lotId],
        )
      ).rows[0].quantity,
    ),
    10,
    "falha e cancelamento não mexem no saldo",
  );

  // Preparo: sem PIN a proposta continua pendente.
  await user(admin);
  const prep = await propose(
    "preparation_start",
    { lotId, quantity: 1 },
    session,
  );
  const noPin = await confirm(prep.id);
  assert.equal(noPin.ok, false);
  assert.equal(noPin.status, "pending");
  // Modo livre (AGENT_REQUIRE_CONFIRMATION=false): execução direta auditada.
  async function execute(tool: string, args: unknown) {
    return (
      await db.query<{ r: Result & { id: string; request_id: string } }>(
        "select agent_execute_action($1,$2,$3,$4) as r",
        [
          session,
          tool,
          JSON.stringify(args),
          JSON.stringify({ title: "direto" }),
        ],
      )
    ).rows[0].r;
  }
  await user(helper);
  await assert.rejects(
    () =>
      db.query("select agent_execute_action(null,'receive_delivery',$1,'{}')", [
        JSON.stringify(delivery),
      ]),
    /permite/,
  );
  await user(admin);
  const direct = await execute("receive_delivery", {
    ...delivery,
    reference: "NF-FICTICIA-2",
  });
  assert.equal(direct.ok, true);
  assert.equal(direct.status, "confirmed");
  const repeated = await confirm(direct.id);
  assert.deepEqual(repeated.result, direct.result, "repetir não duplica");
  const supplierDirect = await execute("save_catalog", {
    entity: "suppliers",
    values: { name: "Fornecedor Fictício Direto" },
    reason: "Cadastro de teste pelo agente",
  });
  assert.equal(supplierDirect.ok, true);
  const prepDirect = await execute("preparation_start", { lotId, quantity: 1 });
  assert.equal(prepDirect.status, "pending", "preparo sem PIN não executa");
  await db.exec("reset role");
  const directRows = await db.query<{
    tool: string;
    status: string;
    execution_mode: string;
  }>(
    "select tool,status,execution_mode from agent_actions where execution_mode='direct' order by created_at",
  );
  assert.deepEqual(
    directRows.rows.map((row) => [row.tool, row.status]),
    [
      ["receive_delivery", "confirmed"],
      ["save_catalog", "confirmed"],
      ["preparation_start", "pending"],
    ],
  );
  assert.equal(
    (await db.query("select * from receipts where reference='NF-FICTICIA-2'"))
      .rows.length,
    1,
  );
  const directAudit = await db.query<{ entity: string; channel: string }>(
    "select entity,channel from audit_events where agent_run_id=any($1::uuid[]) order by entity",
    [[direct.id, supplierDirect.id]],
  );
  assert.deepEqual(
    directAudit.rows.map((row) => [row.entity, row.channel]),
    [
      ["agent_actions", "agent"],
      ["agent_actions", "agent"],
      ["receipts", "agent"],
      ["suppliers", "agent"],
    ],
  );

  await t.test(
    "rotinas seguem o horário de Brasília e os avisos pertencem ao dono",
    async () => {
      await db.query(
        "update staff_members set onboarding_completed_at=now() where user_id=any($1::uuid[])",
        [[admin, helper]],
      );
      const weeklyNext = await db.query<{ next: string }>(
        "select private.next_agent_reminder('2027-01-04','09:30','{2,5}','2027-01-04T23:00:00Z')::text as next",
      );
      assert.equal(
        new Date(weeklyNext.rows[0].next).toISOString(),
        "2027-01-05T12:30:00.000Z",
      );
      const [daily, once, paused] = [randomUUID(), randomUUID(), randomUUID()];
      await user(helper);
      await db.query(
        `insert into agent_reminders (id,title,starts_on,local_time,weekdays) values
        ($1,'Pessoal diário',(now() at time zone 'America/Sao_Paulo')::date + 1,'08:00','{1,2,3,4,5,6,7}'),
        ($2,'Pessoal avulso',(now() at time zone 'America/Sao_Paulo')::date + 1,'09:30','{}'),
        ($3,'Pessoal pausado',(now() at time zone 'America/Sao_Paulo')::date + 1,'10:00','{}')`,
        [daily, once, paused],
      );
      await db.query("update agent_reminders set status='paused' where id=$1", [
        paused,
      ]);
      await assert.rejects(
        () =>
          db.query(
            "insert into agent_reminders(title,starts_on,local_time) values ('Antigo', '2000-01-01', '09:30')",
          ),
        /horário futuros/,
      );
      await assert.rejects(
        () => db.query("select private.deliver_agent_reminders()"),
        /permission denied/,
      );
      await user(admin);
      assert.equal(
        (await db.query("select id from agent_reminders")).rows.length,
        0,
      );
      assert.equal(
        (
          await db.query(
            "delete from agent_reminders where id=$1 returning id",
            [daily],
          )
        ).rows.length,
        0,
      );

      await db.exec("reset role");
      const delivered = (
        await db.query<{ at: string }>(
          "select next_run_at::text as at from agent_reminders where id=$1",
          [once],
        )
      ).rows[0].at;
      const run = () =>
        db.query<{ count: number }>(
          "select private.deliver_agent_reminders($1) as count",
          [delivered],
        );
      assert.equal((await run()).rows[0].count, 2);
      assert.equal((await run()).rows[0].count, 0);

      await user(admin);
      assert.equal(
        (await db.query("select id from agent_reminder_deliveries")).rows
          .length,
        0,
      );
      await user(helper);
      const deliveries = await db.query<{ title: string }>(
        "select title from agent_reminder_deliveries order by scheduled_for",
      );
      assert.deepEqual(
        deliveries.rows.map(({ title }) => title),
        ["Pessoal diário", "Pessoal avulso"],
      );
      const onceDelivery = (
        await db.query<{ id: string }>(
          "select id from agent_reminder_deliveries where reminder_id=$1",
          [once],
        )
      ).rows[0].id;
      const snooze = () =>
        db.query(
          `update agent_reminder_deliveries set snoozed_until = $2::timestamptz + interval '10 minutes'
         where id=$1 and read_at is null and scheduled_for <= $2
           and coalesce(snoozed_until, scheduled_for) <= $2 returning id`,
          [onceDelivery, delivered],
        );
      await user(admin);
      assert.equal((await snooze()).rows.length, 0);
      await user(helper);
      assert.deepEqual((await snooze()).rows, [{ id: onceDelivery }]);
      assert.equal((await snooze()).rows.length, 0);
      const popupAt = (minutes: number) =>
        db.query(
          `select id from agent_reminder_deliveries where id=$1 and read_at is null
           and birthday_on is null and scheduled_for <= $2::timestamptz
           and coalesce(snoozed_until, scheduled_for) <= $2::timestamptz`,
          [
            onceDelivery,
            new Date(Date.parse(delivered) + minutes * 60_000).toISOString(),
          ],
        );
      assert.equal((await popupAt(9)).rows.length, 0);
      assert.deepEqual((await popupAt(10)).rows, [{ id: onceDelivery }]);
      await db.query(
        "update agent_reminder_deliveries set read_at=now() where id=$1",
        [onceDelivery],
      );
      assert.equal((await popupAt(10)).rows.length, 0);
      assert.equal(
        (
          await db.query(
            "select id from agent_reminder_deliveries where read_at is null",
          )
        ).rows.length,
        1,
      );
      const reminders = await db.query<{
        id: string;
        status: string;
        next_run_at: Date | null;
      }>("select id,status,next_run_at from agent_reminders");
      assert.equal(
        reminders.rows.find(({ id }) => id === once)?.status,
        "completed",
      );
      assert.equal(
        reminders.rows.find(({ id }) => id === paused)?.next_run_at,
        null,
      );
      assert.ok(
        Number(reminders.rows.find(({ id }) => id === daily)?.next_run_at) >
          Date.parse(delivered),
      );
      assert.equal(
        (
          await db.query(
            "update agent_reminder_deliveries set read_at=now() returning id",
          )
        ).rows.length,
        2,
      );
    },
  );

  await t.test(
    "avisos de aniversário são únicos e a atividade é exclusiva de administradores",
    async () => {
      await db.exec("reset role");
      await db.query(
        "update staff_members set onboarding_completed_at=now() where user_id in ($1,$2)",
        [admin, helper],
      );
      await db.query(
        "update auth.users set raw_user_meta_data=$2, last_sign_in_at='2026-02-27T14:00:00Z' where id=$1",
        [helper, { birth_date: "2000-02-29" }],
      );
      const runBirthday = async (date: string) =>
        (
          await db.query<{ count: number }>(
            "select private.deliver_staff_birthdays($1) as count",
            [date],
          )
        ).rows[0].count;
      assert.equal(await runBirthday("2026-02-28T10:59:00Z"), 0);
      assert.equal(await runBirthday("2026-02-28T11:00:00Z"), 2);
      assert.equal(await runBirthday("2026-02-28T12:00:00Z"), 0);
      assert.equal(await runBirthday("2026-03-01T11:00:00Z"), 0);

      const ownDelivery =
        "select title from agent_reminder_deliveries where birthday_on is not null";
      await user(helper);
      assert.deepEqual((await db.query(ownDelivery)).rows, [
        { title: "Feliz aniversário, Colaborador Agente!" },
      ]);
      const greetings = await db.query<{
        content: { text: string; localOnly: boolean };
      }>(
        "select content from agent_messages where user_id=$1 and content->>'standalone'='true'",
        [helper],
      );
      assert.equal(greetings.rows.length, 1);
      assert.equal(greetings.rows[0].content.localOnly, true);
      assert.match(
        greetings.rows[0].content.text,
        /^Feliz aniversário, Colaborador Agente!/,
      );
      await db.query("select record_staff_presence()");
      await assert.rejects(
        () => db.query("select admin_staff_activity($1)", [admin]),
        { code: "42501" },
      );

      await user(admin);
      assert.deepEqual((await db.query(ownDelivery)).rows, [
        { title: "Hoje é aniversário de Colaborador Agente." },
      ]);
      const activity = (
        await db.query<{
          activity: { last_used_at: string; events: unknown[] };
        }>("select admin_staff_activity($1) as activity", [helper])
      ).rows[0].activity;
      assert.ok(Date.now() - Date.parse(activity.last_used_at) < 60_000);
      assert.ok(Array.isArray(activity.events));
    },
  );
});

test("synthetic demo seed applies twice without real data", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function extensions.gen_salt(text,integer default 6) returns text language sql volatile as $$ select 'test'||md5(random()::text) $$;
    create function extensions.crypt(value text,salt text) returns text language sql immutable as $$ select split_part(salt,'$',1)||'$'||md5(value||split_part(salt,'$',1)) $$;
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;`);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await db.exec(
      (await readFile(new URL(file, migrations), "utf8")).replace(
        "create extension if not exists pgcrypto with schema extensions;",
        "",
      ),
    );
  const seed = await readFile(
    new URL("../supabase/seeds/agent_demo_seed.sql", import.meta.url),
    "utf8",
  );
  await assert.rejects(() => db.exec(seed), /administrador/);
  const admin = randomUUID();
  await db.query("insert into auth.users(id) values($1)", [admin]);
  await db.query(
    "insert into staff_members(user_id,display_name,role) values($1,'Admin Demo','admin')",
    [admin],
  );
  await db.exec(seed);
  await db.exec(seed);
  const lots = await db.query<{ code: string }>(
    "select code from lots where code like 'DEMO-%' order by code",
  );
  assert.equal(lots.rows.length, 6);
  const suppliers = await db.query<{ name: string }>(
    "select name from suppliers",
  );
  assert.ok(suppliers.rows.every((row) => row.name.startsWith("DEMO ")));
});
