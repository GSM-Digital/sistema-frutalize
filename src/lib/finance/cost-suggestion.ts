import { z } from "zod";
import {
  emptyCostSettings,
  pulpCostBreakdown,
  realizedMarginPct,
  type FinanceCostSettings,
  type PulpPricingRow,
} from "@/lib/finance/pricing";

const optionalNumber = z.number().finite().nullable();

export const costSuggestionSchema = z.object({
  labor_hourly_cost: optionalNumber,
  monthly_salary: optionalNumber,
  hours_per_month: optionalNumber,
  minutes_per_pack: optionalNumber,
  packs_per_hour: optionalNumber,
  energy_hourly_cost: optionalNumber,
  monthly_energy: optionalNumber,
  monthly_fixed_costs: optionalNumber,
  monthly_pack_volume: optionalNumber,
  labor_explanation: z.string().min(1).max(400),
  energy_explanation: z.string().min(1).max(400),
  fixed_explanation: z.string().min(1).max(400),
  gaps: z.array(z.string().min(1).max(240)).max(12),
  alerts: z.array(z.string().min(1).max(240)).max(12),
});

export type CostSuggestion = z.infer<typeof costSuggestionSchema>;

export type ExpenseFact = {
  description: string;
  amount: number;
  category: string | null;
  competence_on: string;
};

export type ProductionFacts = {
  sample_count: number;
  filtered_count: number;
  outlier_count: number;
  minutes_per_pack: number | null;
  packs_per_hour: number | null;
  monthly_pack_volume: number | null;
};

const DEFAULT_HOURS = 176;

function roundMoney(value: number) {
  return Number(value.toFixed(2));
}

function monthlyAverage(total: number, months: number) {
  if (!(total > 0) || !(months > 0)) return null;
  return roundMoney(total / months);
}

export function classifyExpenseDescription(description: string) {
  const text = description.toLocaleLowerCase("pt-BR");
  if (/(sal[aá]rio|folha|funcion[aá]rio|pix.*sal)/.test(text))
    return "funcionarios";
  if (/(energia|luz|kwh|cemig|conta de luz)/.test(text)) return "energia";
  if (/(manuten|água|agua|freezer|conserto)/.test(text)) return "manutencao";
  if (/(embalag|pacote 100|saco)/.test(text)) return "embalagens";
  if (/(fruta|manga|morango|acerola|mat[eé]ria)/.test(text))
    return "materia_prima";
  return null;
}

export function deterministicCostSuggestion(input: {
  expenses: ExpenseFact[];
  production: ProductionFacts;
  months?: number;
}): CostSuggestion {
  const months = input.months && input.months > 0 ? input.months : 3;
  const classified = input.expenses.map((expense) => ({
    ...expense,
    category:
      expense.category && expense.category !== "outras"
        ? expense.category
        : (classifyExpenseDescription(expense.description) ?? expense.category),
  }));
  const sum = (category: string) =>
    classified
      .filter((expense) => expense.category === category)
      .reduce((total, expense) => total + expense.amount, 0);
  const unclassified = classified.filter(
    (expense) => !expense.category || expense.category === "outras",
  );
  const monthlySalary = monthlyAverage(sum("funcionarios"), months);
  const monthlyEnergy = monthlyAverage(sum("energia"), months);
  const monthlyFixed = monthlyAverage(
    sum("manutencao") +
      unclassified.reduce((total, expense) => total + expense.amount, 0),
    months,
  );
  const hours = DEFAULT_HOURS;
  const laborHourly =
    monthlySalary !== null ? Number((monthlySalary / hours).toFixed(4)) : null;
  const energyHourly =
    monthlyEnergy !== null ? Number((monthlyEnergy / hours).toFixed(4)) : null;
  const gaps: string[] = [];
  if (monthlySalary === null)
    gaps.push("Não há lançamentos de folha nos últimos 90 dias.");
  if (monthlyEnergy === null)
    gaps.push("Não há lançamentos de energia nos últimos 90 dias.");
  if (monthlyFixed === null)
    gaps.push("Não há custos fixos suficientes nos últimos 90 dias.");
  if (input.production.minutes_per_pack === null)
    gaps.push(
      "A Esteira ainda não tem lotes concluídos suficientes para medir o tempo por pacote.",
    );
  if (input.production.monthly_pack_volume === null)
    gaps.push("Não há volume de pacotes produzidos neste mês.");
  gaps.push(
    "Horas/mês usam o padrão editável de 176h porque o banco não informa a jornada.",
  );

  return {
    labor_hourly_cost: laborHourly,
    monthly_salary: monthlySalary,
    hours_per_month: hours,
    minutes_per_pack: input.production.minutes_per_pack,
    packs_per_hour: input.production.packs_per_hour,
    energy_hourly_cost: energyHourly,
    monthly_energy: monthlyEnergy,
    monthly_fixed_costs: monthlyFixed,
    monthly_pack_volume: input.production.monthly_pack_volume,
    labor_explanation: monthlySalary
      ? `Folha média de R$ ${monthlySalary.toFixed(2)} nos últimos ${months} meses, rateada em ${hours}h.`
      : "Sem base de folha no Financeiro; o custo/hora ficou em aberto.",
    energy_explanation: monthlyEnergy
      ? `Energia média de R$ ${monthlyEnergy.toFixed(2)} por mês a partir dos lançamentos recentes.`
      : "Sem contas de energia recentes para sugerir o rateio.",
    fixed_explanation: monthlyFixed
      ? `Custos fixos médios de R$ ${monthlyFixed.toFixed(2)} com manutenção e despesas sem categoria clara.`
      : "Sem base suficiente de custos fixos no período.",
    gaps,
    alerts: [],
  };
}

export function suggestionToSettings(
  suggestion: CostSuggestion,
): FinanceCostSettings {
  return {
    ...emptyCostSettings,
    laborHourlyCost: suggestion.labor_hourly_cost,
    monthlySalary: suggestion.monthly_salary,
    hoursPerMonth: suggestion.hours_per_month,
    minutesPerPack: suggestion.minutes_per_pack,
    packsPerHour: suggestion.packs_per_hour,
    energyHourlyCost: suggestion.energy_hourly_cost,
    monthlyEnergy: suggestion.monthly_energy,
    monthlyFixedCosts: suggestion.monthly_fixed_costs,
    monthlyPackVolume: suggestion.monthly_pack_volume,
  };
}

export function pricingAlerts(
  pricing: PulpPricingRow[],
  suggestion: CostSuggestion,
) {
  const settings = suggestionToSettings(suggestion);
  const alerts: string[] = [];
  for (const row of pricing) {
    if (row.targetMarginPct === null || row.salePrice === null) continue;
    const breakdown = pulpCostBreakdown(row.unitCost, settings);
    const margin = realizedMarginPct(breakdown.totalCost, row.salePrice);
    if (margin !== null && margin < row.targetMarginPct) {
      alerts.push(
        `${row.productName}: margem ${margin}% abaixo da meta de ${row.targetMarginPct}% com os custos sugeridos.`,
      );
    }
  }
  return alerts.slice(0, 12);
}
