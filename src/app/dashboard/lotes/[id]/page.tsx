import Link from "next/link";
import {
  stockStageDuration,
  stockStages,
  type StockBoardEvent,
} from "@/lib/inventory/stock-board";
import { notFound } from "next/navigation";
import { getAccess } from "@/lib/auth";
import { stockArea } from "@/lib/navigation";
import { businessDate, isUuid, listParams } from "@/lib/inventory/validation";
import { dateTime, money, quantity, shortDate } from "@/lib/inventory/format";
import { displayLotCode, visibleCatalogSku } from "@/lib/inventory/lot-display";
import {
  sealerTraceFromValues,
  type SealerTrace,
} from "@/lib/inventory/sealer-stamp";
import { type SearchParams } from "@/lib/inventory/types";
import {
  invoiceFileKind,
  parseReceiptAttachments,
  resolveLotInvoiceAttachment,
} from "@/lib/inventory/invoice-attachment";
import { ReceiptPhotoViewer } from "@/components/inventory/receipt-photo-viewer";
import {
  DataNotice,
  LotBadge,
  MovementsTable,
  PageHeading,
  Pagination,
  Panel,
} from "@/components/inventory/ui";
export const instant = false;
export default async function LotPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const access = await getAccess();
  if (access.status !== "ready") return null;
  const search = await searchParams;
  const { page, from, to } = listParams(search);
  const [lotResult, movements, historyResult] = await Promise.all([
    access.supabase
      .from("inventory_lots")
      .select("*")
      .eq("id", id)
      .maybeSingle(),
    access.supabase
      .from("inventory_movements")
      .select("*", { count: "exact" })
      .eq("lot_id", id)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
    access.supabase.rpc("production_board_history", { p_lot_id: id }),
  ]);
  if (lotResult.error || movements.error) return <DataNotice />;
  if (!lotResult.data) notFound();
  const lot = lotResult.data;
  const history = historyResult.data as unknown as StockBoardEvent[] | null;
  const lotTrace = sealerTraceFromValues(lot);
  let sealerTraces: SealerTrace[] = lotTrace ? [lotTrace] : [];
  if (!sealerTraces.length) {
    if (lot.production_run_id) {
      const runResult = await access.supabase
        .from("inventory_production_runs")
        .select("code, manufactured_on, expires_on, sealer_lot_code")
        .eq("id", lot.production_run_id)
        .maybeSingle();
      if (runResult.error) return <DataNotice />;
      const runTrace = runResult.data
        ? sealerTraceFromValues(runResult.data)
        : null;
      if (runTrace) sealerTraces = [runTrace];
    } else {
      const inputsResult = await access.supabase
        .from("inventory_production_inputs")
        .select("production_run_id")
        .eq("source_lot_id", id);
      if (inputsResult.error) return <DataNotice />;
      const runIds = [
        ...new Set(
          (inputsResult.data ?? []).map((input) => input.production_run_id),
        ),
      ];
      if (runIds.length) {
        const runsResult = await access.supabase
          .from("inventory_production_runs")
          .select("code, manufactured_on, expires_on, sealer_lot_code")
          .in("id", runIds)
          .order("started_at", { ascending: false });
        if (runsResult.error) return <DataNotice />;
        sealerTraces = (runsResult.data ?? []).flatMap((run) => {
          const trace = sealerTraceFromValues(run);
          return trace ? [trace] : [];
        });
      }
    }
  }
  const productionTrace =
    lot.origin === "production" ? (sealerTraces[0] ?? null) : null;
  const manufacturedOn =
    lot.manufactured_on ?? productionTrace?.manufacturedOn ?? null;
  const expiresOn = lot.expires_on ?? productionTrace?.expiresOn ?? null;
  const sealerLotCode = lot.sealer_lot_code ?? productionTrace?.lotCode ?? null;
  const receiptId =
    lot.origin === "supplier" && lot.receipt_id ? lot.receipt_id : null;
  const [receiptAudit, qualityPhotos, invoicePhoto, receivingSnapshot] =
    await Promise.all([
      receiptId
        ? access.supabase
            .from("audit_events")
            .select("actor_name")
            .eq("entity", "receipts")
            .eq("record_id", receiptId)
            .eq("action", "INSERT")
            .maybeSingle()
        : Promise.resolve(null),
      receiptId
        ? access.supabase.rpc("receipt_quality_photos", { p_lot_id: id })
        : Promise.resolve({ data: [] as string[] }),
      receiptId
        ? access.supabase.rpc("receipt_invoice_photo", { p_lot_id: id })
        : Promise.resolve({ data: null as string | null }),
      receiptId
        ? access.supabase.rpc("operations_snapshot", {
            p_module: "receiving",
          })
        : Promise.resolve({ data: null }),
    ]);
  if (receiptAudit?.error) return <DataNotice />;
  const qualityPhotoIds = qualityPhotos.data;
  const invoicePhotoId = invoicePhoto.data;
  const invoiceAttachment = resolveLotInvoiceAttachment({
    attachments: parseReceiptAttachments(
      (receivingSnapshot.data as { attachments?: unknown } | null)?.attachments,
    ),
    invoicePhotoId: invoicePhotoId ?? null,
    receiptId,
  });
  const invoiceKind = invoiceAttachment
    ? invoiceFileKind(invoiceAttachment)
    : null;
  const receivedBy = receiptAudit?.data?.actor_name?.trim() || "Não informado";
  const today = businessDate();
  const details = [
    ...(lot.is_default
      ? []
      : [
          [
            "Tamanho/embalagem",
            visibleCatalogSku(lot.sku)
              ? `${lot.variant_name} · ${visibleCatalogSku(lot.sku)}`
              : lot.variant_name,
          ],
        ]),
    ["Local físico", lot.location_name],
    ...(lot.origin === "preparation"
      ? [
          ["Origem", "Preparo de frutas"],
          [
            "Lote de fruta recebido",
            displayLotCode(lot.sealer_lot_code) ?? lot.product_name,
          ],
          ["Preparo", displayLotCode(lot.sealer_lot_code) ?? lot.product_name],
        ]
      : lot.origin === "production"
        ? [
            ["Origem", "Produção interna"],
            [
              "Processo de produção",
              displayLotCode(sealerLotCode) ?? lot.product_name,
            ],
          ]
        : [
            ["Fornecedor", lot.supplier_name],
            ["Documento", lot.reference],
            ["Lote do fornecedor", lot.supplier_lot || "Não informado"],
          ]),
    [
      lot.origin === "production"
        ? "Finalização"
        : lot.origin === "preparation"
          ? "Preparo"
          : "Recebimento",
      dateTime(lot.received_at),
    ],
    ...(lot.origin === "supplier" ? [["Registrado por", receivedBy]] : []),
    [
      "Fabricação",
      manufacturedOn ? shortDate(manufacturedOn) : "Não informada",
    ],
    ["Validade", expiresOn ? shortDate(expiresOn) : "Não se aplica"],
    ...(sealerLotCode ? [["Lote do datador", `L ${sealerLotCode}`]] : []),
    ["Quantidade recebida", quantity(lot.initial_quantity, lot.unit)],
    [
      "Peso líquido recebido",
      lot.initial_weight_kg === null
        ? "Não informado"
        : quantity(lot.initial_weight_kg, "kg"),
    ],
    [
      lot.origin === "production" || lot.origin === "preparation"
        ? "Custo dos insumos"
        : "Preço total de entrada",
      money(lot.total_cost),
    ],
    [`Custo por ${lot.unit}`, money(lot.unit_cost, 6)],
    ["Registro real", dateTime(lot.created_at)],
  ];
  return (
    <>
      <PageHeading
        eyebrow="Detalhes do lote"
        title={lot.product_name}
        description={
          displayLotCode(sealerLotCode)
            ? `Lote ${displayLotCode(sealerLotCode)}`
            : lot.product_name
        }
      >
        <Link className="btn btn-secondary" href={stockArea.href}>
          Voltar ao estoque
        </Link>
      </PageHeading>
      <div className="lot-summary">
        <div>
          <p className="muted text-sm">Saldo atual</p>
          <strong>{quantity(lot.quantity, lot.unit)}</strong>
          {lot.remaining_weight_kg !== null && (
            <p className="muted text-sm mt-1">
              Peso proporcional ao recebido:{" "}
              {quantity(lot.remaining_weight_kg, "kg")}
            </p>
          )}
        </div>
        <LotBadge lot={lot} today={today} />
      </div>
      <Panel title="Rastreabilidade do lote">
        <dl className="details-grid">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="border-t border-line panel-inset">
          <h3 className="text-sm font-semibold">
            {lot.origin === "production" || lot.origin === "preparation"
              ? "Observações do processo"
              : "Inspeção de qualidade"}
          </h3>
          <p className="muted mt-2 text-sm whitespace-pre-wrap leading-6">
            {lot.inspection_notes}
          </p>
          {qualityPhotoIds && qualityPhotoIds.length > 0 && (
            <div className="lot-attachment-actions">
              <ReceiptPhotoViewer
                photoIds={qualityPhotoIds}
                lotCode={displayLotCode(sealerLotCode) ?? lot.product_name}
              />
            </div>
          )}
          {invoiceAttachment && invoiceKind === "image" && (
            <div className="lot-attachment-actions">
              <ReceiptPhotoViewer
                photoIds={[invoiceAttachment.id]}
                lotCode={displayLotCode(sealerLotCode) ?? lot.product_name}
                label="da nota fiscal"
                title="Foto da nota fiscal"
              />
            </div>
          )}
          {invoiceAttachment && invoiceKind === "pdf" && (
            <div className="lot-attachment-actions">
              <a
                className="text-link receipt-photo-trigger"
                href={`/dashboard/gestao/documento/${invoiceAttachment.id}`}
                target="_blank"
                rel="noreferrer"
              >
                Abrir nota fiscal
              </a>
            </div>
          )}
        </div>
      </Panel>
      {(Boolean(history?.length) ||
        historyResult.error ||
        sealerTraces.length > 0) && (
        <div id="historico-do-quadro" className="scroll-mt-4">
          <Panel title="Histórico da esteira">
            {sealerTraces.length > 0 && (
              <div className="grid gap-4">
                {sealerTraces.map((trace) => (
                  <dl key={`lote-${trace.lotCode}`} className="details-grid">
                    <div>
                      <dt>Fabricação</dt>
                      <dd>{shortDate(trace.manufacturedOn)}</dd>
                    </div>
                    <div>
                      <dt>Validade</dt>
                      <dd>{shortDate(trace.expiresOn)}</dd>
                    </div>
                    <div>
                      <dt>Lote do datador</dt>
                      <dd>{`L ${trace.lotCode}`}</dd>
                    </div>
                  </dl>
                ))}
              </div>
            )}
            {historyResult.error ? (
              <p className="panel-inset muted text-sm">
                Não foi possível consultar as mudanças de etapa.
              </p>
            ) : history?.length ? (
              <ol className="panel-inset grid gap-4">
                {history?.map((event) => (
                  <li
                    key={event.id}
                    className="grid gap-1 border-b border-line pb-4 last:border-b-0 last:pb-0"
                  >
                    <strong>
                      {event.to_stage === null
                        ? "Saída do estoque congelado"
                        : event.from_stage
                          ? `${event.from_column_title ?? stockStages[event.from_stage]} → ${event.to_column_title ?? stockStages[event.to_stage]}`
                          : `Entrada em ${stockStages[event.to_stage]}`}
                    </strong>
                    <p className="muted text-sm">
                      {event.actor_name} · {dateTime(event.entered_at)}
                    </p>
                    {event.quantity !== null && (
                      <p className="muted text-sm">
                        Quantidade movimentada:{" "}
                        {quantity(event.quantity, event.unit ?? lot.unit)}
                      </p>
                    )}
                    {event.prepared_weight_kg !== null && (
                      <p className="muted text-sm">
                        Peso pós-preparo:{" "}
                        {quantity(event.prepared_weight_kg, "kg")}
                        {event.input_weight_kg !== null
                          ? ` · entrada ${quantity(event.input_weight_kg, "kg")}`
                          : ""}
                        {event.waste_weight_kg !== null
                          ? ` · descarte ${quantity(event.waste_weight_kg, "kg")}`
                          : ""}
                      </p>
                    )}
                    {event.photo_ids?.length > 0 && (
                      <div className="lot-attachment-actions">
                        <ReceiptPhotoViewer
                          photoIds={event.photo_ids}
                          lotCode={
                            displayLotCode(sealerLotCode) ?? lot.product_name
                          }
                          label="do preparo concluído"
                          title="Fotos do preparo concluído"
                        />
                      </div>
                    )}
                    {event.seconds !== null && event.from_stage && (
                      <p className="muted text-sm">
                        {event.from_column_title ??
                          stockStages[event.from_stage]}{" "}
                        · {stockStageDuration(event.seconds)}
                      </p>
                    )}
                    {event.output_lot_id && event.output_lot_id !== id && (
                      <Link
                        href={`/dashboard/lotes/${event.output_lot_id}`}
                        className="text-link text-sm"
                      >
                        Ver lote de polpa pronta
                      </Link>
                    )}
                  </li>
                ))}
              </ol>
            ) : null}
          </Panel>
        </div>
      )}
      <Panel
        title="Histórico deste lote"
        description="A data operacional e a data real de cada registro são mantidas separadamente."
      >
        <MovementsTable movements={movements.data} />
        <Pagination
          count={movements.count ?? 0}
          page={page}
          path={`/dashboard/lotes/${id}`}
          params={search}
        />
      </Panel>
    </>
  );
}
