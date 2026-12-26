import Link from "next/link";
import { notFound } from "next/navigation";
import { getAccess } from "@/lib/auth";
import { dateTime, money, quantity, shortDate } from "@/lib/inventory/format";
import {
  displayLotCode,
  productionRunLabel,
} from "@/lib/inventory/lot-display";
import { sealerStampText } from "@/lib/inventory/sealer-stamp";
import { isUuid } from "@/lib/inventory/validation";
import { productionStatusLabel } from "@/lib/production/status";
import { DataNotice, PageHeading, Panel } from "@/components/inventory/ui";
import { DashboardOperations } from "@/components/production/dashboard-operations";
import { terminalSnapshot } from "@/lib/production/ui-types";

export const instant = false;

export default async function ProductionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const [runResult, inputsResult, statusResult, terminalResult] =
    await Promise.all([
      access.supabase
        .from("inventory_production_runs")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
      access.supabase
        .from("inventory_production_inputs")
        .select("*")
        .eq("production_run_id", id)
        .order("created_at"),
      access.supabase
        .from("production_runs")
        .select("operational_status")
        .eq("id", id)
        .maybeSingle(),
      access.supabase.rpc("production_terminal_snapshot"),
    ]);
  if (runResult.error || inputsResult.error || statusResult.error)
    return <DataNotice />;
  if (!runResult.data) notFound();
  const run = runResult.data;
  const inputs = inputsResult.data ?? [];
  const status = statusResult.data?.operational_status ?? run.status;

  return (
    <>
      <PageHeading
        eyebrow="Dashboard administrativo · Produção"
        title={productionRunLabel(run)}
        description="Acompanhe custos, insumos e lote de saída e opere esta ordem na visualização do dashboard."
      >
        <Link className="btn btn-secondary" href="/dashboard/producao">
          Voltar às ordens
        </Link>
      </PageHeading>
      <Panel title="Resumo da ordem">
        <dl className="details-grid">
          <div>
            <dt className="muted text-sm">Situação</dt>
            <dd className="font-semibold">{productionStatusLabel(status)}</dd>
          </div>
          <div>
            <dt className="muted text-sm">Iniciada em</dt>
            <dd>{dateTime(run.started_at)}</dd>
          </div>
          <div>
            <dt className="muted text-sm">Concluída em</dt>
            <dd>{run.completed_at ? dateTime(run.completed_at) : "—"}</dd>
          </div>
          <div>
            <dt className="muted text-sm">Insumos</dt>
            <dd>{run.input_count}</dd>
          </div>
          <div>
            <dt className="muted text-sm">Custo dos insumos</dt>
            <dd>{money(run.total_input_cost)}</dd>
          </div>
          <div>
            <dt className="muted text-sm">Lote produzido</dt>
            <dd>{displayLotCode(run.sealer_lot_code) ?? "—"}</dd>
          </div>
          {run.sealer_lot_code && run.manufactured_on && run.expires_on && (
            <div>
              <dt className="muted text-sm">Datador da seladora</dt>
              <dd>
                <pre className="font-mono text-sm whitespace-pre-wrap">
                  {sealerStampText({
                    manufacturedOn: run.manufactured_on,
                    expiresOn: run.expires_on,
                    lotCode: run.sealer_lot_code,
                  })}
                </pre>
                <span className="muted text-sm">
                  Fabricação {shortDate(run.manufactured_on)} · validade{" "}
                  {shortDate(run.expires_on)}
                </span>
              </dd>
            </div>
          )}
          {run.output_quantity != null && (
            <div>
              <dt className="muted text-sm">Quantidade produzida</dt>
              <dd>
                {quantity(run.output_quantity, run.output_unit ?? undefined)}
              </dd>
            </div>
          )}
        </dl>
      </Panel>
      {!terminalResult.error && terminalResult.data && (
        <DashboardOperations
          initial={terminalSnapshot(terminalResult.data)}
          runId={id}
        />
      )}
      <Panel title="Insumos consumidos">
        {inputs.length === 0 ? (
          <p className="panel-inset muted text-sm">
            Nenhum insumo consumido até agora.
          </p>
        ) : (
          <div className="table-scroll">
            <table>
              <caption className="sr-only">Insumos consumidos na ordem</caption>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Lote de origem</th>
                  <th>Quantidade</th>
                  <th>Custo</th>
                </tr>
              </thead>
              <tbody>
                {inputs.map((input) => (
                  <tr key={input.id}>
                    <td>
                      {input.product_name}
                      {input.is_default ? "" : ` · ${input.variant_name}`}
                    </td>
                    <td>
                      {displayLotCode(input.source_sealer_lot_code) ??
                        input.product_name}
                    </td>
                    <td>{quantity(input.quantity, input.unit)}</td>
                    <td>{money(input.input_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
