import assert from "node:assert/strict";
import test from "node:test";
import {
  financeCorrectSchema,
  financeEntryReady,
  financeEntrySchema,
} from "../src/lib/finance/agent-entries";
import {
  filterProductionOutliers,
  productionRates,
} from "../src/lib/finance/cost-outliers";
import {
  classifyExpenseDescription,
  costSuggestionSchema,
  deterministicCostSuggestion,
  pricingAlerts,
} from "../src/lib/finance/cost-suggestion";
import {
  emptyCostSettings,
  pulpCostBreakdown,
} from "../src/lib/finance/pricing";
import { isFinanceAttachment } from "../src/lib/attachments";
import { readAgentInput } from "../src/lib/agent/message-input";

test("filtra cards da esteira abertos demais e calcula o ritmo por pacote", () => {
  const samples = [
    { packs: 40, minutes: 50 },
    { packs: 50, minutes: 60 },
    { packs: 45, minutes: 55 },
    { packs: 40, minutes: 18 * 60 },
  ];
  const filtered = filterProductionOutliers(samples);
  assert.equal(filtered.length, 3);
  const rates = productionRates(samples);
  assert.equal(rates.minutesPerPack, 1.222);
  assert.equal(rates.packsPerHour, 49.1);
});

test("classifica despesas e monta a sugestão determinística de custos", () => {
  assert.equal(classifyExpenseDescription("Pix salário Maria"), "funcionarios");
  assert.equal(classifyExpenseDescription("Conta de energia CEMIG"), "energia");
  const suggestion = deterministicCostSuggestion({
    expenses: [
      {
        description: "Folha",
        amount: 5280,
        category: "funcionarios",
        competence_on: "2026-12-01",
      },
      {
        description: "Energia",
        amount: 900,
        category: "energia",
        competence_on: "2026-12-02",
      },
      {
        description: "Manutenção freezer",
        amount: 300,
        category: "manutencao",
        competence_on: "2026-12-03",
      },
    ],
    production: {
      sample_count: 4,
      filtered_count: 3,
      outlier_count: 1,
      minutes_per_pack: 1.2,
      packs_per_hour: 50,
      monthly_pack_volume: 800,
    },
    months: 3,
  });
  assert.equal(suggestion.monthly_salary, 1760);
  assert.equal(suggestion.hours_per_month, 176);
  assert.equal(suggestion.labor_hourly_cost, 10);
  assert.equal(suggestion.monthly_energy, 300);
  assert.equal(suggestion.minutes_per_pack, 1.2);
  assert.equal(suggestion.monthly_pack_volume, 800);
  assert.match(suggestion.gaps.join(" "), /176h/);
});

test("valida o schema estruturado da sugestão da Liza", () => {
  const parsed = costSuggestionSchema.parse({
    labor_hourly_cost: 12.5,
    monthly_salary: 2200,
    hours_per_month: 176,
    minutes_per_pack: null,
    packs_per_hour: null,
    energy_hourly_cost: null,
    monthly_energy: 300,
    monthly_fixed_costs: 150,
    monthly_pack_volume: 900,
    labor_explanation: "Folha média dos últimos meses.",
    energy_explanation: "Conta de energia rateada.",
    fixed_explanation: "Manutenção e água.",
    gaps: ["Sem tempo da esteira."],
    alerts: [],
  });
  assert.equal(parsed.minutes_per_pack, null);
  assert.throws(() =>
    costSuggestionSchema.parse({ ...parsed, labor_explanation: "" }),
  );
  const alerts = pricingAlerts(
    [
      {
        variantId: "v1",
        productId: "p1",
        productName: "Manga",
        variantName: "100g",
        unitCost: 2,
        costSampleCount: 1,
        breakdown: pulpCostBreakdown(2, emptyCostSettings),
        targetMarginPct: 40,
        salePrice: 2.5,
        suggestedPrice: 2.8,
        realizedMarginPct: 25,
      },
    ],
    parsed,
  );
  assert.match(alerts[0] ?? "", /Manga/);
});

test("schemas das tools financeiras exigem dados essenciais", () => {
  const ready = financeEntrySchema.parse({
    kind: "payable",
    description: "Conta de energia",
    amount: 312.4,
    paid: false,
    due_on: "2026-12-30",
    expense_category: "energia",
    invoice_reference: "NF-88",
  });
  assert.equal(financeEntryReady(ready), true);
  assert.equal(
    financeEntryReady(
      financeEntrySchema.parse({
        kind: "payable",
        description: "Conta de energia",
        amount: 312.4,
        paid: false,
        expense_category: "energia",
      }),
    ),
    false,
  );
  assert.equal(
    financeCorrectSchema.parse({
      title_id: "11111111-1111-4111-8111-111111111111",
      void: true,
    }).void,
    true,
  );
  assert.equal(isFinanceAttachment("application/pdf"), true);
  assert.equal(isFinanceAttachment("image/webp"), true);
});

test("aceita PDF de comprovante no endpoint do assistente", async () => {
  const form = new FormData();
  form.set(
    "conversation",
    JSON.stringify({
      messages: [
        {
          id: "1",
          role: "user",
          parts: [{ type: "text", text: "Conta de energia já paga" }],
        },
      ],
    }),
  );
  form.append(
    "document",
    new File([Uint8Array.of(1, 2, 3, 4)], "energia.pdf", {
      type: "application/pdf",
    }),
  );
  const parsed = await readAgentInput(
    new Request("https://example.com/api/agente", {
      method: "POST",
      body: form,
    }),
  );
  assert.equal(parsed.documents.length, 1);
  assert.equal(parsed.documents[0].name, "energia.pdf");
});
