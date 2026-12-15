import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultOnboardingProfile,
  inviteToken,
  onboardingProfileFromForm,
  validateOnboardingAnswer,
} from "../src/lib/onboarding";

test("o cadastro usa o nome confirmado e ignora papel, e-mail e usuário vindos do formulário", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ...defaultOnboardingProfile("Daniela Souza de Oliveira"),
    phone: "(62) 99999-1234",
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
    job_title: "",
    department: "",
    age: "",
  });
});

test("valida nome e sobrenome e mantém as informações complementares opcionais", () => {
  assert.ok(validateOnboardingAnswer("last_name", " "));
  assert.ok(validateOnboardingAnswer("phone", "ligar amanhã"));
  assert.ok(validateOnboardingAnswer("age", "160"));
  assert.equal(validateOnboardingAnswer("age", ""), null);
  assert.equal(validateOnboardingAnswer("age", "28"), null);
  assert.equal(inviteToken.safeParse("abc").success, false);
  assert.equal(inviteToken.safeParse("a".repeat(64)).success, true);
});
