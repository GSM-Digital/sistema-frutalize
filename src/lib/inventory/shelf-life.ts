export const defaultFrozenShelfLifeMonths = 12;
export const maxFrozenShelfLifeMonths = 1200;

export function shelfLifeMonthsFromDays(days: number) {
  return Math.max(1, Math.round(days / 30));
}

export function frozenShelfLifeMonths(product: object) {
  const record = product as {
    frozen_shelf_life_months?: unknown;
    frozen_shelf_life_days?: unknown;
  };
  const months = Number(record.frozen_shelf_life_months);
  if (Number.isInteger(months) && months > 0) return months;
  const days = Number(record.frozen_shelf_life_days);
  if (Number.isInteger(days) && days > 0) return shelfLifeMonthsFromDays(days);
  return null;
}

export function addMonths(date: string, months: number) {
  const [year, month, day] = date.split("-").map(Number);
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const nextDay = Math.min(day, lastDay);
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(nextDay).padStart(2, "0")}`;
}

export function formatShelfLifeMonths(months: number) {
  return months === 1 ? "1 mês" : `${months} meses`;
}

export function resolvedShelfLifeMonths(months: number | null | undefined) {
  return months && months > 0 ? months : defaultFrozenShelfLifeMonths;
}

export function suggestedFrozenExpiry(
  productionDate: string,
  months: number | null | undefined,
) {
  return addMonths(productionDate, resolvedShelfLifeMonths(months));
}
