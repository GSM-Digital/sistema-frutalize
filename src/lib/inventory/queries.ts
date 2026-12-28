import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CatalogOptions,
  Customer,
  Database,
  FinancialAccount,
  InventoryLot,
  PaymentMethod,
  ProductInput,
  ProductionInputNeed,
  Unit,
} from "./types";
import type { DispatchLotOption, DispatchStockOption } from "./dispatch";
import { finishedPulpCategory } from "./catalog";
import { finishedPulpPackagingLabel } from "./finished-pulp";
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
export const catalogOptions = cache(async function catalogOptions(
  client: SupabaseClient<Database>,
): Promise<CatalogOptions> {
  const [categories, products, variants, suppliers, locations, productInputs] =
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
      readAll((from, to) =>
        client
          .from("product_inputs")
          .select("*")
          .eq("active", true)
          .order("created_at")
          .order("id")
          .range(from, to),
      ),
    ]);
  return {
    categories,
    products,
    variants,
    suppliers,
    locations,
    productInputs: productInputs as ProductInput[],
  };
});

export const catalogLabelOptions = cache(async function catalogLabelOptions(
  client: SupabaseClient<Database>,
): Promise<Pick<CatalogOptions, "categories" | "products">> {
  const [categories, products] = await Promise.all([
    readAll((from, to) =>
      client
        .from("categories")
        .select("id, name")
        .order("name")
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("products")
        .select("id, name")
        .order("name")
        .order("id")
        .range(from, to),
    ),
  ]);
  return {
    categories: categories as CatalogOptions["categories"],
    products: products as CatalogOptions["products"],
  };
});

export async function stockBoardOptions(client: SupabaseClient<Database>) {
  const [
    variants,
    freezers,
    categories,
    recipes,
    lots,
    inputVariants,
    products,
  ] = await Promise.all([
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
    readAll((from, to) =>
      client
        .from("product_inputs")
        .select("product_id, variant_id, input_variant_id, quantity_per_unit")
        .eq("active", true)
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("available_inventory_lots")
        .select("variant_id, quantity, unit, expires_on")
        .gt("quantity", 0)
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("inventory_variants")
        .select("id, name, product_id, product_name, is_default")
        .eq("active", true)
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("products")
        .select(
          "id, name, category_id, has_variants, frozen_shelf_life_days, frozen_shelf_life_months",
        )
        .eq("active", true)
        .order("name")
        .order("id")
        .range(from, to),
    ),
  ]);
  const availableProductIds = new Set(
    variants.map((variant) => variant.product_id),
  );
  const pulpCategoryIds = new Set(categories.map(({ id }) => id));
  const pulpProducts = products.filter((product) =>
    pulpCategoryIds.has(product.category_id),
  );
  const productsById = new Map(
    pulpProducts.map((product) => [product.id, product]),
  );
  const packagingCountByProduct = new Map<string, number>();
  for (const variant of variants) {
    packagingCountByProduct.set(
      variant.product_id,
      (packagingCountByProduct.get(variant.product_id) ?? 0) + 1,
    );
  }
  return {
    products: variants.map((variant) => ({
      id: variant.id,
      name: finishedPulpPackagingLabel(
        variant.product_name,
        variant.name,
        packagingCountByProduct.get(variant.product_id) ?? 1,
      ),
      productId: variant.product_id,
      productName: variant.product_name,
      variantName: variant.name,
      unitWeightKg: variant.unit_weight_kg,
      shelfLifeMonths: frozenShelfLifeMonths(
        productsById.get(variant.product_id) ?? {},
      ),
    })),
    productsWithoutPackaging: pulpProducts.filter(
      (product) => !availableProductIds.has(product.id),
    ),
    freezers,
    productInputs: summarizeProductionInputs(recipes, lots, inputVariants),
  };
}

export async function dispatchStockOptions(
  client: SupabaseClient<Database>,
  today: string,
): Promise<DispatchStockOption[]> {
  const [variants, lots] = await Promise.all([
    readAll((from, to) =>
      client
        .from("inventory_variants")
        .select("id, name, product_id, product_name, is_default, has_variants")
        .eq("active", true)
        .eq("product_active", true)
        .eq("category_active", true)
        .ilike("category_name", finishedPulpCategory)
        .order("product_name")
        .order("name")
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("available_inventory_lots")
        .select(
          "id, variant_id, code, quantity, unit, expires_on, location_name, category_name",
        )
        .gt("quantity", 0)
        .ilike("category_name", finishedPulpCategory)
        .order("expires_on", { ascending: true, nullsFirst: false })
        .order("id")
        .range(from, to),
    ),
  ]);
  const lotsByVariant = new Map<string, DispatchLotOption[]>();
  for (const lot of lots as Pick<
    InventoryLot,
    | "id"
    | "variant_id"
    | "code"
    | "sealer_lot_code"
    | "quantity"
    | "unit"
    | "expires_on"
    | "location_name"
    | "category_name"
  >[]) {
    if (lot.expires_on && lot.expires_on < today) continue;
    const list = lotsByVariant.get(lot.variant_id) ?? [];
    list.push({
      id: lot.id,
      variantId: lot.variant_id,
      code: lot.code,
      sealerLotCode: lot.sealer_lot_code,
      quantity: Number(lot.quantity),
      unit: lot.unit,
      expiresOn: lot.expires_on,
      locationName: lot.location_name,
    });
    lotsByVariant.set(lot.variant_id, list);
  }
  const packagingCountByProduct = new Map<string, number>();
  for (const variant of variants) {
    packagingCountByProduct.set(
      variant.product_id,
      (packagingCountByProduct.get(variant.product_id) ?? 0) + 1,
    );
  }
  return variants.flatMap((variant) => {
    const variantLots = lotsByVariant.get(variant.id) ?? [];
    const available = variantLots.reduce(
      (sum, lot) => sum + Number(lot.quantity),
      0,
    );
    if (available <= 0 || variantLots.length === 0) return [];
    return [
      {
        variantId: variant.id,
        productId: variant.product_id,
        productName: variant.product_name,
        variantName: variant.name,
        label: finishedPulpPackagingLabel(
          variant.product_name,
          variant.name,
          packagingCountByProduct.get(variant.product_id) ?? 1,
        ),
        unit: variantLots[0].unit,
        available,
        lots: variantLots,
        salePrice: null,
        suggestedPrice: null,
        savedPrice: null,
        priceSource: "missing" as const,
      },
    ];
  });
}

export async function paymentCatalogOptions(
  client: SupabaseClient<Database>,
): Promise<{
  accounts: FinancialAccount[];
  methods: PaymentMethod[];
}> {
  const [accounts, methods] = await Promise.all([
    readAll((from, to) =>
      client
        .from("financial_accounts")
        .select("*")
        .order("name")
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      client
        .from("payment_methods")
        .select("*")
        .order("name")
        .order("id")
        .range(from, to),
    ),
  ]);
  return { accounts, methods };
}

export async function dispatchCustomerOptions(
  client: SupabaseClient<Database>,
): Promise<Pick<Customer, "id" | "name">[]> {
  return readAll((from, to) =>
    client
      .from("customers")
      .select("id,name")
      .eq("active", true)
      .order("name")
      .order("id")
      .range(from, to),
  );
}

function summarizeProductionInputs(
  recipes: {
    product_id: string;
    variant_id: string | null;
    input_variant_id: string;
    quantity_per_unit: number;
  }[],
  lots: {
    variant_id: string;
    quantity: number;
    unit: Unit;
    expires_on: string | null;
  }[],
  variants: {
    id: string;
    name: string;
    product_id: string;
    product_name: string;
    is_default?: boolean;
  }[],
): ProductionInputNeed[] {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const stock = new Map<
    string,
    { available: number; unit: Unit | null; mixed: boolean }
  >();
  for (const lot of lots) {
    if (lot.expires_on && lot.expires_on < today) continue;
    const current = stock.get(lot.variant_id) ?? {
      available: 0,
      unit: lot.unit,
      mixed: false,
    };
    current.available += Number(lot.quantity);
    if (current.unit && current.unit !== lot.unit) current.mixed = true;
    stock.set(lot.variant_id, current);
  }
  const names = new Map(
    variants.map((variant) => [
      variant.id,
      variant.is_default
        ? variant.product_name
        : `${variant.product_name} · ${variant.name}`,
    ]),
  );
  return recipes.map((recipe) => {
    const balance = stock.get(recipe.input_variant_id);
    return {
      productId: recipe.product_id,
      variantId: recipe.variant_id,
      inputVariantId: recipe.input_variant_id,
      inputName: names.get(recipe.input_variant_id) ?? "Insumo",
      quantityPerUnit: Number(recipe.quantity_per_unit),
      unit: balance?.mixed ? null : (balance?.unit ?? null),
      available: balance?.available ?? 0,
    };
  });
}
