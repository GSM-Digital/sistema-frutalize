import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { DashboardOperations } from "@/components/production/dashboard-operations";
import { ProductionTerminal } from "@/components/production/terminal";
import { Navigation } from "@/components/inventory/navigation";
import { SidebarControls } from "@/components/inventory/sidebar-controls";
import { previewRunId, previewSnapshot } from "@/lib/production/preview";
import { TourHeader, TourRoot } from "@/components/tour/tour-root";

export const instant = false;

export default async function VisualizarPage({
  searchParams,
}: {
  searchParams: Promise<{ visao?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { visao } = await searchParams;
  const terminal = visao === "terminal" || visao === "fila";
  return (
    <div>
      <nav
        className="flex flex-wrap gap-2 border-b border-line bg-surface p-4"
        aria-label="Prévia local"
      >
        <Link
          className={`btn ${!terminal ? "btn-primary" : "btn-secondary"}`}
          href="/visualizar"
        >
          Dashboard
        </Link>
        <Link
          className={`btn ${visao === "terminal" ? "btn-primary" : "btn-secondary"}`}
          href="/visualizar?visao=terminal"
        >
          Terminal · ordem
        </Link>
        <Link
          className={`btn ${visao === "fila" ? "btn-primary" : "btn-secondary"}`}
          href="/visualizar?visao=fila"
        >
          Terminal · fila
        </Link>
        <Link className="btn btn-secondary" href="/visualizar/preparo">
          Terminal · preparo
        </Link>
        <Link className="btn btn-secondary" href="/visualizar/ponto">
          Ponto
        </Link>
        <Link className="btn btn-secondary" href="/visualizar/estoque">
          Estoque
        </Link>
        <Link className="btn btn-secondary" href="/visualizar/lote">
          Detalhe do lote
        </Link>
        <Link className="btn btn-secondary" href="/visualizar/esteira">
          Esteira
        </Link>
        <Link className="btn btn-secondary" href="/visualizar/embalagens">
          Embalagens
        </Link>
        <span className="self-center text-sm text-muted">
          Dados fictícios, sem conexão com o banco. Ações desativadas.
        </span>
      </nav>
      {terminal ? (
        <ProductionTerminal
          key={visao}
          initial={previewSnapshot}
          initialRunId={visao === "terminal" ? previewRunId : undefined}
          preview
        />
      ) : (
        <TourRoot userId="preview-local" role="admin">
          <div className="app-shell">
            <aside className="sidebar">
              <div className="brand">
                <Image
                  className="brand-logo"
                  src="/frutalize-logo.svg"
                  alt="Frutalize, polpas de frutas"
                  width={190}
                  height={77}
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
              </div>
              <Navigation
                account={{
                  name: "Administrador Frutalize",
                  email: "admin@frutalize.example",
                  role: "admin",
                }}
              />
              <SidebarControls
                account={{
                  name: "Administrador Frutalize",
                  email: "admin@frutalize.example",
                  role: "admin",
                }}
              />
            </aside>
            <div className="app-body">
              <TourHeader />
              <main className="app-content layout-stack">
                <div className="page-heading" data-tour="page-heading">
                  <div>
                    <h1>
                      {previewSnapshot.runs[0].inputs[0]?.product_name ??
                        "Produção"}
                      {previewSnapshot.runs[0].sealer_lot_code
                        ? ` · L ${previewSnapshot.runs[0].sealer_lot_code}`
                        : ""}
                    </h1>
                  </div>
                </div>
                <DashboardOperations
                  initial={previewSnapshot}
                  runId={previewRunId}
                  preview
                />
              </main>
            </div>
          </div>
        </TourRoot>
      )}
    </div>
  );
}
