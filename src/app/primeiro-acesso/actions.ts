"use server";

import { redirect } from "next/navigation";
import {
  invitePath,
  onboardingEmailTaken,
  onboardingProfileFromForm,
  validOnboardingPassword,
} from "@/lib/onboarding";
import {
  applyOnboardingEmail,
  onboardingEmailUnavailable,
} from "@/lib/onboarding-email";
import { passwordHelp } from "@/lib/password";
import { savePendingOnboardingAuth } from "@/lib/onboarding-auth";
import {
  acceptStaffInvite,
  completeStaffInvite,
  inspectStaffInvite,
} from "@/lib/invite-status";
import { inviteSubmissionAllowed } from "@/lib/invite";
import { parseInviteOtpType, type InviteOtpType } from "@/lib/invite-share";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type SetupState = { error: string } | null;

function checkedPassword(form: FormData) {
  const password = form.get("password");
  if (
    typeof password === "string" &&
    password === form.get("confirmation") &&
    validOnboardingPassword(password)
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

export async function acceptInvite(
  token: string,
  otpType: InviteOtpType = "invite",
) {
  const inviteOpen = await inspectStaffInvite(token);
  if (!inviteSubmissionAllowed({ token, inviteOpen }))
    redirect(`${invitePath}?erro=1`);
  const client = await createClient();
  const { data, error } = await client.auth.verifyOtp({
    token_hash: token,
    type: parseInviteOtpType(otpType),
  });
  if (error || !data.user) redirect(`${invitePath}?erro=1`);
  const { data: member, error: membershipError } = await client
    .from("staff_members")
    .select("active, onboarding_completed_at")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (membershipError || !member?.active || member.onboarding_completed_at) {
    await completeStaffInvite(data.user.id);
    await client.auth.signOut({ scope: "local" });
    redirect(`${invitePath}?erro=1`);
  }
  await acceptStaffInvite(data.user.id, token);
  redirect("/primeiro-acesso");
}

export async function finishOnboarding(
  _previous: SetupState,
  form: FormData,
): Promise<SetupState> {
  const { client, user, pendingOnboarding } = await activeSession();
  if (!pendingOnboarding) {
    await completeStaffInvite(user.id);
    return {
      error:
        "O cadastro inicial já foi concluído ou o convite perdeu a validade.",
    };
  }
  const parsed = onboardingProfileFromForm(form);
  if (!parsed.success) {
    const emailIssue = parsed.error.issues.find(
      (issue) => issue.path[0] === "email",
    );
    return {
      error:
        emailIssue?.message ??
        "Confira os dados do cadastro antes de continuar.",
    };
  }
  const password = checkedPassword(form);
  if (!password)
    return {
      error: `Confira a senha e a confirmação. ${passwordHelp}`,
    };
  const provider = createAdminClient();
  if (!provider)
    return { error: "A configuração do primeiro acesso está indisponível." };
  const profile = parsed.data;
  const emailChange = await applyOnboardingEmail(provider.auth.admin, {
    userId: user.id,
    currentEmail: user.email ?? "",
    nextEmail: profile.email,
  });
  if (!emailChange.ok)
    return {
      error:
        emailChange.reason === "taken"
          ? onboardingEmailTaken
          : onboardingEmailUnavailable,
    };
  const name = `${profile.first_name} ${profile.last_name}`;
  const { error } = await savePendingOnboardingAuth(client.auth, password, {
    ...profile,
    email: emailChange.email,
    display_name: name,
  });
  if (error) {
    console.warn("[primeiro-acesso] Auth recusou a conclusão do cadastro", {
      code: error.code,
      status: error.status,
    });
    return {
      error:
        error.code === "weak_password"
          ? "A senha escolhida foi recusada. Volte à etapa da senha e escolha outra."
          : "Não foi possível salvar os dados do cadastro. Confira as respostas e tente concluir novamente.",
    };
  }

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

  await completeStaffInvite(user.id);
  await client.auth.signOut({ scope: "local" });
  redirect("/login?cadastro=1");
}

export async function setPassword(form: FormData) {
  const { client, pendingOnboarding } = await activeSession();
  if (pendingOnboarding) redirect("/primeiro-acesso");
  const password = checkedPassword(form);
  if (!password)
    redirect(
      `/primeiro-acesso?erro=${encodeURIComponent(`Confira as senhas. ${passwordHelp}`)}`,
    );
  const { error } = await client.auth.updateUser({ password });
  if (error)
    redirect(
      "/primeiro-acesso?erro=Não+foi+possível+definir+a+senha.+Solicite+um+novo+link.",
    );
  await client.auth.signOut();
  redirect("/login");
}
