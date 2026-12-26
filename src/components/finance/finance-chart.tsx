"use client";

import { useState } from "react";
import { Icon } from "@/components/inventory/icon";
import { money } from "@/lib/inventory/format";
import type {
  FinanceCategoryTotal,
  FinanceChartPoint,
} from "@/lib/finance/statement";

export function FinanceChart({
  series,
  categories,
}: {
  series: FinanceChartPoint[];
  categories: FinanceCategoryTotal[];
}) {
  const [open, setOpen] = useState(false);
  const max = Math.max(
    1,
    ...series.flatMap((point) => [point.inflows, point.outflows]),
  );
  const categoryMax = Math.max(1, ...categories.map((item) => item.amount));
  return (
    <section
      className={`finance-report${open ? " is-open" : ""}`}
      aria-label="Resumo visual do período"
    >
      <div className="finance-report-heading">
        <h3>Entradas e saídas</h3>
        <button
          type="button"
          className="finance-report-toggle"
          aria-expanded={open}
          aria-controls="finance-chart-panel"
          aria-label={
            open
              ? "Ocultar gráfico de entradas e saídas"
              : "Mostrar gráfico de entradas e saídas"
          }
          onClick={() => setOpen((current) => !current)}
        >
          <Icon name={open ? "eyeOff" : "eye"} size={20} />
        </button>
      </div>
      <div
        id="finance-chart-panel"
        className="finance-report-body"
        hidden={!open}
      >
        <div className="finance-report-block">
          {series.length ? (
            <div
              className="finance-bars"
              role="img"
              aria-label="Gráfico de entradas e saídas"
            >
              {series.map((point) => (
                <div className="finance-bar-group" key={point.key}>
                  <div className="finance-bar-pair">
                    <span
                      className="finance-bar finance-bar-in"
                      style={{ height: `${(point.inflows / max) * 100}%` }}
                      title={`Entradas ${money(point.inflows)}`}
                    />
                    <span
                      className="finance-bar finance-bar-out"
                      style={{ height: `${(point.outflows / max) * 100}%` }}
                      title={`Saídas ${money(point.outflows)}`}
                    />
                  </div>
                  <small>{point.label}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">Sem baixas pagas neste recorte.</p>
          )}
          <p className="finance-legend">
            <span className="finance-legend-in">Entradas</span>
            <span className="finance-legend-out">Saídas</span>
          </p>
        </div>
        <div className="finance-report-block">
          <h3>Composição por categoria</h3>
          {categories.length ? (
            <ul className="finance-category-list">
              {categories.map((item) => (
                <li key={`${item.kind}:${item.category}`}>
                  <div className="finance-category-meta">
                    <span>{item.category}</span>
                    <strong
                      className={
                        item.kind === "in"
                          ? "finance-amount-in"
                          : "finance-amount-out"
                      }
                    >
                      {item.kind === "in" ? "+" : "−"} {money(item.amount)}
                    </strong>
                  </div>
                  <span
                    className={`finance-category-track ${item.kind === "in" ? "is-in" : "is-out"}`}
                  >
                    <span
                      style={{ width: `${(item.amount / categoryMax) * 100}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nenhuma categoria neste recorte.</p>
          )}
        </div>
      </div>
    </section>
  );
}
