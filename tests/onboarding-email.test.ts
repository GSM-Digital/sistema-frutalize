import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyOnboardingEmail,
  type OnboardingEmailAdmin,
  type OnboardingEmailUser,
} from "../src/lib/onboarding-email";

function fakeAdmin(
  users: OnboardingEmailUser[],
  options: { updateError?: { code?: string; message?: string } } = {},
) {
  const updates: { id: string; email: string; email_confirm: boolean }[] = [];
  const admin: OnboardingEmailAdmin = {
    async listUsers({ page, perPage }) {
      const start = (page - 1) * perPage;
      const slice = users.slice(start, start + perPage);
      return {
        data: {
          users: slice,
          nextPage: start + perPage < users.length ? page + 1 : null,
        },
        error: null,
      };
    },
    async updateUserById(id, attributes) {
      updates.push({ id, ...attributes });
      if (options.updateError)
        return { data: { user: null }, error: options.updateError };
      const user = users.find((item) => item.id === id) ?? null;
      if (user) user.email = attributes.email;
      return { data: { user }, error: null };
    },
  };
  return { admin, updates };
}

test("troca o e-mail no login quando a pessoa corrige o e-mail do convite", async () => {
  const users = [
    { id: "convidada", email: "convite@example.invalid" },
    { id: "outra", email: "outra@example.invalid" },
  ];
  const { admin, updates } = fakeAdmin(users);
  const result = await applyOnboardingEmail(admin, {
    userId: "convidada",
    currentEmail: "convite@example.invalid",
    nextEmail: "  Corrigido@Example.Invalid ",
  });
  assert.deepEqual(result, {
    ok: true,
    email: "corrigido@example.invalid",
    changed: true,
  });
  assert.deepEqual(updates, [
    {
      id: "convidada",
      email: "corrigido@example.invalid",
      email_confirm: true,
    },
  ]);
  assert.equal(users[0].email, "corrigido@example.invalid");
});

test("não mexe no login quando o e-mail continua igual ao do convite", async () => {
  const { admin, updates } = fakeAdmin([
    { id: "convidada", email: "convite@example.invalid" },
  ]);
  const result = await applyOnboardingEmail(admin, {
    userId: "convidada",
    currentEmail: "Convite@Example.Invalid",
    nextEmail: "convite@example.invalid",
  });
  assert.deepEqual(result, {
    ok: true,
    email: "convite@example.invalid",
    changed: false,
  });
  assert.equal(updates.length, 0);
});

test("recusa e-mail já usado por outra conta, inclusive em outra página", async () => {
  const users: OnboardingEmailUser[] = [
    { id: "convidada", email: "convite@example.invalid" },
  ];
  for (let i = 0; i < 1000; i += 1)
    users.push({ id: `u${i}`, email: `pessoa${i}@example.invalid` });
  users.push({ id: "dona", email: "ocupado@example.invalid" });
  users.push({
    id: "pendente",
    email: "pendente@example.invalid",
    new_email: "aguardando@example.invalid",
  });
  const { admin, updates } = fakeAdmin(users);
  for (const nextEmail of [
    "OCUPADO@example.invalid",
    "aguardando@example.invalid",
  ]) {
    const result = await applyOnboardingEmail(admin, {
      userId: "convidada",
      currentEmail: "convite@example.invalid",
      nextEmail,
    });
    assert.deepEqual(result, { ok: false, reason: "taken" }, nextEmail);
  }
  assert.equal(updates.length, 0);
});

test("trata a recusa de duplicado do Auth e falhas de consulta", async () => {
  const duplicate = fakeAdmin(
    [{ id: "convidada", email: "convite@example.invalid" }],
    {
      updateError: {
        code: "email_exists",
        message: "A user with this email address has already been registered",
      },
    },
  );
  assert.deepEqual(
    await applyOnboardingEmail(duplicate.admin, {
      userId: "convidada",
      currentEmail: "convite@example.invalid",
      nextEmail: "novo@example.invalid",
    }),
    { ok: false, reason: "taken" },
  );

  const broken: OnboardingEmailAdmin = {
    async listUsers() {
      return { data: { users: [] }, error: { message: "indisponível" } };
    },
    async updateUserById() {
      throw new Error("não deveria atualizar");
    },
  };
  assert.deepEqual(
    await applyOnboardingEmail(broken, {
      userId: "convidada",
      currentEmail: "convite@example.invalid",
      nextEmail: "novo@example.invalid",
    }),
    { ok: false, reason: "unavailable" },
  );
});

test("permite manter o próprio e-mail mesmo que ele apareça na lista", async () => {
  const { admin, updates } = fakeAdmin([
    { id: "convidada", email: "convite@example.invalid" },
  ]);
  const result = await applyOnboardingEmail(admin, {
    userId: "convidada",
    currentEmail: "",
    nextEmail: "convite@example.invalid",
  });
  assert.equal(result.ok, true);
  assert.equal(updates.length, 1);
});
