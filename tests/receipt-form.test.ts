import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("o recebimento não exibe o aviso de lançamento automático no Financeiro", () => {
  const form = source("src/components/inventory/forms.tsx");

  assert.match(form, /Foi pago\?/);
  assert.match(form, /Sim \(Já foi pago\)/);
  assert.match(form, /Não \(A prazo\)/);
  assert.doesNotMatch(
    form,
    /O valor deste item entra no Financeiro ao registrar o recebimento/,
  );
});

test("a foto da nota preenche o recebimento e oferece cadastro rápido na mesma tela", () => {
  const form = source("src/components/inventory/forms.tsx");
  const photo = source("src/components/inventory/invoice-photo.tsx");

  assert.match(photo, /extractInvoice/);
  assert.match(photo, /onExtracted/);
  assert.match(photo, /preenchendo o recebimento/);
  assert.doesNotMatch(photo, /Confirmar número/);
  assert.match(form, /applyExtractedInvoice/);
  assert.match(form, /Cadastrar fornecedor/);
  assert.match(form, /Cadastrar item/);
  assert.match(form, /openSupplierCreate/);
  assert.match(form, /openItemCreate/);
  assert.match(form, /pickerPrefill/);
  assert.doesNotMatch(form, /pendingInvoiceNumber/);
});

test("a troca de item no recebimento reaplica o local físico padrão", () => {
  const form = source("src/components/inventory/forms.tsx");

  assert.match(form, /applyReceiptItemChoice/);
  assert.match(form, /chooseItem\(pickerTarget\.index, event\.target\.value\)/);
  assert.match(
    form,
    /changeItem\(\s*index,\s*"location_id",\s*event\.target\.value,?\s*\)/,
  );
  assert.doesNotMatch(form, /item\.location_id \|\| preferredLocation/);
});

test("o recebimento preenche a unidade de compra padrão ao escolher o item", () => {
  const form = source("src/components/inventory/forms.tsx");
  const defaults = source("src/lib/inventory/receipt-defaults.ts");

  assert.match(form, /Unidade de compra padrão/);
  assert.match(form, /name="default_purchase_unit"/);
  assert.match(form, /applyReceiptItemChoice/);
  assert.match(
    defaults,
    /receiptPurchaseUnit\(variant\?\.default_purchase_unit\)/,
  );
  assert.match(form, /Unidade da compra \*/);
});
