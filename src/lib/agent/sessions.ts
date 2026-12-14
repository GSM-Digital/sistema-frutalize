import type { Json } from "@/lib/inventory/types";
import type { AgentContext } from "./context";

export async function ensureSession(
  ctx: Pick<AgentContext, "supabase" | "user">,
  sessionId: string | null,
  title: string,
) {
  if (sessionId) {
    const { data } = await ctx.supabase
      .from("agent_sessions")
      .select("id")
      .eq("id", sessionId)
      .maybeSingle();
    if (data) return sessionId;
  }
  const { data, error } = await ctx.supabase
    .from("agent_sessions")
    .insert({ title: title.trim().slice(0, 120) || "Nova conversa" })
    .select("id")
    .single();
  if (error || !data) throw new Error("Não foi possível abrir a conversa.");
  return (data as { id: string }).id;
}

export async function saveMessage(
  ctx: Pick<AgentContext, "supabase">,
  sessionId: string,
  role: "user" | "assistant",
  content: Json,
) {
  const { error } = await ctx.supabase
    .from("agent_messages")
    .insert({ session_id: sessionId, role, content });
  if (error) throw new Error("Não foi possível salvar a mensagem.");
  await ctx.supabase
    .from("agent_sessions")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", sessionId);
}
