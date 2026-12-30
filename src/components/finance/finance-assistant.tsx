"use client";

import { useEffect, useState } from "react";
import { askFinanceAssistant } from "@/app/dashboard/financeiro/assistant";
import { ErrorAlert } from "@/components/feedback/error-alert";
import { LaborProgress } from "@/components/feedback/labor-progress";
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
  const [activeMode, setActiveMode] = useState<"diagnostico" | "pergunta">(
    "diagnostico",
  );
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setStepIndex(1), 1200);
    return () => window.clearTimeout(timer);
  }, [pending]);

  async function ask(mode: "diagnostico" | "pergunta") {
    if (pending) return;
    setActiveMode(mode);
    setStepIndex(0);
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
                aria-busy={pending && activeMode === "diagnostico"}
                onClick={() => ask("diagnostico")}
              >
                {pending && activeMode === "diagnostico"
                  ? "Analisando…"
                  : "Gerar diagnóstico"}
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
              aria-busy={pending && activeMode === "pergunta"}
              onClick={() => ask("pergunta")}
            >
              {pending && activeMode === "pergunta"
                ? "Perguntando…"
                : "Perguntar"}
            </button>
            {pending && (
              <LaborProgress
                steps={[
                  "Reunindo indicadores e extrato do período",
                  activeMode === "diagnostico"
                    ? "Analisando margens e lançamentos com IA"
                    : "Preparando resposta sobre o financeiro",
                ]}
                activeIndex={stepIndex}
                estimate="Costuma levar 5 a 15 segundos"
              />
            )}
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
