"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { requireStaff } from "@/lib/auth";
import {
  formatPhone,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
} from "@/lib/formatters";
import { isUuid } from "@/lib/inventory/validation";
import { firstAccessRegenerationError } from "@/lib/invite-share";
import { issueStaffInviteLink } from "@/lib/invite-issue";
import { registerStaffInvite } from "@/lib/invite-status";
import { passwordHelp, validPassword } from "@/lib/password";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminUsers, getOnboardingDetails } from "../users";
import {
  validateWorkScheduleDays,
  type WorkScheduleDay,
} from "@/lib/time-clock/work-schedule";

export type InviteLinkState = {
  error?: string;
  success?: string;
  inviteLink?: string;
};

const path = (id: string) => `/dashboard/conta/usuarios/${id}`;
const fail = (id: string, message: string): never =>
  redirect(`${path(id)}?erro=${encodeURIComponent(message)}`);
const done = (id: string, message: string): never => {
  revalidatePath("/dashboard/conta");
  revalidatePath(path(id));
  redirect(`${path(id)}?ok=${encodeURIComponent(message)}`);
};

async function target(form: FormData) {
  const id = form.get("user_id");
  if (!isUuid(id)) throw new Error("Cadastro inválido.");
  const users = await getAdminUsers();
  if (!users.some((user) => user.id === id))
    throw new Error("Cadastro não encontrado.");
  return id;
}

function authAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function recordAuthChange(id: string, field: string) {
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("admin_record_auth_change", {
    p_user_id: id,
    p_field: field,
  });
  if (error)
    fail(id, "Alteração salva no login, mas a auditoria não foi confirmada.");
}

export async function saveMemberProfile(form: FormData) {
  const id = await target(form);
  const { supabase, user } = await requireStaff();
  const name = String(form.get("display_name") ?? "").trim();
  const role = String(form.get("role") ?? "");
  if (
    name.length < 2 ||
    name.length > 120 ||
    !["admin", "manager", "collaborator"].includes(role)
  )
    fail(id, "Confira o nome e o perfil.");
  const { error } = await supabase.rpc("operations_command", {
    p_command_id: crypto.randomUUID(),
    p_module: "staff",
    p_action: "save",
    p_data: {
      user_id: id,
      display_name: name,
      role,
      reason: "Atualização do cadastro por administrador",
    },
  });
  if (error)
    fail(
      id,
      error.message.includes("administrador ativo")
        ? "É necessário manter pelo menos um administrador ativo."
        : "Não foi possível salvar o cadastro.",
    );
  if (id === user.id && role !== "admin") redirect("/gestao");
  done(id, "Cadastro atualizado.");
}

export async function setMemberActive(form: FormData) {
  const id = await target(form);
  const { supabase, user } = await requireStaff();
  const active = form.get("active") === "true";
  const { error } = await supabase.rpc("operations_command", {
    p_command_id: crypto.randomUUID(),
    p_module: "staff",
    p_action: active ? "reactivate" : "block",
    p_data: {
      user_id: id,
      reason: active
        ? "Reativação por administrador"
        : "Bloqueio por administrador",
    },
  });
  if (error)
    fail(
      id,
      error.message.includes("administrador ativo")
        ? "É necessário manter pelo menos um administrador ativo."
        : "Não foi possível alterar o acesso.",
    );
  const provider = authAdmin();
  if (provider) {
    const { error: authError } = await provider.auth.admin.updateUserById(id, {
      ban_duration: active ? "none" : "876000h",
    });
    if (authError)
      fail(
        id,
        "O acesso no sistema mudou, mas o bloqueio no login precisa ser conferido.",
      );
  }
  if (!active && id === user.id) {
    await supabase.auth.signOut();
    redirect("/login");
  }
  done(id, active ? "Acesso reativado." : "Acesso bloqueado.");
}

export async function saveMemberEmail(form: FormData) {
  const id = await target(form);
  const email = normalizeEmail(String(form.get("email") ?? ""));
  if (!isValidEmail(email)) fail(id, "Informe um e-mail válido.");
  const provider = authAdmin();
  if (!provider)
    return fail(id, "A administração do login precisa ser configurada.");
  const { error } = await provider.auth.admin.updateUserById(id, { email });
  if (error)
    fail(
      id,
      "Não foi possível alterar o e-mail. Confira se o endereço é válido e se já está em uso por outra pessoa.",
    );
  await recordAuthChange(id, "email");
  done(id, "E-mail atualizado.");
}

export async function saveMemberPhone(form: FormData) {
  const id = await target(form);
  const phoneRaw = String(form.get("phone") ?? "").trim();
  if (phoneRaw && !isValidPhone(phoneRaw))
    fail(id, "Confira o telefone informado.");
  const phone = phoneRaw ? formatPhone(phoneRaw) : "";
  const provider = authAdmin();
  if (!provider)
    return fail(id, "A administração do login precisa ser configurada.");
  const { data, error: readError } = await provider.auth.admin.getUserById(id);
  if (readError || !data.user)
    return fail(id, "Não foi possível consultar o usuário no login.");
  const { error } = await provider.auth.admin.updateUserById(id, {
    user_metadata: { ...data.user.user_metadata, phone },
  });
  if (error) fail(id, "Não foi possível alterar o telefone.");
  await recordAuthChange(id, "phone");
  done(id, "Telefone atualizado.");
}

export async function regenerateInviteLink(
  form: FormData,
): Promise<InviteLinkState> {
  await requireStaff();
  const id = form.get("user_id");
  if (!isUuid(id)) return { error: "Cadastro inválido." };

  const users = await getAdminUsers();
  const user = users.find((item) => item.id === id);
  const onboarding = user ? await getOnboardingDetails(id) : null;
  const blocked = firstAccessRegenerationError({
    userFound: Boolean(user && onboarding),
    active: user?.active,
    onboardingCompletedAt: onboarding?.completedAt,
    email: user?.email,
  });
  if (blocked || !user?.email)
    return { error: blocked ?? "Cadastro inválido." };

  const provider = createAdminClient();
  if (!provider)
    return { error: "A administração do login precisa ser configurada." };

  const issued = await issueStaffInviteLink(provider, {
    email: user.email,
    displayName: user.display_name,
    existingUserId: user.id,
    allowConfirmedPending: true,
  });
  if ("error" in issued)
    return {
      error:
        issued.error === "origin"
          ? "O endereço seguro do primeiro acesso precisa ser configurado."
          : "Não foi possível gerar um novo link de primeiro acesso.",
    };

  const registered = await registerStaffInvite(issued.userId, issued.tokenHash);
  if (registered.error)
    return {
      error:
        "O link foi gerado no login, mas o registro de uso único não foi confirmado. Tente novamente.",
    };

  revalidatePath("/gestao/staff");
  revalidatePath("/dashboard/gestao/staff");
  revalidatePath(path(id));
  return {
    success:
      "Novo link criado. O link anterior deixou de valer. Compartilhe-o apenas com esta pessoa.",
    inviteLink: issued.inviteLink,
  };
}

export async function saveMemberPassword(form: FormData) {
  const id = await target(form);
  const password = form.get("password");
  if (
    typeof password !== "string" ||
    password !== form.get("confirmation") ||
    !validPassword(password)
  )
    return fail(id, passwordHelp);
  const provider = authAdmin();
  if (!provider)
    return fail(id, "A administração do login precisa ser configurada.");
  const { error } = await provider.auth.admin.updateUserById(id, { password });
  if (error) fail(id, "Não foi possível definir a nova senha.");
  await recordAuthChange(id, "password");
  const access = await requireStaff();
  if (access.user.id === id) {
    await access.supabase.auth.signOut();
    redirect("/login");
  }
  done(id, "Senha de acesso redefinida.");
}

export async function saveMemberWorkSchedule(form: FormData) {
  const id = await target(form);
  const { supabase } = await requireStaff();
  const raw = form.get("schedule_json");
  if (typeof raw !== "string" || !raw.trim()) {
    return fail(id, "Informe os dias da jornada.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail(id, "Não foi possível ler os horários da jornada.");
  }

  if (!Array.isArray(parsed)) {
    return fail(id, "Informe todos os 7 dias da semana.");
  }

  const days: WorkScheduleDay[] = parsed.map((item) => {
    const entry = (item && typeof item === "object" ? item : {}) as Record<
      string,
      unknown
    >;
    return {
      weekday: Number(entry.weekday) as WorkScheduleDay["weekday"],
      works: Boolean(entry.works),
      startTime: typeof entry.startTime === "string" ? entry.startTime : null,
      endTime: typeof entry.endTime === "string" ? entry.endTime : null,
      breakMinutes: Number(entry.breakMinutes ?? 0),
    };
  });

  const validated = validateWorkScheduleDays(days);
  if (!validated.ok) {
    return fail(id, validated.error);
  }

  const { error } = await supabase.rpc("save_staff_work_schedule", {
    p_user_id: id,
    p_days: validated.payload,
  });
  if (error) {
    return fail(id, "Não foi possível salvar a jornada de trabalho.");
  }

  done(id, "Jornada de trabalho atualizada.");
}
