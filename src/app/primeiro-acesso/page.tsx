import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setPassword } from "./actions";
import { SubmitButton } from "@/components/submit-button";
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
    .select("active, onboarding_completed_at")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (memberError) throw new Error("Não foi possível conferir o cadastro.");
  const needsPin = Boolean(member?.active && !member.onboarding_completed_at);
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
        <h1 className="text-2xl font-semibold">
          {needsPin ? "Prepare seu primeiro acesso" : "Defina sua senha"}
        </h1>
        <p className="muted mt-3 text-sm leading-6">
          {needsPin
            ? "Crie sua senha de entrada e o PIN usado nos terminais touch da Frutalize."
            : "Crie uma nova senha para entrar no sistema."}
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
              Use pelo menos 8 caracteres, com maiúscula, minúscula, número e
              símbolo.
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
          {needsPin && (
            <>
              <div className="border-t border-line pt-5">
                <h2 className="text-lg font-semibold">PIN do terminal touch</h2>
                <p className="muted mt-2 text-sm leading-6">
                  O terminal touch é a tela compartilhada para registrar o
                  preparo e a produção. Seu PIN identifica você em cada tarefa;
                  ele é diferente da senha usada para entrar no sistema. Escolha
                  quatro números fáceis de lembrar para você e não os
                  compartilhe.
                </p>
              </div>
              <label className="block text-sm">
                PIN de quatro números
                <input
                  className="mt-2 block w-full rounded-lg border p-3"
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  pattern="[0-9]{4}"
                  minLength={4}
                  maxLength={4}
                  required
                />
              </label>
              <label className="block text-sm">
                Repita o PIN
                <input
                  className="mt-2 block w-full rounded-lg border p-3"
                  name="pin_confirmation"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  pattern="[0-9]{4}"
                  minLength={4}
                  maxLength={4}
                  required
                />
              </label>
            </>
          )}
          {erro && (
            <p role="alert" className="text-danger">
              {erro.slice(0, 200)}
            </p>
          )}
          <SubmitButton>
            {needsPin
              ? "Salvar senha e PIN"
              : "Salvar senha e entrar novamente"}
          </SubmitButton>
        </form>
      </section>
    </main>
  );
}
