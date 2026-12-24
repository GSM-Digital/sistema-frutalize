"use server";

import { generateText, Output } from "ai";
import { getAccess } from "@/lib/auth";
import {
  AgentConfigurationError,
  createAgentModel,
} from "@/lib/agent/provider";
import { loadFinanceBoardData } from "@/lib/finance/load";
import {
  costSuggestionSchema,
  deterministicCostSuggestion,
  pricingAlerts,
  type CostSuggestion,
  type ExpenseFact,
  type ProductionFacts,
} from "@/lib/finance/cost-suggestion";
import { snapshotRows } from "@/lib/finance/statement";
import { addDays, businessDate } from "@/lib/inventory/validation";

export type CostSuggestionState = {
  error?: string;
  suggestion?: CostSuggestion;
  note?: string;
};

function asNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function suggestCostSettings(): Promise<CostSuggestionState> {
  const access = await getAccess();
  if (access.status !== "ready")
    return { error: "Seu acesso não permite consultar o financeiro." };

  const today = businessDate();
  const from = addDays(today, -90);
  const board = await loadFinanceBoardData(access);
  if (!board.finance)
    return { error: "Não foi possível montar o resumo financeiro." };

  const expenses: ExpenseFact[] = snapshotRows(board.finance, "titles")
    .filter((row) => row.kind === "payable")
    .map((row) => ({
      description: String(row.description ?? ""),
      amount: Number(row.amount ?? 0),
      category:
        typeof row.expense_category === "string" ? row.expense_category : null,
      competence_on: String(row.competence_on ?? "").slice(0, 10),
    }))
    .filter(
      (row) =>
        row.amount > 0 &&
        row.competence_on >= from &&
        row.competence_on <= today,
    );

  const factsResult = await access.supabase.rpc(
    "finance_production_cost_facts",
  );
  const raw = (factsResult.data ?? {}) as Record<string, unknown>;
  const production: ProductionFacts = {
    sample_count: Number(raw.sample_count ?? 0),
    filtered_count: Number(raw.filtered_count ?? 0),
    outlier_count: Number(raw.outlier_count ?? 0),
    minutes_per_pack: asNumber(raw.minutes_per_pack),
    packs_per_hour: asNumber(raw.packs_per_hour),
    monthly_pack_volume:
      asNumber(raw.monthly_pack_volume) ??
      (board.suggestedPackVolume > 0 ? board.suggestedPackVolume : null),
  };

  const deterministic = deterministicCostSuggestion({
    expenses,
    production,
    months: 3,
  });
  deterministic.alerts = pricingAlerts(board.pricing, deterministic);

  try {
    const agent = createAgentModel();
    const { output } = await generateText({
      model: agent.model,
      instructions: `Você é a Liza, assistente da Frutalize. Classifique despesas e sugira premissas de custo.
Use somente os números enviados. Quando não houver base real, devolva null no campo.
Não invente salários, contas ou volumes. Explique cada grupo em português curto.
hours_per_month pode usar 176 ou 220 se não houver fonte. Alertas só quando a margem ficar abaixo da meta.`,
      prompt: JSON.stringify({
        despesas: expenses,
        producao: production,
        calculo_deterministico: deterministic,
        produtos: board.pricing.map((row) => ({
          produto: row.productName,
          margem_alvo: row.targetMarginPct,
          preco: row.salePrice,
          custo_direto: row.breakdown.directCost,
        })),
      }),
      output: Output.object({ schema: costSuggestionSchema }),
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(25_000),
    });
    const parsed = costSuggestionSchema.safeParse(output);
    if (!parsed.success)
      return {
        suggestion: deterministic,
        note: "A Liza não devolveu uma classificação válida; os números abaixo vêm só do banco.",
      };
    const suggestion = {
      ...parsed.data,
      alerts: [
        ...new Set([
          ...parsed.data.alerts,
          ...pricingAlerts(board.pricing, parsed.data),
        ]),
      ].slice(0, 12),
    };
    return { suggestion };
  } catch (error) {
    if (error instanceof AgentConfigurationError)
      return {
        suggestion: deterministic,
        note: "A classificação inteligente da Liza está sem chave configurada. Os valores abaixo são o cálculo determinístico do banco.",
      };
    return {
      suggestion: deterministic,
      note: "A Liza não conseguiu classificar agora. Os valores abaixo são o cálculo determinístico do banco.",
    };
  }
}
