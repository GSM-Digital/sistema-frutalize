import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { AgentContext, AgentRole } from "./context";

/**
 * Contexto do agente a partir da sessão Supabase por cookie (Next.js).
 * Sem redirect: rotas de API devolvem 401/403. Nunca usa service_role.
 */
export async function getAgentContext(): Promise<
  | { status: "ready"; ctx: Omit<AgentContext, "sessionId"> }
  | { status: "unauthenticated" | "forbidden" | "configuration" }
> {
  if (!isSupabaseConfigured()) return { status: "configuration" };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { status: "unauthenticated" };
  const { data: member } = await supabase
    .from("staff_members")
    .select("active, role, display_name, onboarding_completed_at")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (!member?.active || !member.onboarding_completed_at)
    return { status: "forbidden" };
  return {
    status: "ready",
    ctx: {
      supabase,
      user: { id: data.user.id },
      member: {
        role: member.role as AgentRole,
        display_name: member.display_name,
      },
    },
  };
}
