"use client";

import { useMemo, useState } from "react";
import { money } from "@/lib/inventory/format";
import { businessDate } from "@/lib/inventory/validation";
import type { Json } from "@/lib/inventory/types";

type Row = Record<string, Json | undefined>;
type Snapshot = Record<string, Json | undefined>;
type FinanceFilter = "all" | "receitas" | "aberto" | "despesas";

function rows(snapshot: Snapshot, name: string): Row[] {
  const value = snapshot[name];
  return Array.isArray(value)
    ? value.filter(
        (row): row is Row =>
          Boolean(row) && typeof row === "object" && !Array.isArray(row),
      )
    : [];
}

function amount(value: Json | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function remaining(row: Row) {
  return amount(row.remaining_amount ?? row.outstanding_amount);
}

function isReceita(row: Row) {
  return row.kind === "receivable";
}

function isDespesa(row: Row) {
  if (row.status === "overdue") return true;
  return row.kind === "payable" && remaining(row) <= 0;
}

function formatDate(value: Json | undefined) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value))
    return "—";
  return value.slice(0, 10).split("-").reverse().join("/");
}

function statusLabel(row: Row) {
  if (row.status === "paid" || remaining(row) <= 0) return "Pago";
  if (row.status === "overdue") return "Vencido";
  return "Em aberto";
}

export function FinanceOverview({
  snapshot,
  documentBasePath = "/gestao/documento",
}: {
  snapshot: Snapshot;
  documentBasePath?: string;
}) {
  const [filter, setFilter] = useState<FinanceFilter>("all");
  const titles = rows(snapshot, "titles");
  const today = businessDate();
  const totals = useMemo(() => {
    const receitas = titles
      .filter(isReceita)
      .reduce((sum, row) => sum + amount(row.amount), 0);
    const aberto = titles
      .filter((row) => remaining(row) > 0)
      .reduce((sum, row) => sum + remaining(row), 0);
    const despesas = titles
      .filter((row) => row.kind === "payable")
      .reduce((sum, row) => sum + amount(row.amount), 0);
    return { receitas, aberto, despesas };
  }, [titles]);
  const visible = titles.filter((row) => {
    if (filter === "receitas") return isReceita(row);
    if (filter === "aberto") return remaining(row) > 0;
    if (filter === "despesas") return isDespesa(row);
    return true;
  });

  return (
    <div className="layout-stack">
      <section
        className="finance-indicators"
        aria-label="Indicadores financeiros"
      >
        <button
          type="button"
          className={`finance-indicator finance-indicator-receitas${filter === "receitas" ? " is-active" : ""}`}
          onClick={() =>
            setFilter((current) =>
              current === "receitas" ? "all" : "receitas",
            )
          }
        >
          <span>Receitas</span>
          <strong>{money(totals.receitas)}</strong>
          <small>Entradas e vendas das polpas</small>
        </button>
        <button
          type="button"
          className={`finance-indicator finance-indicator-aberto${filter === "aberto" ? " is-active" : ""}`}
          onClick={() =>
            setFilter((current) => (current === "aberto" ? "all" : "aberto"))
          }
        >
          <span>Contas em aberto</span>
          <strong>{money(totals.aberto)}</strong>
          <small>Lançamentos a prazo ainda não quitados</small>
        </button>
        <button
          type="button"
          className={`finance-indicator finance-indicator-despesas${filter === "despesas" ? " is-active" : ""}`}
          onClick={() =>
            setFilter((current) =>
              current === "despesas" ? "all" : "despesas",
            )
          }
        >
          <span>Despesas / Saídas</span>
          <strong>{money(totals.despesas)}</strong>
          <small>Compras pagas e contas vencidas</small>
        </button>
      </section>
      <section className="panel overflow-hidden">
        <div className="panel-heading">
          <h2>Lançamentos</h2>
        </div>
        <div
          className="finance-filters"
          role="tablist"
          aria-label="Filtros do financeiro"
        >
          {(
            [
              ["all", "Todos"],
              ["receitas", "Receitas"],
              ["aberto", "Contas em aberto"],
              ["despesas", "Despesas / Saídas"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`btn ${filter === key ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="table-scroll">
          <table>
            <caption className="sr-only">Lançamentos financeiros</caption>
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Tipo</th>
                <th>Situação</th>
                <th>Valor</th>
                <th>Em aberto</th>
                <th>Vencimento</th>
                <th>Fornecedor</th>
                <th>Nota fiscal</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const invoiceId =
                  typeof row.invoice_attachment_id === "string"
                    ? row.invoice_attachment_id
                    : "";
                const overdue =
                  remaining(row) > 0 &&
                  typeof row.due_on === "string" &&
                  row.due_on < today;
                return (
                  <tr key={String(row.id)}>
                    <td>
                      {String(row.description ?? "—")}
                      {typeof row.invoice_reference === "string" &&
                        row.invoice_reference && (
                          <span className="table-sub">
                            NF {row.invoice_reference}
                          </span>
                        )}
                    </td>
                    <td className="table-status">
                      {row.kind === "receivable" ? "A receber" : "A pagar"}
                    </td>
                    <td className="table-status">
                      <span
                        className={`badge ${
                          remaining(row) <= 0
                            ? "badge-green"
                            : overdue
                              ? "badge-danger"
                              : "badge-amber"
                        }`}
                      >
                        {statusLabel(row)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {money(amount(row.amount))}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {money(remaining(row))}
                    </td>
                    <td className="whitespace-nowrap">
                      {formatDate(row.due_on)}
                    </td>
                    <td>{String(row.supplier_name ?? "—")}</td>
                    <td className="table-actions">
                      {invoiceId ? (
                        <a
                          className="text-link"
                          href={`${documentBasePath}/${invoiceId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Abrir nota
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
              {!visible.length && (
                <tr>
                  <td colSpan={8} className="muted py-6">
                    Nenhum registro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
