import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/inventory/types";

export type AgentRole = "admin" | "manager" | "collaborator";

/**
 * Contexto de execução das tools. O cliente Supabase é sempre o da sessão do
 * usuário autenticado (nunca service_role), então RLS e papéis valem aqui.
 */
export type AgentContext = {
  supabase: SupabaseClient<Database>;
  user: { id: string };
  member: { role: AgentRole; display_name: string };
  sessionId: string | null;
};

export type ToolResult<T> =
  { ok: true; data: T } | { ok: false; error: string };

export function toolError(
  error: { code?: string; message?: string } | null | undefined,
) {
  if (error?.code === "42501")
    return {
      ok: false as const,
      error: "Seu acesso não permite esta consulta ou ação.",
    };
  if (
    error?.code === "P0001" ||
    error?.code === "23514" ||
    error?.code === "23505"
  )
    return { ok: false as const, error: error.message ?? "Dados inválidos." };
  return {
    ok: false as const,
    error: "Não foi possível consultar o sistema agora.",
  };
}
