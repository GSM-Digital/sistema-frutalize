import type { getAccess, getReceivingDispatchAccess } from "@/lib/auth";
import { finishedPulpCategory } from "@/lib/inventory/catalog";
import {
  effectiveTargetMarginPct,
  emptyCostSettings,
  pulpCostBreakdown,
  realizedMarginPct,
  suggestedSalePrice,
  type FinanceCostSettings,
  type PulpPricingRow,
} from "@/lib/finance/pricing";
import {
  asText,
  commercialOrderLotIds,
  monthStart,
  snapshotRows,
  type FinanceLotInfo,
  type FinanceLotLinks,
  type FinanceSnapshot,
} from "@/lib/finance/statement";
import { resolveProvider } from "@/lib/agent/provider";
import { businessDate } from "@/lib/inventory/validation";

type ReadyAccess = Extract<
  | Awaited<ReturnType<typeof getAccess>>
  | Awaited<ReturnType<typeof getReceivingDispatchAccess>>,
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

function uniqueIds(values: Array<string | null | undefined>) {
  return [
    ...new Set(values.map((value) => value?.trim() ?? "").filter(Boolean)),
  ];
}

function mapLotInfo(lot: {
  id: string;
  product_name: string;
  category_name: string;
  supplier_name: string;
  reference: string;
  sealer_lot_code?: string | null;
}): FinanceLotInfo {
  return {
    id: lot.id,
    product_name: lot.product_name,
    category_name: lot.category_name,
    supplier_name: lot.supplier_name,
    reference: lot.reference,
    sealer_lot_code: lot.sealer_lot_code ?? null,
  };
}

async function loadFinanceLotContext(
  access: ReadyAccess,
  finance: FinanceSnapshot,
  commercial: FinanceSnapshot | null,
) {
  const titles = snapshotRows(finance, "titles");
  const lotLinks: FinanceLotLinks = {};
  const lotIds = new Set<string>();
  const receiptIdsWithoutLot = uniqueIds(
    titles
      .filter((row) => !asText(row.lot_id))
      .map((row) => asText(row.receipt_id)),
  );
  const titleIds = uniqueIds(titles.map((row) => asText(row.id)));
  const dispatchLineIds = uniqueIds(
    titles
      .filter((row) => asText(row.source_type) === "dispatch")
      .map((row) => asText(row.source_id)),
  );

  for (const row of titles) {
    const titleId = asText(row.id);
    const lotId = asText(row.lot_id);
    if (lotId) {
      lotIds.add(lotId);
      lotLinks[titleId] = uniqueIds([...(lotLinks[titleId] ?? []), lotId]);
    }
    if (asText(row.source_type) === "order") {
      const orderLots = commercialOrderLotIds(
        commercial,
        asText(row.source_id),
      );
      if (orderLots.length) {
        lotLinks[titleId] = uniqueIds([
          ...(lotLinks[titleId] ?? []),
          ...orderLots,
        ]);
        for (const id of orderLots) lotIds.add(id);
      }
    }
  }

  for (const order of snapshotRows(commercial, "orders")) {
    const orderId = asText(order.id);
    const orderLots = commercialOrderLotIds(commercial, orderId);
    if (!orderLots.length) continue;
    lotLinks[`order:${orderId}`] = orderLots;
    for (const id of orderLots) lotIds.add(id);
  }

  const receiptLotsPromise = receiptIdsWithoutLot.length
    ? access.supabase
        .from("inventory_lots")
        .select(
          "id,product_name,category_name,supplier_name,reference,sealer_lot_code,receipt_id",
        )
        .in("receipt_id", receiptIdsWithoutLot)
    : Promise.resolve({
        data: [] as Array<{
          id: string;
          product_name: string;
          category_name: string;
          supplier_name: string;
          reference: string;
          sealer_lot_code: string | null;
          receipt_id: string | null;
        }>,
      });

  if (titleIds.length || dispatchLineIds.length) {
    const lineQueries = [];
    if (titleIds.length) {
      lineQueries.push(
        access.supabase
          .from("merchandise_dispatch_lines")
          .select("id,title_id,dispatch_id")
          .in("title_id", titleIds),
      );
    }
    if (dispatchLineIds.length) {
      lineQueries.push(
        access.supabase
          .from("merchandise_dispatch_lines")
          .select("id,title_id,dispatch_id")
          .in("id", dispatchLineIds),
      );
    }
    const [lineResults, receiptLotsResult] = await Promise.all([
      Promise.all(lineQueries),
      receiptLotsPromise,
    ]);
    const lines = lineResults.flatMap((result) =>
      result.error ? [] : (result.data ?? []),
    );
    const lineIds = uniqueIds(lines.map((line) => line.id));
    if (lineIds.length) {
      const { data: allocations, error } = await access.supabase
        .from("merchandise_dispatch_allocations")
        .select("line_id,lot_id")
        .in("line_id", lineIds);
      if (!error) {
        const lotsByLine = new Map<string, string[]>();
        for (const allocation of allocations ?? []) {
          const lineId = allocation.line_id;
          const lotId = allocation.lot_id;
          if (!lineId || !lotId) continue;
          lotsByLine.set(
            lineId,
            uniqueIds([...(lotsByLine.get(lineId) ?? []), lotId]),
          );
          lotIds.add(lotId);
        }
        for (const line of lines) {
          const linked = lotsByLine.get(line.id) ?? [];
          if (!linked.length) continue;
          const titleId =
            line.title_id ||
            titles.find(
              (row) =>
                asText(row.source_type) === "dispatch" &&
                asText(row.source_id) === line.id,
            )?.id;
          const key = typeof titleId === "string" ? titleId : "";
          if (!key) continue;
          lotLinks[key] = uniqueIds([...(lotLinks[key] ?? []), ...linked]);
        }
      }
    }
    for (const lot of receiptLotsResult.data ?? []) {
      lotIds.add(lot.id);
      for (const row of titles) {
        if (asText(row.lot_id) || asText(row.receipt_id) !== lot.receipt_id)
          continue;
        const titleId = asText(row.id);
        lotLinks[titleId] = uniqueIds([...(lotLinks[titleId] ?? []), lot.id]);
      }
    }
  } else if (receiptIdsWithoutLot.length) {
    const { data } = await receiptLotsPromise;
    for (const lot of data ?? []) {
      lotIds.add(lot.id);
      for (const row of titles) {
        if (asText(row.lot_id) || asText(row.receipt_id) !== lot.receipt_id)
          continue;
        const titleId = asText(row.id);
        lotLinks[titleId] = uniqueIds([...(lotLinks[titleId] ?? []), lot.id]);
      }
    }
  }

  let lots: FinanceLotInfo[] = [];
  if (lotIds.size) {
    const { data } = await access.supabase
      .from("inventory_lots")
      .select(
        "id,product_name,category_name,supplier_name,reference,sealer_lot_code",
      )
      .in("id", [...lotIds]);
    lots = (data ?? []).map(mapLotInfo);
  }

  return { lots, lotLinks };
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

export async function loadFinancePricing(access: ReadyAccess) {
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
    const salePrice = suggestedSalePrice(
      breakdown.totalCost,
      effectiveTargetMarginPct(targetMarginPct),
    );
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
      suggestedPrice: salePrice,
      realizedMarginPct: realizedMarginPct(breakdown.totalCost, salePrice),
    };
  });

  return { pricing, costSettings, suggestedPackVolume };
}

export async function loadFinanceBoardData(access: ReadyAccess) {
  const [financeResult, commercialResult, pricingData] = await Promise.all([
    access.supabase.rpc("operations_snapshot", { p_module: "finance" }),
    access.supabase.rpc("operations_snapshot", { p_module: "commercial" }),
    loadFinancePricing(access),
  ]);
  if (financeResult.error || !financeResult.data)
    return {
      finance: null,
      commercial: null,
      lots: [] as FinanceLotInfo[],
      lotLinks: {} as FinanceLotLinks,
      pricing: [] as PulpPricingRow[],
      costSettings: { ...emptyCostSettings },
      suggestedPackVolume: 0,
      aiConfigured: financeAiConfigured(),
    };

  const finance = financeResult.data as FinanceSnapshot;
  const commercial = commercialResult.error
    ? null
    : ((commercialResult.data as FinanceSnapshot | null) ?? null);
  const { lots, lotLinks } = await loadFinanceLotContext(
    access,
    finance,
    commercial,
  );

  return {
    finance,
    commercial,
    lots,
    lotLinks,
    pricing: pricingData.pricing,
    costSettings: pricingData.costSettings,
    suggestedPackVolume: pricingData.suggestedPackVolume,
    aiConfigured: financeAiConfigured(),
  };
}
