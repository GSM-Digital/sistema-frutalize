import type { AgentActionOutcome } from "./database-types";
import { toolError, type AgentContext } from "./context";

/**
 * Executa uma proposta pendente. Chamado só por clique humano, nunca pelo modelo.
 * A RPC usa o request_id salvo (idempotente) e marca channel='agent' na auditoria.
 * O PIN, quando exigido (preparo), vem do modal da UI e não passa pelo modelo.
 */
export async function confirmAgentAction(
  ctx: Pick<AgentContext, "supabase">,
  actionId: string,
  pin?: string | null,
): Promise<AgentActionOutcome> {
  const { data, error } = await ctx.supabase.rpc("agent_confirm_action", {
    p_action_id: actionId,
    p_pin: pin ?? null,
  });
  if (error) return { ...toolError(error), status: "failed" };
  return data as unknown as AgentActionOutcome;
}

/** Cancela sem chamar o modelo; o cancelamento fica registrado em agent_actions. */
export async function cancelAgentAction(
  ctx: Pick<AgentContext, "supabase">,
  actionId: string,
  reason?: string | null,
): Promise<AgentActionOutcome> {
  const { data, error } = await ctx.supabase.rpc("agent_cancel_action", {
    p_action_id: actionId,
    p_reason: reason ?? null,
  });
  if (error) return { ...toolError(error), status: "failed" };
  return data as unknown as AgentActionOutcome;
}
