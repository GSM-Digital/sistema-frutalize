import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";
import { confirmAgentAction } from "@/lib/agent/confirm-action";
import { productionTerminalPaused } from "@/lib/production/status";
import { isUuid } from "@/lib/inventory/validation";

const noStore = { "Cache-Control": "private, no-store" };

/** Clique humano em Confirmar. O PIN (preparo) vem do modal, nunca do modelo. */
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
  let pin: string | null = null;
  try {
    const body = (await request.json()) as { pin?: unknown };
    if (typeof body.pin === "string") pin = body.pin;
  } catch {
    // corpo vazio: ação sem PIN
  }
  if (pin !== null && productionTerminalPaused)
    return NextResponse.json(
      {
        error:
          "O preparo pelo Assistente está em pausa. Abra a Esteira de produção.",
      },
      { status: 409, headers: noStore },
    );
  if (pin !== null && !/^[0-9]{4}$/.test(pin))
    return NextResponse.json(
      { error: "PIN inválido." },
      { status: 400, headers: noStore },
    );
  const outcome = await confirmAgentAction(access.ctx, id, pin);
  return NextResponse.json(outcome, {
    status: outcome.ok ? 200 : 422,
    headers: noStore,
  });
}
