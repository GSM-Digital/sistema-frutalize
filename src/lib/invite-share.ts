import { invitePath } from "./onboarding";

export const inviteOtpTypes = ["invite", "magiclink"] as const;
export type InviteOtpType = (typeof inviteOtpTypes)[number];

export function parseInviteOtpType(value: unknown): InviteOtpType {
  return value === "magiclink" ? "magiclink" : "invite";
}

export function firstAccessInviteUrl(
  base: string,
  tokenHash: string,
  otpType: InviteOtpType = "invite",
) {
  const url = new URL(invitePath, base);
  url.searchParams.set("token_hash", tokenHash);
  if (otpType !== "invite") url.searchParams.set("tipo", otpType);
  return url.toString();
}

export function inviteWhatsAppMessage(input: {
  name?: string | null;
  inviteLink: string;
}) {
  const name = input.name?.trim();
  const greeting = name ? `Olá, ${name}!` : "Olá!";
  return `${greeting} Segue o link para o seu primeiro acesso no Sistema Frutalize: ${input.inviteLink}`;
}

export function inviteWhatsAppShareUrl(input: {
  name?: string | null;
  inviteLink: string;
}) {
  return `https://wa.me/?text=${encodeURIComponent(inviteWhatsAppMessage(input))}`;
}

export function canRegenerateFirstAccessLink(
  onboardingCompletedAt: string | null | undefined,
) {
  return !onboardingCompletedAt;
}

export function firstAccessRegenerationError(input: {
  userFound: boolean;
  active?: boolean;
  onboardingCompletedAt: string | null | undefined;
  email: string | null | undefined;
}) {
  if (!input.userFound) return "Cadastro não encontrado.";
  if (!canRegenerateFirstAccessLink(input.onboardingCompletedAt))
    return "Este cadastro já concluiu o primeiro acesso.";
  if (input.active === false)
    return "Reative o acesso antes de gerar um novo link de primeiro acesso.";
  if (!input.email?.trim())
    return "Este cadastro não tem e-mail para gerar o link.";
  return null;
}
