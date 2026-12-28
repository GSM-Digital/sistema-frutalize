import { notFound } from "next/navigation";
import { PageHeading, Panel } from "@/components/inventory/ui";
import { bundlePackagingName } from "@/lib/inventory/packaging-consumption";

export const instant = false;

export default function PackagingPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <div className="app-shell" style={{ gridTemplateColumns: "1fr" }}>
      <div className="app-body">
        <main className="app-content layout-stack">
          <PageHeading title="Embalagens cadastradas" />
          <Panel title="Cadastros da fábrica">
            <div className="table-scroll">
              <table>
                <caption className="sr-only">Embalagens cadastradas</caption>
                <thead>
                  <tr>
                    <th>Identificação</th>
                    <th>Detalhes</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="font-semibold">Pacotes de 100g</td>
                    <td>Embalagens · un</td>
                    <td>Ativo</td>
                  </tr>
                  <tr>
                    <td className="font-semibold">{bundlePackagingName}</td>
                    <td>Embalagens · pct · 10 unidades de 100g</td>
                    <td>Ativo</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>
        </main>
      </div>
    </div>
  );
}
