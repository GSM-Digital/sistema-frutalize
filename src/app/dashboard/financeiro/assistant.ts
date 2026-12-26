"use server";

import { generateText } from "ai";
import { getAccess } from "@/lib/auth";
import {
  AgentConfigurationError,
  createAgentModel,
  modelErrorMessage,
} from "@/lib/agent/provider";
import { loadFinanceBoardData } from "@/lib/finance/load";
import {
  buildFinanceEntries,
  filterFinanceEntries,
  financeCategoryTotals,
  financeIndicators,
  parseFinanceFilters,
} from "@/lib/finance/statement";
import { businessDate } from "@/lib/inventory/validation";
import type { SearchParams } from "@/lib/inventory/types";

export type FinanceAssistantState = {
  error?: string;
  text?: string;
};

export async function askFinanceAssistant(
  form: FormData,
): Promise<FinanceAssistantState> {
  const access = await getAccess();
  if (access.status !== "ready")
    return { error: "Seu acesso não permite consultar o financeiro." };

  const question = String(form.get("question") ?? "")
    .trim()
    .slice(0, 500);
  const mode = String(form.get("mode") ?? "diagnostico");
  const search: SearchParams = {
    q: String(form.get("q") ?? ""),
    tipo: String(form.get("tipo") ?? ""),
    periodo: String(form.get("periodo") ?? ""),
    de: String(form.get("de") ?? ""),
    ate: String(form.get("ate") ?? ""),
  };
  const today = businessDate();
  const filters = parseFinanceFilters(search, today);
  const { finance, commercial, lots, lotLinks, pricing, costSettings } =
    await loadFinanceBoardData(access);
  if (!finance)
    return { error: "Não foi possível montar o resumo financeiro." };

  const entries = filterFinanceEntries(
    buildFinanceEntries({ finance, commercial, lots, lotLinks, today }),
    filters,
  );
  const indicators = financeIndicators(
    buildFinanceEntries({ finance, commercial, lots, lotLinks, today }),
    finance,
    filters.period,
  );
  const summary = {
    periodo: filters.period,
    indicadores: indicators,
    categorias: financeCategoryTotals(entries),
    contas_vencidas: entries
      .filter((entry) => entry.status === "overdue")
      .slice(0, 12)
      .map((entry) => ({
        descricao: entry.description,
        vencimento: entry.dueOn,
        valor: entry.remaining,
        categoria: entry.category,
      })),
    premissas_custo: costSettings,
    precificacao: pricing.map((row) => ({
      produto: row.productName,
      embalagem: row.variantName,
      custo_direto: row.breakdown.directCost,
      mao_de_obra: row.breakdown.laborCost,
      energia: row.breakdown.energyCost,
      custos_fixos: row.breakdown.fixedCost,
      custo_total_unitario: row.breakdown.totalCost,
      margem_alvo: row.targetMarginPct,
      preco: row.salePrice,
      preco_sugerido: row.suggestedPrice,
      margem_real: row.realizedMarginPct,
    })),
    amostra_extrato: entries.slice(0, 20).map((entry) => ({
      data: entry.date,
      descricao: entry.description,
      categoria: entry.category,
      situacao: entry.status,
      valor: entry.kind === "in" ? entry.amount : -entry.amount,
    })),
  };

  try {
    const agent = createAgentModel();
    const { text } = await generateText({
      model: agent.model,
      instructions: `Você é o assistente financeiro da Frutalize, fábrica de polpas.
Use somente os números do JSON enviado. Não invente valores, produtos ou contas.
Responda em português do Brasil, de forma curta e prática para o dono da operação.
A margem informada é sobre o preço de venda. O saldo em caixa é entradas pagas menos saídas pagas.
Se faltar dado, diga que não está disponível.`,
      prompt:
        mode === "pergunta" && question
          ? `Pergunta do dono: ${question}\n\nResumo financeiro filtrado:\n${JSON.stringify(summary)}`
          : `Gere um diagnóstico gerencial do período, com alertas práticos sobre contas vencendo, margem das polpas, impacto de folha, energia e custos fixos, onde o custo unitário está pesando mais, e ponto de equilíbrio quando os números permitirem. Sugira ajustes de preço ou margem só com base nos números enviados.\n\nResumo financeiro filtrado:\n${JSON.stringify(summary)}`,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(25_000),
    });
    if (!text.trim())
      return { error: "O assistente não devolveu um diagnóstico agora." };
    return { text: text.trim() };
  } catch (error) {
    if (error instanceof AgentConfigurationError)
      return {
        error:
          "O assistente financeiro ainda não está configurado neste ambiente. Os números da tela continuam disponíveis.",
      };
    return { error: modelErrorMessage(error) };
  }
}
