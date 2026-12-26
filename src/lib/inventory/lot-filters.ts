import type { InventoryLot, SearchParams } from "./types";
import { addDays } from "./validation";

export const lotExpiryStates = {
  vencido: "Vencido",
  proximo: "Próximo do vencimento",
  prazo: "No prazo",
  sem: "Sem validade",
} as const;
export type LotExpiryState = keyof typeof lotExpiryStates;

export const lotBalanceFilters = {
  positivo: "Com saldo",
  zerado: "Sem saldo",
  baixo: "Estoque baixo",
  "faixa-baixa": "Saldo menor",
  "faixa-media": "Saldo intermediário",
  "faixa-alta": "Saldo maior",
} as const;
export type LotBalanceFilter = keyof typeof lotBalanceFilters;

export const lotSorts = {
  "item-asc": "Item A–Z",
  "item-desc": "Item Z–A",
  "saldo-desc": "Maior saldo",
  "saldo-asc": "Menor saldo",
  "validade-asc": "Validade mais próxima",
  "validade-desc": "Validade mais distante",
} as const;
export type LotSort = keyof typeof lotSorts;

export type LotColumnFilters = {
  items: string[];
  locations: string[];
  balance: LotBalanceFilter | "";
  expiry: LotExpiryState | "";
  order: LotSort | "";
};

export type LotFilterOption = {
  id: string;
  label: string;
  detail?: string;
  count: number;
};

export type LotBalanceBand = {
  id: Extract<LotBalanceFilter, "faixa-baixa" | "faixa-media" | "faixa-alta">;
  label: string;
  min: number;
  max: number;
};

const expiryWindowDays = 30;
const lowStockRatio = 0.25;

export function emptyLotColumnFilters(): LotColumnFilters {
  return { items: [], locations: [], balance: "", expiry: "", order: "" };
}

export function lotItemLabel(
  lot: Pick<InventoryLot, "product_name" | "variant_name" | "is_default">,
) {
  return lot.is_default
    ? lot.product_name
    : `${lot.product_name} · ${lot.variant_name}`;
}

export function lotExpiryState(
  lot: Pick<InventoryLot, "expires_on">,
  today: string,
): LotExpiryState {
  if (!lot.expires_on) return "sem";
  if (lot.expires_on < today) return "vencido";
  if (lot.expires_on <= addDays(today, expiryWindowDays)) return "proximo";
  return "prazo";
}

export function isLowStockLot(
  lot: Pick<InventoryLot, "quantity" | "initial_quantity">,
) {
  return (
    lot.quantity > 0 &&
    lot.initial_quantity > 0 &&
    lot.quantity <= lot.initial_quantity * lowStockRatio
  );
}

function uniqueSorted(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
}

function paramList(value: string | string[] | undefined) {
  if (!value) return [];
  return uniqueSorted(Array.isArray(value) ? value : [value]);
}

function firstParam(value: string | string[] | undefined) {
  return typeof value === "string"
    ? value
    : Array.isArray(value)
      ? (value[0] ?? "")
      : "";
}

export function parseLotColumnFilters(params: SearchParams): LotColumnFilters {
  const balance = firstParam(params.saldo);
  const expiry = firstParam(params.estado);
  const order = firstParam(params.ordem);
  return {
    items: paramList(params.item),
    locations: paramList(params.local),
    balance: Object.hasOwn(lotBalanceFilters, balance)
      ? (balance as LotBalanceFilter)
      : "",
    expiry: Object.hasOwn(lotExpiryStates, expiry)
      ? (expiry as LotExpiryState)
      : "",
    order: Object.hasOwn(lotSorts, order) ? (order as LotSort) : "",
  };
}

export function lotColumnFiltersActive(filters: LotColumnFilters) {
  return Boolean(
    filters.items.length ||
    filters.locations.length ||
    filters.balance ||
    filters.expiry ||
    filters.order,
  );
}

export function lotFilterQuery(
  current: SearchParams,
  filters: LotColumnFilters,
  page = 1,
) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(current)) {
    if (
      ["item", "local", "saldo", "estado", "ordem", "pagina"].includes(key) ||
      value == null
    )
      continue;
    for (const entry of Array.isArray(value) ? value : [value])
      if (entry) query.append(key, entry);
  }
  for (const item of filters.items) query.append("item", item);
  for (const location of filters.locations) query.append("local", location);
  if (filters.balance) query.set("saldo", filters.balance);
  if (filters.expiry) query.set("estado", filters.expiry);
  if (filters.order) query.set("ordem", filters.order);
  if (page > 1) query.set("pagina", String(page));
  query.sort();
  return query.toString();
}

function compareText(a: string, b: string) {
  return a.localeCompare(b, "pt-BR", { sensitivity: "base", numeric: true });
}

function compareLotsByItem(a: InventoryLot, b: InventoryLot) {
  return (
    compareText(lotItemLabel(a), lotItemLabel(b)) ||
    compareText(a.code, b.code) ||
    compareText(a.id, b.id)
  );
}

function compareExpiry(
  a: InventoryLot,
  b: InventoryLot,
  direction: "asc" | "desc",
) {
  if (!a.expires_on && !b.expires_on) return compareLotsByItem(a, b);
  if (!a.expires_on) return 1;
  if (!b.expires_on) return -1;
  const delta = a.expires_on.localeCompare(b.expires_on);
  return (direction === "asc" ? delta : -delta) || compareLotsByItem(a, b);
}

export function sortLots(lots: InventoryLot[], order: LotSort | "") {
  if (!order) return lots;
  const sorted = [...lots];
  sorted.sort((a, b) => {
    if (order === "item-asc") return compareLotsByItem(a, b);
    if (order === "item-desc") return compareLotsByItem(b, a);
    if (order === "saldo-desc")
      return b.quantity - a.quantity || compareLotsByItem(a, b);
    if (order === "saldo-asc")
      return a.quantity - b.quantity || compareLotsByItem(a, b);
    if (order === "validade-asc") return compareExpiry(a, b, "asc");
    return compareExpiry(a, b, "desc");
  });
  return sorted;
}

export function balanceBands(lots: Pick<InventoryLot, "quantity">[]) {
  const values = lots
    .map((lot) => lot.quantity)
    .filter((quantity) => quantity > 0)
    .sort((a, b) => a - b);
  if (values.length < 4) return [] as LotBalanceBand[];
  const last = values.length - 1;
  const lowMax = values[Math.floor(last / 3)];
  const midMax = values[Math.floor((2 * last) / 3)];
  const highMin = values.find((value) => value > midMax);
  if (lowMax === midMax || highMin == null) return [] as LotBalanceBand[];
  const bands: LotBalanceBand[] = [
    {
      id: "faixa-baixa",
      label: `Até ${formatBand(lowMax)}`,
      min: 0,
      max: lowMax,
    },
    {
      id: "faixa-media",
      label: `Mais de ${formatBand(lowMax)} até ${formatBand(midMax)}`,
      min: lowMax,
      max: midMax,
    },
    {
      id: "faixa-alta",
      label: `Acima de ${formatBand(midMax)}`,
      min: midMax,
      max: Number.POSITIVE_INFINITY,
    },
  ];
  return bands.filter((band) =>
    values.some((value) => matchesBand(value, band)),
  );
}

function formatBand(value: number) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(
    value,
  );
}

function matchesBand(quantity: number, band: LotBalanceBand) {
  if (band.id === "faixa-baixa") return quantity > 0 && quantity <= band.max;
  if (band.id === "faixa-media")
    return quantity > band.min && quantity <= band.max;
  return quantity > band.min;
}

function matchesBalance(
  lot: InventoryLot,
  balance: LotBalanceFilter | "",
  bands: LotBalanceBand[],
) {
  if (!balance) return true;
  if (balance === "positivo") return lot.quantity > 0;
  if (balance === "zerado") return lot.quantity === 0;
  if (balance === "baixo") return isLowStockLot(lot);
  const band = bands.find((entry) => entry.id === balance);
  return band ? matchesBand(lot.quantity, band) : true;
}

export function applyLotColumnFilters(
  lots: InventoryLot[],
  filters: LotColumnFilters,
  today: string,
  options?: { ignore?: Array<keyof LotColumnFilters> },
) {
  const ignore = new Set(options?.ignore ?? []);
  const scoped = lots.filter((lot) => {
    if (!ignore.has("items") && filters.items.length)
      if (!filters.items.includes(lot.variant_id)) return false;
    if (!ignore.has("locations") && filters.locations.length)
      if (!filters.locations.includes(lot.location_id)) return false;
    if (
      !ignore.has("expiry") &&
      filters.expiry &&
      lotExpiryState(lot, today) !== filters.expiry
    )
      return false;
    return true;
  });
  const bands = balanceBands(
    lots.filter((lot) => {
      if (
        !ignore.has("items") &&
        filters.items.length &&
        !filters.items.includes(lot.variant_id)
      )
        return false;
      if (
        !ignore.has("locations") &&
        filters.locations.length &&
        !filters.locations.includes(lot.location_id)
      )
        return false;
      if (
        !ignore.has("expiry") &&
        filters.expiry &&
        lotExpiryState(lot, today) !== filters.expiry
      )
        return false;
      return true;
    }),
  );
  return scoped.filter((lot) =>
    ignore.has("balance") ? true : matchesBalance(lot, filters.balance, bands),
  );
}

function countBy(
  lots: InventoryLot[],
  key: (lot: InventoryLot) => string,
  label: (lot: InventoryLot) => string,
  detail?: (lot: InventoryLot) => string | undefined,
) {
  const options = new Map<string, LotFilterOption>();
  for (const lot of lots) {
    const id = key(lot);
    const current = options.get(id);
    if (current) current.count += 1;
    else
      options.set(id, {
        id,
        label: label(lot),
        detail: detail?.(lot),
        count: 1,
      });
  }
  return [...options.values()].sort((a, b) => compareText(a.label, b.label));
}

export function lotItemOptions(lots: InventoryLot[]) {
  return countBy(
    lots,
    (lot) => lot.variant_id,
    lotItemLabel,
    (lot) => (lot.is_default ? undefined : lot.variant_name),
  );
}

export function lotLocationOptions(lots: InventoryLot[]) {
  return countBy(
    lots,
    (lot) => lot.location_id,
    (lot) => lot.location_name,
  );
}

export function includeSelectedOptions(
  options: LotFilterOption[],
  selected: string[],
  catalog: LotFilterOption[],
) {
  const present = new Set(options.map((option) => option.id));
  const extras = selected
    .filter((id) => !present.has(id))
    .map((id) => {
      const known = catalog.find((option) => option.id === id);
      return {
        id,
        label: known?.label ?? "Selecionado",
        detail: known?.detail,
        count: 0,
      };
    });
  return [...options, ...extras].sort((a, b) =>
    a.label.localeCompare(b.label, "pt-BR", { sensitivity: "base" }),
  );
}

export function lotExpiryOptions(lots: InventoryLot[], today: string) {
  const counts = new Map<LotExpiryState, number>();
  for (const lot of lots) {
    const state = lotExpiryState(lot, today);
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  return (Object.keys(lotExpiryStates) as LotExpiryState[])
    .filter((state) => (counts.get(state) ?? 0) > 0)
    .map((state) => ({
      id: state,
      label: lotExpiryStates[state],
      count: counts.get(state) ?? 0,
    }));
}

export function lotBalanceOptions(lots: InventoryLot[]) {
  const options: LotFilterOption[] = [];
  const positive = lots.filter((lot) => lot.quantity > 0).length;
  const empty = lots.filter((lot) => lot.quantity === 0).length;
  const low = lots.filter(isLowStockLot).length;
  if (positive)
    options.push({ id: "positivo", label: "Com saldo", count: positive });
  if (empty) options.push({ id: "zerado", label: "Sem saldo", count: empty });
  if (low) options.push({ id: "baixo", label: "Estoque baixo", count: low });
  for (const band of balanceBands(lots)) {
    const count = lots.filter((lot) => matchesBand(lot.quantity, band)).length;
    if (count)
      options.push({
        id: band.id,
        label: band.label,
        count,
      });
  }
  return options;
}

export function lotMatchesItemSearch(lot: InventoryLot, search: string) {
  const needle = search.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return true;
  return [
    lot.product_name,
    lot.variant_name,
    lot.sku,
    lot.code,
    lot.sealer_lot_code,
    lot.sealer_lot_code ? `L ${lot.sealer_lot_code}` : "",
    lotItemLabel(lot),
  ]
    .join(" ")
    .toLocaleLowerCase("pt-BR")
    .includes(needle);
}

export function filterLotsView(
  lots: InventoryLot[],
  filters: LotColumnFilters,
  today: string,
) {
  return sortLots(applyLotColumnFilters(lots, filters, today), filters.order);
}
