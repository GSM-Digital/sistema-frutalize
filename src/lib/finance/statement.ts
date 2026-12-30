import type { Json, SearchParams } from "@/lib/inventory/types";
import { addDays, businessDate } from "@/lib/inventory/validation";
import { displayLotCode, lotDisplayName } from "@/lib/inventory/lot-display";
import {
  categoryFromLotName,
  expenseCategoryLabel,
} from "@/lib/finance/pricing";

export type FinanceRow = Record<string, Json | undefined>;
export type FinanceSnapshot = Record<string, Json | undefined>;

export type FinancePeriodPreset =
  "hoje" | "7dias" | "mes" | "mes-passado" | "tudo" | "custom";

export type FinanceKindFilter =
  "todos" | "entradas" | "saidas" | "pagar" | "vencidas";

export type FinanceStatus = "paid" | "open" | "overdue" | "receivable";

export type FinanceLotInfo = {
  id: string;
  product_name: string;
  category_name: string;
  supplier_name: string;
  reference: string;
  sealer_lot_code?: string | null;
};

export type FinanceLinkedLot = {
  id: string;
  productName: string;
  code: string | null;
  label: string;
};

export type FinanceLotLinks = Record<string, string[]>;

export type FinancePeriod = {
  preset: FinancePeriodPreset;
  from: string;
  to: string;
};

export type FinanceFilters = {
  q: string;
  kind: FinanceKindFilter;
  period: FinancePeriod;
};

export type FinanceEntry = {
  id: string;
  titleId: string | null;
  orderId: string | null;
  date: string;
  dueOn: string | null;
  competenceOn: string;
  description: string;
  origin: string;
  category: string;
  party: string;
  invoice: string;
  invoiceAttachmentId: string | null;
  kind: "in" | "out";
  status: FinanceStatus;
  amount: number;
  remaining: number;
  paidAmount: number;
  paymentMethod: string;
  accountName: string;
  notes: string;
  lots: FinanceLinkedLot[];
  searchText: string;
};

export type FinanceIndicators = {
  cashBalance: number;
  projectedBalance: number;
  margin: number | null;
  inflows: number;
  receivableOpen: number;
  outflows: number;
  payableOpen: number;
  payableOverdue: number;
  payableOverdueCount: number;
};

export type FinanceChartPoint = {
  key: string;
  label: string;
  inflows: number;
  outflows: number;
};

export type FinanceCategoryTotal = {
  category: string;
  kind: "in" | "out";
  amount: number;
};

const kindFilters: FinanceKindFilter[] = [
  "todos",
  "entradas",
  "saidas",
  "pagar",
  "vencidas",
];

export function snapshotRows(
  snapshot: FinanceSnapshot | null | undefined,
  name: string,
): FinanceRow[] {
  const value = snapshot?.[name];
  return Array.isArray(value)
    ? value.filter(
        (row): row is FinanceRow =>
          Boolean(row) && typeof row === "object" && !Array.isArray(row),
      )
    : [];
}

export function asAmount(value: Json | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function asText(value: Json | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export function asDate(value: Json | undefined) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
    ? value.slice(0, 10)
    : "";
}

export function formatFinanceDate(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return "—";
  return value.slice(0, 10).split("-").reverse().join("/");
}

export function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

export function previousMonthRange(today: string) {
  const lastDay = addDays(monthStart(today), -1);
  return { from: monthStart(lastDay), to: lastDay };
}

export function resolveFinancePeriod(
  search: SearchParams,
  today = businessDate(),
): FinancePeriod {
  const presetRaw = typeof search.periodo === "string" ? search.periodo : "";
  const fromRaw = asDate(typeof search.de === "string" ? search.de : undefined);
  const toRaw = asDate(typeof search.ate === "string" ? search.ate : undefined);

  if (fromRaw || toRaw) {
    const from = fromRaw || toRaw;
    const to = toRaw || fromRaw;
    return {
      preset: "custom",
      from: from && to && from > to ? to : from,
      to: from && to && from > to ? from : to,
    };
  }
  if (presetRaw === "hoje") return { preset: "hoje", from: today, to: today };
  if (presetRaw === "7dias")
    return { preset: "7dias", from: addDays(today, -6), to: today };
  if (presetRaw === "mes-passado") {
    const range = previousMonthRange(today);
    return { preset: "mes-passado", ...range };
  }
  if (presetRaw === "tudo") return { preset: "tudo", from: "", to: "" };
  return { preset: "mes", from: monthStart(today), to: today };
}

export function parseFinanceFilters(
  search: SearchParams,
  today = businessDate(),
): FinanceFilters {
  const q = typeof search.q === "string" ? search.q.trim().slice(0, 80) : "";
  const kindRaw = typeof search.tipo === "string" ? search.tipo : "";
  const kind = kindFilters.includes(kindRaw as FinanceKindFilter)
    ? (kindRaw as FinanceKindFilter)
    : "todos";
  return { q, kind, period: resolveFinancePeriod(search, today) };
}

export function financeFilterQuery(filters: FinanceFilters) {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.kind !== "todos") query.set("tipo", filters.kind);
  if (filters.period.preset === "custom") {
    if (filters.period.from) query.set("de", filters.period.from);
    if (filters.period.to) query.set("ate", filters.period.to);
    query.set("periodo", "custom");
  } else if (filters.period.preset !== "mes") {
    query.set("periodo", filters.period.preset);
  }
  query.sort();
  return query.toString();
}

function remainingOf(row: FinanceRow) {
  return asAmount(row.remaining_amount ?? row.outstanding_amount);
}

function settlementsByTitle(settlements: FinanceRow[]) {
  const grouped = new Map<string, FinanceRow[]>();
  for (const row of settlements) {
    const titleId = asText(row.title_id);
    if (!titleId) continue;
    const list = grouped.get(titleId);
    if (list) list.push(row);
    else grouped.set(titleId, [row]);
  }
  return grouped;
}

function lastPaidOn(titleId: string, settlements: FinanceRow[]) {
  return settlements
    .filter((row) => !row.reversal_of && asDate(row.paid_on))
    .map((row) => asDate(row.paid_on))
    .sort()
    .at(-1);
}

function lastSettlementAccount(
  titleId: string,
  settlements: FinanceRow[],
  accounts: Map<string, string>,
) {
  const accountId = settlements
    .filter((row) => !row.reversal_of && asText(row.account_id))
    .sort((left, right) =>
      asDate(left.paid_on).localeCompare(asDate(right.paid_on)),
    )
    .at(-1);
  return accountId ? (accounts.get(asText(accountId.account_id)) ?? "") : "";
}

function titleStatus(row: FinanceRow, today: string): FinanceStatus {
  const remaining = remainingOf(row);
  if (remaining <= 0 || row.status === "paid") return "paid";
  const due = asDate(row.due_on);
  if (row.status === "overdue" || (due && due < today)) return "overdue";
  return row.kind === "receivable" ? "receivable" : "open";
}

export function financeStatusLabel(entry: FinanceEntry) {
  if (entry.status === "paid") return entry.kind === "in" ? "Recebido" : "Pago";
  if (entry.status === "overdue") return "Vencido";
  if (entry.status === "receivable") return "A receber";
  return "A pagar";
}

function categoryForTitle(row: FinanceRow, lot: FinanceLotInfo | undefined) {
  if (row.kind === "receivable") return "Vendas";
  const stored = expenseCategoryLabel(asText(row.expense_category));
  if (stored) return stored;
  const fromLot = categoryFromLotName(lot?.category_name);
  if (fromLot) return fromLot;
  if (asText(row.source_type) === "receipt" || asText(row.receipt_id))
    return "Compras";
  return expenseCategoryLabel("outras");
}

function originForTitle(row: FinanceRow) {
  if (row.kind === "receivable") {
    const channel = asText(row.sale_channel);
    if (channel) return `Venda · ${channel}`;
    return asText(row.source_type) === "order" ? "Venda" : "Conta a receber";
  }
  if (asText(row.source_type) === "receipt" || asText(row.receipt_id))
    return "Compra";
  return remainingOf(row) > 0 ? "Conta a pagar" : "Despesa";
}

function uniqueIds(values: Array<string | null | undefined>) {
  return [
    ...new Set(values.map((value) => value?.trim() ?? "").filter(Boolean)),
  ];
}

export function financeLinkedLot(lot: FinanceLotInfo): FinanceLinkedLot {
  const code = displayLotCode(lot.sealer_lot_code);
  const productName = lot.product_name.trim();
  return {
    id: lot.id,
    productName,
    code,
    label: productName
      ? lotDisplayName(productName, lot.sealer_lot_code)
      : (code ?? "Lote"),
  };
}

function linkedLotsFromIds(
  lotIds: string[],
  lotsById: Map<string, FinanceLotInfo>,
) {
  return uniqueIds(lotIds)
    .map((id) => lotsById.get(id))
    .filter((lot): lot is FinanceLotInfo => Boolean(lot))
    .map(financeLinkedLot);
}

export function commercialOrderLotIds(
  commercial: FinanceSnapshot | null | undefined,
  orderId: string,
) {
  if (!orderId) return [];
  const shipmentIds = new Set(
    snapshotRows(commercial, "shipments")
      .filter((row) => asText(row.order_id) === orderId)
      .map((row) => asText(row.id))
      .filter(Boolean),
  );
  const shipped = snapshotRows(commercial, "shipment_lines")
    .filter((row) => shipmentIds.has(asText(row.shipment_id)))
    .map((row) => asText(row.lot_id));
  const reserved = snapshotRows(commercial, "reservations")
    .filter(
      (row) =>
        asText(row.order_id) === orderId && asText(row.status) !== "cancelled",
    )
    .map((row) => asText(row.lot_id));
  return uniqueIds([...shipped, ...reserved]);
}

function lotIdsForTitle(
  row: FinanceRow,
  lotLinks: FinanceLotLinks,
  commercial: FinanceSnapshot | null | undefined,
) {
  const titleId = asText(row.id);
  const sourceType = asText(row.source_type);
  const sourceId = asText(row.source_id);
  return uniqueIds([
    asText(row.lot_id),
    ...(lotLinks[titleId] ?? []),
    ...(sourceType === "order"
      ? commercialOrderLotIds(commercial, sourceId)
      : []),
  ]);
}

function inPeriod(date: string, period: FinancePeriod) {
  if (period.preset === "tudo" || (!period.from && !period.to)) return true;
  if (!date) return false;
  if (period.from && date < period.from) return false;
  if (period.to && date > period.to) return false;
  return true;
}

function matchesSearch(entry: FinanceEntry, q: string) {
  if (!q) return true;
  return entry.searchText.includes(q.toLocaleLowerCase("pt-BR"));
}

export function buildFinanceEntries({
  finance,
  commercial,
  lots = [],
  lotLinks = {},
  today = businessDate(),
}: {
  finance: FinanceSnapshot;
  commercial?: FinanceSnapshot | null;
  lots?: FinanceLotInfo[];
  lotLinks?: FinanceLotLinks;
  today?: string;
}): FinanceEntry[] {
  const titles = snapshotRows(finance, "titles");
  const settlements = snapshotRows(finance, "settlements");
  const settlementsForTitle = settlementsByTitle(settlements);
  const accounts = new Map(
    snapshotRows(finance, "accounts").map((row) => [
      asText(row.id),
      asText(row.name),
    ]),
  );
  const lotsById = new Map(lots.map((lot) => [lot.id, lot]));
  const linkedOrders = new Set(
    titles
      .filter((row) => asText(row.source_type) === "order")
      .map((row) => asText(row.source_id))
      .filter(Boolean),
  );

  const entries: FinanceEntry[] = titles.map((row) => {
    const id = asText(row.id);
    const lot = lotsById.get(asText(row.lot_id));
    const remaining = remainingOf(row);
    const amount = asAmount(row.amount);
    const paidAmount =
      asAmount(row.paid_amount) || Math.max(0, amount - remaining);
    const status = titleStatus(row, today);
    const competenceOn = asDate(row.competence_on) || asDate(row.created_at);
    const dueOn = asDate(row.due_on) || null;
    const titleSettlements = settlementsForTitle.get(id) ?? [];
    const paidOn = lastPaidOn(id, titleSettlements);
    const paymentMethod = asText(row.payment_method);
    const accountName = lastSettlementAccount(id, titleSettlements, accounts);
    const date =
      status === "paid" ? paidOn || competenceOn : competenceOn || dueOn || "";
    const party =
      asText(row.supplier_name) ||
      lot?.supplier_name ||
      asText(row.customer_name) ||
      asText(row.sale_channel) ||
      "";
    const invoice = asText(row.invoice_reference) || lot?.reference || "";
    const description = asText(row.description) || "Lançamento financeiro";
    const origin = originForTitle(row);
    const category = categoryForTitle(row, lot);
    const kind = row.kind === "receivable" ? "in" : "out";
    const notes = asText(row.payment_notes);
    const linkedLots = linkedLotsFromIds(
      lotIdsForTitle(row, lotLinks, commercial),
      lotsById,
    );
    const searchText = [
      description,
      origin,
      category,
      party,
      invoice,
      lot?.product_name,
      paymentMethod,
      accountName,
      notes,
      asText(row.sale_channel),
      expenseCategoryLabel(asText(row.expense_category)),
      ...linkedLots.flatMap((item) => [
        item.label,
        item.code,
        item.productName,
      ]),
    ]
      .join(" ")
      .toLocaleLowerCase("pt-BR");
    return {
      id,
      titleId: id,
      orderId:
        asText(row.source_type) === "order" ? asText(row.source_id) : null,
      date,
      dueOn,
      competenceOn,
      description,
      origin,
      category,
      party,
      invoice,
      invoiceAttachmentId: asText(row.invoice_attachment_id) || null,
      kind,
      status,
      amount,
      remaining,
      paidAmount,
      paymentMethod,
      accountName,
      notes,
      lots: linkedLots,
      searchText,
    };
  });

  const customers = new Map(
    snapshotRows(commercial, "customers").map((row) => [
      asText(row.id),
      asText(row.name),
    ]),
  );
  const lines = snapshotRows(commercial, "lines");
  for (const order of snapshotRows(commercial, "orders")) {
    const orderId = asText(order.id);
    if (!orderId || linkedOrders.has(orderId) || order.status === "cancelled")
      continue;
    const orderLines = lines.filter(
      (line) => asText(line.order_id) === orderId,
    );
    const amount = orderLines.reduce(
      (sum, line) => sum + asAmount(line.quantity) * asAmount(line.unit_price),
      0,
    );
    if (amount <= 0) continue;
    const created = asText(order.created_at);
    const date = created
      ? businessDate(new Date(created))
      : asDate(order.created_at);
    const party = customers.get(asText(order.customer_id)) || "";
    const description = party
      ? `Venda · ${party}`
      : `Venda ${orderId.slice(0, 8)}`;
    const products = orderLines
      .map((line) => asText(line.description) || asText(line.name))
      .filter(Boolean)
      .join(" ");
    const linkedLots = linkedLotsFromIds(
      uniqueIds([
        ...(lotLinks[`order:${orderId}`] ?? []),
        ...commercialOrderLotIds(commercial, orderId),
      ]),
      lotsById,
    );
    entries.push({
      id: `order:${orderId}`,
      titleId: null,
      orderId,
      date,
      dueOn: date || null,
      competenceOn: date,
      description,
      origin: "Venda",
      category: "Vendas",
      party,
      invoice: "",
      invoiceAttachmentId: null,
      kind: "in",
      status: "receivable",
      amount,
      remaining: amount,
      paidAmount: 0,
      paymentMethod: "",
      accountName: "",
      notes: "",
      lots: linkedLots,
      searchText: [
        description,
        party,
        products,
        "venda",
        ...linkedLots.flatMap((item) => [
          item.label,
          item.code,
          item.productName,
        ]),
      ]
        .join(" ")
        .toLocaleLowerCase("pt-BR"),
    });
  }

  return entries.sort((left, right) => {
    if (left.date === right.date) return right.id.localeCompare(left.id);
    return right.date.localeCompare(left.date);
  });
}

function settlementSign(
  settlement: FinanceRow,
  titles: Map<string, FinanceRow>,
) {
  const title = titles.get(asText(settlement.title_id));
  if (!title) return 0;
  const direction = title.kind === "receivable" ? 1 : -1;
  const reversal = settlement.reversal_of ? -1 : 1;
  return direction * reversal * asAmount(settlement.amount);
}

export function financeIndicators(
  entries: FinanceEntry[],
  finance: FinanceSnapshot,
  period: FinancePeriod,
): FinanceIndicators {
  const titles = new Map(
    snapshotRows(finance, "titles").map((row) => [asText(row.id), row]),
  );
  const settlements = snapshotRows(finance, "settlements").filter((row) =>
    inPeriod(asDate(row.paid_on), period),
  );
  const cashBalance = settlements.reduce(
    (sum, row) => sum + settlementSign(row, titles),
    0,
  );
  const inflows = settlements.reduce((sum, row) => {
    const signed = settlementSign(row, titles);
    return signed > 0 ? sum + signed : sum;
  }, 0);
  const outflows = settlements.reduce((sum, row) => {
    const signed = settlementSign(row, titles);
    return signed < 0 ? sum + Math.abs(signed) : sum;
  }, 0);
  const receivableOpen = entries
    .filter((entry) => entry.kind === "in" && entry.remaining > 0)
    .reduce((sum, entry) => sum + entry.remaining, 0);
  const payableOpenEntries = entries.filter(
    (entry) => entry.kind === "out" && entry.remaining > 0,
  );
  const payableOpen = payableOpenEntries.reduce(
    (sum, entry) => sum + entry.remaining,
    0,
  );
  const overdue = payableOpenEntries.filter(
    (entry) => entry.status === "overdue",
  );
  const payableOverdue = overdue.reduce(
    (sum, entry) => sum + entry.remaining,
    0,
  );
  return {
    cashBalance,
    projectedBalance: cashBalance + receivableOpen - payableOpen,
    margin: inflows > 0 ? cashBalance / inflows : null,
    inflows,
    receivableOpen,
    outflows,
    payableOpen,
    payableOverdue,
    payableOverdueCount: overdue.length,
  };
}

export function filterFinanceEntries(
  entries: FinanceEntry[],
  filters: FinanceFilters,
) {
  return entries.filter((entry) => {
    if (!matchesSearch(entry, filters.q.toLocaleLowerCase("pt-BR")))
      return false;
    if (filters.kind === "entradas") {
      return entry.kind === "in" && inPeriod(entry.date, filters.period);
    }
    if (filters.kind === "saidas") {
      return (
        entry.kind === "out" &&
        entry.remaining <= 0 &&
        inPeriod(entry.date, filters.period)
      );
    }
    if (filters.kind === "pagar") {
      return entry.kind === "out" && entry.remaining > 0;
    }
    if (filters.kind === "vencidas") {
      return entry.remaining > 0 && entry.status === "overdue";
    }
    if (entry.remaining > 0 && entry.status === "overdue") return true;
    return inPeriod(entry.date, filters.period);
  });
}

function daysBetween(from: string, to: string) {
  if (!from || !to) return 0;
  const start = new Date(`${from}T12:00:00Z`).valueOf();
  const end = new Date(`${to}T12:00:00Z`).valueOf();
  return Math.max(0, Math.round((end - start) / 86400000));
}

function weekStart(date: string) {
  const value = new Date(`${date}T12:00:00Z`);
  const weekday = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() - weekday + 1);
  return value.toISOString().slice(0, 10);
}

export function financeChartSeries(
  entries: FinanceEntry[],
  period: FinancePeriod,
): FinanceChartPoint[] {
  const paid = entries.filter((entry) => entry.paidAmount > 0 && entry.date);
  const span =
    period.preset === "tudo"
      ? daysBetween(
          paid.map((entry) => entry.date).sort()[0] ?? "",
          paid
            .map((entry) => entry.date)
            .sort()
            .at(-1) ?? "",
        )
      : daysBetween(period.from, period.to);
  const bucket = span > 120 ? "month" : span > 31 ? "week" : "day";
  const groups = new Map<string, FinanceChartPoint>();
  for (const entry of paid) {
    const key =
      bucket === "month"
        ? entry.date.slice(0, 7)
        : bucket === "week"
          ? weekStart(entry.date)
          : entry.date;
    const current = groups.get(key) ?? {
      key,
      label:
        bucket === "month"
          ? `${key.slice(5)}/${key.slice(0, 4)}`
          : formatFinanceDate(key),
      inflows: 0,
      outflows: 0,
    };
    if (entry.kind === "in") current.inflows += entry.paidAmount;
    else current.outflows += entry.paidAmount;
    groups.set(key, current);
  }
  return [...groups.values()].sort((left, right) =>
    left.key.localeCompare(right.key),
  );
}

export function financeCategoryTotals(
  entries: FinanceEntry[],
): FinanceCategoryTotal[] {
  const groups = new Map<string, FinanceCategoryTotal>();
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.category}`;
    const current = groups.get(key) ?? {
      category: entry.category,
      kind: entry.kind,
      amount: 0,
    };
    current.amount += entry.amount;
    groups.set(key, current);
  }
  return [...groups.values()].sort((left, right) => right.amount - left.amount);
}

function csvCell(value: string) {
  if (/[;"\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function csvMoney(value: number) {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function financeCsv(entries: FinanceEntry[]) {
  const header = [
    "Data",
    "Vencimento",
    "Descrição",
    "Origem",
    "Categoria",
    "Cliente / fornecedor",
    "Nota",
    "Situação",
    "Pagamento",
    "Conta",
    "Valor",
    "Em aberto",
  ];
  const lines = [
    header.join(";"),
    ...entries.map((entry) =>
      [
        formatFinanceDate(entry.date),
        formatFinanceDate(entry.dueOn),
        entry.description,
        entry.origin,
        entry.category,
        entry.party,
        entry.invoice,
        financeStatusLabel(entry),
        entry.paymentMethod,
        entry.accountName,
        `${entry.kind === "in" ? "" : "-"}${csvMoney(entry.amount)}`,
        csvMoney(entry.remaining),
      ]
        .map(csvCell)
        .join(";"),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function financeJson(
  entries: FinanceEntry[],
  indicators: FinanceIndicators,
  filters: FinanceFilters,
) {
  return JSON.stringify(
    {
      periodo: filters.period,
      filtros: { busca: filters.q, tipo: filters.kind },
      indicadores: indicators,
      lancamentos: entries.map((entry) => ({
        data: entry.date,
        vencimento: entry.dueOn,
        descricao: entry.description,
        origem: entry.origin,
        categoria: entry.category,
        parte: entry.party,
        nota: entry.invoice,
        situacao: financeStatusLabel(entry),
        pagamento: entry.paymentMethod,
        conta: entry.accountName,
        tipo: entry.kind === "in" ? "entrada" : "saida",
        valor: entry.amount,
        em_aberto: entry.remaining,
      })),
    },
    null,
    2,
  );
}

export function defaultFinanceAccountId(snapshot: FinanceSnapshot) {
  const accounts = snapshotRows(snapshot, "accounts").filter(
    (row) => row.active !== false,
  );
  const named = accounts.find(
    (row) => asText(row.name).toLocaleLowerCase("pt-BR") === "caixa em espécie",
  );
  const cash =
    named ?? accounts.find((row) => row.kind === "cash") ?? accounts[0];
  return cash ? asText(cash.id) : "";
}
