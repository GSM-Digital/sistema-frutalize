import { connection } from "next/server";
import Link from "next/link";
import { OnboardingShell } from "@/components/onboarding/shell";
import { SubmitButton } from "@/components/submit-button";
import { agentName } from "@/lib/agent/system-prompt";
import { inviteLandingModel, type InviteSession } from "@/lib/invite";
import { inspectStaffInvite } from "@/lib/invite-status";
import { parseInviteOtpType } from "@/lib/invite-share";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { acceptInvite } from "../actions";

export const instant = false;

async function inviteSession(): Promise<InviteSession> {
  if (!isSupabaseConfigured())
    return { authenticated: false, onboardingPending: false, role: null };
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user)
    return { authenticated: false, onboardingPending: false, role: null };
  const { data: member } = await client
    .from("staff_members")
    .select("active, role, onboarding_completed_at")
    .eq("user_id", user.id)
    .maybeSingle();
  return {
    authenticated: true,
    onboardingPending: Boolean(
      member?.active && !member.onboarding_completed_at,
    ),
    role: member?.active ? member.role : null,
  };
}

export default async function InviteLanding({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; tipo?: string; erro?: string }>;
}) {
  await connection();
  const { token_hash, tipo, erro } = await searchParams;
  const otpType = parseInviteOtpType(tipo);
  const inviteOpen = token_hash ? await inspectStaffInvite(token_hash) : false;
  const session = await inviteSession();
  const view = inviteLandingModel({
    token: token_hash,
    inviteOpen,
    error: erro,
    session,
  });
  const name = agentName();
  return (
    <OnboardingShell name={name}>
      <section className="onboarding-landing">
        <div className="assistant-reply">
          {view.open ? (
            <>
              <h2 className="text-lg font-semibold">Você recebeu um convite</h2>
              <p>
                Oi, eu sou a {name}. Vou guiar você pelo cadastro e pela criação
                da sua senha.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold">Convite indisponível</h2>
              <p>
                O link está inválido, expirado ou já foi usado. Peça um novo
                convite à pessoa que enviou.
              </p>
            </>
          )}
        </div>
        {view.open && token_hash ? (
          <form
            action={acceptInvite.bind(null, token_hash, otpType)}
            className="onboarding-landing-action"
          >
            <SubmitButton>Começar cadastro</SubmitButton>
          </form>
        ) : (
          <p className="onboarding-landing-action">
            <Link className="btn btn-primary" href={view.nextHref}>
              {view.nextLabel}
            </Link>
          </p>
        )}
      </section>
    </OnboardingShell>
  );
}
