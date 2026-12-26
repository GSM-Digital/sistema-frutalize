import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  invoiceNumbersMatch,
  normalizeInvoiceNumber,
} from "../src/lib/inventory/invoice-number";
import {
  businessDateTime,
  deliveryInput,
  ValidationError,
} from "../src/lib/inventory/validation";

test("invoice numbers keep the printed identifier and drop labels", () => {
  assert.equal(normalizeInvoiceNumber("  NF-e  123.456  "), "123.456");
  assert.equal(normalizeInvoiceNumber("Número 99881"), "99881");
  assert.equal(normalizeInvoiceNumber("NF 100"), "100");
  assert.equal(normalizeInvoiceNumber("NFC-e n 000482911"), "000482911");
  assert.equal(normalizeInvoiceNumber("NFC-e nº 000482911"), "000482911");
  assert.equal(normalizeInvoiceNumber("NFCe 000482911"), "000482911");
  assert.equal(normalizeInvoiceNumber("Cupom Fiscal nº 12345"), "12345");
  assert.equal(normalizeInvoiceNumber("Recibo 7788"), "7788");
  assert.equal(normalizeInvoiceNumber("DANFE NF-e 123456"), "123456");
  assert.equal(
    normalizeInvoiceNumber("Nota Fiscal de Consumidor Eletrônica 000482911"),
    "000482911",
  );
  assert.equal(normalizeInvoiceNumber(""), "");
  assert.equal(normalizeInvoiceNumber(12), "");
  assert.equal(invoiceNumbersMatch("NF 100", "100"), true);
  assert.equal(invoiceNumbersMatch("NFC-e nº 000482911", "000482911"), true);
  assert.equal(invoiceNumbersMatch("100", "101"), false);
});

test("delivery input accepts an optional invoice photo separated from item photos", () => {
  const photo = randomUUID();
  const invoice = randomUUID();
  const form = new FormData();
  form.set("request_id", randomUUID());
  form.set("supplier_id", randomUUID());
  form.set("reference", "NF-100");
  form.set("received_at", businessDateTime(new Date(Date.now() - 60000)));
  form.set("invoice_photo_id", invoice);
  form.set(
    "items",
    JSON.stringify([
      {
        variant_id: randomUUID(),
        location_id: randomUUID(),
        code: "",
        supplier_lot: "",
        manufactured_on: "",
        expires_on: "",
        unit: "kg",
        quantity: "2",
        net_weight_kg: "",
        total_cost: "10,00",
        inspection_photo_ids: [photo],
        inspection_notes: "Conferência realizada",
        payment_method: "Pix",
      },
    ]),
  );
  const result = deliveryInput(form);
  assert.equal(result.p_data.invoice_photo_id, invoice);
  form.set("invoice_photo_id", photo);
  assert.throws(() => deliveryInput(form), ValidationError);
});
