import { isValidEmail, normalizeEmail } from "@/lib/formatters";

export type InviteEmailStatus =
  | "available"
  | "invalid"
  | "active_staff"
  | "blocked_staff"
  | "pending_invite"
  | "customer_account"
  | "existing_account";

export type InviteEmailLookup = {
  status: InviteEmailStatus;
  display_name?: string | null;
  role?: string | null;
};

export type InviteFormIssue =
  "name" | "email" | "job" | "reason" | "role" | "command";

const roleLabels: Record<string, string> = {
  admin: "administrador",
  manager: "gestor",
  collaborator: "colaborador",
};

export function inviteFormIssueMessage(issue: InviteFormIssue) {
  if (issue === "name")
    return "Informe o nome da pessoa, com 2 a 120 caracteres.";
  if (issue === "email")
    return "Informe um e-mail válido, no formato nome@empresa.com.";
  if (issue === "job")
    return "Informe a função e o setor, com até 80 caracteres cada.";
  if (issue === "reason")
    return "Informe o motivo do convite, com 3 a 240 caracteres.";
  if (issue === "role")
    return "Seu perfil de acesso não permite convidar alguém com este papel. Peça a um administrador.";
  return "Atualize a página e tente criar o convite novamente.";
}

export function inviteEmailStatusMessage(lookup: InviteEmailLookup) {
  const name = lookup.display_name?.trim();
  const who = name ? ` (${name})` : "";
  if (lookup.status === "invalid") return inviteFormIssueMessage("email");
  if (lookup.status === "active_staff") {
    const role = lookup.role ? roleLabels[lookup.role] : null;
    return role
      ? `Este e-mail já possui cadastro ativo na equipe${who}, como ${role}. Utilize outro e-mail.`
      : "Este e-mail já possui cadastro ativo na equipe. Utilize outro e-mail.";
  }
  if (lookup.status === "blocked_staff")
    return `Este e-mail pertence a um cadastro bloqueado na equipe${who}. Reative o acesso em Equipe ou utilize outro e-mail.`;
  if (lookup.status === "pending_invite")
    return `Este e-mail já tem um convite pendente${who}. Reenvie o link pelo cadastro da pessoa ou utilize outro e-mail.`;
  if (lookup.status === "customer_account")
    return `Este e-mail já está vinculado a um cliente do portal${who}. Utilize outro e-mail para a equipe.`;
  if (lookup.status === "existing_account")
    return "Este e-mail já possui uma conta no sistema. Vincule o usuário existente no cadastro de equipe ou utilize outro e-mail.";
  return null;
}

export function inviteAuthErrorMessage(
  error: { message?: string; code?: string; status?: number } | null,
  delivery: "email" | "link",
) {
  const message = (error?.message ?? "").toLowerCase();
  const code = (error?.code ?? "").toLowerCase();
  if (
    code === "email_exists" ||
    code === "user_already_exists" ||
    message.includes("already been registered") ||
    message.includes("already registered") ||
    message.includes("user already exists")
  )
    return "Este e-mail já possui cadastro ativo na equipe. Utilize outro e-mail.";
  if (
    code === "email_address_invalid" ||
    message.includes("invalid format") ||
    message.includes("unable to validate email")
  )
    return inviteFormIssueMessage("email");
  if (
    code === "over_email_send_rate_limit" ||
    message.includes("rate limit") ||
    error?.status === 429
  )
    return "Muitos convites foram enviados em pouco tempo. Aguarde alguns minutos e tente novamente.";
  if (
    message.includes("network") ||
    message.includes("fetch") ||
    error?.status === 0
  )
    return "Não foi possível falar com o serviço de login. Verifique a conexão e tente novamente.";
  return delivery === "link"
    ? "Não foi possível criar o link de convite. Confira o e-mail e tente novamente. Se o problema continuar, reporte o problema."
    : "Não foi possível enviar o convite por e-mail. Confira o endereço e tente novamente. Se o problema continuar, reporte o problema.";
}

export function validateInviteForm(input: {
  email: string;
  name: string;
  department: unknown;
  jobTitle: unknown;
  reason: string;
  actorRole: string;
  invitedRole: string;
  commandId: unknown;
  isUuid: (value: unknown) => boolean;
}): InviteFormIssue | null {
  if (
    !["admin", "manager"].includes(input.actorRole) ||
    !["admin", "manager", "collaborator"].includes(input.invitedRole) ||
    (input.actorRole !== "admin" && input.invitedRole === "admin")
  )
    return "role";
  if (
    typeof input.department !== "string" ||
    !input.department.trim() ||
    input.department.trim().length > 80 ||
    typeof input.jobTitle !== "string" ||
    !input.jobTitle.trim() ||
    input.jobTitle.trim().length > 80
  )
    return "job";
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) return "email";
  if (input.name.length < 2 || input.name.length > 120) return "name";
  if (
    ((input.actorRole !== "admin" || input.reason.length > 0) &&
      input.reason.length < 3) ||
    input.reason.length > 240
  )
    return "reason";
  if (!input.isUuid(input.commandId)) return "command";
  return null;
}
