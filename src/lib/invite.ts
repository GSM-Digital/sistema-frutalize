import { inviteToken } from "./onboarding";

export type InviteSession = {
  authenticated: boolean;
  onboardingPending: boolean;
  role: "admin" | "manager" | "collaborator" | null;
};

export type InviteLandingModel = {
  open: boolean;
  nextHref: string;
  nextLabel: string;
};

export function inviteTokenFormatOk(token: unknown) {
  return inviteToken.safeParse(token).success;
}

export function inviteContinueTarget(session: InviteSession) {
  if (!session.authenticated)
    return { href: "/login", label: "Ir para o login" };
  if (session.onboardingPending)
    return { href: "/primeiro-acesso", label: "Continuar cadastro" };
  if (session.role === "admin" || session.role === "collaborator")
    return { href: "/dashboard", label: "Ir para o painel" };
  if (session.role === "manager")
    return { href: "/terminal", label: "Ir para o painel" };
  return { href: "/portal", label: "Ir para o painel" };
}

export function inviteLandingModel(input: {
  token: unknown;
  inviteOpen: boolean;
  error?: string;
  session: InviteSession;
}): InviteLandingModel {
  const open =
    inviteTokenFormatOk(input.token) && input.inviteOpen && !input.error;
  const next = inviteContinueTarget(input.session);
  return { open, nextHref: next.href, nextLabel: next.label };
}

export function inviteSubmissionAllowed(input: {
  token: unknown;
  inviteOpen: boolean;
}) {
  return inviteTokenFormatOk(input.token) && input.inviteOpen;
}
