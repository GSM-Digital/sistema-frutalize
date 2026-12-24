import assert from "node:assert/strict";
import test from "node:test";
import {
  categoryFromLotName,
  emptyCostSettings,
  expenseCategoryLabel,
  pulpCostBreakdown,
  realizedMarginPct,
  suggestedSalePrice,
} from "../src/lib/finance/pricing";

test("a margem alvo de 40% sugere preço sobre o custo unitário", () => {
  assert.equal(suggestedSalePrice(3, 40), 5);
  assert.equal(realizedMarginPct(3, 5), 40);
  assert.equal(suggestedSalePrice(3, 100), null);
});

test("as categorias de custo separam fruta, embalagem e folha", () => {
  assert.equal(categoryFromLotName("Frutas"), "Matéria-prima (Frutas)");
  assert.equal(categoryFromLotName("Embalagens"), "Embalagens");
  assert.equal(expenseCategoryLabel("funcionarios"), "Funcionários / Folha");
  assert.equal(expenseCategoryLabel("manutencao"), "Água / manutenção");
  assert.equal(expenseCategoryLabel("desconhecida"), "");
});

test("o custo total da polpa soma direto, mão de obra, energia e rateio fixo", () => {
  const breakdown = pulpCostBreakdown(2, {
    ...emptyCostSettings,
    monthlySalary: 2200,
    hoursPerMonth: 220,
    packsPerHour: 60,
    monthlyEnergy: 300,
    monthlyFixedCosts: 500,
    monthlyPackVolume: 1000,
  });
  assert.equal(breakdown.directCost, 2);
  assert.equal(breakdown.laborCost, 0.1667);
  assert.equal(breakdown.energyCost, 0.3);
  assert.equal(breakdown.fixedCost, 0.5);
  assert.equal(breakdown.totalCost, 2.9667);
  assert.equal(suggestedSalePrice(breakdown.totalCost, 40), 4.94);
});
