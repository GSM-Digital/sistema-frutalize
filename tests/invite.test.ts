import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { inviteLandingModel, inviteSubmissionAllowed } from "../src/lib/invite";

const pendingToken = "a".repeat(64);
const usedToken = "b".repeat(64);
const expiredToken = "c".repeat(64);
const unknownToken = "d".repeat(64);

async function bootDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema extensions;
    create table auth.users(
      id uuid primary key,
      deleted_at timestamptz,
      confirmation_token text,
      confirmation_sent_at timestamptz,
      recovery_token text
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
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261226200000_staff_invite_single_use.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261228210000_staff_invite_recovery_tokens.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  return db;
}

async function inspect(db: PGlite, token: string) {
  const result = await db.query<{ inspect_staff_invite: boolean }>(
    "select public.inspect_staff_invite($1) as inspect_staff_invite",
    [token],
  );
  return result.rows[0]?.inspect_staff_invite === true;
}

test("a página do convite só abre o cadastro enquanto o link ainda vale", () => {
  const anonymous = {
    authenticated: false,
    onboardingPending: false,
    role: null,
  } as const;
  const signedIn = {
    authenticated: true,
    onboardingPending: false,
    role: "collaborator" as const,
  };

  const open = inviteLandingModel({
    token: pendingToken,
    inviteOpen: true,
    session: anonymous,
  });
  assert.equal(open.open, true);
  assert.equal(
    inviteSubmissionAllowed({ token: pendingToken, inviteOpen: true }),
    true,
  );

  for (const session of [anonymous, signedIn]) {
    const closed = inviteLandingModel({
      token: usedToken,
      inviteOpen: false,
      session,
    });
    assert.equal(closed.open, false);
    assert.equal(
      inviteSubmissionAllowed({ token: usedToken, inviteOpen: false }),
      false,
    );
    assert.equal(
      closed.nextHref,
      session.authenticated ? "/dashboard" : "/login",
    );
  }

  const invalid = inviteLandingModel({
    token: "abc",
    inviteOpen: true,
    session: anonymous,
  });
  assert.equal(invalid.open, false);
  assert.equal(invalid.nextHref, "/login");
  assert.equal(
    inviteSubmissionAllowed({ token: expiredToken, inviteOpen: false }),
    false,
  );
});

test("convite válido permanece aberto na consulta e fecha depois do cadastro", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const pendingUser = randomUUID();
  const completedUser = randomUUID();
  const expiredUser = randomUUID();

  await db.query(
    `insert into auth.users(id, confirmation_token, confirmation_sent_at)
     values ($1,$2,now()), ($3,'',now()), ($4,$5,now() - interval '2 days')`,
    [pendingUser, pendingToken, completedUser, expiredUser, expiredToken],
  );
  await db.query(
    `insert into staff_members(user_id, display_name, role, onboarding_completed_at)
     values
       ($1,'Pessoa Pendente','collaborator',null),
       ($2,'Pessoa Concluída','collaborator',now()),
       ($3,'Pessoa Expirada','collaborator',null)`,
    [pendingUser, completedUser, expiredUser],
  );

  await db.query("select public.register_staff_invite($1,$2)", [
    pendingUser,
    pendingToken,
  ]);
  await db.query("select public.register_staff_invite($1,$2)", [
    expiredUser,
    expiredToken,
  ]);

  assert.equal(await inspect(db, pendingToken), true);
  assert.equal(
    await inspect(db, pendingToken),
    true,
    "consultar o convite no carregamento da página não pode consumir o token",
  );
  const pendingState = await db.query<{
    accepted_at: string | null;
    completed_at: string | null;
    confirmation_token: string | null;
  }>(
    `select invite.accepted_at, invite.completed_at, users.confirmation_token
     from private.staff_invites invite
     join auth.users users on users.id = invite.user_id
     where invite.user_id = $1`,
    [pendingUser],
  );
  assert.equal(pendingState.rows[0]?.accepted_at, null);
  assert.equal(pendingState.rows[0]?.completed_at, null);
  assert.equal(pendingState.rows[0]?.confirmation_token, pendingToken);

  await db.query("select public.accept_staff_invite($1,$2)", [
    pendingUser,
    pendingToken,
  ]);
  await db.query(
    "update auth.users set confirmation_token = '' where id = $1",
    [pendingUser],
  );
  assert.equal(await inspect(db, pendingToken), false);
  assert.equal(
    inviteSubmissionAllowed({
      token: pendingToken,
      inviteOpen: await inspect(db, pendingToken),
    }),
    false,
  );

  await db.query(
    "update staff_members set onboarding_completed_at = now() where user_id = $1",
    [pendingUser],
  );
  await db.query("select public.complete_staff_invite($1)", [pendingUser]);
  assert.equal(await inspect(db, pendingToken), false);

  await db.query(
    `insert into auth.users(id, confirmation_token) values ($1,$2)`,
    [randomUUID(), usedToken],
  );
  const leftover = await db.query<{ id: string }>(
    "select id from auth.users where confirmation_token = $1",
    [usedToken],
  );
  await db.query(
    `insert into staff_members(user_id, display_name, role, onboarding_completed_at)
     values ($1,'Outra Pessoa','collaborator',now())`,
    [leftover.rows[0].id],
  );
  await db.query("select public.register_staff_invite($1,$2)", [
    leftover.rows[0].id,
    usedToken,
  ]);
  assert.equal(
    await inspect(db, usedToken),
    false,
    "cadastro já concluído bloqueia o link mesmo com sessão ou token residual",
  );

  assert.equal(await inspect(db, unknownToken), false);
  await db.query(
    "update auth.users set confirmation_token = '' where id = $1",
    [expiredUser],
  );
  assert.equal(await inspect(db, expiredToken), false);

  await db.exec("set role anon");
  assert.equal(await inspect(db, pendingToken), false);
  await assert.rejects(() =>
    db.query("select public.register_staff_invite($1,$2)", [
      pendingUser,
      pendingToken,
    ]),
  );
});

test("convite legado ainda não usado continua permitindo o cadastro", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const userId = randomUUID();
  const token = "e".repeat(64);
  await db.query(
    "insert into auth.users(id, confirmation_token) values ($1,$2)",
    [userId, token],
  );
  await db.query(
    `insert into staff_members(user_id, display_name, role)
     values ($1,'Convite Legado','collaborator')`,
    [userId],
  );

  assert.equal(await inspect(db, token), true);
  assert.equal(await inspect(db, token), true);

  await db.query(
    "update auth.users set confirmation_token = '' where id = $1",
    [userId],
  );
  await db.query(
    "update staff_members set onboarding_completed_at = now() where user_id = $1",
    [userId],
  );
  assert.equal(await inspect(db, token), false);
});

test("gerar um novo link invalida o token anterior e aceita o de recuperação", async (t) => {
  const db = await bootDatabase();
  t.after(() => db.close());
  const userId = randomUUID();
  const firstToken = "f".repeat(64);
  const nextToken = "1".repeat(64);
  const recoveryToken = "2".repeat(64);

  await db.query(
    "insert into auth.users(id, confirmation_token) values ($1,$2)",
    [userId, firstToken],
  );
  await db.query(
    `insert into staff_members(user_id, display_name, role)
     values ($1,'Pessoa Pendente','collaborator')`,
    [userId],
  );
  await db.query("select public.register_staff_invite($1,$2)", [
    userId,
    firstToken,
  ]);
  assert.equal(await inspect(db, firstToken), true);

  await db.query(
    "update auth.users set confirmation_token = $2 where id = $1",
    [userId, nextToken],
  );
  await db.query("select public.register_staff_invite($1,$2)", [
    userId,
    nextToken,
  ]);
  assert.equal(await inspect(db, firstToken), false);
  assert.equal(await inspect(db, nextToken), true);

  await db.query(
    `update auth.users
     set confirmation_token = '', recovery_token = $2
     where id = $1`,
    [userId, recoveryToken],
  );
  await db.query("select public.register_staff_invite($1,$2)", [
    userId,
    recoveryToken,
  ]);
  assert.equal(await inspect(db, nextToken), false);
  assert.equal(await inspect(db, recoveryToken), true);

  await db.query(
    "update staff_members set onboarding_completed_at = now() where user_id = $1",
    [userId],
  );
  assert.equal(await inspect(db, recoveryToken), false);
});
