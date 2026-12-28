import { notFound } from "next/navigation";
import { PageHeading, Panel } from "@/components/inventory/ui";
import { lotTraceabilityDetails } from "@/lib/inventory/lot-traceability";
import type { InventoryLot } from "@/lib/inventory/types";

export const instant = false;

const previewLot: InventoryLot = {
  id: "lote-preview",
  receipt_id: "recibo-preview",
  code: "MAN-01",
  variant_id: "manga",
  location_id: "camara",
  supplier_id: "forn",
  production_run_id: null,
  supplier_lot: "F-22",
  reference: "NF-100",
  received_at: "2026-12-20T12:00:00Z",
  manufactured_on: "2026-12-18",
  expires_on: "2027-01-20",
  expiry_source: "supplier",
  unit: "kg",
  initial_quantity: 20,
  initial_weight_kg: 20,
  total_cost: 80,
  unit_cost: 4,
  quantity: 12,
  inspection_notes: "Fruta firme e sem sinais de deterioração.",
  created_by: "ana",
  created_at: "2026-12-20T12:05:00Z",
  product_name: "Fruta Manga",
  category_name: "Frutas recebidas",
  variant_name: "Padrão",
  sku: "MANGA",
  is_default: true,
  has_variants: false,
  location_name: "Câmara fria",
  supplier_name: "Sítio Boa Vista",
  origin: "supplier",
  preparation_batch_id: null,
  remaining_weight_kg: 12,
  search_text: "Fruta Manga",
  sealer_lot_code: "0008",
  received_by_name: "Ana Recebimento",
};

export default function LotPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const details = lotTraceabilityDetails(previewLot, {
    sealerLotCode: previewLot.sealer_lot_code ?? null,
    manufacturedOn: previewLot.manufactured_on,
    expiresOn: previewLot.expires_on,
    receivedBy: previewLot.received_by_name ?? undefined,
  });
  return (
    <div className="app-shell" style={{ gridTemplateColumns: "1fr" }}>
      <div className="app-body">
        <main className="app-content layout-stack">
          <PageHeading title={previewLot.product_name} />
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
              <h3 className="text-sm font-semibold">Histórico da esteira</h3>
              <ol className="mt-4 grid gap-4">
                <li className="grid gap-1 border-b border-line pb-4">
                  <strong>Entrada em Estoque de frutas</strong>
                  <p className="muted text-sm">
                    Ana Recebimento · 20/12/2026 09:05
                  </p>
                </li>
              </ol>
            </div>
          </Panel>
        </main>
      </div>
    </div>
  );
}
