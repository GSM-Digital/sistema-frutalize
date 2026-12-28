"use server";

import { redirect } from "next/navigation";
import { requireDashboardAccess } from "@/lib/auth";
import {
  formatPhone,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
} from "@/lib/formatters";
import { passwordHelp, validPassword } from "@/lib/password";

const accountPath = "/dashboard/conta";
const accountError = (message: string) =>
  redirect(`${accountPath}?erro=${encodeURIComponent(message)}`);

export async function saveAccountProfile(form: FormData) {
  const access = await requireDashboardAccess();
  const { supabase, user } = access;
  const name = String(form.get("display_name") ?? "").trim();
  const role =
    access.member.role === "admin"
      ? String(form.get("role") ?? "")
      : access.member.role;
  if (
    name.length < 2 ||
    name.length > 120 ||
    !["admin", "manager", "collaborator"].includes(role)
  )
    accountError("Confira o nome e o perfil selecionado.");
  const { error } =
    access.member.role === "admin"
      ? await supabase.rpc("operations_command", {
          p_command_id: crypto.randomUUID(),
          p_module: "staff",
          p_action: "save",
          p_data: {
            user_id: user.id,
            display_name: name,
            role,
            reason: "Atualização dos dados da própria conta",
          },
        })
      : await supabase.rpc("update_own_display_name", { p_name: name });
  if (error)
    accountError(
      error.message.includes("administrador ativo")
        ? "É necessário manter pelo menos um administrador ativo."
        : "Não foi possível salvar nome e perfil. Confira suas permissões.",
    );
  redirect(`${accountPath}?perfil=1`);
}

export async function saveAccountPhone(form: FormData) {
  const { supabase } = await requireDashboardAccess();
  const phoneRaw = String(form.get("phone") ?? "").trim();
  if (phoneRaw && !isValidPhone(phoneRaw))
    accountError("Confira o telefone informado.");
  const phone = phoneRaw ? formatPhone(phoneRaw) : "";
  const { error } = await supabase.auth.updateUser({ data: { phone } });
  if (error) accountError("Não foi possível salvar o telefone.");
  redirect(`${accountPath}?telefone=1`);
}

export async function requestAccountEmailChange(form: FormData) {
  const { supabase, user } = await requireDashboardAccess();
  const email = normalizeEmail(String(form.get("email") ?? ""));
  if (!isValidEmail(email)) accountError("Informe um e-mail válido.");
  if (email === user.email?.toLowerCase())
    accountError("Esse já é o e-mail da conta.");
  const base = process.env.APP_ORIGIN;
  const options =
    base && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base)
      ? { emailRedirectTo: `${base}/auth/email-confirm` }
      : undefined;
  const { error } = await supabase.auth.updateUser({ email }, options);
  if (error)
    accountError(
      error.message.toLowerCase().includes("already")
        ? "Este e-mail já está em uso. Informe outro endereço."
        : "Não foi possível solicitar a alteração do e-mail. Tente novamente.",
    );
  redirect(`${accountPath}?email=1`);
}

export async function changePassword(form: FormData) {
  const access = await requireDashboardAccess();
  const current = form.get("current_password");
  const password = form.get("password");
  if (
    typeof current !== "string" ||
    !current ||
    typeof password !== "string" ||
    password !== form.get("confirmation") ||
    !validPassword(password)
  )
    redirect(
      `/dashboard/conta?erro=${encodeURIComponent(`Confira os campos. ${passwordHelp}`)}`,
    );

  const { error } = await access.supabase.auth.updateUser({
    current_password: current,
    password,
  });
  if (error)
    redirect(
      "/dashboard/conta?erro=Não+foi+possível+trocar+a+senha.+Confira+a+senha+atual+ou+entre+novamente.",
    );
  await access.supabase.auth.signOut();
  redirect("/login");
}

export async function resetAccountPassword() {
  const access = await requireDashboardAccess();
  const email = access.user.email;
  const base = process.env.APP_ORIGIN;
  if (!email || !base || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base))
    redirect(
      "/dashboard/conta?erro=O+envio+por+e-mail+não+está+configurado.+Contate+o+administrador.",
    );
  const { error } = await access.supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${base}/auth/confirm`,
  });
  if (error)
    redirect(
      "/dashboard/conta?erro=Não+foi+possível+enviar+o+e-mail+agora.+Tente+novamente+mais+tarde.",
    );
  redirect("/dashboard/conta?enviado=1");
}
