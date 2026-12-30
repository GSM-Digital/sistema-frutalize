"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createFinanceEntry,
  settleFinanceEntry,
  type FinanceActionState,
} from "@/app/dashboard/financeiro/actions";
import { PaymentAccountFields } from "@/components/inventory/payment-account-fields";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { financeAccountBalanceGridClass } from "@/lib/finance/account-balance-layout";
import {
  type FinancialAccountOption,
  type PaymentMethodOption,
} from "@/lib/finance/accounts";
import { FilterForm } from "@/components/filter-form";
import { CollapsibleFilters } from "@/components/collapsible-filters";
import { FinanceChart } from "@/components/finance/finance-chart";

const FinanceAssistant = dynamic(() =>
  import("@/components/finance/finance-assistant").then(
    (mod) => mod.FinanceAssistant,
  ),
);
const FinancePricing = dynamic(() =>
  import("@/components/finance/finance-pricing").then(
    (mod) => mod.FinancePricing,
  ),
);
import {
  emptyCostSettings,
  expenseCategories,
  expenseCategoryIds,
  type FinanceCostSettings,
  type PulpPricingRow,
} from "@/lib/finance/pricing";
import { EmptyState, Pagination, Panel } from "@/components/inventory/ui";
import { MaskedInput } from "@/components/masked-input";
import { validateInlineField } from "@/lib/inline-validation";
import { useDeferredBlur } from "@/components/use-deferred-blur";
import {
  replaceClientQuery,
  searchParamsFromLocation,
} from "@/lib/client-query";
import { money } from "@/lib/inventory/format";
import type { SearchParams } from "@/lib/inventory/types";
import { listParams } from "@/lib/inventory/validation";
import {
  buildFinanceEntries,
  filterFinanceEntries,
  financeCategoryTotals,
  financeChartSeries,
  financeCsv,
  financeFilterQuery,
  financeIndicators,
  financeJson,
  financeStatusLabel,
  formatFinanceDate,
  parseFinanceFilters,
  snapshotRows,
  type FinanceEntry,
  type FinanceFilters,
  type FinanceLinkedLot,
  type FinanceLotInfo,
  type FinanceLotLinks,
  type FinancePeriodPreset,
  type FinanceSnapshot,
} from "@/lib/finance/statement";

const periodShortcuts: { preset: FinancePeriodPreset; label: string }[] = [
  { preset: "hoje", label: "Hoje" },
  { preset: "7dias", label: "7 dias" },
  { preset: "mes", label: "Este mês" },
  { preset: "mes-passado", label: "Mês passado" },
  { preset: "tudo", label: "Tudo" },
];

const financeMobileQuery = "(max-width: 767px)";

function financePeriodLabel(filters: FinanceFilters) {
  if (filters.period.preset === "custom") {
    const from = filters.period.from
      ? formatFinanceDate(filters.period.from)
      : "";
    const to = filters.period.to ? formatFinanceDate(filters.period.to) : "";
    if (from && to && from !== to) return `${from} – ${to}`;
    return from || to || "Período";
  }
  return (
    periodShortcuts.find((item) => item.preset === filters.period.preset)
      ?.label ?? "Este mês"
  );
}

function financeFiltersActive(filters: FinanceFilters) {
  return Boolean(
    filters.q || filters.kind !== "todos" || filters.period.preset !== "mes",
  );
}

function isFinanceMobile() {
  return window.matchMedia(financeMobileQuery).matches;
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function signedMoney(entry: FinanceEntry) {
  return `${entry.kind === "in" ? "+" : "−"} ${money(entry.amount)}`;
}

function statusClass(entry: FinanceEntry) {
  if (entry.status === "paid") return "badge-green";
  if (entry.status === "overdue") return "badge-danger";
  return "badge-amber";
}

function financeDetailsId(entryId: string) {
  return `finance-details-${entryId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function financeDetailValue(value: string | null | undefined) {
  return value?.trim() ? value : "—";
}

function FinanceEntryDetails({
  entry,
  lotBasePath,
}: {
  entry: FinanceEntry;
  lotBasePath: string;
}) {
  return (
    <div className="finance-entry-details">
      <dl className="finance-entry-meta">
        <div>
          <dt>Data</dt>
          <dd>{formatFinanceDate(entry.date)}</dd>
        </div>
        <div>
          <dt>Situação</dt>
          <dd>
            <span className={`badge ${statusClass(entry)}`}>
              {financeStatusLabel(entry)}
            </span>
          </dd>
        </div>
        <div>
          <dt>Categoria</dt>
          <dd>{financeDetailValue(entry.category)}</dd>
        </div>
        <div>
          <dt>Conta</dt>
          <dd>{financeDetailValue(entry.accountName)}</dd>
        </div>
        <div>
          <dt>Pagamento</dt>
          <dd>{financeDetailValue(entry.paymentMethod)}</dd>
        </div>
        <div>
          <dt>Cliente / fornecedor</dt>
          <dd>{financeDetailValue(entry.party)}</dd>
        </div>
        <div>
          <dt>Nota</dt>
          <dd>{entry.invoice ? `NF ${entry.invoice}` : "—"}</dd>
        </div>
        <div>
          <dt>Valor</dt>
          <dd
            className={
              entry.kind === "in" ? "finance-amount-in" : "finance-amount-out"
            }
          >
            {signedMoney(entry)}
          </dd>
        </div>
        {entry.dueOn && (
          <div>
            <dt>Vencimento</dt>
            <dd>{formatFinanceDate(entry.dueOn)}</dd>
          </div>
        )}
        {entry.remaining > 0 && (
          <div>
            <dt>Em aberto</dt>
            <dd>{money(entry.remaining)}</dd>
          </div>
        )}
        {entry.notes && (
          <div className="finance-entry-notes">
            <dt>Observações</dt>
            <dd>{entry.notes}</dd>
          </div>
        )}
      </dl>
      {entry.lots.length > 0 && (
        <div className="finance-entry-lots">
          <p>Lotes vinculados</p>
          <ul>
            {entry.lots.map((lot: FinanceLinkedLot) => (
              <li key={lot.id}>
                <span>
                  {lot.label}
                  {lot.code && !lot.label.includes(lot.code)
                    ? ` · ${lot.code}`
                    : ""}
                </span>
                <Link
                  className="text-link"
                  href={`${lotBasePath}/${lot.id}`}
                  onClick={(event) => event.stopPropagation()}
                >
                  Abrir lote
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function FinanceBoard({
  finance,
  commercial,
  lots,
  lotLinks = {},
  pricing = [],
  costSettings,
  suggestedPackVolume = 0,
  aiConfigured = false,
  today,
  filters: initialFilters,
  search,
  documentBasePath,
  path = "/dashboard/financeiro",
  lotBasePath = "/dashboard/lotes",
}: {
  finance: FinanceSnapshot;
  commercial?: FinanceSnapshot | null;
  lots: FinanceLotInfo[];
  lotLinks?: FinanceLotLinks;
  pricing?: PulpPricingRow[];
  costSettings?: FinanceCostSettings;
  suggestedPackVolume?: number;
  aiConfigured?: boolean;
  today: string;
  filters: FinanceFilters;
  search: SearchParams;
  documentBasePath: string;
  path?: string;
  lotBasePath?: string;
}) {
  const router = useRouter();
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(() => listParams(search).page);
  const filtersKey = `${financeFilterQuery(initialFilters)}:${listParams(search).page}`;
  const [appliedFiltersKey, setAppliedFiltersKey] = useState(filtersKey);
  if (filtersKey !== appliedFiltersKey) {
    setAppliedFiltersKey(filtersKey);
    setFilters(initialFilters);
    setPage(listParams(search).page);
  }
  const entries = useMemo(
    () => buildFinanceEntries({ finance, commercial, lots, lotLinks, today }),
    [finance, commercial, lots, lotLinks, today],
  );
  const visible = useMemo(
    () => filterFinanceEntries(entries, filters),
    [entries, filters],
  );
  const indicators = useMemo(
    () => financeIndicators(entries, finance, filters.period),
    [entries, finance, filters.period],
  );
  const series = useMemo(
    () => financeChartSeries(visible, filters.period),
    [visible, filters.period],
  );
  const categories = useMemo(() => financeCategoryTotals(visible), [visible]);
  const pages = Math.max(1, Math.ceil(visible.length / 25));
  const currentPage = Math.min(page, pages);
  const pageEntries = visible.slice((currentPage - 1) * 25, currentPage * 25);
  const [settleEntry, setSettleEntry] = useState<FinanceEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [paidNow, setPaidNow] = useState(true);
  const [entryKind, setEntryKind] = useState<"entrada" | "saida">("saida");
  const [settleMethod, setSettleMethod] = useState("");
  const [createMethod, setCreateMethod] = useState("");
  const paymentMethods = useMemo<PaymentMethodOption[]>(
    () =>
      snapshotRows(finance, "payment_methods").map((row) => ({
        id: String(row.id ?? ""),
        name: String(row.name ?? ""),
        kind: String(row.kind ?? ""),
        default_account_id:
          typeof row.default_account_id === "string"
            ? row.default_account_id
            : null,
        notes: String(row.notes ?? ""),
        active: row.active !== false,
      })),
    [finance],
  );
  const accounts = useMemo<FinancialAccountOption[]>(
    () =>
      snapshotRows(finance, "accounts").map((row) => ({
        id: String(row.id ?? ""),
        name: String(row.name ?? ""),
        kind: String(row.kind ?? ""),
        institution: String(row.institution ?? ""),
        pix_key: String(row.pix_key ?? ""),
        notes: String(row.notes ?? ""),
        active: row.active !== false,
      })),
    [finance],
  );
  const accountBalances = useMemo(
    () =>
      snapshotRows(finance, "balances").filter(
        (row) => row.active !== false && String(row.name ?? ""),
      ),
    [finance],
  );
  const [state, setState] = useState<FinanceActionState>({});
  const [pending, setPending] = useState(false);
  const [createErrors, setCreateErrors] = useState<{
    description?: string;
    amount?: string;
  }>({});
  const deferredFinanceBlur = useDeferredBlur<"description" | "amount">();
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const settleDialog = useRef<HTMLDialogElement>(null);
  const createDialog = useRef<HTMLDialogElement>(null);
  const statementRef = useRef<HTMLDivElement>(null);
  const scrollStatementOnMobile = useRef(false);
  const filtersActive = financeFiltersActive(filters);
  const periodLabel = financePeriodLabel(filters);

  useEffect(() => {
    function syncFromHistory() {
      const nextSearch = searchParamsFromLocation();
      setFilters(parseFinanceFilters(nextSearch, today));
      setPage(listParams(nextSearch).page);
    }
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, [today]);

  function applyFilters(next: FinanceFilters, nextPage = 1) {
    setFilters(next);
    setPage(nextPage);
    const query = new URLSearchParams(financeFilterQuery(next));
    if (nextPage > 1) query.set("pagina", String(nextPage));
    replaceClientQuery(path, query.toString());
  }

  function scrollStatementIntoView() {
    statementRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function requestStatementScroll(nextKind: FinanceFilters["kind"]) {
    if (!isFinanceMobile()) return;
    if (filters.kind === nextKind) {
      scrollStatementIntoView();
      return;
    }
    scrollStatementOnMobile.current = true;
  }

  useEffect(() => {
    if (!scrollStatementOnMobile.current) return;
    scrollStatementOnMobile.current = false;
    scrollStatementIntoView();
  }, [filters.kind]);

  function periodHref(preset: FinancePeriodPreset) {
    const next = financeFilterQuery({
      ...filters,
      period: { preset, from: "", to: "" },
    });
    return next ? `${path}?${next}` : path;
  }

  function kindHref(kind: FinanceFilters["kind"]) {
    const next = financeFilterQuery({ ...filters, kind });
    return next ? `${path}?${next}` : path;
  }

  async function submitSettle(form: FormData) {
    if (pending) return;
    setPending(true);
    form.set("command_id", crypto.randomUUID());
    form.set("title_command_id", crypto.randomUUID());
    form.set("account_command_id", crypto.randomUUID());
    const result = await settleFinanceEntry(form);
    setState(result);
    setPending(false);
    if (result.success) {
      settleDialog.current?.close();
      setSettleEntry(null);
      router.refresh();
    }
  }

  async function submitCreate(form: FormData) {
    if (pending) return;
    setPending(true);
    form.set("command_id", crypto.randomUUID());
    form.set("settle_command_id", crypto.randomUUID());
    form.set("account_command_id", crypto.randomUUID());
    const result = await createFinanceEntry(form);
    setState(result);
    setPending(false);
    if (result.success) {
      createDialog.current?.close();
      setCreating(false);
      router.refresh();
    }
  }

  function exportCsv() {
    downloadFile(
      `financeiro-${filters.period.from || "tudo"}-${filters.period.to || "tudo"}.csv`,
      financeCsv(visible),
      "text/csv;charset=utf-8",
    );
  }

  function exportJson() {
    downloadFile(
      `financeiro-${filters.period.from || "tudo"}-${filters.period.to || "tudo"}.json`,
      financeJson(visible, indicators, filters),
      "application/json;charset=utf-8",
    );
  }

  function toggleDetails(id: string) {
    setExpandedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  return (
    <div className="layout-stack finance-page">
      <section
        className="finance-indicators"
        aria-label="Indicadores financeiros"
        data-tour="finance-indicators"
      >
        <Link
          className={`finance-indicator finance-indicator-saldo${filters.kind === "todos" ? " is-active" : ""}`}
          href={kindHref("todos")}
          scroll={false}
          onClick={(event) => {
            event.preventDefault();
            applyFilters({ ...filters, kind: "todos" });
            requestStatementScroll("todos");
          }}
        >
          <span>Saldo em caixa</span>
          <strong>{money(indicators.cashBalance)}</strong>
        </Link>
        <Link
          className={`finance-indicator finance-indicator-receitas${filters.kind === "entradas" ? " is-active" : ""}`}
          href={kindHref("entradas")}
          scroll={false}
          onClick={(event) => {
            event.preventDefault();
            applyFilters({ ...filters, kind: "entradas" });
            requestStatementScroll("entradas");
          }}
        >
          <span>Entradas / Vendas</span>
          <strong>{money(indicators.inflows)}</strong>
        </Link>
        <Link
          className={`finance-indicator finance-indicator-despesas${filters.kind === "saidas" ? " is-active" : ""}`}
          href={kindHref("saidas")}
          scroll={false}
          onClick={(event) => {
            event.preventDefault();
            applyFilters({ ...filters, kind: "saidas" });
            requestStatementScroll("saidas");
          }}
        >
          <span>Saídas / Custos</span>
          <strong>{money(indicators.outflows)}</strong>
        </Link>
        <Link
          className={`finance-indicator finance-indicator-aberto${indicators.payableOverdueCount ? " is-overdue" : ""}${filters.kind === "pagar" ? " is-active" : ""}`}
          href={kindHref(indicators.payableOverdueCount ? "vencidas" : "pagar")}
          scroll={false}
          onClick={(event) => {
            event.preventDefault();
            applyFilters({
              ...filters,
              kind: indicators.payableOverdueCount ? "vencidas" : "pagar",
            });
            requestStatementScroll(
              indicators.payableOverdueCount ? "vencidas" : "pagar",
            );
          }}
        >
          <span>Contas a pagar</span>
          <strong>{money(indicators.payableOpen)}</strong>
        </Link>
      </section>

      {accountBalances.length > 1 && (
        <section
          className={financeAccountBalanceGridClass(accountBalances.length)}
          aria-label="Saldo por conta"
        >
          {accountBalances.map((row) => (
            <div className="finance-indicator" key={String(row.id)}>
              <span>{String(row.name)}</span>
              <strong>{money(Number(row.recorded_balance ?? 0))}</strong>
            </div>
          ))}
        </section>
      )}

      <FinancePricing
        pricing={pricing}
        costSettings={costSettings ?? emptyCostSettings}
        suggestedPackVolume={suggestedPackVolume}
      />

      <FinanceAssistant filters={filters} configured={aiConfigured} />

      <div
        ref={statementRef}
        id="finance-extrato"
        className="finance-statement"
        data-tour="finance-statement"
      >
        <Panel
          title="Extrato"
          action={
            <div className="finance-toolbar no-print">
              <details className="finance-export">
                <summary className="btn btn-secondary">Exportar</summary>
                <div className="finance-export-menu">
                  <button type="button" onClick={exportCsv}>
                    CSV para Excel
                  </button>
                  <button type="button" onClick={() => window.print()}>
                    PDF / Imprimir
                  </button>
                  <button type="button" onClick={exportJson}>
                    JSON
                  </button>
                </div>
              </details>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setState({});
                  setPaidNow(true);
                  setEntryKind("saida");
                  setCreateMethod("");
                  setCreating(true);
                  createDialog.current?.showModal();
                }}
              >
                ＋ Novo lançamento
              </button>
            </div>
          }
        >
          <CollapsibleFilters
            className="finance-filter-shell no-print"
            activeCount={
              [
                filters.q,
                filters.kind !== "todos",
                filters.period.preset !== "mes",
              ].filter(Boolean).length
            }
            detail={periodLabel}
          >
            <div id="finance-filter-panel" className="finance-filter-panel">
              <div className="finance-period" role="group" aria-label="Período">
                {periodShortcuts.map((item) => (
                  <Link
                    key={item.preset}
                    href={periodHref(item.preset)}
                    className={`btn ${filters.period.preset === item.preset ? "btn-primary" : "btn-secondary"}`}
                    onClick={(event) => {
                      event.preventDefault();
                      applyFilters({
                        ...filters,
                        period: { preset: item.preset, from: "", to: "" },
                      });
                    }}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
              <FilterForm
                action={path}
                label="Filtrar extrato financeiro"
                values={{
                  q: filters.q,
                  tipo: filters.kind === "todos" ? "" : filters.kind,
                  de:
                    filters.period.preset === "custom"
                      ? filters.period.from
                      : "",
                  ate:
                    filters.period.preset === "custom" ? filters.period.to : "",
                  periodo:
                    filters.period.preset === "custom"
                      ? "custom"
                      : filters.period.preset === "mes"
                        ? ""
                        : filters.period.preset,
                }}
                page={currentPage}
                onQueryChange={(query) => {
                  const nextSearch = searchParamsFromLocation(
                    query ? `?${query}` : "",
                  );
                  applyFilters(parseFinanceFilters(nextSearch, today));
                }}
              >
                <div className="filter-search">
                  <label htmlFor="finance-search" className="sr-only">
                    Buscar descrição, fornecedor, cliente, produto ou nota
                  </label>
                  <input
                    id="finance-search"
                    name="q"
                    defaultValue={filters.q}
                    type="search"
                    maxLength={80}
                    placeholder="Descrição, fornecedor, cliente, produto ou nota…"
                  />
                </div>
                <div>
                  <label htmlFor="finance-kind" className="sr-only">
                    Tipo ou situação
                  </label>
                  <select
                    id="finance-kind"
                    name="tipo"
                    defaultValue={filters.kind === "todos" ? "" : filters.kind}
                  >
                    <option value="">Todos</option>
                    <option value="entradas">Entradas (Vendas)</option>
                    <option value="saidas">Saídas (Custos/Pagas)</option>
                    <option value="pagar">Contas a pagar</option>
                    <option value="vencidas">Vencidas</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="finance-from">De</label>
                  <input
                    id="finance-from"
                    name="de"
                    type="date"
                    defaultValue={
                      filters.period.preset === "custom"
                        ? filters.period.from
                        : ""
                    }
                  />
                </div>
                <div>
                  <label htmlFor="finance-to">Até</label>
                  <input
                    id="finance-to"
                    name="ate"
                    type="date"
                    defaultValue={
                      filters.period.preset === "custom"
                        ? filters.period.to
                        : ""
                    }
                  />
                </div>
                <input
                  type="hidden"
                  name="periodo"
                  value={
                    filters.period.preset === "custom"
                      ? "custom"
                      : filters.period.preset === "mes"
                        ? ""
                        : filters.period.preset
                  }
                />
                {filtersActive && (
                  <Link
                    className="filter-clear text-link text-sm"
                    href={path}
                    onClick={(event) => {
                      event.preventDefault();
                      applyFilters(parseFinanceFilters({}, today));
                    }}
                  >
                    Limpar
                  </Link>
                )}
              </FilterForm>
            </div>
          </CollapsibleFilters>

          <FinanceChart series={series} categories={categories} />

          {pageEntries.length ? (
            <>
              <ul
                className="finance-mobile-list"
                aria-label="Extrato financeiro"
              >
                {pageEntries.map((entry) => {
                  const open = expandedIds.includes(entry.id);
                  const detailsId = financeDetailsId(entry.id);
                  return (
                    <li
                      className={`finance-mobile-card${open ? " is-open" : ""}`}
                      key={entry.id}
                    >
                      <button
                        type="button"
                        className="finance-entry-toggle"
                        aria-expanded={open}
                        aria-controls={detailsId}
                        onClick={() => toggleDetails(entry.id)}
                      >
                        <span className="finance-entry-toggle-body">
                          <span className="finance-mobile-top">
                            <span className={`badge ${statusClass(entry)}`}>
                              {financeStatusLabel(entry)}
                            </span>
                            <strong
                              className={
                                entry.kind === "in"
                                  ? "finance-amount-in"
                                  : "finance-amount-out"
                              }
                            >
                              {signedMoney(entry)}
                            </strong>
                          </span>
                          <span className="finance-mobile-title">
                            {entry.description}
                          </span>
                          <span className="table-sub">
                            {formatFinanceDate(entry.date)}
                            {entry.dueOn && entry.remaining > 0
                              ? ` · vence ${formatFinanceDate(entry.dueOn)}`
                              : ""}
                            {` · ${entry.origin} · ${entry.category}`}
                            {entry.paymentMethod || entry.accountName
                              ? ` · ${[entry.paymentMethod, entry.accountName]
                                  .filter(Boolean)
                                  .join(" · ")}`
                              : ""}
                          </span>
                          {(entry.party || entry.invoice) && (
                            <span className="table-sub">
                              {[
                                entry.party,
                                entry.invoice ? `NF ${entry.invoice}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          )}
                        </span>
                        <span
                          className="finance-entry-chevron"
                          aria-hidden="true"
                        />
                      </button>
                      <div className="finance-row-actions no-print">
                        {entry.invoiceAttachmentId && (
                          <a
                            className="text-link"
                            href={`${documentBasePath}/${entry.invoiceAttachmentId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Abrir nota
                          </a>
                        )}
                        {entry.remaining > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => {
                              setState({});
                              setSettleEntry(entry);
                              setSettleMethod(entry.paymentMethod);
                              settleDialog.current?.showModal();
                            }}
                          >
                            {entry.kind === "in"
                              ? "Marcar como recebido"
                              : "Marcar como pago"}
                          </button>
                        )}
                      </div>
                      <div
                        className="finance-entry-details-panel"
                        id={detailsId}
                        aria-hidden={!open}
                      >
                        <FinanceEntryDetails
                          entry={entry}
                          lotBasePath={lotBasePath}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="table-scroll finance-desktop-table">
                <table>
                  <caption className="sr-only">Extrato financeiro</caption>
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Descrição</th>
                      <th>Categoria</th>
                      <th>Situação</th>
                      <th>Valor</th>
                      <th className="no-print">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageEntries.map((entry) => {
                      const open = expandedIds.includes(entry.id);
                      const detailsId = financeDetailsId(entry.id);
                      return (
                        <Fragment key={entry.id}>
                          <tr
                            className={`finance-entry-row${open ? " is-open" : ""}`}
                            onClick={() => toggleDetails(entry.id)}
                          >
                            <td className="whitespace-nowrap">
                              {formatFinanceDate(entry.date)}
                              {entry.dueOn && entry.remaining > 0 && (
                                <span className="table-sub">
                                  Vence {formatFinanceDate(entry.dueOn)}
                                </span>
                              )}
                            </td>
                            <td>
                              {entry.description}
                              <span className="table-sub">
                                {[
                                  entry.origin,
                                  entry.party,
                                  entry.invoice ? `NF ${entry.invoice}` : "",
                                  entry.paymentMethod,
                                  entry.accountName,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </td>
                            <td>{entry.category}</td>
                            <td>
                              <span className={`badge ${statusClass(entry)}`}>
                                {financeStatusLabel(entry)}
                              </span>
                            </td>
                            <td
                              className={`whitespace-nowrap tabular-nums ${
                                entry.kind === "in"
                                  ? "finance-amount-in"
                                  : "finance-amount-out"
                              }`}
                            >
                              {signedMoney(entry)}
                              {entry.remaining > 0 && (
                                <span className="table-sub">
                                  Em aberto {money(entry.remaining)}
                                </span>
                              )}
                            </td>
                            <td className="table-actions no-print">
                              <div className="finance-row-actions">
                                <button
                                  type="button"
                                  className="finance-entry-toggle finance-entry-toggle-desktop"
                                  aria-expanded={open}
                                  aria-controls={detailsId}
                                  aria-label={
                                    open
                                      ? `Ocultar detalhes de ${entry.description}`
                                      : `Ver detalhes de ${entry.description}`
                                  }
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    toggleDetails(entry.id);
                                  }}
                                >
                                  <span
                                    className="finance-entry-chevron"
                                    aria-hidden="true"
                                  />
                                </button>
                                {entry.invoiceAttachmentId && (
                                  <a
                                    className="text-link"
                                    href={`${documentBasePath}/${entry.invoiceAttachmentId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(event) => event.stopPropagation()}
                                  >
                                    Nota
                                  </a>
                                )}
                                {entry.remaining > 0 && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setState({});
                                      setSettleEntry(entry);
                                      setSettleMethod(entry.paymentMethod);
                                      settleDialog.current?.showModal();
                                    }}
                                  >
                                    {entry.kind === "in"
                                      ? "Marcar como recebido"
                                      : "Marcar como pago"}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {open && (
                            <tr className="finance-entry-details-row">
                              <td colSpan={6} id={detailsId}>
                                <FinanceEntryDetails
                                  entry={entry}
                                  lotBasePath={lotBasePath}
                                />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState
              title="Nenhum lançamento neste recorte"
              description="Ajuste o período ou registre uma venda, um recebimento ou uma conta a pagar."
            />
          )}
          {visible.length > 0 && (
            <Pagination
              count={visible.length}
              page={currentPage}
              path={path}
              params={search}
              onPageChange={(next) => applyFilters(filters, next)}
            />
          )}
        </Panel>
      </div>

      {state.error && (
        <ErrorAlert
          className="notice no-print"
          message={state.error}
          action="atualizar o financeiro"
        />
      )}
      {state.success && (
        <p className="notice no-print" role="status">
          {state.success}
        </p>
      )}

      <dialog
        ref={settleDialog}
        className="finance-dialog"
        aria-labelledby="finance-settle-title"
        onClose={() => setSettleEntry(null)}
      >
        {settleEntry && (
          <form action={submitSettle} className="finance-dialog-form">
            <h2 id="finance-settle-title">
              {settleEntry.kind === "in"
                ? "Marcar como recebido"
                : "Marcar como pago"}
            </h2>
            <p>
              {settleEntry.description} · {money(settleEntry.remaining)}
            </p>
            <input
              type="hidden"
              name="title_id"
              value={settleEntry.titleId ?? ""}
            />
            <input
              type="hidden"
              name="order_id"
              value={settleEntry.orderId ?? ""}
            />
            <input
              type="hidden"
              name="amount"
              value={settleEntry.remaining.toFixed(2)}
            />
            <label>
              Data
              <input
                type="date"
                name="paid_on"
                defaultValue={today}
                max={today}
                required
              />
            </label>
            <input type="hidden" name="payment_method" value={settleMethod} />
            <PaymentAccountFields
              methods={paymentMethods}
              accounts={accounts}
              method={settleMethod}
              methodFieldId="finance-settle-method"
              onMethodChange={setSettleMethod}
            />
            {state.error && (
              <ErrorAlert
                className="text-sm text-danger"
                message={state.error}
                action="registrar lançamento financeiro"
              />
            )}
            <div className="finance-dialog-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => settleDialog.current?.close()}
              >
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={pending}
                aria-busy={pending}
              >
                {pending ? "Salvando…" : "Confirmar"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      <dialog
        ref={createDialog}
        className="finance-dialog"
        aria-labelledby="finance-create-title"
        onClose={() => {
          setCreating(false);
          deferredFinanceBlur.cancel("description");
          deferredFinanceBlur.cancel("amount");
          setCreateErrors({});
        }}
      >
        {creating && (
          <form action={submitCreate} className="finance-dialog-form">
            <h2 id="finance-create-title">Novo lançamento</h2>
            <label>
              Tipo
              <select
                name="kind"
                value={entryKind}
                required
                onChange={(event) =>
                  setEntryKind(
                    event.target.value === "entrada" ? "entrada" : "saida",
                  )
                }
              >
                <option value="entrada">Entrada / venda</option>
                <option value="saida">Saída / despesa</option>
              </select>
            </label>
            {entryKind === "saida" && (
              <label>
                Categoria
                <select name="expense_category" defaultValue="outras" required>
                  {expenseCategoryIds.map((id) => (
                    <option key={id} value={id}>
                      {expenseCategories[id]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Descrição
              <input
                name="description"
                required
                minLength={3}
                maxLength={240}
                aria-invalid={Boolean(createErrors.description) || undefined}
                placeholder="Ex.: venda para mercado, frete, energia"
                onBlur={(event) => {
                  const value = event.currentTarget.value;
                  deferredFinanceBlur.run(
                    () =>
                      setCreateErrors((prev) => ({
                        ...prev,
                        description: validateInlineField({
                          value,
                          required: true,
                          minLength: 3,
                          maxLength: 240,
                        }),
                      })),
                    "description",
                  );
                }}
                onChange={(event) => {
                  const pendingError =
                    deferredFinanceBlur.cancel("description");
                  if (!createErrors.description && !pendingError) return;
                  const value = event.currentTarget.value;
                  setCreateErrors((prev) => ({
                    ...prev,
                    description: validateInlineField({
                      value,
                      required: true,
                      minLength: 3,
                      maxLength: 240,
                    }),
                  }));
                }}
              />
              {createErrors.description && (
                <span className="field-error" role="alert">
                  {createErrors.description}
                </span>
              )}
            </label>
            <label>
              Valor
              <MaskedInput
                name="amount"
                mask="money"
                required
                aria-invalid={Boolean(createErrors.amount) || undefined}
                placeholder="0,00"
                onBlur={(event) => {
                  const value = event.currentTarget.value;
                  deferredFinanceBlur.run(
                    () =>
                      setCreateErrors((prev) => ({
                        ...prev,
                        amount: validateInlineField({
                          value,
                          required: true,
                          mask: "money",
                        }),
                      })),
                    "amount",
                  );
                }}
                onValueChange={(value) => {
                  const pendingError = deferredFinanceBlur.cancel("amount");
                  if (!createErrors.amount && !pendingError) return;
                  setCreateErrors((prev) => ({
                    ...prev,
                    amount: validateInlineField({
                      value,
                      required: true,
                      mask: "money",
                    }),
                  }));
                }}
              />
              {createErrors.amount && (
                <span className="field-error" role="alert">
                  {createErrors.amount}
                </span>
              )}
            </label>
            <label>
              Data
              <input
                type="date"
                name="competence_on"
                defaultValue={today}
                required
              />
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                name="paid_now"
                checked={paidNow}
                onChange={(event) => setPaidNow(event.target.checked)}
              />
              Já foi pago / recebido
            </label>
            {paidNow && (
              <>
                <input
                  type="hidden"
                  name="payment_method"
                  value={createMethod}
                />
                <PaymentAccountFields
                  methods={paymentMethods}
                  accounts={accounts}
                  method={createMethod}
                  methodFieldId="finance-create-method"
                  onMethodChange={setCreateMethod}
                />
              </>
            )}
            {!paidNow && (
              <label>
                Vencimento
                <input
                  type="date"
                  name="due_on"
                  defaultValue={today}
                  required
                />
              </label>
            )}
            {state.error && (
              <ErrorAlert
                className="text-sm text-danger"
                message={state.error}
                action="registrar lançamento financeiro"
              />
            )}
            <div className="finance-dialog-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => createDialog.current?.close()}
              >
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={pending}
                aria-busy={pending}
              >
                {pending ? "Salvando…" : "Registrar"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
