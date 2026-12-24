import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFinanceEntries,
  filterFinanceEntries,
  financeCsv,
  financeIndicators,
  parseFinanceFilters,
  resolveFinancePeriod,
} from "../src/lib/finance/statement";

const today = "2026-12-24";

const finance = {
  titles: [
    {
      id: "t-sale",
      kind: "receivable",
      description: "Venda polpa de manga",
      amount: 200,
      remaining_amount: 0,
      paid_amount: 200,
      competence_on: "2026-12-10",
      due_on: "2026-12-10",
      status: "paid",
    },
    {
      id: "t-buy",
      kind: "payable",
      description: "Recebimento NF-10 · Manga · Sítio Verde",
      amount: 80,
      remaining_amount: 0,
      paid_amount: 80,
      competence_on: "2026-12-12",
      due_on: "2026-12-12",
      receipt_id: "r1",
      source_type: "receipt",
      supplier_name: "Sítio Verde",
      invoice_reference: "NF-10",
      lot_id: "lot-1",
      expense_category: "materia_prima",
      status: "paid",
    },
    {
      id: "t-open",
      kind: "payable",
      description: "Embalagens a prazo",
      amount: 50,
      remaining_amount: 50,
      paid_amount: 0,
      competence_on: "2026-12-20",
      due_on: "2026-12-30",
      status: "open",
    },
    {
      id: "t-late",
      kind: "payable",
      description: "Frete vencido",
      amount: 30,
      remaining_amount: 30,
      paid_amount: 0,
      competence_on: "2026-11-01",
      due_on: "2026-11-15",
      status: "overdue",
    },
  ],
  settlements: [
    {
      id: "s1",
      title_id: "t-sale",
      amount: 200,
      paid_on: "2026-12-10",
    },
    {
      id: "s2",
      title_id: "t-buy",
      amount: 80,
      paid_on: "2026-12-12",
    },
  ],
};

const lots = [
  {
    id: "lot-1",
    product_name: "Manga",
    category_name: "Frutas",
    supplier_name: "Sítio Verde",
    reference: "NF-10",
  },
];

test("o período padrão do financeiro é o mês atual", () => {
  assert.deepEqual(resolveFinancePeriod({}, today), {
    preset: "mes",
    from: "2026-12-01",
    to: today,
  });
  assert.deepEqual(resolveFinancePeriod({ periodo: "hoje" }, today), {
    preset: "hoje",
    from: today,
    to: today,
  });
  assert.deepEqual(resolveFinancePeriod({ periodo: "mes-passado" }, today), {
    preset: "mes-passado",
    from: "2026-11-01",
    to: "2026-11-30",
  });
});

test("o saldo em caixa realizado desconta as saídas pagas das entradas", () => {
  const entries = buildFinanceEntries({ finance, lots, today });
  const indicators = financeIndicators(entries, finance, {
    preset: "mes",
    from: "2026-12-01",
    to: today,
  });
  assert.equal(indicators.inflows, 200);
  assert.equal(indicators.outflows, 80);
  assert.equal(indicators.cashBalance, 120);
  assert.equal(indicators.payableOpen, 80);
  assert.equal(indicators.payableOverdue, 30);
  assert.equal(indicators.projectedBalance, 40);
});

test("o extrato filtra vendas, custos, contas a pagar e busca por nota", () => {
  const entries = buildFinanceEntries({
    finance,
    lots,
    today,
    commercial: {
      customers: [{ id: "c1", name: "Mercado Central" }],
      orders: [
        {
          id: "o1",
          customer_id: "c1",
          status: "shipped",
          created_at: "2026-12-18T15:00:00Z",
        },
      ],
      lines: [
        {
          id: "l1",
          order_id: "o1",
          quantity: 2,
          unit_price: 15,
          description: "Polpa 100g",
        },
      ],
    },
  });
  const filters = parseFinanceFilters({ periodo: "mes" }, today);
  const all = filterFinanceEntries(entries, filters);
  assert.equal(
    all.some((entry) => entry.description.includes("Frete vencido")),
    true,
  );
  assert.equal(
    filterFinanceEntries(entries, { ...filters, kind: "entradas" }).every(
      (entry) => entry.kind === "in",
    ),
    true,
  );
  assert.equal(
    filterFinanceEntries(entries, { ...filters, kind: "saidas" }).every(
      (entry) => entry.kind === "out" && entry.remaining <= 0,
    ),
    true,
  );
  assert.equal(
    filterFinanceEntries(entries, { ...filters, kind: "pagar" }).length,
    2,
  );
  assert.equal(
    filterFinanceEntries(entries, { ...filters, q: "NF-10" })[0]?.invoice,
    "NF-10",
  );
  assert.equal(
    entries.find((entry) => entry.orderId === "o1")?.party,
    "Mercado Central",
  );
  assert.equal(
    entries.find((entry) => entry.titleId === "t-buy")?.category,
    "Matéria-prima (Frutas)",
  );
});

test("a exportação CSV sai em UTF-8 com BOM e separador ponto e vírgula", () => {
  const csv = financeCsv(
    buildFinanceEntries({ finance, lots, today }).filter(
      (entry) => entry.titleId === "t-buy",
    ),
  );
  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.match(csv, /Data;Vencimento;Descrição/);
  assert.match(csv, /Sítio Verde/);
  assert.match(csv, /-80,00/);
});
