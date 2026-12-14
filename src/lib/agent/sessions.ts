import type { Json } from "@/lib/inventory/types";
import type { AgentContext } from "./context";

export async function ensureSession(
  ctx: Pick<AgentContext, "supabase" | "user">,
) {
  const existing = await ctx.supabase
    .from("agent_sessions")
    .select("id")
    .eq("user_id", ctx.user.id)
    .maybeSingle();
  if (existing.error) throw new Error("Não foi possível abrir a conversa.");
  if (existing.data) return existing.data.id;
  const { data, error } = await ctx.supabase
    .from("agent_sessions")
    .insert({ title: "Conversa com o assistente" })
    .select("id")
    .single();
  if (data) return data.id;
  // Duas primeiras mensagens simultâneas: a chave única escolhe a vencedora.
  if (error?.code === "23505") {
    const retry = await ctx.supabase
      .from("agent_sessions")
      .select("id")
      .eq("user_id", ctx.user.id)
      .single();
    if (retry.data) return retry.data.id;
  }
  throw new Error("Não foi possível abrir a conversa.");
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
