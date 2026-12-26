import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_TARGET_MARGIN_PCT,
  MAX_TARGET_MARGIN_PCT,
  MIN_TARGET_MARGIN_PCT,
  categoryFromLotName,
  effectiveTargetMarginPct,
  emptyCostSettings,
  expenseCategoryLabel,
  marginFromSalePrice,
  parseTargetMarginPct,
  pulpCostBreakdown,
  realizedMarginPct,
  suggestedSalePrice,
} from "../src/lib/finance/pricing";
import { parseMoney } from "../src/lib/formatters";

test("a margem alvo de 40% sugere preço sobre o custo unitário", () => {
  assert.equal(suggestedSalePrice(3, 40), 4.2);
  assert.equal(realizedMarginPct(3, 4.2), 40);
  assert.equal(suggestedSalePrice(0.4167, 40), 0.58);
  assert.equal(suggestedSalePrice(3, 100), 6);
  assert.equal(DEFAULT_TARGET_MARGIN_PCT, 40);
  assert.equal(effectiveTargetMarginPct(null), 40);
  assert.equal(parseTargetMarginPct("40"), 40);
  assert.equal(parseTargetMarginPct("35,5"), 35.5);
  assert.equal(parseTargetMarginPct("100"), 100);
  assert.equal(parseTargetMarginPct("150"), 150);
  assert.equal(parseTargetMarginPct("-10,5"), -10.5);
  assert.equal(parseTargetMarginPct("10000"), null);
  assert.equal(MIN_TARGET_MARGIN_PCT, -99.99);
  assert.equal(MAX_TARGET_MARGIN_PCT, 9999.99);
});

test("o cálculo de preço e margem funciona nos dois sentidos", () => {
  assert.equal(suggestedSalePrice(0.4167, 40), 0.58);
  assert.equal(marginFromSalePrice(0.4167, 0.58), 39.19);
  assert.equal(suggestedSalePrice(0.4167, 39.19), 0.58);
  assert.equal(marginFromSalePrice(3, 4.2), 40);
  assert.equal(suggestedSalePrice(3, marginFromSalePrice(3, 4.2)), 4.2);
  assert.equal(marginFromSalePrice(0.4167, 0.79), 89.58);
  assert.equal(suggestedSalePrice(0.4167, 89.58), 0.79);
  assert.equal(suggestedSalePrice(0.4167, 90), 0.79);
  assert.equal(suggestedSalePrice(0.4167, 100), 0.83);
  assert.equal(marginFromSalePrice(0.4167, 0.83), 99.18);
  assert.equal(marginFromSalePrice(0.4167, 1.5), 259.97);
  assert.equal(suggestedSalePrice(0.4167, 259.97), 1.5);
  assert.equal(marginFromSalePrice(0, 1.5), null);
  assert.equal(marginFromSalePrice(3, 6), 100);
  assert.equal(marginFromSalePrice(3, 2.5), -16.67);
  assert.equal(suggestedSalePrice(3, -16.67), 2.5);
});

test("o preço aceita digitação em reais com vírgula ou ponto", () => {
  assert.equal(parseMoney("2"), 2);
  assert.equal(parseMoney("2,5"), 2.5);
  assert.equal(parseMoney("2.50"), 2.5);
  assert.equal(parseMoney("1,90"), 1.9);
  assert.equal(parseMoney("0,79"), 0.79);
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
  assert.equal(suggestedSalePrice(breakdown.totalCost, 40), 4.15);
});
