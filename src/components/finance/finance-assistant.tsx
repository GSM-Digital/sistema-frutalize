"use client";

import { useState } from "react";
import { askFinanceAssistant } from "@/app/dashboard/financeiro/assistant";
import { ErrorAlert } from "@/components/feedback/error-alert";
import type { FinanceFilters } from "@/lib/finance/statement";

export function FinanceAssistant({
  filters,
  configured,
}: {
  filters: FinanceFilters;
  configured: boolean;
}) {
  const [question, setQuestion] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function ask(mode: "diagnostico" | "pergunta") {
    if (pending) return;
    setPending(true);
    setError("");
    const form = new FormData();
    form.set("mode", mode);
    form.set("question", question);
    form.set("q", filters.q);
    form.set("tipo", filters.kind === "todos" ? "" : filters.kind);
    form.set("periodo", filters.period.preset);
    form.set(
      "de",
      filters.period.preset === "custom" ? filters.period.from : "",
    );
    form.set(
      "ate",
      filters.period.preset === "custom" ? filters.period.to : "",
    );
    const result = await askFinanceAssistant(form);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setText(result.text ?? "");
  }

  return (
    <details className="panel finance-side-panel no-print">
      <summary className="finance-side-summary">Assistente financeiro</summary>
      <div className="finance-side-body">
        {!configured ? (
          <p className="notice">
            O assistente financeiro usa a mesma IA do sistema e ainda não está
            configurado neste ambiente. Os indicadores e o extrato continuam
            disponíveis.
          </p>
        ) : (
          <>
            <p className="muted">
              O diagnóstico usa o período e os filtros atuais do extrato, com
              custos, folha, contas a pagar e margem das polpas.
            </p>
            <div className="finance-toolbar">
              <button
                type="button"
                className="btn btn-primary"
                disabled={pending}
                onClick={() => ask("diagnostico")}
              >
                {pending ? "Analisando…" : "Gerar diagnóstico"}
              </button>
            </div>
            <label className="finance-assistant-ask">
              Pergunta sobre o financeiro ou a precificação
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Ex.: a margem da manga cobre a folha deste mês?"
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={pending || question.trim().length < 3}
              onClick={() => ask("pergunta")}
            >
              Perguntar
            </button>
          </>
        )}
        {error && (
          <ErrorAlert
            className="text-sm text-danger"
            message={error}
            action="consultar o assistente financeiro"
          />
        )}
        {text && (
          <div className="finance-assistant-answer" role="status">
            {text}
          </div>
        )}
      </div>
    </details>
  );
}
