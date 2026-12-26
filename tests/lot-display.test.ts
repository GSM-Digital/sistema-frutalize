import assert from "node:assert/strict";
import test from "node:test";
import {
  displayLotCode,
  formatUnifiedLotCode,
  isGeneratedCatalogSku,
  isTechnicalLotCode,
  lotDisplayName,
  productionRunLabel,
  visibleCatalogSku,
} from "../src/lib/inventory/lot-display";
import { lotMatchesItemSearch } from "../src/lib/inventory/lot-filters";
import type { InventoryLot } from "../src/lib/inventory/types";

test("os códigos técnicos internos ficam fora da identificação visível", () => {
  assert.equal(isTechnicalLotCode("ITEM-B957C0CB66C2-20261226-25"), true);
  assert.equal(isTechnicalLotCode("PRD-20261226-13"), true);
  assert.equal(isTechnicalLotCode("FRU-0108E453-20261226-29"), true);
  assert.equal(isGeneratedCatalogSku("FRU-0108E453"), true);
  assert.equal(visibleCatalogSku("ITEM-B957C0CB66C2"), null);
  assert.equal(formatUnifiedLotCode("0001"), "L 0001");
  assert.equal(displayLotCode("0001", "ITEM-ABC"), "L 0001");
  assert.equal(displayLotCode(null, "ITEM-ABC"), null);
  assert.equal(lotDisplayName("Polpa Goiaba", "0007"), "Polpa Goiaba · L 0007");
  assert.equal(
    productionRunLabel({
      sealer_lot_code: "0007",
      input_summary: "Fruta Goiaba — 10 kg",
    }),
    "Fruta Goiaba · L 0007",
  );
});

test("a busca do estoque encontra o lote por L 0001, 0001 e pelo nome", () => {
  const lot = {
    id: "1",
    product_name: "Fruta Goiaba",
    variant_name: "Padrão",
    is_default: true,
    sku: "FRU-0108E453",
    code: "FRU-0108E453-20261226-29",
    sealer_lot_code: "0001",
  } as InventoryLot;
  assert.equal(lotMatchesItemSearch(lot, "L 0001"), true);
  assert.equal(lotMatchesItemSearch(lot, "0001"), true);
  assert.equal(lotMatchesItemSearch(lot, "Goiaba"), true);
  assert.equal(lotMatchesItemSearch(lot, "Manga"), false);
});
