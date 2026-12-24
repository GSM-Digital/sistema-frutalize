import type { getAccess } from "@/lib/auth";
import { finishedPulpCategory } from "@/lib/inventory/catalog";
import {
  emptyCostSettings,
  pulpCostBreakdown,
  realizedMarginPct,
  suggestedSalePrice,
  type FinanceCostSettings,
  type PulpPricingRow,
} from "@/lib/finance/pricing";
import {
  monthStart,
  snapshotRows,
  type FinanceLotInfo,
  type FinanceSnapshot,
} from "@/lib/finance/statement";
import { resolveProvider } from "@/lib/agent/provider";
import { businessDate } from "@/lib/inventory/validation";

type ReadyAccess = Extract<
  Awaited<ReturnType<typeof getAccess>>,
  { status: "ready" }
>;

export function financeAiConfigured() {
  try {
    return Boolean(resolveProvider().apiKey);
  } catch {
    return false;
  }
}

function asOptionalNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapCostSettings(
  row: Record<string, unknown> | null,
): FinanceCostSettings {
  if (!row) return { ...emptyCostSettings };
  return {
    laborHourlyCost: asOptionalNumber(row.labor_hourly_cost),
    monthlySalary: asOptionalNumber(row.monthly_salary),
    hoursPerMonth: asOptionalNumber(row.hours_per_month),
    minutesPerPack: asOptionalNumber(row.minutes_per_pack),
    packsPerHour: asOptionalNumber(row.packs_per_hour),
    energyHourlyCost: asOptionalNumber(row.energy_hourly_cost),
    monthlyEnergy: asOptionalNumber(row.monthly_energy),
    monthlyFixedCosts: asOptionalNumber(row.monthly_fixed_costs),
    monthlyPackVolume: asOptionalNumber(row.monthly_pack_volume),
  };
}

export async function loadFinanceBoardData(access: ReadyAccess) {
  const [financeResult, commercialResult] = await Promise.all([
    access.supabase.rpc("operations_snapshot", { p_module: "finance" }),
    access.supabase.rpc("operations_snapshot", { p_module: "commercial" }),
  ]);
  if (financeResult.error || !financeResult.data)
    return {
      finance: null,
      commercial: null,
      lots: [] as FinanceLotInfo[],
      pricing: [] as PulpPricingRow[],
      costSettings: { ...emptyCostSettings },
      suggestedPackVolume: 0,
      aiConfigured: financeAiConfigured(),
    };

  const finance = financeResult.data as FinanceSnapshot;
  const commercial = commercialResult.error
    ? null
    : ((commercialResult.data as FinanceSnapshot | null) ?? null);
  const lotIds = [
    ...new Set(
      snapshotRows(finance, "titles")
        .map((row) => (typeof row.lot_id === "string" ? row.lot_id : ""))
        .filter(Boolean),
    ),
  ];
  let lots: FinanceLotInfo[] = [];
  if (lotIds.length) {
    const { data } = await access.supabase
      .from("inventory_lots")
      .select("id,product_name,category_name,supplier_name,reference")
      .in("id", lotIds);
    lots = (data ?? []).map((lot) => ({
      id: lot.id,
      product_name: lot.product_name,
      category_name: lot.category_name,
      supplier_name: lot.supplier_name,
      reference: lot.reference,
    }));
  }

  const today = businessDate();
  const [
    { data: variants },
    { data: prices },
    { data: pulpLots },
    settingsResult,
    { data: monthLots },
  ] = await Promise.all([
    access.supabase
      .from("inventory_variants")
      .select("id,product_id,product_name,name,category_name")
      .eq("active", true)
      .eq("product_active", true)
      .eq("category_active", true)
      .eq("category_name", finishedPulpCategory)
      .order("product_name")
      .limit(500),
    access.supabase
      .from("finance_product_prices")
      .select("variant_id,target_margin_pct,sale_price")
      .then((result) => (result.error ? { data: [] } : result)),
    access.supabase
      .from("inventory_lots")
      .select("variant_id,unit_cost,created_at,origin,category_name")
      .eq("category_name", finishedPulpCategory)
      .eq("origin", "production")
      .order("created_at", { ascending: false })
      .limit(400),
    access.supabase
      .from("finance_cost_settings")
      .select("*")
      .eq("id", true)
      .maybeSingle()
      .then((result) => (result.error ? { data: null } : result)),
    access.supabase
      .from("inventory_lots")
      .select("initial_quantity,created_at,origin,category_name")
      .eq("category_name", finishedPulpCategory)
      .eq("origin", "production")
      .gte("created_at", `${monthStart(today)}T00:00:00-03:00`)
      .limit(1000),
  ]);

  const costs = new Map<string, number[]>();
  for (const lot of pulpLots ?? []) {
    const list = costs.get(lot.variant_id) ?? [];
    if (list.length < 8 && Number(lot.unit_cost) > 0)
      list.push(Number(lot.unit_cost));
    costs.set(lot.variant_id, list);
  }
  const suggestedPackVolume = (monthLots ?? []).reduce(
    (sum, lot) => sum + Number(lot.initial_quantity || 0),
    0,
  );
  const costSettings = mapCostSettings(
    (settingsResult.data as Record<string, unknown> | null) ?? null,
  );
  if (costSettings.monthlyPackVolume === null && suggestedPackVolume > 0)
    costSettings.monthlyPackVolume = suggestedPackVolume;

  const priceByVariant = new Map(
    (prices ?? []).map((row) => [row.variant_id, row]),
  );
  const pricing: PulpPricingRow[] = (variants ?? []).map((variant) => {
    const samples = costs.get(variant.id) ?? [];
    const unitCost = samples.length
      ? Number(
          (
            samples.reduce((sum, value) => sum + value, 0) / samples.length
          ).toFixed(4),
        )
      : null;
    const breakdown = pulpCostBreakdown(unitCost, costSettings);
    const saved = priceByVariant.get(variant.id);
    const targetMarginPct =
      saved?.target_margin_pct === null ||
      saved?.target_margin_pct === undefined
        ? null
        : Number(saved.target_margin_pct);
    const salePrice =
      saved?.sale_price === null || saved?.sale_price === undefined
        ? suggestedSalePrice(breakdown.totalCost, targetMarginPct)
        : Number(saved.sale_price);
    return {
      variantId: variant.id,
      productId: variant.product_id,
      productName: variant.product_name,
      variantName: variant.name,
      unitCost,
      costSampleCount: samples.length,
      breakdown,
      targetMarginPct,
      salePrice,
      suggestedPrice: suggestedSalePrice(breakdown.totalCost, targetMarginPct),
      realizedMarginPct: realizedMarginPct(breakdown.totalCost, salePrice),
    };
  });

  return {
    finance,
    commercial,
    lots,
    pricing,
    costSettings,
    suggestedPackVolume,
    aiConfigured: financeAiConfigured(),
  };
}
