"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/inventory/types";

export async function setPassword(form: FormData) {
  const client = await createClient();
  const { data } = await client.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: member, error: memberError } = await client
    .from("staff_members")
    .select("active, onboarding_completed_at")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (memberError || (member && !member.active))
    redirect("/login?erro=Não+foi+possível+conferir+seu+acesso.");
  const needsPin = Boolean(member && !member.onboarding_completed_at);
  const password = form.get("password");
  if (
    typeof password !== "string" ||
    password !== form.get("confirmation") ||
    password.length < 8 ||
    password.length > 128 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password) ||
    !/[^A-Za-z0-9]/.test(password)
  )
    redirect("/primeiro-acesso?erro=Confira+as+senhas+e+os+requisitos.");
  let adminConfig: { url: string; key: string } | null = null;
  if (needsPin) {
    const pin = form.get("pin");
    if (
      typeof pin !== "string" ||
      !/^\d{4}$/.test(pin) ||
      pin !== form.get("pin_confirmation")
    )
      redirect(
        "/primeiro-acesso?erro=Informe+e+confirme+um+PIN+de+quatro+números.",
      );
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key)
      redirect(
        "/primeiro-acesso?erro=A+configuração+do+primeiro+acesso+está+indisponível.",
      );
    adminConfig = { url, key };
    const { error: pinError } = await client.rpc("set_own_production_pin", {
      p_pin: pin,
    });
    if (pinError)
      redirect(
        `/primeiro-acesso?erro=${encodeURIComponent(
          pinError.message.includes("já pertence")
            ? "Esse PIN já é usado por outra pessoa. Escolha outros quatro números."
            : "Não foi possível salvar o PIN. Tente novamente.",
        )}`,
      );
  }
  const { error } = await client.auth.updateUser({ password });
  if (error)
    redirect(
      "/primeiro-acesso?erro=Não+foi+possível+definir+a+senha.+Solicite+um+novo+link.",
    );
  if (needsPin && adminConfig) {
    const provider = createAdminClient<Database>(
      adminConfig.url,
      adminConfig.key,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data: updated, error: updateError } = await provider
      .from("staff_members")
      .update({ onboarding_completed_at: new Date().toISOString() })
      .eq("user_id", data.user.id)
      .eq("active", true)
      .select("user_id")
      .single();
    if (updateError || !updated)
      redirect(
        "/primeiro-acesso?erro=Senha+salva,+mas+o+cadastro+inicial+precisa+ser+concluído.+Tente+novamente.",
      );
  }
  await client.auth.signOut();
  redirect("/login");
}
