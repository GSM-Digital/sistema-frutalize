import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";
import {
  AGENT_HISTORY_LIMIT,
  AGENT_MAX_STEPS,
  agentFlags,
} from "@/lib/agent/config";
import {
  AgentConfigurationError,
  createAgentModel,
  defaultModels,
} from "@/lib/agent/provider";
import { ensureSession, saveMessage } from "@/lib/agent/sessions";
import { agentName, buildSystemPrompt } from "@/lib/agent/system-prompt";
import { buildAgentTools } from "@/lib/agent/tools";
import type { Json } from "@/lib/inventory/types";

export const maxDuration = 60;

const noStore = { "Cache-Control": "private, no-store" };

function textOf(message: UIMessage | undefined) {
  return (message?.parts ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
}

export async function POST(request: Request) {
  const flags = agentFlags();
  if (!flags.enabled)
    return NextResponse.json(
      { error: "Assistente desativado." },
      { status: 404, headers: noStore },
    );

  const access = await getAgentContext();
  if (access.status === "unauthenticated")
    return NextResponse.json(
      { error: "Entre no sistema." },
      { status: 401, headers: noStore },
    );
  if (access.status !== "ready")
    return NextResponse.json(
      { error: "Seu acesso não permite usar o assistente." },
      { status: 403, headers: noStore },
    );

  let body: { messages?: UIMessage[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Requisição inválida." },
      { status: 400, headers: noStore },
    );
  }
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(-AGENT_HISTORY_LIMIT)
    : [];
  const last = messages.at(-1);
  if (
    !last ||
    last.role !== "user" ||
    !textOf(last) ||
    JSON.stringify(messages).length > 200_000
  )
    return NextResponse.json(
      { error: "Mensagem inválida." },
      { status: 400, headers: noStore },
    );

  let agent;
  try {
    agent = createAgentModel();
  } catch (error) {
    if (error instanceof AgentConfigurationError)
      return NextResponse.json(
        { error: error.message },
        { status: 503, headers: noStore },
      );
    throw error;
  }

  const sessionId = await ensureSession(access.ctx);
  const ctx = { ...access.ctx, sessionId };
  const previous = await ctx.supabase
    .from("agent_messages")
    .select("id,role,content")
    .eq("session_id", sessionId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .limit(AGENT_HISTORY_LIMIT - 1);
  if (previous.error)
    return NextResponse.json(
      { error: "Não foi possível carregar o histórico." },
      { status: 503, headers: noStore },
    );
  const modelMessages: UIMessage[] = previous.data.reverse().map((message) => ({
    id: message.id,
    role: message.role as "user" | "assistant",
    parts: [
      {
        type: "text",
        text: String((message.content as { text?: string }).text ?? ""),
      },
    ],
  }));
  modelMessages.push(last);
  await saveMessage(ctx, sessionId, "user", { text: textOf(last) });

  const tools = buildAgentTools(ctx, flags);
  const result = streamText({
    model: agent.model,
    providerOptions:
      agent.provider === "gemini" && agent.modelId === defaultModels.gemini
        ? { google: { thinkingConfig: { thinkingLevel: "low" } } }
        : undefined,
    instructions: buildSystemPrompt({
      name: agentName(),
      userName: ctx.member.display_name,
      role: ctx.member.role,
      requireConfirmation: flags.requireConfirmation,
      writeEnabled: flags.writeEnabled,
      privateBrainAvailable: "consultar_cerebro" in tools,
      repositoryChangesAvailable: "propor_mudanca_codigo" in tools,
      today: new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        dateStyle: "full",
      }).format(new Date()),
    }),
    messages: await convertToModelMessages(modelMessages),
    tools,
    stopWhen: isStepCount(AGENT_MAX_STEPS),
    onEnd: async ({ text }) => {
      if (text.trim())
        await saveMessage(ctx, sessionId, "assistant", { text } as Json);
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
    headers: { ...noStore, "X-Agent-Session": sessionId },
  });
}
