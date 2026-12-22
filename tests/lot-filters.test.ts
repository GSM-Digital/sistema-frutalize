import assert from "node:assert/strict";
import test from "node:test";
import {
  applyLotColumnFilters,
  balanceBands,
  filterLotsView,
  lotBalanceOptions,
  lotExpiryOptions,
  lotExpiryState,
  lotFilterQuery,
  includeSelectedOptions,
  lotItemOptions,
  lotLocationOptions,
  lotMatchesItemSearch,
  parseLotColumnFilters,
} from "../src/lib/inventory/lot-filters";
import type { InventoryLot } from "../src/lib/inventory/types";

const today = "2026-12-22";

function lot(
  values: Partial<InventoryLot> &
    Pick<InventoryLot, "id" | "product_name" | "location_id" | "location_name">,
): InventoryLot {
  return {
    receipt_id: null,
    code: values.code ?? `L-${values.id}`,
    variant_id: values.variant_id ?? values.id,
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
    created_by: "user",
    created_at: "2026-12-01T12:00:00Z",
    category_name: "Polpas",
    variant_name: "Padrão",
    sku: values.sku ?? `SKU-${values.id}`,
    is_default: true,
    has_variants: false,
    supplier_name: "Fornecedor",
    origin: "supplier",
    preparation_batch_id: null,
    remaining_weight_kg: 8,
    search_text: values.product_name,
    ...values,
  };
}

const lots = [
  lot({
    id: "1",
    product_name: "Polpa Goiaba",
    location_id: "f1",
    location_name: "Freezer 1",
    variant_id: "goiaba",
    quantity: 12,
    initial_quantity: 12,
    expires_on: "2026-12-10",
    code: "GOI-01",
  }),
  lot({
    id: "2",
    product_name: "Polpa Goiaba",
    variant_id: "goiaba",
    location_id: "f1",
    location_name: "Freezer 1",
    quantity: 2,
    initial_quantity: 12,
    expires_on: "2027-01-05",
    code: "GOI-02",
  }),
  lot({
    id: "3",
    product_name: "Polpa Manga",
    location_id: "f2",
    location_name: "Freezer 2",
    quantity: 6,
    initial_quantity: 6,
    expires_on: "2027-04-01",
    code: "MAN-01",
  }),
  lot({
    id: "4",
    product_name: "Embalagem",
    location_id: "d1",
    location_name: "Depósito",
    quantity: 0,
    initial_quantity: 20,
    expires_on: null,
    expiry_source: "not_applicable",
    code: "EMB-01",
  }),
  lot({
    id: "5",
    product_name: "Polpa Caju",
    variant_id: "caju",
    location_id: "f2",
    location_name: "Freezer 2",
    quantity: 9,
    initial_quantity: 10,
    expires_on: "2027-02-15",
    code: "CAJ-01",
  }),
];

test("column filters parse repeated item and location values from the URL", () => {
  assert.deepEqual(
    parseLotColumnFilters({
      item: ["v2", "v1", "v1"],
      local: "f1",
      saldo: "baixo",
      estado: "proximo",
      ordem: "validade-asc",
    }),
    {
      items: ["v1", "v2"],
      locations: ["f1"],
      balance: "baixo",
      expiry: "proximo",
      order: "validade-asc",
    },
  );
  assert.equal(parseLotColumnFilters({ saldo: "outro" }).balance, "");
});

test("expiry states follow the stock calendar used by the lots list", () => {
  assert.equal(lotExpiryState({ expires_on: "2026-12-21" }, today), "vencido");
  assert.equal(lotExpiryState({ expires_on: "2026-12-22" }, today), "proximo");
  assert.equal(lotExpiryState({ expires_on: "2027-01-21" }, today), "proximo");
  assert.equal(lotExpiryState({ expires_on: "2027-01-22" }, today), "prazo");
  assert.equal(lotExpiryState({ expires_on: null }, today), "sem");
});

test("item, location, balance and expiry filters combine", () => {
  const filtered = applyLotColumnFilters(
    lots,
    {
      items: ["goiaba"],
      locations: ["f1"],
      balance: "baixo",
      expiry: "proximo",
      order: "",
    },
    today,
  );
  assert.deepEqual(
    filtered.map((entry) => entry.id),
    ["2"],
  );
});

test("location options keep only values present after the other filters", () => {
  const scoped = applyLotColumnFilters(
    lots,
    {
      items: ["goiaba"],
      locations: [],
      balance: "",
      expiry: "",
      order: "",
    },
    today,
    { ignore: ["locations"] },
  );
  assert.deepEqual(lotLocationOptions(scoped), [
    { id: "f1", label: "Freezer 1", detail: undefined, count: 2 },
  ]);
});

test("selected filter options stay listed even when the current combination has no rows", () => {
  const options = includeSelectedOptions(
    lotLocationOptions(
      lots.filter((entry) => entry.quantity > 0 && entry.location_id !== "d1"),
    ),
    ["d1"],
    lotLocationOptions(lots),
  );
  assert.equal(
    options.some((option) => option.id === "d1" && option.count === 0),
    true,
  );
});

test("item search matches product name, SKU and lot code", () => {
  assert.equal(lotMatchesItemSearch(lots[0], "goiaba"), true);
  assert.equal(lotMatchesItemSearch(lots[0], "GOI-01"), true);
  assert.equal(lotMatchesItemSearch(lots[0], "manga"), false);
  assert.deepEqual(
    lotItemOptions(lots).map((option) => option.label),
    ["Embalagem", "Polpa Caju", "Polpa Goiaba", "Polpa Manga"],
  );
});

test("balance and expiry menus only list states that exist in the current data", () => {
  assert.deepEqual(
    lotExpiryOptions(lots, today).map((option) => option.id),
    ["vencido", "proximo", "prazo", "sem"],
  );
  const balances = lotBalanceOptions(lots).map((option) => option.id);
  assert.equal(balances.includes("positivo"), true);
  assert.equal(balances.includes("zerado"), true);
  assert.equal(balances.includes("baixo"), true);
  assert.equal(balanceBands(lots).length, 3);
});

test("sorting uses item name, quantity and nearest expiry", () => {
  assert.deepEqual(
    filterLotsView(
      lots,
      {
        items: [],
        locations: [],
        balance: "",
        expiry: "",
        order: "item-asc",
      },
      today,
    ).map((entry) => entry.product_name),
    ["Embalagem", "Polpa Caju", "Polpa Goiaba", "Polpa Goiaba", "Polpa Manga"],
  );
  assert.deepEqual(
    filterLotsView(
      lots,
      {
        items: [],
        locations: [],
        balance: "",
        expiry: "",
        order: "saldo-desc",
      },
      today,
    ).map((entry) => entry.quantity),
    [12, 9, 6, 2, 0],
  );
  assert.deepEqual(
    filterLotsView(
      lots,
      {
        items: [],
        locations: [],
        balance: "",
        expiry: "",
        order: "validade-asc",
      },
      today,
    ).map((entry) => entry.id),
    ["1", "2", "5", "3", "4"],
  );
});

test("filter query keeps the stock search and resets pagination", () => {
  assert.equal(
    lotFilterQuery(
      { q: "goiaba", validade: "proximos", pagina: "3" },
      {
        items: ["goiaba"],
        locations: ["f1"],
        balance: "positivo",
        expiry: "",
        order: "item-asc",
      },
    ),
    "item=goiaba&local=f1&ordem=item-asc&q=goiaba&saldo=positivo&validade=proximos",
  );
});
