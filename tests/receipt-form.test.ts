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
