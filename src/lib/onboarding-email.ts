import { normalizeEmail } from "./formatters";

export type OnboardingEmailUser = {
  id: string;
  email?: string | null;
  new_email?: string | null;
};

type AuthFailure = { code?: string; message?: string; status?: number } | null;

export type OnboardingEmailAdmin = {
  listUsers(params: { page: number; perPage: number }): Promise<{
    data: { users: OnboardingEmailUser[]; nextPage?: number | null };
    error: AuthFailure;
  }>;
  updateUserById(
    id: string,
    attributes: { email: string; email_confirm: boolean },
  ): Promise<{
    data: { user: OnboardingEmailUser | null };
    error: AuthFailure;
  }>;
};

export type OnboardingEmailResult =
  | { ok: true; email: string; changed: boolean }
  | { ok: false; reason: "taken" | "unavailable" };

export const onboardingEmailUnavailable =
  "Não foi possível salvar o e-mail agora. Tente concluir novamente em instantes.";

function sameEmail(a: string | null | undefined, b: string) {
  return Boolean(a) && normalizeEmail(a ?? "") === b;
}

function belongsToAnother(
  users: OnboardingEmailUser[],
  userId: string,
  email: string,
) {
  return users.some(
    (user) =>
      user.id !== userId &&
      (sameEmail(user.email, email) || sameEmail(user.new_email, email)),
  );
}

function isTakenError(error: AuthFailure) {
  if (!error) return false;
  const message = (error.message ?? "").toLowerCase();
  return (
    error.code === "email_exists" ||
    error.code === "user_already_exists" ||
    message.includes("already been registered") ||
    message.includes("already registered") ||
    message.includes("already exists") ||
    message.includes("duplicate")
  );
}

async function findOtherOwner(
  admin: OnboardingEmailAdmin,
  userId: string,
  email: string,
) {
  const perPage = 1000;
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await admin.listUsers({ page, perPage });
    if (error) return { error: true, taken: false };
    if (belongsToAnother(data.users, userId, email))
      return { error: false, taken: true };
    const next = data.nextPage ?? null;
    if (next ? next <= page : data.users.length < perPage)
      return { error: false, taken: false };
  }
  // Não deu para percorrer todas as contas: o Auth ainda recusa duplicados.
  return { error: false, taken: false };
}

/**
 * Troca o e-mail de login do primeiro acesso quando a pessoa corrige o
 * endereço do convite. O novo e-mail fica confirmado, sem envio de confirmação.
 */
export async function applyOnboardingEmail(
  admin: OnboardingEmailAdmin,
  input: { userId: string; currentEmail: string; nextEmail: string },
): Promise<OnboardingEmailResult> {
  const nextEmail = normalizeEmail(input.nextEmail);
  const currentEmail = normalizeEmail(input.currentEmail);
  if (nextEmail === currentEmail)
    return { ok: true, email: currentEmail || nextEmail, changed: false };

  const owner = await findOtherOwner(admin, input.userId, nextEmail);
  if (owner.error) return { ok: false, reason: "unavailable" };
  if (owner.taken) return { ok: false, reason: "taken" };

  const { data, error } = await admin.updateUserById(input.userId, {
    email: nextEmail,
    email_confirm: true,
  });
  if (error) {
    if (isTakenError(error)) return { ok: false, reason: "taken" };
    return { ok: false, reason: "unavailable" };
  }
  const saved = normalizeEmail(data.user?.email ?? "");
  if (saved && saved !== nextEmail) return { ok: false, reason: "unavailable" };
  return { ok: true, email: nextEmail, changed: true };
}
