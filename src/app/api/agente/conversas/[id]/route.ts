import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";
import { isUuid } from "@/lib/inventory/validation";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const access = await getAgentContext();
  if (access.status !== "ready")
    return NextResponse.json(
      { error: "Entre no sistema para acessar suas conversas." },
      { status: access.status === "unauthenticated" ? 401 : 403 },
    );
  const { id } = await params;
  if (!isUuid(id))
    return NextResponse.json({ error: "Conversa inválida." }, { status: 400 });

  const { data: session, error: sessionError } = await access.ctx.supabase
    .from("agent_sessions")
    .select("id,title")
    .eq("id", id)
    .maybeSingle();
  if (sessionError || !session)
    return NextResponse.json(
      { error: "Conversa não encontrada." },
      { status: 404 },
    );
  const { data: messages, error } = await access.ctx.supabase
    .from("agent_messages")
    .select("id,role,content,created_at")
    .eq("session_id", id)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error)
    return NextResponse.json(
      { error: "Não foi possível carregar as mensagens." },
      { status: 503 },
    );
  return NextResponse.json(
    { session, messages },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
