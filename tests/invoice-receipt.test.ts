import assert from "node:assert/strict";
import test from "node:test";
import {
  applyExtractedInvoiceToReceipt,
  emptyExtractedInvoice,
  formatInvoiceQuantity,
  normalizeInvoiceUnit,
} from "../src/lib/inventory/invoice-receipt";
import type {
  InventoryVariant,
  Location,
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
];

const variants: InventoryVariant[] = [
  {
    id: "var-tamarindo",
    name: "Padrão",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
    product_id: "prod-1",
    category_id: "cat-fruit",
    inherited_from_variant_id: null,
    sku: "SKU",
    unit_weight_kg: null,
    is_default: true,
    product_name: "Fruta Tamarindo",
    requires_expiry: true,
    has_variants: false,
    product_active: true,
    category_name: "Frutas recebidas",
    category_active: true,
    search_text: "Fruta Tamarindo",
    default_purchase_unit: "kg",
  },
];

const locations: Location[] = [
  {
    id: "loc-fruit",
    name: "Estoque de frutas",
    active: true,
    created_at: "2026-01-01T00:00:00Z",
    description: "",
  },
];

test("unidade e quantidade da nota viram os campos do recebimento", () => {
  assert.equal(normalizeInvoiceUnit("KG"), "kg");
  assert.equal(normalizeInvoiceUnit("UNID"), "un");
  assert.equal(normalizeInvoiceUnit("CX"), "cx");
  assert.equal(formatInvoiceQuantity("12.5", "kg"), "12,5");
  assert.equal(formatInvoiceQuantity("3", "un"), "3");
});

test("a leitura da nota preenche fornecedor, referência e itens do recebimento", () => {
  const invoice = emptyExtractedInvoice();
  invoice.invoice_number = "000482911";
  invoice.issued_on = "2026-12-20";
  invoice.supplier = {
    name: "Sítio Boa Fruta",
    cnpj: "04.252.011/0001-10",
    phone: "",
    address: "",
    contact_name: "",
  };
  invoice.items = [
    {
      description: "Tamarindo",
      quantity: "18,5",
      unit: "KG",
      unit_price: "4,00",
      total: "74,00",
      expires_on: "",
    },
    {
      description: "Umbu",
      quantity: "10",
      unit: "kg",
      unit_price: "",
      total: "50,00",
      expires_on: "",
    },
  ];

  const applied = applyExtractedInvoiceToReceipt({
    invoice,
    suppliers,
    variants,
    locations,
    today: "2026-12-27",
    now: "2026-12-27T10:30",
  });

  assert.equal(applied.supplierId, "sup-1");
  assert.equal(applied.unmatchedSupplier, null);
  assert.equal(applied.reference, "000482911");
  assert.equal(applied.receivedAt, "2026-12-20T10:30");
  assert.equal(applied.items.length, 2);
  assert.equal(applied.items[0]?.variant_id, "var-tamarindo");
  assert.equal(applied.items[0]?.quantity, "18,5");
  assert.equal(applied.items[0]?.unit, "kg");
  assert.equal(applied.items[0]?.total_cost, "74,00");
  assert.equal(applied.items[0]?.location_id, "loc-fruit");
  assert.equal(applied.items[0]?.expires_on, "2026-12-25");
  assert.equal(applied.items[1]?.variant_id, "");
  assert.equal(applied.items[1]?.extracted_description, "Umbu");
  assert.match(applied.notice, /Revise os campos/);
  assert.match(applied.notice, /ainda não está cadastrado/);
});

test("fornecedor inexistente fica disponível para cadastro rápido", () => {
  const invoice = emptyExtractedInvoice();
  invoice.invoice_number = "7788";
  invoice.supplier.name = "Produtor Novo";
  invoice.supplier.cnpj = "04.252.011/0001-10";
  const applied = applyExtractedInvoiceToReceipt({
    invoice,
    suppliers: [],
    variants,
    locations,
    today: "2026-12-27",
    now: "2026-12-27T10:30",
  });
  assert.equal(applied.supplierId, "");
  assert.equal(applied.unmatchedSupplier?.name, "Produtor Novo");
  assert.match(applied.notice, /Cadastre-o nesta tela/);
});
