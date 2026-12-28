import { getAccess } from "@/lib/auth";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { PreparationAdministration } from "@/components/production/preparation-administration";
import type { PreparationSnapshot } from "@/lib/preparation/types";

export const instant = false;

export default async function PreparationAdministrationPage() {
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const { data, error } = await access.supabase.rpc("preparation_snapshot");
  if (error || !data || typeof data !== "object" || Array.isArray(data))
    return (
      <ErrorAlert
        className="notice"
        message="Não foi possível carregar o preparo de frutas. Atualize a página. Se o problema continuar, reporte o problema."
        action="carregar o preparo de frutas"
      />
    );
  return (
    <main className="page-inset">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="page-title">Preparo de frutas</h1>
      </div>
      <PreparationAdministration
        initial={data as unknown as PreparationSnapshot}
      />
    </main>
  );
}
