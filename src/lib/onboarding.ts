import { z } from "zod";
import {
  formatPhone,
  isPlausibleBirthDate,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
} from "./formatters";
import { businessDate } from "./inventory/validation";
import { passwordHelp, validPassword } from "./password";

export const invitePath = "/primeiro-acesso/convite";
export const inviteToken = z.string().regex(/^[a-z0-9_-]{32,160}$/i);

export const onboardingPasswordHelp = passwordHelp;
export const validOnboardingPassword = validPassword;
export const onboardingPasswordMismatch = "As senhas estão diferentes.";

export const onboardingQuestions = [
  {
    field: "first_name",
    label: "Nome",
    prompt: "Qual é o seu nome?",
    maxLength: 59,
  },
  {
    field: "last_name",
    label: "Sobrenome",
    prompt: "E o seu sobrenome?",
    maxLength: 60,
  },
  {
    field: "email",
    label: "E-mail",
    prompt: "Confirme o seu e-mail. Se estiver errado, é só corrigir.",
    maxLength: 254,
  },
  {
    field: "phone",
    label: "Telefone ou WhatsApp",
    prompt: "Qual telefone a equipe pode usar para falar com você?",
    maxLength: 15,
  },
  {
    field: "birth_date",
    label: "Data de nascimento",
    prompt: "Qual é a sua data de nascimento?",
    maxLength: 10,
  },
] as const;

export const onboardingPasswordStep = {
  field: "password",
  label: "Senha",
  confirmationLabel: "Confirmar senha",
  prompt: "Crie a senha que você vai usar para entrar.",
  help: onboardingPasswordHelp,
  secret: true,
  maxLength: 128,
} as const;

export const onboardingSteps = [
  ...onboardingQuestions,
  onboardingPasswordStep,
] as const;

export const onboardingStepCount = onboardingSteps.length;

export function validateOnboardingPassword(
  password: string,
  confirmation: string,
) {
  if (!validOnboardingPassword(password)) return onboardingPasswordHelp;
  if (password !== confirmation) return onboardingPasswordMismatch;
  return null;
}

export const onboardingEmailInvalid =
  "Informe um e-mail válido, no formato nome@empresa.com.";
export const onboardingEmailTaken =
  "Este e-mail já está em uso por outra conta. Confira o endereço ou informe outro e-mail.";

export const onboardingBirthDate = z.iso
  .date("Informe uma data de nascimento válida.")
  .refine(
    (value) => isPlausibleBirthDate(value, businessDate()),
    "Informe uma data de nascimento válida, até hoje.",
  );

const profileFields = {
  first_name: z.string().trim().min(1, "Informe seu nome.").max(59),
  last_name: z.string().trim().min(1, "Informe seu sobrenome.").max(60),
  email: z
    .string()
    .trim()
    .max(254, onboardingEmailInvalid)
    .refine((value) => isValidEmail(value), onboardingEmailInvalid)
    .transform((value) => normalizeEmail(value)),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine(
      (value) => isValidPhone(value),
      "Informe um telefone válido com DDD.",
    )
    .transform((value) => formatPhone(value)),
  birth_date: onboardingBirthDate,
};

export const onboardingProfile = z.object(profileFields);
export type OnboardingProfile = z.input<typeof onboardingProfile>;

export function validateOnboardingAnswer(
  field: keyof OnboardingProfile,
  answer: string,
) {
  const result = profileFields[field].safeParse(answer);
  return result.success
    ? null
    : (result.error.issues[0]?.message ?? "Confira a resposta.");
}

export function defaultOnboardingProfile(name: string): OnboardingProfile {
  const [firstName = "", ...lastNames] = name.trim().split(/\s+/);
  return {
    first_name: firstName,
    last_name: lastNames.join(" "),
    email: "",
    phone: "",
    birth_date: "",
  };
}

export function onboardingProfileFromForm(form: FormData) {
  return onboardingProfile.safeParse(
    Object.fromEntries(
      onboardingQuestions.map(({ field }) => [field, form.get(field) ?? ""]),
    ),
  );
}
