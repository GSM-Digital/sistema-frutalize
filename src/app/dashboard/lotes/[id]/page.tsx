import Link from "next/link";
import type { PreparationSnapshot } from "@/lib/preparation/types";
import { notFound } from "next/navigation";
import { getAccess } from "@/lib/auth";
import {
  businessDate,
  businessDateTime,
  isUuid,
  listParams,
} from "@/lib/inventory/validation";
import { dateTime, money, quantity, shortDate } from "@/lib/inventory/format";
import type { SearchParams } from "@/lib/inventory/types";
import { MovementForm } from "@/components/inventory/forms";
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
  const [lotResult, movements, preparation] = await Promise.all([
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
    access.supabase.rpc("preparation_snapshot"),
  ]);
  if (lotResult.error || movements.error || preparation.error)
    return <DataNotice />;
  if (!lotResult.data) notFound();
  const lot = lotResult.data;
  const receiptAudit =
    lot.origin === "supplier" && lot.receipt_id
      ? await access.supabase
          .from("audit_events")
          .select("actor_name")
          .eq("entity", "receipts")
          .eq("record_id", lot.receipt_id)
          .eq("action", "INSERT")
          .maybeSingle()
      : null;
  if (receiptAudit?.error) return <DataNotice />;
  const { data: qualityPhotoId } =
    lot.origin === "supplier" && lot.receipt_id
      ? await access.supabase.rpc("receipt_quality_photo", { p_lot_id: id })
      : { data: null };
  const receivedBy = receiptAudit?.data?.actor_name?.trim() || "Não informado";
  const preparationData = preparation.data as unknown as PreparationSnapshot;
  const needsPreparation =
    lot.origin === "supplier" &&
    preparationData.rawLots.some(
      (source) =>
        source.id === lot.id &&
        preparationData.guides.some(
          (guide) =>
            guide.productId === source.productId && guide.status === "approved",
        ),
    );
  const today = businessDate();
  const now = businessDateTime();
  const details = [
    ...(lot.is_default
      ? []
      : [["Tamanho/embalagem", `${lot.variant_name} · ${lot.sku}`]]),
    ["Local físico", lot.location_name],
    ...(lot.origin === "preparation"
      ? [
          ["Origem", "Preparo de frutas"],
          ["Lote de fruta recebido", lot.reference],
          ["Preparo", lot.code.replace(/-\d+$/, "")],
        ]
      : lot.origin === "production"
        ? [
            ["Origem", "Produção interna"],
            ["Processo de produção", lot.reference],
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
      lot.manufactured_on ? shortDate(lot.manufactured_on) : "Não informada",
    ],
    ["Validade", lot.expires_on ? shortDate(lot.expires_on) : "Não se aplica"],
    [
      "Origem da validade",
      lot.expiry_source === "supplier"
        ? "Fornecedor"
        : lot.expiry_source === "internal"
          ? "Definida internamente"
          : "Não se aplica",
    ],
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
        description={`Lote interno ${lot.code}`}
      >
        <Link className="btn btn-secondary" href="/dashboard/lotes">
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
          {qualityPhotoId && (
            <a
              className="text-link mt-3 inline-block"
              href={`/dashboard/gestao/documento/${qualityPhotoId}`}
            >
              Baixar foto da conferência
            </a>
          )}
        </div>
      </Panel>
      <Panel
        title="Movimentar este lote"
        description="Envie para produção, registre uma saída externa ou dê baixa por perda."
      >
        <div className="panel-inset">
          {needsPreparation && (
            <p className="notice mb-4">
              Esta fruta passa pelo preparo antes da despolpa.
            </p>
          )}
          <MovementForm
            lot={lot}
            requestId={crypto.randomUUID()}
            now={now}
            today={today}
            needsPreparation={needsPreparation}
          />
        </div>
      </Panel>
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
