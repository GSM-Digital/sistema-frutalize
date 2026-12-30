import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  normalizeDecimalInput,
  parseDecimal,
  parseIntegerInput,
} from "../src/lib/formatters";
import { validateInlineField } from "../src/lib/inline-validation";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("regra 1 (Postel): aceita e normaliza decimais, unidades e inteiros", () => {
  assert.equal(parseDecimal("12,5"), 12.5);
  assert.equal(parseDecimal("12.5"), 12.5);
  assert.equal(parseDecimal("1.250,5"), 1250.5);
  assert.equal(parseDecimal("1,250.5"), 1250.5);
  assert.equal(parseDecimal(" 12,5 kg "), 12.5);
  assert.equal(parseDecimal("abc"), null);
  assert.equal(normalizeDecimalInput(" 1.250,5 kg "), "1250,5");
  assert.equal(parseIntegerInput(" 1.000 "), 1000);
  assert.equal(parseIntegerInput("12"), 12);
  assert.equal(parseIntegerInput("-5"), null);
});

test("regra 3: validação inline no blur valida e-mail, telefone, CPF/CNPJ, CEP, dinheiro e decimal", () => {
  assert.equal(
    validateInlineField({ value: "", required: true }),
    "Preencha este campo.",
  );
  assert.equal(validateInlineField({ value: "", required: false }), "");
  assert.match(
    validateInlineField({ value: "invalido", type: "email" }),
    /e-mail válido/i,
  );
  assert.equal(
    validateInlineField({ value: "  USER@FRUTALIZE.COM.BR ", type: "email" }),
    "",
  );
  assert.match(
    validateInlineField({ value: "6299", mask: "phone" }),
    /telefone com DDD/i,
  );
  assert.equal(
    validateInlineField({ value: "+55 (62) 99999-8888", mask: "phone" }),
    "",
  );
  assert.match(
    validateInlineField({ value: "123", mask: "cep" }),
    /CEP com 8 dígitos/i,
  );
  assert.equal(validateInlineField({ value: "74000-000", mask: "cep" }), "");
  assert.match(
    validateInlineField({ value: "0,00", mask: "money" }),
    /valor válido/i,
  );
  assert.equal(
    validateInlineField({ value: "R$ 1.250,50", mask: "money" }),
    "",
  );
  assert.equal(
    validateInlineField({ value: "12,5 kg", inputMode: "decimal" }),
    "",
  );
});

test("regras 2 e 9: progresso por etapas com estimativa honesta nos fluxos longos", () => {
  const progress = source("src/components/feedback/labor-progress.tsx");
  assert.match(progress, /role="status"/);
  assert.match(progress, /Em andamento há/);

  for (const path of [
    "src/components/inventory/invoice-photo.tsx",
    "src/components/inventory/receipt-photo.tsx",
    "src/components/finance/finance-assistant.tsx",
    "src/components/time-clock/clock-panel.tsx",
    "src/components/assistant/chat.tsx",
  ]) {
    const content = source(path);
    assert.match(content, /<LaborProgress/, path);
  }
});

test("regra 4: Mais opções recolhe campos secundários e abre automaticamente com valor ou erro", () => {
  const comp = source("src/components/more-options.tsx");
  assert.match(comp, /hasInitialValues/);
  assert.match(comp, /onInvalidCapture/);

  assert.match(source("src/components/inventory/forms.tsx"), /<MoreOptions/);
  assert.match(
    source("src/components/inventory/dispatch-form.tsx"),
    /<MoreOptions/,
  );
});

test("regra 5: skeletons de rota e de lista substituem avisos genéricos", () => {
  for (const path of [
    "src/app/dashboard/loading.tsx",
    "src/app/dashboard/ponto/loading.tsx",
    "src/app/dashboard/financeiro/loading.tsx",
    "src/app/dashboard/lotes/loading.tsx",
    "src/app/dashboard/movimentacoes/loading.tsx",
    "src/app/dashboard/suporte/loading.tsx",
    "src/app/dashboard/cadastros/loading.tsx",
  ]) {
    assert.match(source(path), /PageSkeleton/, path);
  }
  assert.match(source("src/components/assistant/chat.tsx"), /<ListSkeleton/);
  assert.match(
    source("src/components/assistant/personal-reminders.tsx"),
    /<ListSkeleton/,
  );
});

test("regra 6: UI otimista com rollback apenas em ações reversíveis de baixo risco", () => {
  const reminders = source("src/components/assistant/personal-reminders.tsx");
  assert.match(reminders, /const previous = overview/);
  assert.match(reminders, /if \(optimistic\) setOverview\(previous\)/);
});

test("regra 7 e alinhamento de formulários: feedback 0,1s e campos lado a lado alinhados no topo", () => {
  const css = source("src/app/globals.css");
  assert.match(css, /\.form-grid\s*\{[^}]*align-items:\s*start/);
  assert.match(css, /\.btn:active:not\(:disabled\)/);
  assert.match(css, /\.btn\[aria-busy="true"\]::before/);
  assert.match(
    source("src/components/submit-button.tsx"),
    /aria-busy={pending}/,
  );
});
