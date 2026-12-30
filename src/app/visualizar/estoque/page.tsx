import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LotsTable } from "@/components/inventory/lots-table";
import { PageHeading, Panel } from "@/components/inventory/ui";
import {
  filterLotsView,
  parseLotColumnFilters,
} from "@/lib/inventory/lot-filters";
import type { InventoryLot, SearchParams } from "@/lib/inventory/types";
import { TourHeader, TourRoot } from "@/components/tour/tour-root";

export const instant = false;

function previewLot(
  values: Partial<InventoryLot> &
    Pick<
      InventoryLot,
      "id" | "product_name" | "location_id" | "location_name" | "variant_id"
    >,
): InventoryLot {
  return {
    receipt_id: null,
    code: values.code ?? `LOTE-${values.id}`,
    supplier_id: null,
    production_run_id: null,
    supplier_lot: "",
    reference: "",
    received_at: "2026-12-01T12:00:00Z",
    manufactured_on: null,
    expires_on: "2027-03-01",
    expiry_source: "internal",
    unit: "kg",
    initial_quantity: 10,
    initial_weight_kg: 10,
    total_cost: 10,
    unit_cost: 1,
    quantity: 8,
    inspection_notes: "",
    created_by: "preview",
    created_at: "2026-12-01T12:00:00Z",
    category_name: "Polpas",
    variant_name: "Padrão",
    sku: values.sku ?? `SKU-${values.id}`,
    is_default: true,
    has_variants: false,
    supplier_name: "Fornecedor",
    origin: "supplier",
    preparation_batch_id: null,
    remaining_weight_kg: values.quantity ?? 8,
    search_text: values.product_name,
    received_by_name: "Ana Recebimento",
    ...values,
  };
}

const previewLots: InventoryLot[] = [
  previewLot({
    id: "1",
    variant_id: "goiaba",
    product_name: "Polpa Goiaba",
    location_id: "f1",
    location_name: "Freezer 1",
    quantity: 12,
    initial_quantity: 12,
    expires_on: "2026-12-10",
    code: "GOI-01",
    sealer_lot_code: "0001",
    sku: "GOIABA",
  }),
  previewLot({
    id: "2",
    variant_id: "goiaba",
    product_name: "Polpa Goiaba",
    location_id: "f1",
    location_name: "Freezer 1",
    quantity: 2,
    initial_quantity: 12,
    expires_on: "2027-01-05",
    code: "GOI-02",
    sealer_lot_code: "0002",
    sku: "GOIABA",
  }),
  previewLot({
    id: "3",
    variant_id: "manga",
    product_name: "Polpa Manga",
    location_id: "f2",
    location_name: "Freezer 2",
    quantity: 6,
    initial_quantity: 6,
    expires_on: "2027-04-01",
    code: "MAN-01",
    sealer_lot_code: "0003",
    sku: "MANGA",
  }),
  previewLot({
    id: "4",
    variant_id: "acerola",
    product_name: "Polpa Acerola",
    location_id: "f1",
    location_name: "Freezer 1",
    quantity: 4.5,
    initial_quantity: 9,
    expires_on: "2026-12-28",
    code: "ACE-01",
    sealer_lot_code: "0004",
    sku: "ACEROLA",
  }),
  previewLot({
    id: "5",
    variant_id: "embalagem",
    product_name: "Embalagem 1 kg",
    location_id: "d1",
    location_name: "Depósito",
    quantity: 0,
    initial_quantity: 40,
    expires_on: null,
    expiry_source: "not_applicable",
    unit: "un",
    code: "EMB-01",
    sealer_lot_code: "0005",
    sku: "EMB1KG",
  }),
  previewLot({
    id: "6",
    variant_id: "caju",
    product_name: "Polpa Caju",
    location_id: "f2",
    location_name: "Freezer 2",
    quantity: 9,
    initial_quantity: 10,
    expires_on: "2027-02-15",
    code: "CAJ-01",
    sealer_lot_code: "0006",
    sku: "CAJU",
  }),
];

export default async function StockPreviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  await connection();
  const search = await searchParams;
  const today = "2026-12-22";
  const filters = parseLotColumnFilters(search);
  const filtered = filterLotsView(previewLots, filters, today);
  return (
    <TourRoot userId="preview-local" role="admin">
      <div className="app-shell" style={{ gridTemplateColumns: "1fr" }}>
        <div className="app-body">
          <TourHeader />
          <main className="app-content layout-stack">
            <PageHeading title="Estoque" />
            <Panel title="Posição do estoque">
              <LotsTable
                lots={filtered}
                sourceLots={previewLots}
                today={today}
                search={search}
                filteredCount={filtered.length}
              />
            </Panel>
          </main>
        </div>
      </div>
    </TourRoot>
  );
}
