import type { SupabaseClient } from "@supabase/supabase-js";
import type { CatalogOptions, Database } from "./types";
import { finishedPulpCategory } from "./catalog";
import { frozenShelfLifeMonths } from "./shelf-life";

// PostgREST caps response sizes. Paginate selectors too, avoiding silent loss
// of catalog options after the first thousand records.
async function readAll<Row>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: Row[] | null; error: unknown }>,
) {
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await fetchPage(from, from + 499);
    if (error || !data) throw error ?? new Error("Consulta indisponível.");
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
export async function catalogOptions(
  client: SupabaseClient<Database>,
): Promise<CatalogOptions> {
  const [categories, products, variants, suppliers, locations] =
    await Promise.all([
      readAll((from, to) =>
        client
          .from("categories")
          .select("*")
          .order("name")
          .order("id")
          .range(from, to),
      ),
      readAll((from, to) =>
        client
          .from("products")
          .select("*")
          .order("name")
          .order("id")
          .range(from, to),
      ),
      readAll((from, to) =>
        client
          .from("inventory_variants")
          .select("*")
          .order("name")
          .order("id")
          .range(from, to),
      ),
      readAll((from, to) =>
        client
          .from("suppliers")
          .select("*")
          .order("name")
          .order("id")
          .range(from, to),
      ),
      readAll((from, to) =>
        client
          .from("storage_locations")
          .select("*")
          .order("name")
          .order("id")
          .range(from, to),
      ),
    ]);
  return { categories, products, variants, suppliers, locations };
}

export async function stockBoardOptions(client: SupabaseClient<Database>) {
  const [variants, freezers, categories] = await Promise.all([
    readAll((from, to) =>
      client
        .from("inventory_variants")
        .select("id, name, product_id, product_name, unit_weight_kg")
        .eq("is_default", false)
        .eq("has_variants", true)
        .ilike("category_name", finishedPulpCategory)
        .eq("active", true)
        .eq("product_active", true)
        .eq("category_active", true)
        .order("product_name")
        .order("name")
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("storage_locations")
        .select("id, name")
        .eq("active", true)
        .ilike("name", "freezer %")
        .order("name")
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("categories")
        .select("id")
        .ilike("name", finishedPulpCategory)
        .eq("active", true)
        .order("id")
        .range(from, to),
    ),
  ]);
  const availableProductIds = new Set(
    variants.map((variant) => variant.product_id),
  );
  const pulpProducts = categories.length
    ? await readAll((from, to) =>
        client
          .from("products")
          .select(
            "id, name, has_variants, frozen_shelf_life_days, frozen_shelf_life_months",
          )
          .in(
            "category_id",
            categories.map(({ id }) => id),
          )
          .eq("active", true)
          .order("name")
          .order("id")
          .range(from, to),
      )
    : [];
  const categoryPackaging = categories.length
    ? await readAll((from, to) =>
        client
          .from("item_variants")
          .select("id")
          .in(
            "category_id",
            categories.map(({ id }) => id),
          )
          .eq("active", true)
          .is("product_id", null)
          .order("id")
          .range(from, to),
      )
    : [];
  const productsById = new Map(
    pulpProducts.map((product) => [product.id, product]),
  );
  const categoryHasPackaging = categoryPackaging.length > 0;
  return {
    products: variants.map((variant) => ({
      id: variant.id,
      name: `${variant.product_name} · ${variant.name}`,
      productId: variant.product_id,
      unitWeightKg: variant.unit_weight_kg,
      shelfLifeMonths: frozenShelfLifeMonths(
        productsById.get(variant.product_id) ?? {},
      ),
    })),
    productsWithoutPackaging: categoryHasPackaging
      ? []
      : pulpProducts.filter((product) => !availableProductIds.has(product.id)),
    categoryHasPackaging,
    freezers,
  };
}
