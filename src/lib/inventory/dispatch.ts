import { displayLotCode } from "./lot-display";
import type { Unit } from "./types";

export type DispatchLotOption = {
  id: string;
  variantId: string;
  code: string;
  sealerLotCode?: string | null;
  quantity: number;
  unit: Unit;
  expiresOn: string | null;
  locationName: string;
};

export type DispatchStockOption = {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  label: string;
  unit: Unit;
  available: number;
  lots: DispatchLotOption[];
  salePrice: number | null;
  suggestedPrice: number | null;
  savedPrice: number | null;
  priceSource: "saved" | "suggested" | "missing";
};

export type DispatchAllocation = {
  lotId: string;
  code: string;
  quantity: number;
  expiresOn: string | null;
};

export function allocateDispatchLots(
  lots: DispatchLotOption[],
  quantity: number,
): DispatchAllocation[] | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const ordered = [...lots].sort((left, right) => {
    const leftExpiry = left.expiresOn ?? "9999-12-31";
    const rightExpiry = right.expiresOn ?? "9999-12-31";
    if (leftExpiry !== rightExpiry)
      return leftExpiry.localeCompare(rightExpiry);
    return (left.sealerLotCode ?? left.code).localeCompare(
      right.sealerLotCode ?? right.code,
      "pt-BR",
    );
  });
  const allocations: DispatchAllocation[] = [];
  let remaining = quantity;
  for (const lot of ordered) {
    if (remaining <= 0) break;
    if (lot.quantity <= 0) continue;
    const take = Math.min(lot.quantity, remaining);
    allocations.push({
      lotId: lot.id,
      code: displayLotCode(lot.sealerLotCode, lot.code) ?? lot.code,
      quantity: take,
      expiresOn: lot.expiresOn,
    });
    remaining = Number((remaining - take).toFixed(3));
  }
  return remaining > 0 ? null : allocations;
}

export function dispatchPriceSourceLabel(
  source: DispatchStockOption["priceSource"],
) {
  if (source === "saved") return "Preço salvo no Financeiro";
  if (source === "suggested") return "Preço calculado (custo + margem)";
  return "Sem preço salvo — confira o valor";
}
