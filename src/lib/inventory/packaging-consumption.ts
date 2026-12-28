export const bundlePackagingName = "Pacote com 10 unidades de 100g";
export const bundlePackagingUnits = 10;

function normalizeName(value: string | null | undefined) {
  return value?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
}

export function isBundlePackagingName(name: string | null | undefined) {
  const normalized = normalizeName(name);
  if (!normalized) return false;
  if (normalized === normalizeName(bundlePackagingName)) return true;
  return (
    /(^|[^0-9])10([^0-9]|$)/.test(normalized) &&
    /100\s*g/.test(normalized) &&
    /(pacote|fardo|embalag)/.test(normalized)
  );
}

export function suggestedBundleQuantity(producedUnits: number) {
  if (!Number.isFinite(producedUnits) || producedUnits <= 0) return 0;
  return Math.floor(producedUnits / bundlePackagingUnits);
}

export function packagingDebitQuantity(
  producedUnits: number,
  discardedUnits: number,
  quantityPerUnit = 1,
) {
  const produced = Number.isFinite(producedUnits) ? producedUnits : 0;
  const discarded = Number.isFinite(discardedUnits) ? discardedUnits : 0;
  const perUnit = Number.isFinite(quantityPerUnit) ? quantityPerUnit : 1;
  return Number((perUnit * produced + discarded).toFixed(3));
}

export function plannedPackagingConsumption<
  T extends {
    inputName: string;
    quantityPerUnit: number;
  },
>(input: {
  producedUnits: number;
  discardedPackaging: number;
  bundleQuantity?: number | null;
  discardedBundles?: number;
  recipes: T[];
}) {
  const produced = Math.max(0, input.producedUnits);
  const discarded = Math.max(0, input.discardedPackaging);
  const discardedBundles = Math.max(0, input.discardedBundles ?? 0);
  const bundleQuantity =
    input.bundleQuantity == null
      ? suggestedBundleQuantity(produced)
      : Math.max(0, input.bundleQuantity);

  return input.recipes.map((recipe) => {
    if (isBundlePackagingName(recipe.inputName)) {
      return {
        ...recipe,
        used: bundleQuantity,
        discarded: discardedBundles,
        needed: bundleQuantity + discardedBundles,
      };
    }
    const used = Number((recipe.quantityPerUnit * produced).toFixed(3));
    const extra =
      recipe.quantityPerUnit === 1 || recipe.quantityPerUnit === 1.0
        ? discarded
        : 0;
    return {
      ...recipe,
      used,
      discarded: extra,
      needed: packagingDebitQuantity(produced, extra, recipe.quantityPerUnit),
    };
  });
}
