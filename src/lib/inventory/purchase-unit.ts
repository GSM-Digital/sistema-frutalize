import { units, type Unit } from "./types";

export const receiptFallbackPurchaseUnit: Unit = "kg";

export function isPurchaseUnit(value: unknown): value is Unit {
  return typeof value === "string" && Object.hasOwn(units, value);
}

/** Unidade pré-selecionada no recebimento. Cadastros antigos sem valor usam kg. */
export function receiptPurchaseUnit(value: unknown): Unit {
  return isPurchaseUnit(value) ? value : receiptFallbackPurchaseUnit;
}

export function purchaseUnitLabel(value: unknown): string | null {
  return isPurchaseUnit(value) ? units[value] : null;
}
