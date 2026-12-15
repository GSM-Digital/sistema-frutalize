import { z } from "zod";

export const invitePath = "/primeiro-acesso/convite";
export const inviteToken = z.string().regex(/^[a-z0-9_-]{32,160}$/i);

export const onboardingQuestions = [
  {
    field: "first_name",
    label: "Nome",
    prompt: "Qual é o seu nome?",
    maxLength: 59,
    required: true,
  },
  {
    field: "last_name",
    label: "Sobrenome",
    prompt: "E o seu sobrenome?",
    maxLength: 60,
    required: true,
  },
  {
    field: "phone",
    label: "Telefone ou WhatsApp",
    prompt: "Qual telefone a equipe pode usar para falar com você?",
    maxLength: 30,
    required: false,
  },
  {
    field: "job_title",
    label: "Função",
    prompt: "Qual será sua função na Frutalize?",
    maxLength: 80,
    required: false,
  },
  {
    field: "department",
    label: "Setor",
    prompt: "Em qual setor você vai trabalhar?",
    maxLength: 80,
    required: false,
  },
  {
    field: "age",
    label: "Idade",
    prompt: "Qual é sua idade?",
    maxLength: 3,
    required: false,
  },
] as const;

const profileFields = {
  first_name: z.string().trim().min(1, "Informe seu nome.").max(59),
  last_name: z.string().trim().min(1, "Informe seu sobrenome.").max(60),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((value) => {
      const digits = value.replace(/\D/g, "").length;
      return (
        value === "" ||
        (/^[+\d() .-]+$/.test(value) && digits >= 8 && digits <= 15)
      );
    }, "Informe um telefone com DDD ou pule esta etapa."),
  job_title: z.string().trim().max(80),
  department: z.string().trim().max(80),
  age: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" ||
        (/^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 120),
      "Informe a idade em anos ou pule esta etapa.",
    ),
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
    phone: "",
    job_title: "",
    department: "",
    age: "",
  };
}

export function onboardingProfileFromForm(form: FormData) {
  return onboardingProfile.safeParse(
    Object.fromEntries(
      onboardingQuestions.map(({ field }) => [field, form.get(field) ?? ""]),
    ),
  );
}
