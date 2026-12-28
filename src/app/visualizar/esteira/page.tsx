import { notFound } from "next/navigation";
import { StockBoard } from "@/components/inventory/stock-board";
import { PageHeading } from "@/components/inventory/ui";
import type { StockBoardData } from "@/lib/inventory/stock-board";

export const instant = false;

const columns = [
  { id: "c1", title: "Estoque de frutas", stage: 1 as const, is_default: true },
  { id: "c2", title: "Preparação", stage: 2 as const, is_default: true },
  {
    id: "c3",
    title: "Aguardando produção",
    stage: 3 as const,
    is_default: true,
  },
  { id: "c4", title: "Produção", stage: 4 as const, is_default: true },
  { id: "c5", title: "Estoque congelado", stage: 5 as const, is_default: true },
];

const data: StockBoardData = {
  server_time: Date.parse("2026-12-28T12:00:00.000Z"),
  columns,
  stats: [],
  cards: [
    {
      column_id: "c4",
      id: "run-1",
      history_lot_id: "lot-1",
      detail_lot_id: "lot-1",
      production_id: "run-1",
      code: "PRD-1",
      product_name: "Fruta Manga",
      location_name: null,
      quantity: 8,
      unit: "kg",
      expires_on: "2027-01-10",
      entered_at: "2026-12-28T10:00:00.000Z",
      stage: 4,
      can_move: true,
      can_return: false,
      input_weight_kg: 8,
      prepared_weight_kg: 7.2,
      waste_weight_kg: 0.8,
      sealer_lot_code: "0008",
      manufactured_on: "2026-12-28",
    },
  ],
};

export default function ProductionBoardPreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <div className="app-shell" style={{ gridTemplateColumns: "1fr" }}>
      <div className="app-body">
        <main className="app-content layout-stack">
          <PageHeading title="Esteira de produção" />
          <StockBoard
            data={data}
            today="2026-12-28"
            products={[
              {
                id: "pulp-1",
                name: "Polpa Manga",
                productId: "prod-1",
                productName: "Polpa Manga",
                variantName: "Pacote 100g",
                unitWeightKg: 0.1,
                shelfLifeMonths: 12,
              },
            ]}
            productsWithoutPackaging={[]}
            freezers={[{ id: "f1", name: "Freezer 1" }]}
            productInputs={[
              {
                productId: "prod-1",
                variantId: null,
                inputVariantId: "bag-1",
                inputName: "Pacotes de 100g",
                quantityPerUnit: 1,
                unit: "un",
                available: 80,
              },
            ]}
          />
        </main>
      </div>
    </div>
  );
}
