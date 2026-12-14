import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";

const pageSize = 80;
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const access = await getAgentContext();
  if (access.status !== "ready")
    return NextResponse.json(
      { error: "Entre no sistema para acessar sua conversa." },
      {
        status: access.status === "unauthenticated" ? 401 : 403,
        headers: noStore,
      },
    );

  const before = new URL(request.url).searchParams.get("before");
  if (before && (Number.isNaN(Date.parse(before)) || before.length > 40))
    return NextResponse.json(
      { error: "Data inválida." },
      { status: 400, headers: noStore },
    );

  const { data: session, error: sessionError } = await access.ctx.supabase
    .from("agent_sessions")
    .select("id")
    .eq("user_id", access.ctx.user.id)
    .maybeSingle();
  if (sessionError)
    return NextResponse.json(
      { error: "Não foi possível abrir a conversa." },
      { status: 503, headers: noStore },
    );
  if (!session)
    return NextResponse.json(
      { sessionId: null, messages: [], hasMore: false },
      { headers: noStore },
    );

  let query = access.ctx.supabase
    .from("agent_messages")
    .select("id,role,content,created_at")
    .eq("session_id", session.id)
    .order("created_at", { ascending: false })
    .limit(pageSize + 1);
  if (before) query = query.lt("created_at", before);
  const { data, error } = await query;
  if (error)
    return NextResponse.json(
      { error: "Não foi possível carregar as mensagens." },
      { status: 503, headers: noStore },
    );
  const hasMore = data.length > pageSize;
  const messages = data.slice(0, pageSize).reverse();
  return NextResponse.json(
    {
      sessionId: session.id,
      messages,
      hasMore,
      nextBefore: hasMore ? messages[0]?.created_at : null,
    },
    { headers: noStore },
  );
}
