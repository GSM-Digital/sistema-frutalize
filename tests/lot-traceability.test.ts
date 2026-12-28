import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  lotTraceabilityDetails,
  productionProcessSealerLotLabel,
} from "../src/lib/inventory/lot-traceability";
import type { InventoryLot } from "../src/lib/inventory/types";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function lot(
  values: Partial<InventoryLot> & Pick<InventoryLot, "origin" | "product_name">,
): InventoryLot {
  return {
    id: "lot-1",
    receipt_id: null,
    code: "ITEM-ABC",
    variant_id: "variant-1",
    location_id: "location-1",
    supplier_id: null,
    production_run_id: "run-1",
    supplier_lot: "",
    reference: "",
    received_at: "2026-12-26T21:36:00.000Z",
    manufactured_on: "2026-12-26",
    expires_on: "2027-12-26",
    expiry_source: "internal",
    unit: "kg",
    initial_quantity: 10,
    initial_weight_kg: 10,
    total_cost: 20,
    unit_cost: 2,
    quantity: 10,
    inspection_notes: "",
    created_by: "user-1",
    created_at: "2026-12-26T21:36:00.000Z",
    category_name: "Polpas",
    variant_name: "1 kg",
    sku: "POLPA-100",
    is_default: false,
    has_variants: true,
    location_name: "Freezer 1",
    supplier_name: "Fornecedor",
    preparation_batch_id: null,
    remaining_weight_kg: 10,
    search_text: values.product_name,
    sealer_lot_code: "0004",
    ...values,
  };
}

function labels(details: [string, string][]) {
  return details.map(([label]) => label);
}

function valueOf(details: [string, string][], label: string) {
  return details.find(([entry]) => entry === label)?.[1];
}

test("a rastreabilidade da produção mostra o lote unificado uma única vez", () => {
  const details = lotTraceabilityDetails(
    lot({ origin: "production", product_name: "Polpa Manga" }),
    {
      sealerLotCode: "0004",
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
    },
  );

  assert.equal(valueOf(details, productionProcessSealerLotLabel), "L 0004");
  assert.equal(labels(details).includes("Processo de produção"), false);
  assert.equal(labels(details).includes("Lote do datador"), false);
  assert.equal(
    labels(details).filter((label) => label.includes("Lote do datador")).length,
    1,
  );
  assert.equal(valueOf(details, "Fabricação"), "26/12/2026");
  assert.equal(valueOf(details, "Validade"), "26/12/2027");
  assert.equal(valueOf(details, "Finalização")?.includes("26/12/2026"), true);
});

test("lotes de fornecedor e preparo mantêm o lote do datador quando ele existe", () => {
  const supplier = lotTraceabilityDetails(
    lot({
      origin: "supplier",
      product_name: "Fruta Manga",
      production_run_id: null,
      receipt_id: "receipt-1",
    }),
    {
      sealerLotCode: "0004",
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
      receivedBy: "Ana",
    },
  );
  assert.equal(valueOf(supplier, "Quem recebeu"), "Ana");
  assert.equal(valueOf(supplier, "Lote do datador"), "L 0004");
  assert.equal(
    labels(supplier).includes(productionProcessSealerLotLabel),
    false,
  );
  assert.equal(valueOf(supplier, "Fabricação"), "26/12/2026");
  assert.equal(valueOf(supplier, "Validade"), "26/12/2027");

  const preparation = lotTraceabilityDetails(
    lot({
      origin: "preparation",
      product_name: "Manga preparada",
      production_run_id: null,
    }),
    {
      sealerLotCode: "0004",
      manufacturedOn: "2026-12-26",
      expiresOn: "2027-12-26",
    },
  );
  assert.equal(valueOf(preparation, "Lote do datador"), "L 0004");
  assert.equal(
    labels(preparation).includes(productionProcessSealerLotLabel),
    false,
  );
});

test("a página do lote, o kanban e o popup do datador preservam os demais campos", () => {
  const lotPage = source("src/app/dashboard/lotes/[id]/page.tsx");
  const board = source("src/components/inventory/stock-board.tsx");
  const dialog = source("src/components/inventory/sealer-stamp-dialog.tsx");

  assert.match(lotPage, /lotTraceabilityDetails/);
  assert.match(lotPage, /Rastreabilidade do lote/);
  assert.match(lotPage, /Histórico da esteira/);
  assert.doesNotMatch(lotPage, /<dt>Fabricação<\/dt>/);
  assert.doesNotMatch(lotPage, /<dt>Validade<\/dt>/);
  assert.doesNotMatch(lotPage, /<dt>Lote do datador<\/dt>/);
  assert.doesNotMatch(lotPage, /sealerTraces\.map/);
  assert.match(board, /showSealerStampOnBoardCard\(card\.stage\)/);
  assert.match(board, /#historico-do-quadro/);
  assert.match(dialog, /sealerConfirmSeconds|Seguir/);
});
