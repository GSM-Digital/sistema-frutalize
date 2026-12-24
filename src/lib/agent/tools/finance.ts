import type { Json } from "@/lib/inventory/types";
import {
  financeCorrectSchema,
  financeEntryReady,
  financeEntrySchema,
  type FinanceCorrectInput,
  type FinanceEntryInput,
} from "@/lib/finance/agent-entries";
import { toolError, type AgentContext } from "../context";

function asJson(value: unknown): Json {
  return value as Json;
}

export async function criarLancamentoFinanceiro(
  ctx: AgentContext,
  input: FinanceEntryInput,
) {
  const parsed = financeEntrySchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Confira os dados do lançamento." };
  if (!financeEntryReady(parsed.data))
    return {
      ok: false,
      error:
        "Faltam dados essenciais: categoria da saída e vencimento quando ainda não foi pago.",
    };
  const { data, error } = await ctx.supabase.rpc("finance_agent_create_entry", {
    p_data: asJson(parsed.data),
  });
  if (error) return toolError(error);
  return { ok: true as const, data };
}

export async function listarLancamentosFinanceiros(
  ctx: AgentContext,
  limite?: number,
) {
  const { data, error } = await ctx.supabase.rpc("finance_agent_list_recent", {
    p_limit: limite ?? 12,
  });
  if (error) return toolError(error);
  return { ok: true as const, data };
}

export async function corrigirLancamentoFinanceiro(
  ctx: AgentContext,
  input: FinanceCorrectInput,
) {
  const parsed = financeCorrectSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Confira os dados da correção." };
  const { data, error } = await ctx.supabase.rpc(
    "finance_agent_correct_entry",
    {
      p_data: asJson(parsed.data),
    },
  );
  if (error) return toolError(error);
  return { ok: true as const, data };
}
