import assert from "node:assert/strict";
import test from "node:test";
import {
  isPurchaseUnit,
  purchaseUnitLabel,
  receiptPurchaseUnit,
} from "../src/lib/inventory/purchase-unit";

test("reconhece as unidades de compra já usadas no recebimento", () => {
  for (const unit of ["kg", "g", "l", "un", "pct", "cx"])
    assert.equal(isPurchaseUnit(unit), true);
  assert.equal(isPurchaseUnit("saco"), false);
  assert.equal(isPurchaseUnit(""), false);
  assert.equal(isPurchaseUnit(null), false);
});

test("o recebimento usa kg quando o cadastro ainda não tem unidade padrão", () => {
  assert.equal(receiptPurchaseUnit("cx"), "cx");
  assert.equal(receiptPurchaseUnit("un"), "un");
  assert.equal(receiptPurchaseUnit(null), "kg");
  assert.equal(receiptPurchaseUnit(undefined), "kg");
  assert.equal(receiptPurchaseUnit("saco"), "kg");
});

test("a listagem mostra o rótulo da unidade só quando ela está configurada", () => {
  assert.equal(purchaseUnitLabel("cx"), "Caixa (cx)");
  assert.equal(purchaseUnitLabel("pct"), "Pacote (pct)");
  assert.equal(purchaseUnitLabel(null), null);
  assert.equal(purchaseUnitLabel("saco"), null);
});
