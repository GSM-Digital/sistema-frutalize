import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";
import { cancelAgentAction } from "@/lib/agent/confirm-action";
import { isUuid } from "@/lib/inventory/validation";

const noStore = { "Cache-Control": "private, no-store" };

/** Cancela sem chamar o modelo. Fica registrado em agent_actions. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!isUuid(id))
    return NextResponse.json(
      { error: "Proposta inválida." },
      { status: 400, headers: noStore },
    );
  const access = await getAgentContext();
  if (access.status !== "ready")
    return NextResponse.json(
      { error: "Seu acesso não permite esta ação." },
      { status: 403, headers: noStore },
    );
  let reason: string | null = null;
  try {
    const body = (await request.json()) as { reason?: unknown };
    if (typeof body.reason === "string") reason = body.reason.slice(0, 1000);
  } catch {
    // corpo vazio: cancelamento sem motivo
  }
  const outcome = await cancelAgentAction(access.ctx, id, reason);
  return NextResponse.json(outcome, {
    status: outcome.ok ? 200 : 422,
    headers: noStore,
  });
}
