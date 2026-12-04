import { isSupabaseConfigured } from "@/lib/supabase/config";
import { safeReturnPath } from "@/lib/inventory/validation";
import Link from "next/link";
import Image from "next/image";
import { turnstileConfiguration } from "@/lib/turnstile";
import { LoginForm } from "./login-form";

export const instant = false;

type LoginPageProps = {
  searchParams: Promise<{ erro?: string; retorno?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { erro, retorno } = await searchParams;
  const configured = isSupabaseConfigured();
  const turnstile = turnstileConfiguration();

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden overflow-hidden bg-[#194d2e] px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="w-fit rounded-2xl bg-[#f7faf4] px-3 py-1">
          <Image
            className="h-auto w-[116.16px]"
            src="/frutalize-logo.svg"
            alt="Frutalize, polpas de frutas"
            width={176}
            height={71}
            priority
            unoptimized
          />
        </div>
        <div className="max-w-xl">
          <p className="mb-5 text-sm font-semibold tracking-[0.22em] text-[#b9dabf] uppercase">
            Gestão integrada
          </p>
          <h1 className="text-5xl leading-[1.05] font-semibold tracking-[-0.04em]">
            Toda a operação da fábrica em um só lugar.
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-white/70">
            Estoque, lotes, recebimentos e rastreabilidade com acesso seguro
            para a equipe Frutalize.
          </p>
        </div>
        <p className="text-sm text-white/45">
          Uso exclusivo de colaboradores autorizados.
        </p>
      </section>

      <section className="page-inset flex min-h-screen items-center justify-center">
        <div className="w-full max-w-md">
          <div className="mb-10 lg:hidden">
            <Image
              className="h-auto w-[116.16px]"
              src="/frutalize-logo.svg"
              alt="Frutalize, polpas de frutas"
              width={176}
              height={71}
              priority
              unoptimized
            />
          </div>

          <h2 className="text-3xl font-semibold tracking-[-0.035em] text-foreground">
            Bem-vindo de volta
          </h2>
          <p className="mt-3 leading-7 text-muted">
            Entre com o e-mail e senha informados pelo administrador.
          </p>

          <LoginForm
            configured={configured}
            error={typeof erro === "string" ? erro : undefined}
            returnPath={safeReturnPath(retorno)}
            turnstile={{
              enabled: turnstile.enabled,
              ready: turnstile.ready,
              siteKey: turnstile.siteKey,
            }}
          />

          <p className="mt-7 text-center text-sm">
            <Link className="text-link" href="/esqueci-senha">
              Esqueceu a senha?
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
