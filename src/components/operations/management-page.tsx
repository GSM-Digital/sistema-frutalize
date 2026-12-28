import { StaffPresence } from "@/components/staff-presence";
import {
  ReportDialogProvider,
  ReportTrigger,
} from "@/components/support/report-dialog";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAccess, getProductionAccess } from "@/lib/auth";
import {
  operationsModules,
  type OperationsModule,
} from "@/lib/operations/types";
import { moduleNames } from "@/lib/operations/forms";
import {
  OperationsWorkspace,
  type Snapshot,
} from "@/components/operations/workspace";
import { logout } from "@/app/dashboard/actions";

export async function ManagementPage({
  requested,
  surface,
}: {
  requested: string;
  surface: "dashboard" | "standalone";
}) {
  await connection();
  if (!operationsModules.includes(requested as OperationsModule)) notFound();
  const selectedModule = requested as OperationsModule;
  const access =
    surface === "dashboard" ? await getAccess() : await getProductionAccess();
  if (access.status !== "ready")
    return (
      <main className="mx-auto max-w-xl p-8">
        <h1 className="text-2xl font-semibold">Acesso indisponível</h1>
        <p className="mt-4">
          Seu vínculo precisa estar ativo para operar o sistema.
        </p>
        <form action={logout}>
          <button className="btn btn-secondary mt-5">Sair</button>
        </form>
      </main>
    );
  const allowed =
    access.member.role === "admin"
      ? [...operationsModules]
      : access.member.role === "manager"
        ? ["staff", "time"]
        : ["time"];
  const authorized = allowed.includes(selectedModule);
  const loadCommercial =
    authorized &&
    selectedModule === "finance" &&
    access.member.role === "admin";
  const loadCatalog = authorized && access.member.role === "admin";
  const [snapshotResult, commercialResult, variantsResult, categoriesResult] =
    await Promise.all([
      authorized
        ? access.supabase.rpc("operations_snapshot", {
            p_module: selectedModule,
          })
        : Promise.resolve({ data: null, error: { code: "42501" } }),
      loadCommercial
        ? access.supabase.rpc("operations_snapshot", {
            p_module: "commercial",
          })
        : Promise.resolve({ data: null, error: null }),
      loadCatalog
        ? access.supabase
            .from("inventory_variants")
            .select("id,name,product_name,sku,unit_weight_kg")
            .eq("active", true)
            .eq("product_active", true)
            .eq("category_active", true)
            .order("product_name")
            .limit(1000)
        : Promise.resolve({ data: null, error: null }),
      loadCatalog
        ? access.supabase
            .from("categories")
            .select("id,name")
            .eq("active", true)
            .order("name")
            .limit(1000)
        : Promise.resolve({ data: null, error: null }),
    ]);
  const { data, error } = snapshotResult;
  const snapshot = data as Snapshot | null;
  if (snapshot && loadCommercial) {
    if (!commercialResult.error && commercialResult.data)
      snapshot.commercial = commercialResult.data as Snapshot[string];
  }
  if (snapshot && access.member.role === "admin") {
    const variants = variantsResult;
    const categories = categoriesResult;
    snapshot.variants =
      variants.data?.map((row) => ({
        ...row,
        name: `${row.product_name} · ${row.name}`,
      })) ?? [];
    snapshot.categories = categories.data ?? [];
  }
  const page = (
    <div
      className={
        surface === "standalone"
          ? "layout-stack page-inset mx-auto max-w-7xl"
          : "layout-stack"
      }
    >
      {surface === "standalone" && (
        <header className="flex flex-wrap items-center justify-between gap-4">
          <StaffPresence />
          <Link className="text-xl font-bold text-brand" href="/gestao">
            Frutalize
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">{access.member.display_name}</span>
            <ReportTrigger className="text-link">
              Reportar problema
            </ReportTrigger>
            <form action={logout}>
              <button className="btn btn-secondary">Sair</button>
            </form>
          </div>
        </header>
      )}
      {surface === "standalone" && (
        <nav className="flex flex-wrap gap-2" aria-label="Módulos de gestão">
          {allowed.map((item) => (
            <Link
              className={`btn ${item === selectedModule ? "btn-primary" : "btn-secondary"}`}
              href={`/gestao/${item}`}
              key={item}
            >
              {moduleNames[item as OperationsModule]}
            </Link>
          ))}
        </nav>
      )}
      <div className="page-heading">
        <div>
          <h1>{moduleNames[selectedModule]}</h1>
        </div>
      </div>
      {error || !snapshot ? (
        <div className="notice" role="alert">
          {error?.code === "42501"
            ? "Seu papel não permite consultar este módulo."
            : "O módulo está indisponível. Confira a conexão e a preparação do banco antes de operar."}
        </div>
      ) : (
        <OperationsWorkspace
          module={selectedModule}
          snapshot={snapshot}
          documentBasePath={
            surface === "dashboard"
              ? "/dashboard/gestao/documento"
              : "/gestao/documento"
          }
        />
      )}
    </div>
  );
  return surface === "standalone" ? (
    <ReportDialogProvider>{page}</ReportDialogProvider>
  ) : (
    page
  );
}
