import assert from "node:assert/strict";
import test from "node:test";
import {
  applyReceiptItemChoice,
  preferredReceiptLocationId,
  preferredReceiptLocationName,
} from "../src/lib/inventory/receipt-defaults";

const locations = [
  { id: "frutas", name: "Estoque de frutas" },
  { id: "insumos", name: "Estoque de insumos" },
  { id: "freezer", name: "Freezer 1" },
];

const fruit = {
  id: "goiaba",
  category_name: "Frutas recebidas",
  requires_expiry: true,
};
const packaging = {
  id: "pacotes",
  category_name: "Embalagens",
  requires_expiry: false,
};

function draft(
  values: Partial<{
    variant_id: string;
    location_id: string;
    expires_on: string;
    unit: string;
  }> = {},
) {
  return {
    variant_id: "",
    location_id: "",
    expires_on: "",
    unit: "kg",
    ...values,
  };
}

test("define o local físico padrão pela categoria do item recebido", () => {
  assert.equal(preferredReceiptLocationName("Frutas"), "estoque de frutas");
  assert.equal(
    preferredReceiptLocationName("Frutas recebidas"),
    "estoque de frutas",
  );
  assert.equal(preferredReceiptLocationName("Polpas prontas"), "freezer 1");
  assert.equal(
    preferredReceiptLocationName("Embalagens"),
    "estoque de insumos",
  );
  assert.equal(
    preferredReceiptLocationId(locations, "Frutas recebidas"),
    "frutas",
  );
  assert.equal(preferredReceiptLocationId(locations, "Embalagens"), "insumos");
});

test("ao trocar fruta por embalagem, atualiza o local físico e a validade", () => {
  const afterFruit = applyReceiptItemChoice({
    item: draft(),
    variantId: fruit.id,
    variant: fruit,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  assert.equal(afterFruit.variant_id, "goiaba");
  assert.equal(afterFruit.location_id, "frutas");
  assert.equal(afterFruit.expires_on, "2026-12-31");

  const afterPackaging = applyReceiptItemChoice({
    item: afterFruit,
    variantId: packaging.id,
    variant: packaging,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  assert.equal(afterPackaging.variant_id, "pacotes");
  assert.equal(afterPackaging.location_id, "insumos");
  assert.equal(afterPackaging.expires_on, "");
  assert.equal(afterPackaging.unit, "kg");
});

test("ao trocar embalagem por fruta, volta o local e sugere a validade", () => {
  const afterPackaging = applyReceiptItemChoice({
    item: draft({ unit: "pct" }),
    variantId: packaging.id,
    variant: packaging,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  const afterFruit = applyReceiptItemChoice({
    item: afterPackaging,
    variantId: fruit.id,
    variant: fruit,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  assert.equal(afterFruit.location_id, "frutas");
  assert.equal(afterFruit.expires_on, "2026-12-31");
  assert.equal(afterFruit.unit, "pct");
});

test("mantém o local físico alterado manualmente enquanto o item não muda", () => {
  const selected = applyReceiptItemChoice({
    item: draft(),
    variantId: fruit.id,
    variant: fruit,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  const manuallyMoved = { ...selected, location_id: "freezer" };
  const sameItem = applyReceiptItemChoice({
    item: manuallyMoved,
    variantId: fruit.id,
    variant: fruit,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  assert.equal(sameItem.location_id, "freezer");
  assert.equal(sameItem.expires_on, "2026-12-31");
});

test("a troca de item em uma linha não depende do local já preenchido", () => {
  const swapped = applyReceiptItemChoice({
    item: draft({
      variant_id: fruit.id,
      location_id: "frutas",
      expires_on: "2026-12-31",
    }),
    variantId: packaging.id,
    variant: packaging,
    locations,
    suggestedExpiry: "2026-12-31",
  });
  assert.equal(swapped.location_id, "insumos");
});
