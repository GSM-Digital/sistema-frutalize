import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  addDays,
  businessDate,
  businessDateTime,
  catalogInput,
  dateField,
  decimalField,
  moneyField,
  listParams,
  operationalDateField,
  receiptInput,
  deliveryInput,
  safeReturnPath,
  ValidationError,
} from "../src/lib/inventory/validation";
import {
  addMonths,
  frozenShelfLifeMonths,
  resolvedShelfLifeMonths,
  shelfLifeMonthsFromDays,
  suggestedFrozenExpiry,
} from "../src/lib/inventory/shelf-life";
function data(values: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}
test("quantities support Brazilian decimal notation without ambiguous separators", () => {
  assert.equal(decimalField(data({ q: "12,125" }), "q"), 12.125);
  assert.equal(decimalField(data({ q: "1.000,50" }), "q"), 1000.5);
  assert.equal(decimalField(data({ q: "0" }), "q", 2, true), 0);
  for (const value of [
    "0",
    "-1",
    "NaN",
    "1e2",
    "1.2345",
    "Infinity",
    "1000000000",
  ])
    assert.throws(() => decimalField(data({ q: value }), "q"), ValidationError);
});
test("dates reject impossible calendar days and future operational timestamps", () => {
  for (const value of ["2026-02-29", "2026-13-01", "2026-04-31", "2026-01-1"])
    assert.throws(() => dateField(data({ d: value }), "d"), ValidationError);
  assert.equal(dateField(data({ d: "2024-02-29" }), "d"), "2024-02-29");
  assert.throws(
    () => operationalDateField(data({ d: "2100-01-01T00:00" }), "d"),
    ValidationError,
  );
  assert.throws(
    () => operationalDateField(data({ d: "2026-01-01T25:00" }), "d"),
    ValidationError,
  );
});
test("operational day follows Brasília across the UTC day boundary", () => {
  assert.equal(businessDate(new Date("2026-10-20T01:30:00Z")), "2026-10-19");
  assert.equal(
    businessDateTime(new Date("2026-10-20T01:30:00Z")),
    "2026-10-19T22:30",
  );
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2026-12-22", 12), "2027-12-22");
  assert.equal(shelfLifeMonthsFromDays(90), 3);
  assert.equal(shelfLifeMonthsFromDays(365), 12);
  assert.equal(frozenShelfLifeMonths({ frozen_shelf_life_days: 90 }), 3);
  assert.equal(
    frozenShelfLifeMonths({
      frozen_shelf_life_months: 12,
      frozen_shelf_life_days: 90,
    }),
    12,
  );
  assert.equal(resolvedShelfLifeMonths(null), 12);
  assert.equal(resolvedShelfLifeMonths(6), 6);
  assert.equal(suggestedFrozenExpiry("2026-12-22", null), "2027-12-22");
  assert.equal(suggestedFrozenExpiry("2026-12-22", 6), "2027-06-22");
});
test("login return paths cannot redirect to another origin", () => {
  for (const value of [
    "https://evil.test",
    "//evil.test",
    "/dashboard/../../evil",
    "/dashboardevil",
    "/dashboard\\evil",
    "/dashboard?next=//evil.test",
  ])
    assert.equal(safeReturnPath(value), "/dashboard");
  assert.equal(safeReturnPath("/dashboard/lotes"), "/dashboard/lotes");
});
test("pagination and search are bounded and wildcard characters escaped", () => {
  assert.equal(listParams({ pagina: "-1" }).page, 1);
  assert.equal(listParams({ pagina: "Infinity" }).page, 1);
  assert.equal(listParams({ pagina: "1.5" }).page, 1);
  assert.equal(
    listParams({ q: "  a%b_c  ", pagina: "2" }).pattern,
    "%a\\%b\\_c%",
  );
  assert.equal(listParams({ pagina: "2" }).from, 25);
});
test("catalog separates products from presentations and checks SKU/optional weight", () => {
  const product = catalogInput(
    "products",
    data({
      name: "Polpa de morango",
      category_id: randomUUID(),
      requires_expiry: "true",
      active: "true",
    }),
  );
  assert.equal((product as { requires_expiry: boolean }).requires_expiry, true);
  assert.equal(
    (product as { default_purchase_unit?: string }).default_purchase_unit,
    undefined,
  );
  const itemWithUnit = catalogInput(
    "products",
    data({
      name: "Fruta Goiaba",
      category_id: randomUUID(),
      requires_expiry: "true",
      active: "true",
      default_purchase_unit: "cx",
    }),
  );
  assert.equal(
    (itemWithUnit as { default_purchase_unit: string }).default_purchase_unit,
    "cx",
  );
  assert.equal(
    (
      catalogInput(
        "products",
        data({
          name: "Fruta Goiaba",
          category_id: randomUUID(),
          requires_expiry: "true",
          active: "true",
          default_purchase_unit: "",
        }),
      ) as { default_purchase_unit: string | null }
    ).default_purchase_unit,
    null,
  );
  assert.throws(
    () =>
      catalogInput(
        "products",
        data({
          name: "Fruta Goiaba",
          category_id: randomUUID(),
          requires_expiry: "true",
          active: "true",
          default_purchase_unit: "saco",
        }),
      ),
    ValidationError,
  );
  const pulp = catalogInput(
    "products",
    data({
      name: "Polpa de morango",
      category_id: randomUUID(),
      requires_expiry: "true",
      active: "true",
      frozen_shelf_life_months: "12",
    }),
  );
  assert.equal(
    (pulp as { frozen_shelf_life_months: number }).frozen_shelf_life_months,
    12,
  );
  assert.equal(
    (
      catalogInput(
        "products",
        data({
          name: "Polpa de morango",
          category_id: randomUUID(),
          requires_expiry: "true",
          active: "true",
          frozen_shelf_life_months: "",
        }),
      ) as { frozen_shelf_life_months: number | null }
    ).frozen_shelf_life_months,
    null,
  );
  assert.throws(
    () =>
      catalogInput(
        "products",
        data({
          name: "Polpa de morango",
          category_id: randomUUID(),
          requires_expiry: "true",
          active: "true",
          frozen_shelf_life_months: "0",
        }),
      ),
    ValidationError,
  );
  assert.throws(
    () =>
      catalogInput(
        "variants",
        data({
          name: "500 g",
          product_id: randomUUID(),
          sku: "bad sku",
          unit_weight_kg: "0,5",
        }),
      ),
    ValidationError,
  );
  const categoryPackaging = catalogInput(
    "variants",
    data({
      name: "Pacote 100g",
      category_id: randomUUID(),
      sku: "PCT-100",
      unit_weight_kg: "0,1",
      active: "true",
    }),
  );
  assert.equal(
    (categoryPackaging as { product_id: string | null }).product_id,
    null,
  );
  assert.throws(
    () =>
      catalogInput(
        "variants",
        data({
          name: "Pacote 100g",
          sku: "PCT-100",
          active: "true",
        }),
      ),
    ValidationError,
  );
});
test("receipt captures quantity, unit and weight independently without estimating conversions", () => {
  const values = {
    request_id: randomUUID(),
    variant_id: randomUUID(),
    location_id: randomUUID(),
    supplier_id: randomUUID(),
    code: "",
    supplier_lot: "",
    reference: "NF-1",
    received_at: businessDateTime(new Date(Date.now() - 60000)),
    manufactured_on: "",
    expires_on: addDays(businessDate(), 30),
    unit: "un",
    quantity: "3",
    net_weight_kg: "1,25",
    total_cost: "12,50",
    inspection_notes: "Conferência realizada",
  };
  const result = receiptInput(data(values));
  assert.equal(result.p_data.quantity, 3);
  assert.equal(result.p_data.net_weight_kg, 1.25);
  assert.equal(result.p_data.total_cost, 12.5);
  assert.equal(
    receiptInput(data({ ...values, total_cost: "1.234,56" })).p_data.total_cost,
    1234.56,
  );
  assert.equal(moneyField(data({ v: "R$ 12,50" }), "v"), 12.5);
  assert.equal(result.p_data.expiry_source, "internal");
  assert.equal(
    receiptInput(data({ ...values, expiry_source: "supplier" })).p_data
      .expiry_source,
    "internal",
  );
  assert.equal(
    receiptInput(data({ ...values, net_weight_kg: "" })).p_data.net_weight_kg,
    null,
  );
  assert.throws(
    () => receiptInput(data({ ...values, quantity: "1,5" })),
    ValidationError,
  );
  assert.equal(
    receiptInput(data({ ...values, expires_on: "" })).p_data.expiry_source,
    "not_applicable",
  );
});
test("fornecedor grava CNPJ sem máscara e telefone formatado", () => {
  const saved = catalogInput(
    "suppliers",
    data({
      name: "Sítio das Frutas",
      cnpj: "11.222.333/0001-81",
      phone: "62999991234",
      address: "Zona rural",
      contact_name: "Ana",
      active: "true",
    }),
  ) as { cnpj: string; phone: string };
  assert.equal(saved.cnpj, "11222333000181");
  assert.equal(saved.phone, "(62) 99999-1234");
  assert.throws(
    () =>
      catalogInput(
        "suppliers",
        data({
          name: "Sítio das Frutas",
          cnpj: "01010293103129391301",
          phone: "",
          address: "",
          contact_name: "",
          active: "true",
        }),
      ),
    ValidationError,
  );
  assert.throws(
    () =>
      catalogInput(
        "suppliers",
        data({
          name: "Sítio das Frutas",
          cnpj: "",
          phone: "9999-1234",
          address: "",
          contact_name: "",
          active: "true",
        }),
      ),
    ValidationError,
  );
});
test("receipt payment defaults to paid and requires due date when unpaid", () => {
  const item = {
    variant_id: randomUUID(),
    location_id: randomUUID(),
    quantity: "3",
    unit: "un",
    total_cost: "12,50",
    inspection_notes: "Conferência realizada",
    inspection_photo_ids: [randomUUID()],
    payment_method: "Pix",
  };
  const base = {
    request_id: randomUUID(),
    supplier_id: randomUUID(),
    reference: "NF-1",
    received_at: businessDateTime(new Date(Date.now() - 60000)),
  };
  const paid = deliveryInput(data({ ...base, items: JSON.stringify([item]) }));
  assert.equal(paid.p_data.items[0].paid, true);
  assert.equal(paid.p_data.items[0].paid_on, base.received_at.slice(0, 10));
  const unpaid = deliveryInput(
    data({
      ...base,
      items: JSON.stringify([
        { ...item, paid: false, due_on: addDays(businessDate(), 15) },
      ]),
    }),
  );
  assert.equal(unpaid.p_data.items[0].paid, false);
  assert.equal(unpaid.p_data.items[0].due_on, addDays(businessDate(), 15));
  assert.equal("account_id" in paid.p_data.items[0], false);
  const withoutOptionalDetails = deliveryInput(
    data({
      ...base,
      items: JSON.stringify([
        {
          ...item,
          account_id: randomUUID(),
        },
      ]),
    }),
  );
  assert.equal(withoutOptionalDetails.p_data.items[0].code, "");
  assert.equal(withoutOptionalDetails.p_data.items[0].supplier_lot, "");
  assert.equal(withoutOptionalDetails.p_data.items[0].manufactured_on, null);
  assert.equal(withoutOptionalDetails.p_data.items[0].net_weight_kg, null);
  assert.equal("account_id" in withoutOptionalDetails.p_data.items[0], false);
  assert.throws(
    () =>
      deliveryInput(
        data({
          ...base,
          items: JSON.stringify([{ ...item, payment_method: "" }]),
        }),
      ),
    /forma de pagamento/,
  );
  assert.throws(
    () =>
      deliveryInput(
        data({
          ...base,
          items: JSON.stringify([{ ...item, paid: false }]),
        }),
      ),
    ValidationError,
  );
});
