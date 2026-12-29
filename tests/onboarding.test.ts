import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AuthApiError, type UserAttributes } from "@supabase/supabase-js";
import {
  defaultOnboardingProfile,
  inviteToken,
  onboardingPasswordMismatch,
  onboardingProfileFromForm,
  onboardingStepCount,
  onboardingSteps,
  validOnboardingPassword,
  validateOnboardingAnswer,
  validateOnboardingPassword,
} from "../src/lib/onboarding";
import { savePendingOnboardingAuth } from "../src/lib/onboarding-auth";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("o cadastro aceita dados pessoais e ignora a função, o setor e o perfil do formulário", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ...defaultOnboardingProfile("Daniela Souza de Oliveira"),
    email: "daniela@example.invalid",
    phone: "(62) 99999-1234",
    birth_date: "1996-02-29",
    job_title: "Função enviada pela pessoa",
    department: "Setor enviado pela pessoa",
    role: "admin",
    user_id: "outro-usuario",
  }))
    form.set(key, value);
  const result = onboardingProfileFromForm(form);
  assert.ok(result.success);
  assert.deepEqual(result.data, {
    first_name: "Daniela",
    last_name: "Souza de Oliveira",
    email: "daniela@example.invalid",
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

test("o primeiro acesso guiado pede senha e confirmação na mesma etapa", () => {
  assert.equal(onboardingStepCount, 6);
  assert.equal(onboardingSteps.length, 6);
  assert.deepEqual(
    onboardingSteps.map((step) => step.field),
    ["first_name", "last_name", "email", "phone", "birth_date", "password"],
  );
  assert.equal(onboardingSteps.at(-1)?.field, "password");
  assert.equal(
    onboardingSteps.filter((step) => step.field === "password").length,
    1,
  );
  assert.equal(validateOnboardingPassword("Exemplo1!", "Exemplo1!"), null);
  assert.equal(
    validateOnboardingPassword("1234567", "1234567"),
    "Mínimo de 8 caracteres.",
  );
  assert.equal(
    validateOnboardingPassword("Exemplo1!", "OutraSenha"),
    onboardingPasswordMismatch,
  );
  assert.equal(onboardingPasswordMismatch, "As senhas estão diferentes.");

  const wizard = source("src/components/onboarding/wizard.tsx");
  assert.match(wizard, /Etapa \{step \+ 1\} de \{questions\.length\}/);
  assert.match(wizard, /onboardingPasswordStep\.label/);
  assert.match(wizard, /onboardingPasswordStep\.confirmationLabel/);
  assert.match(wizard, /id="onboarding-confirmation"/);
  assert.match(wizard, /validateOnboardingPassword/);
  assert.doesNotMatch(wizard, /Digite a mesma senha mais uma vez/);
  assert.doesNotMatch(wizard, /credentialQuestions/);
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

test("exige nome, sobrenome, e-mail válido, telefone válido e data de nascimento válida", () => {
  const valid = {
    first_name: "Daniela",
    last_name: "Souza",
    email: "daniela@example.invalid",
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

test("valida o e-mail do primeiro acesso com mensagem específica e normaliza", () => {
  for (const invalid of [
    "",
    "   ",
    "daniela",
    "daniela@",
    "@example.com",
    "daniela@example",
    "daniela example@example.com",
  ])
    assert.equal(
      validateOnboardingAnswer("email", invalid),
      "Informe um e-mail válido, no formato nome@empresa.com.",
      invalid,
    );
  assert.equal(
    validateOnboardingAnswer("email", "  Daniela@Example.Invalid "),
    null,
  );
  const form = new FormData();
  for (const [key, value] of Object.entries({
    first_name: "Daniela",
    last_name: "Souza",
    email: "  Daniela@Example.Invalid ",
    phone: "(62) 99999-1234",
    birth_date: "1996-02-29",
  }))
    form.set(key, value);
  const parsed = onboardingProfileFromForm(form);
  assert.ok(parsed.success);
  assert.equal(parsed.data.email, "daniela@example.invalid");

  const wizard = source("src/components/onboarding/wizard.tsx");
  assert.match(wizard, /email,\n\s+password/);
  assert.match(wizard, /answerKey === "email"\s*\? "email"/);
  const actions = source("src/app/primeiro-acesso/actions.ts");
  assert.match(actions, /applyOnboardingEmail\(provider\.auth\.admin/);
  assert.match(actions, /onboardingEmailTaken/);
});
