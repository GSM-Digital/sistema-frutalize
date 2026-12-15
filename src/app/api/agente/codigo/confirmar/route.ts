import { getAgentContext } from "@/lib/agent/access";
import { agentFlags } from "@/lib/agent/config";
import {
  publishRepositoryProposal,
  repositoryError,
} from "@/lib/agent/system-repository";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const access = await getAgentContext();
  const flags = agentFlags();
  if (
    access.status !== "ready" ||
    access.ctx.member.role !== "admin" ||
    !flags.enabled ||
    !flags.writeEnabled
  )
    return Response.json(
      { error: "Apenas administradores podem abrir propostas de código." },
      { status: 403, headers },
    );

  const body = await request.json().catch(() => null);
  if (typeof body?.proof !== "string" || body.proof.length > 120_000)
    return Response.json(
      { error: "Proposta inválida." },
      { status: 400, headers },
    );

  try {
    const url = await publishRepositoryProposal(body.proof, access.ctx.user.id);
    return Response.json({ url }, { headers });
  } catch (error) {
    return Response.json(
      { error: repositoryError(error) },
      { status: 409, headers },
    );
  }
}
