import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setPassword } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { OnboardingShell } from "@/components/onboarding/shell";
import { OnboardingWizard } from "@/components/onboarding/wizard";
import { agentName } from "@/lib/agent/system-prompt";
import { roleName } from "@/app/dashboard/conta/users";
import { passwordHelp } from "@/lib/password";
import Image from "next/image";
export const instant = false;
export default async function FirstAccess({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  await connection();
  const client = await createClient();
  const { data } = await client.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: member, error: memberError } = await client
    .from("staff_members")
    .select(
      "active, onboarding_completed_at, display_name, role, department, job_title",
    )
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (memberError) throw new Error("Não foi possível conferir o cadastro.");
  if (member?.active && !member.onboarding_completed_at) {
    const name = agentName();
    return (
      <OnboardingShell name={name} guided>
        <OnboardingWizard
          name={name}
          invitedName={member.display_name}
          email={data.user.email ?? ""}
          role={roleName(member.role)}
          department={member.department}
          jobTitle={member.job_title}
        />
      </OnboardingShell>
    );
  }
  const { erro } = await searchParams;
  return (
    <main className="page-inset mx-auto flex min-h-screen max-w-md items-center">
      <section className="panel panel-inset w-full">
        <Image
          className="mb-7 h-auto w-[116px]"
          src="/frutalize-logo.svg"
          alt="Frutalize, polpas de frutas"
          width={176}
          height={71}
          priority
          unoptimized
        />
        <h1 className="text-2xl font-semibold">Defina sua senha</h1>
        <p className="muted mt-3 text-sm leading-6">
          Crie uma nova senha para entrar no sistema.
        </p>
        <form className="mt-6 space-y-4" action={setPassword}>
          <label className="block text-sm">
            Nova senha
            <input
              className="mt-2 block w-full rounded-lg border p-3"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
            <span className="muted mt-2 block text-xs leading-5">
              {passwordHelp}
            </span>
          </label>
          <label className="block text-sm">
            Repita a senha
            <input
              className="mt-2 block w-full rounded-lg border p-3"
              name="confirmation"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </label>
          {erro && (
            <ErrorAlert
              className="text-danger"
              message={erro.slice(0, 200)}
              action="salvar a senha do primeiro acesso"
            />
          )}
          <SubmitButton>Salvar senha e entrar novamente</SubmitButton>
        </form>
      </section>
    </main>
  );
}
