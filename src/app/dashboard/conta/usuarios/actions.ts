"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { requireStaff } from "@/lib/auth";
import { isUuid } from "@/lib/inventory/validation";
import {
  credentialMismatch,
  credentialsMatch,
} from "@/lib/credential-confirmation";
import { validOnboardingPassword } from "@/lib/onboarding";
import { getAdminUsers } from "../users";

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
  return createAdminClient(url, key, {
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
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    fail(id, "Informe um e-mail válido.");
  const provider = authAdmin();
  if (!provider)
    return fail(id, "A administração do login precisa ser configurada.");
  const { error } = await provider.auth.admin.updateUserById(id, { email });
  if (error)
    fail(id, "Não foi possível alterar o e-mail. Confira se já está em uso.");
  await recordAuthChange(id, "email");
  done(id, "E-mail atualizado.");
}

export async function saveMemberPhone(form: FormData) {
  const id = await target(form);
  const phone = String(form.get("phone") ?? "").trim();
  if (phone.length > 30 || !/^[+\d() .-]*$/.test(phone))
    fail(id, "Confira o telefone informado.");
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

export async function saveMemberPassword(form: FormData) {
  const id = await target(form);
  const password = form.get("password");
  if (!credentialsMatch(password, form.get("confirmation")))
    return fail(id, credentialMismatch.password);
  if (!validOnboardingPassword(password))
    return fail(
      id,
      "Use 8 caracteres ou mais, com maiúscula, minúscula, número e símbolo.",
    );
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

export async function saveMemberPin(form: FormData) {
  const id = await target(form);
  const pin = form.get("pin");
  if (!credentialsMatch(pin, form.get("confirmation")))
    return fail(id, credentialMismatch.pin);
  if (!/^\d{4}$/.test(pin))
    return fail(id, "Informe um PIN de quatro números.");
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("admin_set_production_pin", {
    p_user_id: id,
    p_pin: pin,
  });
  if (error)
    fail(
      id,
      error.message.includes("já pertence")
        ? "Este PIN já pertence a outro colaborador."
        : "Não foi possível definir o PIN.",
    );
  done(id, "PIN operacional redefinido.");
}
