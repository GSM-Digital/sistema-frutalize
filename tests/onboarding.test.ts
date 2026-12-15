import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultOnboardingProfile,
  inviteToken,
  onboardingProfileFromForm,
  validOnboardingPassword,
  validateOnboardingAnswer,
} from "../src/lib/onboarding";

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
  assert.equal(validOnboardingPassword("Exemplo1!"), true);
  for (const password of [
    "exemplo1!",
    "EXEMPLO1!",
    "Exemplo!!",
    "Exemplo12",
    "Ax1!",
    "Exemplo1!".repeat(15),
  ])
    assert.equal(validOnboardingPassword(password), false);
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
  assert.ok(validateOnboardingAnswer("birth_date", "1995-02-29"));
  assert.ok(validateOnboardingAnswer("birth_date", "9999-01-01"));
  assert.equal(validateOnboardingAnswer("birth_date", "1996-02-29"), null);
  assert.equal(inviteToken.safeParse("abc").success, false);
  assert.equal(inviteToken.safeParse("a".repeat(64)).success, true);
});
