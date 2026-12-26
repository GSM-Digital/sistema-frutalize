export const expenseCategories = {
  funcionarios: "Funcionários / Folha",
  energia: "Energia",
  manutencao: "Água / manutenção",
  embalagens: "Embalagens",
  materia_prima: "Matéria-prima (Frutas)",
  outras: "Outras despesas",
} as const;

export type ExpenseCategory = keyof typeof expenseCategories;

export const expenseCategoryIds = Object.keys(
  expenseCategories,
) as ExpenseCategory[];

export function isExpenseCategory(value: string): value is ExpenseCategory {
  return value in expenseCategories;
}

export function expenseCategoryLabel(value: string | null | undefined) {
  if (value && isExpenseCategory(value)) return expenseCategories[value];
  return "";
}

export function categoryFromLotName(categoryName: string | undefined) {
  const normalized = categoryName?.trim().toLowerCase() ?? "";
  if (!normalized) return "";
  if (normalized.includes("fruta")) return expenseCategories.materia_prima;
  if (normalized.includes("embalag")) return expenseCategories.embalagens;
  return categoryName!.trim();
}

export const DEFAULT_TARGET_MARGIN_PCT = 40;
export const MIN_TARGET_MARGIN_PCT = -99.99;
export const MAX_TARGET_MARGIN_PCT = 9999.99;

export function isAllowedTargetMarginPct(value: number) {
  return (
    Number.isFinite(value) &&
    value >= MIN_TARGET_MARGIN_PCT &&
    value <= MAX_TARGET_MARGIN_PCT
  );
}

export function parseTargetMarginPct(raw: string) {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  const rounded = Number(value.toFixed(2));
  if (!isAllowedTargetMarginPct(rounded)) return null;
  return rounded;
}

export function effectiveTargetMarginPct(saved: number | null | undefined) {
  return saved === null || saved === undefined
    ? DEFAULT_TARGET_MARGIN_PCT
    : saved;
}

export function suggestedSalePrice(
  unitCost: number | null,
  targetMarginPct: number | null,
) {
  if (unitCost === null || unitCost <= 0) return null;
  if (targetMarginPct === null || !isAllowedTargetMarginPct(targetMarginPct))
    return null;
  const price = Number((unitCost * (1 + targetMarginPct / 100)).toFixed(2));
  return price > 0 ? price : null;
}

export function marginFromSalePrice(
  unitCost: number | null,
  salePrice: number | null,
) {
  if (unitCost === null || unitCost <= 0) return null;
  if (salePrice === null || salePrice <= 0) return null;
  const margin = Number(((salePrice / unitCost - 1) * 100).toFixed(2));
  if (!isAllowedTargetMarginPct(margin)) return null;
  return margin;
}

export function realizedMarginPct(
  unitCost: number | null,
  salePrice: number | null,
) {
  if (
    unitCost === null ||
    unitCost <= 0 ||
    salePrice === null ||
    salePrice <= 0
  )
    return null;
  return Number((((salePrice - unitCost) / unitCost) * 100).toFixed(1));
}

export type FinanceCostSettings = {
  laborHourlyCost: number | null;
  monthlySalary: number | null;
  hoursPerMonth: number | null;
  minutesPerPack: number | null;
  packsPerHour: number | null;
  energyHourlyCost: number | null;
  monthlyEnergy: number | null;
  monthlyFixedCosts: number | null;
  monthlyPackVolume: number | null;
};

export const emptyCostSettings: FinanceCostSettings = {
  laborHourlyCost: null,
  monthlySalary: null,
  hoursPerMonth: null,
  minutesPerPack: null,
  packsPerHour: null,
  energyHourlyCost: null,
  monthlyEnergy: null,
  monthlyFixedCosts: null,
  monthlyPackVolume: null,
};

function positive(value: number | null | undefined) {
  return value !== null &&
    value !== undefined &&
    Number.isFinite(value) &&
    value > 0
    ? value
    : null;
}

function money4(value: number) {
  return Number(value.toFixed(4));
}

export function laborHourlyCost(settings: FinanceCostSettings) {
  const direct = positive(settings.laborHourlyCost);
  if (direct) return direct;
  const salary = positive(settings.monthlySalary);
  const hours = positive(settings.hoursPerMonth);
  if (salary && hours) return money4(salary / hours);
  return 0;
}

export function minutesPerPack(settings: FinanceCostSettings) {
  const minutes = positive(settings.minutesPerPack);
  if (minutes) return minutes;
  const packs = positive(settings.packsPerHour);
  if (packs) return money4(60 / packs);
  return 0;
}

export function laborCostPerPack(settings: FinanceCostSettings) {
  return money4((laborHourlyCost(settings) * minutesPerPack(settings)) / 60);
}

export function energyCostPerPack(settings: FinanceCostSettings) {
  const hourly = positive(settings.energyHourlyCost);
  const minutes = minutesPerPack(settings);
  if (hourly && minutes) return money4((hourly * minutes) / 60);
  const monthly = positive(settings.monthlyEnergy);
  const volume = positive(settings.monthlyPackVolume);
  if (monthly && volume) return money4(monthly / volume);
  return 0;
}

export function fixedCostPerPack(settings: FinanceCostSettings) {
  const monthly = positive(settings.monthlyFixedCosts);
  const volume = positive(settings.monthlyPackVolume);
  if (monthly && volume) return money4(monthly / volume);
  return 0;
}

export type PulpCostBreakdown = {
  directCost: number;
  laborCost: number;
  energyCost: number;
  fixedCost: number;
  totalCost: number;
};

export function pulpCostBreakdown(
  directCost: number | null,
  settings: FinanceCostSettings,
): PulpCostBreakdown {
  const direct = directCost && directCost > 0 ? directCost : 0;
  const laborCost = laborCostPerPack(settings);
  const energyCost = energyCostPerPack(settings);
  const fixedCost = fixedCostPerPack(settings);
  return {
    directCost: money4(direct),
    laborCost,
    energyCost,
    fixedCost,
    totalCost: money4(direct + laborCost + energyCost + fixedCost),
  };
}

export type PulpPricingRow = {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  unitCost: number | null;
  costSampleCount: number;
  breakdown: PulpCostBreakdown;
  targetMarginPct: number | null;
  salePrice: number | null;
  suggestedPrice: number | null;
  realizedMarginPct: number | null;
};
