import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthApiError, type UserAttributes } from "@supabase/supabase-js";
import {
  defaultOnboardingProfile,
  inviteToken,
  onboardingProfileFromForm,
  validOnboardingPassword,
  validateOnboardingAnswer,
} from "../src/lib/onboarding";
import { savePendingOnboardingAuth } from "../src/lib/onboarding-auth";

test("o cadastro aceita dados pessoais e ignora a função, o setor e o perfil do formulário", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ...defaultOnboardingProfile("Daniela Souza de Oliveira"),
    phone: "(62) 99999-1234",
    birth_date: "1996-02-29",
    job_title: "Função enviada pela pessoa",
    department: "Setor enviado pela pessoa",
    role: "admin",
    email: "outra-pessoa@example.invalid",
    user_id: "outro-usuario",
  }))
    form.set(key, value);
  const result = onboardingProfileFromForm(form);
  assert.ok(result.success);
  assert.deepEqual(result.data, {
    first_name: "Daniela",
    last_name: "Souza de Oliveira",
    phone: "(62) 99999-1234",
    birth_date: "1996-02-29",
  });
});

test("usa a mesma regra de senha na etapa guiada e no servidor", () => {
  assert.equal(validOnboardingPassword("12345678"), true);
  assert.equal(validOnboardingPassword("abcdefgh"), true);
  assert.equal(validOnboardingPassword("Exemplo1!"), true);
  for (const password of ["1234567", "abcdefg", "a".repeat(129)])
    assert.equal(validOnboardingPassword(password), false);
});

test("retoma o primeiro acesso com a senha já gravada e termina de salvar o perfil", async () => {
  const data = {
    ...defaultOnboardingProfile("Daniela Souza"),
    display_name: "Daniela Souza",
    phone: "(62) 99999-1234",
    birth_date: "1996-02-29",
  };
  const calls: UserAttributes[] = [];
  const auth = {
    async updateUser(attributes: UserAttributes) {
      calls.push(attributes);
      return {
        error: attributes.password
          ? new AuthApiError("Senha já gravada", 422, "same_password")
          : null,
      };
    },
  };

  const password = "Exemplo1!";
  assert.equal(
    (await savePendingOnboardingAuth(auth, password, data)).error,
    null,
  );
  assert.deepEqual(calls, [{ password, data }, { data }]);
});

test("preserva falhas de senha e de gravação do perfil no primeiro acesso", async () => {
  const data = {
    ...defaultOnboardingProfile("Daniela Souza"),
    display_name: "Daniela Souza",
  };
  const weakPassword = new AuthApiError("Senha fraca", 422, "weak_password");
  const writeFailure = new AuthApiError(
    "Serviço indisponível",
    503,
    "unexpected_failure",
  );
  const samePassword = new AuthApiError(
    "Senha já gravada",
    422,
    "same_password",
  );

  for (const [firstError, expectedError, expectedCalls] of [
    [weakPassword, weakPassword, 1],
    [samePassword, writeFailure, 2],
  ] as const) {
    let calls = 0;
    const auth = {
      async updateUser() {
        calls += 1;
        return { error: calls === 1 ? firstError : writeFailure };
      },
    };
    assert.equal(
      (await savePendingOnboardingAuth(auth, "Exemplo1!", data)).error,
      expectedError,
    );
    assert.equal(calls, expectedCalls);
  }
});

test("exige nome, sobrenome, telefone válido e data de nascimento válida", () => {
  const valid = {
    first_name: "Daniela",
    last_name: "Souza",
    phone: "(62) 99999-1234",
    birth_date: "1996-02-29",
  };
  for (const field of Object.keys(valid)) {
    const form = new FormData();
    for (const [key, value] of Object.entries(valid))
      if (key !== field) form.set(key, value);
    assert.equal(onboardingProfileFromForm(form).success, false, field);
  }
  assert.ok(validateOnboardingAnswer("last_name", " "));
  assert.ok(validateOnboardingAnswer("phone", "ligar amanhã"));
  assert.ok(validateOnboardingAnswer("phone", "9999-1234"));
  assert.equal(validateOnboardingAnswer("phone", "62999991234"), null);
  assert.ok(validateOnboardingAnswer("birth_date", "1995-02-29"));
  assert.ok(validateOnboardingAnswer("birth_date", "9999-01-01"));
  assert.equal(validateOnboardingAnswer("birth_date", "1996-02-29"), null);
  assert.equal(inviteToken.safeParse("abc").success, false);
  assert.equal(inviteToken.safeParse("a".repeat(64)).success, true);
});
