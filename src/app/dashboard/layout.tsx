import Link from "next/link";
import Image from "next/image";
import { connection } from "next/server";
import { getAccess } from "@/lib/auth";
import { DashboardShell } from "@/components/inventory/dashboard-shell";
import { Navigation } from "@/components/inventory/navigation";
import { SidebarControls } from "@/components/inventory/sidebar-controls";
import { StaffPresence } from "@/components/staff-presence";
import { TourHeader, TourRoot } from "@/components/tour/tour-root";
import { logout } from "./actions";

export const instant = false;
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  const access = await getAccess();
  if (access.status !== "ready")
    return (
      <main className="page-inset mx-auto flex min-h-screen max-w-xl items-center">
        <section className="panel panel-inset">
          <h1 className="mt-3 text-2xl font-semibold">
            {access.status === "forbidden"
              ? "Acesso aguardando liberação"
              : "Estoque em preparação"}
          </h1>
          <p className="muted mt-4 leading-7">
            {access.status === "forbidden"
              ? "Nesta fase, o estoque está disponível para administradores autorizados. Solicite a liberação ao responsável pelo sistema."
              : "O administrador precisa concluir a preparação do ambiente para liberar o estoque."}
          </p>
          <form action={logout} className="mt-6">
            <button type="submit" className="btn btn-secondary">
              Voltar ao login
            </button>
          </form>
        </section>
      </main>
    );
  let tourState: unknown;
  const tourQuery = await access.supabase
    .from("staff_members")
    .select("onboarding_state")
    .eq("user_id", access.user.id)
    .maybeSingle();
  if (!tourQuery.error) tourState = tourQuery.data?.onboarding_state ?? {};
  return (
    <TourRoot
      userId={access.user.id}
      initialState={tourState}
      role={access.member.role}
    >
      <DashboardShell>
        <StaffPresence />
        <a href="#conteudo" className="skip-link">
          Ir para o conteúdo
        </a>
        <aside className="sidebar">
          <Link
            href="/dashboard"
            className="brand"
            aria-label="Frutalize, ir ao início"
          >
            <Image
              className="brand-logo"
              src="/frutalize-logo.svg"
              alt="Frutalize, polpas de frutas"
              width={190}
              height={77}
              priority
              unoptimized
            />
            <Image
              className="brand-mark"
              src="/icon.svg"
              alt=""
              width={42}
              height={42}
              unoptimized
            />
          </Link>
          <Navigation
            account={{
              name: access.member.display_name,
              email: access.user.email ?? "",
              role: access.member.role,
            }}
          />
          <SidebarControls
            account={{
              name: access.member.display_name,
              email: access.user.email ?? "",
              role: access.member.role,
            }}
          />
        </aside>
        <div className="app-body">
          <TourHeader />
          <main id="conteudo" className="app-content layout-stack">
            {children}
          </main>
        </div>
      </DashboardShell>
    </TourRoot>
  );
}
