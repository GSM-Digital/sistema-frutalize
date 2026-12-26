import { cnpjChars } from "../formatters";
import type { CatalogEntity } from "./types";

export const finishedPulpCategory = "Polpas prontas";

function isFinishedPulpCategory(name: string | null | undefined) {
  return name?.trim().toLowerCase() === finishedPulpCategory.toLowerCase();
}

/** Categoria de produção informada para o insumo Pacotes de 100g. */
export const knownPackagingCategoryIds = [
  "59d72dcd-27cf-453f-864b-f4e7a7b953c1",
] as const;

export type StockCatalogKind = "item" | "product" | "packaging";

const packagingCategoryHints = ["embalag", "caixa", "sacola", "pacote"];
const packagingNameHints = ["pacote", "embalag", "caixa", "sacola"];

function normalize(value: string | null | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

export function isPackagingCategory(category: {
  id?: string | null;
  name?: string | null;
}) {
  if (
    category.id &&
    knownPackagingCategoryIds.includes(
      category.id as (typeof knownPackagingCategoryIds)[number],
    )
  )
    return true;
  const name = normalize(category.name);
  return packagingCategoryHints.some((hint) => name.includes(hint));
}

export function isPackagingProductName(name: string | null | undefined) {
  const normalized = normalize(name);
  return packagingNameHints.some((hint) => normalized.includes(hint));
}

export function stockCatalogKind(input: {
  productId?: string | null;
  productName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
}): StockCatalogKind {
  if (isFinishedPulpCategory(input.categoryName)) return "product";
  if (
    isPackagingCategory({ id: input.categoryId, name: input.categoryName }) ||
    isPackagingProductName(input.productName)
  )
    return "packaging";
  return "item";
}

export function catalogPathForKind(kind: StockCatalogKind) {
  if (kind === "product") return "/dashboard/cadastros/produtos";
  if (kind === "packaging") return "/dashboard/cadastros/embalagens";
  return "/dashboard/cadastros/itens";
}

export function catalogPathForProduct(input: {
  productId?: string | null;
  productName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
}) {
  return catalogPathForKind(stockCatalogKind(input));
}

export const catalogs = {
  itens: {
    entity: "products",
    table: "products",
    kind: "item",
    title: "Itens cadastrados",
    singular: "item",
    description:
      "Matérias-primas e insumos gerais comprados e estocados, como frutas e materiais que não são polpa pronta nem embalagem.",
  },
  produtos: {
    entity: "products",
    table: "products",
    kind: "product",
    title: "Produtos cadastrados",
    singular: "produto",
    description:
      "Polpas prontas produzidas na fábrica. Cada produto sai em Pacote 100g (0,1 kg), com validade congelada e ficha técnica de insumos.",
  },
  embalagens: {
    entity: "products",
    table: "products",
    kind: "packaging",
    title: "Embalagens cadastradas",
    singular: "embalagem",
    description:
      "Pacotes, caixas, sacolas e demais embalagens usadas no estoque e na ficha técnica das polpas.",
  },
  fornecedores: {
    entity: "suppliers",
    table: "suppliers",
    kind: null,
    title: "Fornecedores cadastrados",
    singular: "fornecedor",
    description:
      "Contatos e identificação dos parceiros usados no recebimento de mercadorias.",
  },
  clientes: {
    entity: "customers",
    table: "customers",
    kind: null,
    title: "Clientes cadastrados",
    singular: "cliente",
    description:
      "Contatos e identificação dos clientes usados no despacho de mercadorias.",
  },
  locais: {
    entity: "locations",
    table: "storage_locations",
    kind: null,
    title: "Locais de estoque",
    singular: "local",
    description: "Saiba em qual área ou freezer cada lote está armazenado.",
  },
  categorias: {
    entity: "categories",
    table: "categories",
    kind: null,
    title: "Categorias",
    singular: "categoria",
    description: "Organize frutas, polpas, embalagens e os demais materiais.",
  },
} as const satisfies Record<
  string,
  {
    entity: CatalogEntity;
    table: string;
    kind: StockCatalogKind | null;
    title: string;
    singular: string;
    description: string;
  }
>;
export type CatalogSlug = keyof typeof catalogs;
export function isCatalogSlug(value: string): value is CatalogSlug {
  return Object.hasOwn(catalogs, value);
}

function quotedIlike(pattern: string) {
  return `"${pattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Busca de fornecedores por nome, contato, telefone ou CNPJ, inclusive com máscara. */
export function supplierSearchFilter(q: string, pattern: string) {
  const quoted = quotedIlike(pattern);
  const filters = [
    `name.ilike.${quoted}`,
    `contact_name.ilike.${quoted}`,
    `phone.ilike.${quoted}`,
  ];
  const cnpj = cnpjChars(q);
  if (/\d/.test(q) && cnpj)
    filters.push(`cnpj.ilike.${quotedIlike(`%${cnpj}%`)}`);
  return filters.join(",");
}

/** Busca de clientes por nome, telefone, e-mail ou CPF/CNPJ, inclusive com máscara. */
export function customerSearchFilter(q: string, pattern: string) {
  const quoted = quotedIlike(pattern);
  const filters = [
    `name.ilike.${quoted}`,
    `phone.ilike.${quoted}`,
    `email.ilike.${quoted}`,
    `notes.ilike.${quoted}`,
  ];
  const document = q.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/\d/.test(q) && document)
    filters.push(`document.ilike.${quotedIlike(`%${document}%`)}`);
  return filters.join(",");
}

export function categoriesForStockKind<
  T extends { id: string; name: string; active: boolean },
>(categories: T[], kind: StockCatalogKind, selectedId?: string) {
  const matches = (category: T) => {
    if (selectedId && category.id === selectedId) return true;
    if (kind === "product") return isFinishedPulpCategory(category.name);
    if (kind === "packaging") return isPackagingCategory(category);
    return (
      !isFinishedPulpCategory(category.name) && !isPackagingCategory(category)
    );
  };
  const filtered = categories.filter(matches);
  if (filtered.length || kind === "product") return filtered;
  return categories.filter((category) => {
    if (selectedId && category.id === selectedId) return true;
    return !isFinishedPulpCategory(category.name);
  });
}
