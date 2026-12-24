import { finishedPulpCategory } from "./catalog";

export const finishedPulpPackageName = "Pacote 100g";
export const finishedPulpUnitWeightKg = 0.1;

export function isFinishedPulpCategory(name: string | null | undefined) {
  return name?.trim().toLowerCase() === finishedPulpCategory.toLowerCase();
}

export function isStandardFinishedPulpPackage(name: string | null | undefined) {
  const normalized = name?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
  return normalized === "pacote 100g" || normalized === "pacote 100 g";
}

export function finishedPulpPackagingLabel(
  productName: string,
  variantName: string,
  siblingCount: number,
) {
  if (siblingCount <= 1 && isStandardFinishedPulpPackage(variantName))
    return productName;
  return `${productName} · ${variantName}`;
}

export function matchingFinishedPulpPackaging<
  T extends { productName: string; variantName: string },
>(cardProductName: string, options: T[]) {
  const fruit = cardProductName
    .replace(/^fruta\s+/i, "")
    .trim()
    .toLowerCase();
  if (!fruit) return undefined;
  const matches = options.filter((option) =>
    option.productName.toLowerCase().includes(fruit),
  );
  const standard = matches.filter((option) =>
    isStandardFinishedPulpPackage(option.variantName),
  );
  if (standard.length === 1) return standard[0];
  if (matches.length === 1) return matches[0];
  return undefined;
}
