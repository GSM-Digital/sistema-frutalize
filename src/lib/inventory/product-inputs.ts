import type { ProductionInputNeed } from "./types";

export function recipeForProduction(
  recipes: ProductionInputNeed[],
  productId: string,
  variantId: string,
) {
  const variantRecipe = recipes.filter(
    (recipe) =>
      recipe.productId === productId && recipe.variantId === variantId,
  );
  if (variantRecipe.length) return variantRecipe;
  return recipes.filter(
    (recipe) => recipe.productId === productId && recipe.variantId === null,
  );
}

export function plannedInputConsumption(
  recipes: ProductionInputNeed[],
  producedQuantity: number,
) {
  return recipes.map((recipe) => ({
    ...recipe,
    needed: Number((recipe.quantityPerUnit * producedQuantity).toFixed(3)),
  }));
}
