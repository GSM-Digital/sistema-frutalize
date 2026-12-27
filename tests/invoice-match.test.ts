import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogNameScore,
  matchReceivableItem,
  matchSupplier,
  suggestItemCategory,
} from "../src/lib/inventory/invoice-match";
import type {
  Category,
  InventoryVariant,
  Supplier,
} from "../src/lib/inventory/types";

const suppliers: Supplier[] = [
  {
    id: "sup-1",
    name: "Sítio Boa Fruta",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
    cnpj: "04252011000110",
    phone: "",
    address: "",
    contact_name: "",
  },
  {
    id: "sup-2",
    name: "Hortifruti Central",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
    cnpj: "",
    phone: "",
    address: "",
    contact_name: "",
  },
];

function variant(
  partial: Partial<InventoryVariant> &
    Pick<InventoryVariant, "id" | "product_name">,
): InventoryVariant {
  return {
    name: "Padrão",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
    product_id: partial.id,
    category_id: "cat-fruit",
    inherited_from_variant_id: null,
    sku: "SKU",
    unit_weight_kg: null,
    is_default: true,
    requires_expiry: true,
    has_variants: false,
    product_active: true,
    category_name: "Frutas recebidas",
    category_active: true,
    search_text: partial.product_name,
    default_purchase_unit: null,
    ...partial,
  };
}

const variants = [
  variant({ id: "var-tamarindo", product_name: "Fruta Tamarindo" }),
  variant({ id: "var-manga", product_name: "Fruta Manga" }),
  variant({
    id: "var-caixa",
    product_name: "Caixa plástica",
    category_name: "Caixas",
    requires_expiry: false,
  }),
];

const categories: Category[] = [
  {
    id: "cat-fruit",
    name: "Frutas recebidas",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "cat-box",
    name: "Caixas",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "cat-other",
    name: "Outros",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
  },
];

test("fornecedor casa por CNPJ mesmo com nome diferente", () => {
  const matched = matchSupplier(
    { name: "Outro nome", cnpj: "04.252.011/0001-10" },
    suppliers,
  );
  assert.equal(matched?.id, "sup-1");
});

test("fornecedor casa por nome normalizado quando não há CNPJ", () => {
  const matched = matchSupplier({ name: "hortifruti central ltda" }, suppliers);
  assert.equal(matched?.id, "sup-2");
});

test("item Tamarindo casa com Fruta Tamarindo", () => {
  assert.ok(catalogNameScore("Tamarindo", "Fruta Tamarindo") >= 0.9);
  const matched = matchReceivableItem("Tamarindo", variants);
  assert.equal(matched?.id, "var-tamarindo");
});

test("item ambíguo não é vinculado automaticamente", () => {
  const ambiguous = [
    variant({ id: "var-manga-1", product_name: "Manga Palmer" }),
    variant({ id: "var-manga-2", product_name: "Manga Tommy" }),
  ];
  assert.equal(matchReceivableItem("Manga", ambiguous), null);
});

test("categoria sugerida usa frutas ou embalagem conforme o nome lido", () => {
  assert.equal(suggestItemCategory("Tamarindo", categories)?.id, "cat-fruit");
  assert.equal(
    suggestItemCategory("Caixa plástica 20kg", categories)?.id,
    "cat-box",
  );
});
