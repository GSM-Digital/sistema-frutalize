"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isValidEmail, normalizeEmail } from "@/lib/formatters";
import { postLoginPath } from "@/lib/access-control";
import { safeReturnPath } from "@/lib/inventory/validation";
import { passwordMinLength } from "@/lib/password";
import { verifyTurnstile } from "@/lib/turnstile";

export async function login(formData: FormData) {
  if (!isSupabaseConfigured())
    redirect("/login?erro=O+acesso+ainda+não+foi+configurado.");
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");

  if (!isValidEmail(email) || password.length < passwordMinLength) {
    redirect(
      "/login?erro=Informe+o+e-mail+e+uma+senha+de+pelo+menos+8+caracteres.",
    );
  }

  const retorno = safeReturnPath(formData.get("retorno"));
  if (!(await verifyTurnstile(formData.get("cf-turnstile-response"))))
    redirect(
      `/login?${new URLSearchParams({ erro: "Não foi possível validar a verificação de segurança. Tente novamente.", retorno })}`,
    );
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const message =
      error.message.toLowerCase().includes("invalid login") ||
      error.code === "invalid_credentials"
        ? "E-mail ou senha incorretos. Confira os dados e tente novamente."
        : error.message.toLowerCase().includes("email not confirmed")
          ? "Este e-mail ainda não foi confirmado. Abra o link enviado para o seu e-mail."
          : "Não foi possível entrar agora. Verifique a conexão e tente novamente.";
    redirect(`/login?${new URLSearchParams({ erro: message, retorno })}`);
  }

  const { data: user } = await supabase.auth.getUser();
  const { data: member } = await supabase
    .from("staff_members")
    .select("role, active, onboarding_completed_at")
    .eq("user_id", user.user!.id)
    .maybeSingle();
  if (member && !member.active) {
    await supabase.auth.signOut();
    redirect("/login?erro=Acesso+bloqueado.+Contate+o+administrador.");
  }
  if (member?.active && !member.onboarding_completed_at)
    redirect("/primeiro-acesso");
  redirect(
    member?.active
      ? postLoginPath(member.role, retorno)
      : retorno === "/dashboard"
        ? "/portal"
        : retorno,
  );
}
