"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createFinanceEntry,
  settleFinanceEntry,
  type FinanceActionState,
} from "@/app/dashboard/financeiro/actions";
import { PaymentAccountFields } from "@/components/inventory/payment-account-fields";
import {
  defaultAccountForMethod,
  type FinancialAccountOption,
  type PaymentMethodOption,
} from "@/lib/finance/accounts";
import { FilterForm } from "@/components/filter-form";
import { FinanceAssistant } from "@/components/finance/finance-assistant";
import { FinanceChart } from "@/components/finance/finance-chart";
import { FinancePricing } from "@/components/finance/finance-pricing";
import {
  emptyCostSettings,
  expenseCategories,
  expenseCategoryIds,
  type FinanceCostSettings,
  type PulpPricingRow,
} from "@/lib/finance/pricing";
import { EmptyState, Pagination, Panel } from "@/components/inventory/ui";
import { MaskedInput } from "@/components/masked-input";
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
  snapshotRows,
  type FinanceEntry,
  type FinanceFilters,
  type FinanceLotInfo,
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

export function FinanceBoard({
  finance,
  commercial,
  lots,
  pricing = [],
  costSettings,
  suggestedPackVolume = 0,
  aiConfigured = false,
  today,
  filters,
  search,
  documentBasePath,
  path = "/dashboard/financeiro",
}: {
  finance: FinanceSnapshot;
  commercial?: FinanceSnapshot | null;
  lots: FinanceLotInfo[];
  pricing?: PulpPricingRow[];
  costSettings?: FinanceCostSettings;
  suggestedPackVolume?: number;
  aiConfigured?: boolean;
  today: string;
  filters: FinanceFilters;
  search: SearchParams;
  documentBasePath: string;
  path?: string;
}) {
  const router = useRouter();
  const { page } = listParams(search);
  const entries = useMemo(
    () => buildFinanceEntries({ finance, commercial, lots, today }),
    [finance, commercial, lots, today],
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
  const [settleAccountId, setSettleAccountId] = useState("");
  const [createMethod, setCreateMethod] = useState("");
  const [createAccountId, setCreateAccountId] = useState("");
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
  const settleDialog = useRef<HTMLDialogElement>(null);
  const createDialog = useRef<HTMLDialogElement>(null);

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

  return (
    <div className="layout-stack finance-page">
      <section
        className="finance-indicators"
        aria-label="Indicadores financeiros"
      >
        <Link
          className={`finance-indicator finance-indicator-saldo${filters.kind === "todos" ? " is-active" : ""}`}
          href={kindHref("todos")}
        >
          <span>Saldo em caixa</span>
          <strong>{money(indicators.cashBalance)}</strong>
          <small>
            Projetado {money(indicators.projectedBalance)}
            {indicators.margin !== null
              ? ` · sobra ${(indicators.margin * 100).toFixed(0)}% das entradas`
              : ""}
          </small>
        </Link>
        <Link
          className={`finance-indicator finance-indicator-receitas${filters.kind === "entradas" ? " is-active" : ""}`}
          href={kindHref("entradas")}
        >
          <span>Entradas / Vendas</span>
          <strong>{money(indicators.inflows)}</strong>
          <small>
            {indicators.receivableOpen > 0
              ? `A receber ${money(indicators.receivableOpen)}`
              : "Recebimentos baixados no período"}
          </small>
        </Link>
        <Link
          className={`finance-indicator finance-indicator-despesas${filters.kind === "saidas" ? " is-active" : ""}`}
          href={kindHref("saidas")}
        >
          <span>Saídas / Custos</span>
          <strong>{money(indicators.outflows)}</strong>
          <small>Compras, insumos e despesas pagas</small>
        </Link>
        <Link
          className={`finance-indicator finance-indicator-aberto${indicators.payableOverdueCount ? " is-overdue" : ""}${filters.kind === "pagar" ? " is-active" : ""}`}
          href={kindHref(indicators.payableOverdueCount ? "vencidas" : "pagar")}
        >
          <span>Contas a pagar</span>
          <strong>{money(indicators.payableOpen)}</strong>
          <small>
            {indicators.payableOverdueCount
              ? `${indicators.payableOverdueCount} vencida${indicators.payableOverdueCount > 1 ? "s" : ""} · ${money(indicators.payableOverdue)}`
              : "Em aberto ou a prazo"}
          </small>
        </Link>
      </section>

      <FinancePricing
        pricing={pricing}
        costSettings={costSettings ?? emptyCostSettings}
        suggestedPackVolume={suggestedPackVolume}
      />
      {accountBalances.length > 1 && (
        <section className="finance-indicators" aria-label="Saldo por conta">
          {accountBalances.map((row) => (
            <div className="finance-indicator" key={String(row.id)}>
              <span>{String(row.name)}</span>
              <strong>{money(Number(row.recorded_balance ?? 0))}</strong>
              <small>Movimentação registrada nesta conta</small>
            </div>
          ))}
        </section>
      )}

      <FinanceAssistant filters={filters} configured={aiConfigured} />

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
                setCreateAccountId(
                  defaultAccountForMethod("", paymentMethods, accounts),
                );
                setCreating(true);
                createDialog.current?.showModal();
              }}
            >
              ＋ Novo lançamento
            </button>
          </div>
        }
      >
        <div
          className="finance-period no-print"
          role="group"
          aria-label="Período"
        >
          {periodShortcuts.map((item) => (
            <Link
              key={item.preset}
              href={periodHref(item.preset)}
              className={`btn ${filters.period.preset === item.preset ? "btn-primary" : "btn-secondary"}`}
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
            de: filters.period.preset === "custom" ? filters.period.from : "",
            ate: filters.period.preset === "custom" ? filters.period.to : "",
            periodo:
              filters.period.preset === "custom"
                ? "custom"
                : filters.period.preset === "mes"
                  ? ""
                  : filters.period.preset,
          }}
          page={currentPage}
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
                filters.period.preset === "custom" ? filters.period.from : ""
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
                filters.period.preset === "custom" ? filters.period.to : ""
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
          {(filters.q ||
            filters.kind !== "todos" ||
            filters.period.preset !== "mes") && (
            <Link className="filter-clear text-link text-sm" href={path}>
              Limpar
            </Link>
          )}
        </FilterForm>

        <FinanceChart series={series} categories={categories} />

        {pageEntries.length ? (
          <>
            <ul className="finance-mobile-list" aria-label="Extrato financeiro">
              {pageEntries.map((entry) => (
                <li className="finance-mobile-card" key={entry.id}>
                  <div className="finance-mobile-top">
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
                  </div>
                  <p className="finance-mobile-title">{entry.description}</p>
                  <p className="table-sub">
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
                  </p>
                  {(entry.party || entry.invoice) && (
                    <p className="table-sub">
                      {[entry.party, entry.invoice ? `NF ${entry.invoice}` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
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
                          setSettleAccountId(
                            defaultAccountForMethod(
                              entry.paymentMethod,
                              paymentMethods,
                              accounts,
                            ),
                          );
                          settleDialog.current?.showModal();
                        }}
                      >
                        {entry.kind === "in"
                          ? "Marcar como recebido"
                          : "Marcar como pago"}
                      </button>
                    )}
                  </div>
                </li>
              ))}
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
                  {pageEntries.map((entry) => (
                    <tr key={entry.id}>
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
                          {entry.invoiceAttachmentId && (
                            <a
                              className="text-link"
                              href={`${documentBasePath}/${entry.invoiceAttachmentId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Nota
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
                                setSettleAccountId(
                                  defaultAccountForMethod(
                                    entry.paymentMethod,
                                    paymentMethods,
                                    accounts,
                                  ),
                                );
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
                  ))}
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
          />
        )}
      </Panel>

      {state.error && (
        <p className="notice no-print" role="alert">
          {state.error}
        </p>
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
            <input type="hidden" name="account_id" value={settleAccountId} />
            <PaymentAccountFields
              methods={paymentMethods}
              accounts={accounts}
              method={settleMethod}
              accountId={settleAccountId}
              methodFieldId="finance-settle-method"
              accountFieldId="finance-settle-account"
              accountLabel={
                settleEntry.kind === "in"
                  ? "Conta / banco do recebimento"
                  : "Conta / banco do pagamento"
              }
              onMethodChange={(method, accountId) => {
                setSettleMethod(method);
                setSettleAccountId(accountId);
              }}
              onAccountChange={setSettleAccountId}
            />
            {state.error && (
              <p className="text-sm text-danger" role="alert">
                {state.error}
              </p>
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
        onClose={() => setCreating(false)}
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
                placeholder="Ex.: venda para mercado, frete, energia"
              />
            </label>
            <label>
              Valor
              <MaskedInput
                name="amount"
                mask="money"
                required
                placeholder="0,00"
              />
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
                <input
                  type="hidden"
                  name="account_id"
                  value={createAccountId}
                />
                <PaymentAccountFields
                  methods={paymentMethods}
                  accounts={accounts}
                  method={createMethod}
                  accountId={createAccountId}
                  methodFieldId="finance-create-method"
                  accountFieldId="finance-create-account"
                  onMethodChange={(method, accountId) => {
                    setCreateMethod(method);
                    setCreateAccountId(accountId);
                  }}
                  onAccountChange={setCreateAccountId}
                />
              </>
            )}
            {!paidNow && (
              <label>
                Vencimento
                <input type="date" name="due_on" required />
              </label>
            )}
            {state.error && (
              <p className="text-sm text-danger" role="alert">
                {state.error}
              </p>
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
