import { cnpjChars } from "@/lib/formatters";
import { isPackagingCategory } from "@/lib/inventory/catalog";
import {
  isFruitCategory,
  type Category,
  type InventoryVariant,
  type Supplier,
} from "@/lib/inventory/types";

const stopwords = new Set([
  "a",
  "as",
  "o",
  "os",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "com",
  "para",
  "fruta",
  "frutas",
  "item",
  "itens",
  "produto",
  "produtos",
  "tipo",
]);

export function normalizeCatalogText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function catalogTokens(value: string) {
  return normalizeCatalogText(value)
    .split(" ")
    .filter((token) => token && !stopwords.has(token));
}

function uniqueTokens(value: string) {
  return [...new Set(catalogTokens(value))];
}

function diceCoefficient(left: string[], right: string[]) {
  if (!left.length || !right.length) return 0;
  const rightSet = new Set(right);
  const overlap = left.filter((token) => rightSet.has(token)).length;
  return (2 * overlap) / (left.length + right.length);
}

export function catalogNameScore(query: string, candidate: string) {
  const queryNorm = normalizeCatalogText(query);
  const candidateNorm = normalizeCatalogText(candidate);
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 1;

  const queryTokens = uniqueTokens(query);
  const candidateTokens = uniqueTokens(candidate);
  if (!queryTokens.length || !candidateTokens.length) {
    if (queryNorm.includes(candidateNorm) || candidateNorm.includes(queryNorm))
      return 0.86;
    return 0;
  }

  const queryKey = queryTokens.join(" ");
  const candidateKey = candidateTokens.join(" ");
  if (queryKey === candidateKey) return 0.98;

  const candidateSet = new Set(candidateTokens);
  const querySet = new Set(queryTokens);
  const queryCovered = queryTokens.every((token) => candidateSet.has(token));
  const candidateCovered = candidateTokens.every((token) =>
    querySet.has(token),
  );
  if (queryCovered) return 0.93;
  if (candidateCovered) return 0.88;

  if (candidateNorm.includes(queryNorm) || queryNorm.includes(candidateNorm))
    return 0.84;

  return diceCoefficient(queryTokens, candidateTokens);
}

function pickBestMatch<T>(
  scored: Array<{ item: T; score: number }>,
  minimum: number,
  gap: number,
) {
  const ranked = scored
    .filter((entry) => entry.score >= minimum)
    .sort((left, right) => right.score - left.score);
  const best = ranked[0];
  if (!best) return null;
  const second = ranked[1];
  if (second && best.score < 0.98 && best.score - second.score < gap)
    return null;
  return best.item;
}

export function matchSupplier(
  extracted: { name?: string; cnpj?: string },
  suppliers: Supplier[],
) {
  const active = suppliers.filter((supplier) => supplier.active);
  const extractedCnpj = cnpjChars(extracted.cnpj ?? "");
  if (extractedCnpj.length === 14) {
    const byCnpj = active.find(
      (supplier) => cnpjChars(supplier.cnpj) === extractedCnpj,
    );
    if (byCnpj) return byCnpj;
  }

  const name = extracted.name?.trim() ?? "";
  if (!name) return null;
  return pickBestMatch(
    active.map((supplier) => ({
      item: supplier,
      score: catalogNameScore(name, supplier.name),
    })),
    0.84,
    0.08,
  );
}

function variantLabels(variant: InventoryVariant) {
  const labels = [variant.product_name];
  if (variant.has_variants && variant.name && variant.name !== "Padrão")
    labels.push(`${variant.product_name} ${variant.name}`, variant.name);
  if (variant.search_text) labels.push(variant.search_text);
  return labels;
}

export function matchReceivableItem(
  description: string,
  variants: InventoryVariant[],
) {
  const query = description.trim();
  if (!query) return null;
  return pickBestMatch(
    variants.map((variant) => ({
      item: variant,
      score: Math.max(
        ...variantLabels(variant).map((label) =>
          catalogNameScore(query, label),
        ),
      ),
    })),
    0.8,
    0.08,
  );
}

export function suggestItemCategory(
  description: string,
  categories: Category[],
) {
  const active = categories.filter(
    (category) =>
      category.active &&
      category.name.trim().toLowerCase() !== "polpas prontas",
  );
  const query = description.trim();
  if (query) {
    const named = pickBestMatch(
      active.map((category) => ({
        item: category,
        score: catalogNameScore(query, category.name),
      })),
      0.84,
      0.08,
    );
    if (named) return named;
  }

  if (
    isPackagingCategory({ name: query }) ||
    /\b(caixa|sacola|pacote|embalag)/i.test(query)
  ) {
    const packaging = active.find((category) =>
      isPackagingCategory({ id: category.id, name: category.name }),
    );
    if (packaging) return packaging;
  }

  return (
    active.find((category) => isFruitCategory(category.name)) ??
    active.find(
      (category) => category.name.trim().toLowerCase() === "outros",
    ) ??
    active[0] ??
    null
  );
}

export function suggestedRequiresExpiry(categoryName: string | undefined) {
  return Boolean(categoryName && isFruitCategory(categoryName));
}
