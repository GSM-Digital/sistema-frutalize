"use server";

import { redirect } from "next/navigation";
import {
  invitePath,
  inviteToken,
  onboardingProfileFromForm,
} from "@/lib/onboarding";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type SetupState = { error: string } | null;

function checkedPassword(form: FormData) {
  const password = form.get("password");
  if (
    typeof password === "string" &&
    password === form.get("confirmation") &&
    password.length >= 8 &&
    password.length <= 128 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  )
    return password;
  return null;
}

async function activeSession() {
  const client = await createClient();
  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser();
  if (authError || !user) redirect("/login");
  const { data: member, error } = await client
    .from("staff_members")
    .select("active, onboarding_completed_at")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || (member && !member.active))
    redirect("/login?erro=Não+foi+possível+conferir+seu+acesso.");
  return {
    client,
    user,
    pendingOnboarding: Boolean(member && !member.onboarding_completed_at),
  };
}

export async function acceptInvite(token: string) {
  if (!inviteToken.safeParse(token).success) redirect(`${invitePath}?erro=1`);
  const client = await createClient();
  const { data, error } = await client.auth.verifyOtp({
    token_hash: token,
    type: "invite",
  });
  if (error || !data.user) redirect(`${invitePath}?erro=1`);
  const { data: member, error: membershipError } = await client
    .from("staff_members")
    .select("active, onboarding_completed_at")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (membershipError || !member?.active || member.onboarding_completed_at) {
    await client.auth.signOut({ scope: "local" });
    redirect(`${invitePath}?erro=1`);
  }
  redirect("/primeiro-acesso");
}

export async function finishOnboarding(
  _previous: SetupState,
  form: FormData,
): Promise<SetupState> {
  const { client, user, pendingOnboarding } = await activeSession();
  if (!pendingOnboarding)
    return {
      error:
        "O cadastro inicial já foi concluído ou o convite perdeu a validade.",
    };
  const parsed = onboardingProfileFromForm(form);
  if (!parsed.success)
    return { error: "Confira os dados do cadastro antes de continuar." };
  const password = checkedPassword(form);
  if (!password)
    return { error: "Confira a senha, a confirmação e os requisitos." };
  const pin = form.get("pin");
  if (
    typeof pin !== "string" ||
    !/^\d{4}$/.test(pin) ||
    pin !== form.get("pin_confirmation")
  )
    return { error: "Informe e confirme um PIN de quatro números." };

  const provider = createAdminClient();
  if (!provider)
    return { error: "A configuração do primeiro acesso está indisponível." };
  const { error: pinError } = await client.rpc("set_own_production_pin", {
    p_pin: pin,
  });
  if (pinError)
    return {
      error: pinError.message.includes("já pertence")
        ? "Esse PIN já é usado por outra pessoa. Escolha outros quatro números."
        : "Não foi possível salvar o PIN. Tente novamente.",
    };

  const profile = parsed.data;
  const name = `${profile.first_name} ${profile.last_name}`;
  const { error } = await client.auth.updateUser({
    password,
    data: {
      display_name: name,
      first_name: profile.first_name,
      last_name: profile.last_name,
      phone: profile.phone || null,
      job_title: profile.job_title || null,
      department: profile.department || null,
      onboarding_age: profile.age ? Number(profile.age) : null,
    },
  });
  if (error)
    return {
      error:
        "Não foi possível definir a senha. Confira os requisitos e tente novamente.",
    };

  const { data: updated, error: updateError } = await provider
    .from("staff_members")
    .update({
      display_name: name,
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .eq("active", true)
    .is("onboarding_completed_at", null)
    .select("user_id")
    .maybeSingle();
  if (updateError || !updated)
    return {
      error:
        "A senha foi salva, mas o cadastro ainda precisa ser concluído. Tente novamente.",
    };

  await client.auth.signOut({ scope: "local" });
  redirect("/login?cadastro=1");
}

export async function setPassword(form: FormData) {
  const { client, pendingOnboarding } = await activeSession();
  if (pendingOnboarding) redirect("/primeiro-acesso");
  const password = checkedPassword(form);
  if (!password)
    redirect("/primeiro-acesso?erro=Confira+as+senhas+e+os+requisitos.");
  const { error } = await client.auth.updateUser({ password });
  if (error)
    redirect(
      "/primeiro-acesso?erro=Não+foi+possível+definir+a+senha.+Solicite+um+novo+link.",
    );
  await client.auth.signOut();
  redirect("/login");
}
