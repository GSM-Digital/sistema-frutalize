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
