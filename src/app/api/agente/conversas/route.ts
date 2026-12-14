import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";

export async function GET() {
  const access = await getAgentContext();
  if (access.status !== "ready")
    return NextResponse.json(
      { error: "Entre no sistema para acessar suas conversas." },
      { status: access.status === "unauthenticated" ? 401 : 403 },
    );

  const { data, error } = await access.ctx.supabase
    .from("agent_sessions")
    .select("id,title,updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error)
    return NextResponse.json(
      { error: "Não foi possível carregar as conversas." },
      { status: 503 },
    );
  return NextResponse.json(
    { sessions: data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
