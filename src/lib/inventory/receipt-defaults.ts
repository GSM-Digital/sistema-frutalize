import { finishedPulpCategory } from "./catalog";
import { isFruitCategory, type Location } from "./types";

export function preferredReceiptLocationName(categoryName: string) {
  if (isFruitCategory(categoryName)) return "estoque de frutas";
  if (categoryName === finishedPulpCategory) return "freezer 1";
  return "estoque de insumos";
}

export function preferredReceiptLocationId(
  locations: Pick<Location, "id" | "name">[],
  categoryName: string,
) {
  const preferredName = preferredReceiptLocationName(categoryName);
  return (
    locations.find(
      (location) => location.name.toLocaleLowerCase("pt-BR") === preferredName,
    )?.id ?? ""
  );
}

export function applyReceiptItemChoice<
  T extends {
    variant_id: string;
    location_id: string;
    expires_on: string;
  },
>(input: {
  item: T;
  variantId: string;
  variant:
    | {
        category_name: string;
        requires_expiry: boolean;
      }
    | undefined;
  locations: Pick<Location, "id" | "name">[];
  suggestedExpiry: string;
}): T {
  const { item, variantId, variant, locations, suggestedExpiry } = input;
  if (item.variant_id === variantId) return item;
  return {
    ...item,
    variant_id: variantId,
    location_id: variant
      ? preferredReceiptLocationId(locations, variant.category_name)
      : "",
    expires_on: variant?.requires_expiry ? suggestedExpiry : "",
  };
}
