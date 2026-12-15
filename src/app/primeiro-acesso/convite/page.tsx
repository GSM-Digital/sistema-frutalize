import { connection } from "next/server";
import { OnboardingShell } from "@/components/onboarding/shell";
import { SubmitButton } from "@/components/submit-button";
import { agentName } from "@/lib/agent/system-prompt";
import { inviteToken } from "@/lib/onboarding";
import { acceptInvite } from "../actions";

export const instant = false;

export default async function InviteLanding({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; erro?: string }>;
}) {
  await connection();
  const { token_hash, erro } = await searchParams;
  const token = inviteToken.safeParse(token_hash);
  const name = agentName();
  return (
    <OnboardingShell name={name}>
      <section className="onboarding-landing">
        <div className="assistant-reply">
          {token.success && !erro ? (
            <>
              <h2 className="text-lg font-semibold">Você recebeu um convite</h2>
              <p>
                Oi, eu sou a {name}. Vou guiar você pelo cadastro e pela criação
                da sua senha e do PIN do terminal.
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
        {token.success && !erro && (
          <form
            action={acceptInvite.bind(null, token.data)}
            className="onboarding-landing-action"
          >
            <SubmitButton>Começar cadastro</SubmitButton>
          </form>
        )}
      </section>
    </OnboardingShell>
  );
}
