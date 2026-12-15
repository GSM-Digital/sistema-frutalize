import {
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type ModelMessage,
} from "ai";
import { NextResponse } from "next/server";
import { getAgentContext } from "@/lib/agent/access";
import {
  AGENT_HISTORY_LIMIT,
  AGENT_MAX_STEPS,
  agentFlags,
} from "@/lib/agent/config";
import { AgentInputError, readAgentInput } from "@/lib/agent/message-input";
import {
  AgentConfigurationError,
  createAgentModel,
  defaultModels,
  modelErrorMessage,
  modelErrorStatus,
} from "@/lib/agent/provider";
import { ensureSession, saveMessage } from "@/lib/agent/sessions";
import { agentName, buildSystemPrompt } from "@/lib/agent/system-prompt";
import { buildAgentTools } from "@/lib/agent/tools";
import type { Json } from "@/lib/inventory/types";

export const maxDuration = 60;

const noStore = { "Cache-Control": "private, no-store" };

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

  let input;
  try {
    input = await readAgentInput(request);
  } catch (error) {
    if (!(error instanceof AgentInputError)) throw error;
    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers: noStore },
    );
  }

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
  const modelMessages: ModelMessage[] = previous.data
    .reverse()
    .map((message) => ({
      role: message.role as "user" | "assistant",
      content: String((message.content as { text?: string }).text ?? ""),
    }));
  const imageParts = await Promise.all(
    input.images.map(async (file) => ({
      type: "image" as const,
      image: new Uint8Array(await file.arrayBuffer()),
      mediaType: file.type,
    })),
  );
  modelMessages.push({
    role: "user",
    content: [
      {
        type: "text",
        text:
          input.text || "Descreva a imagem que enviei e diga como pode ajudar.",
      },
      ...imageParts,
    ],
  });
  const imageNote = input.images.length
    ? `Imagens enviadas: ${input.images.map((file) => file.name.replace(/[\r\n]/g, " ").slice(0, 120)).join(", ")}.`
    : "";
  await saveMessage(ctx, sessionId, "user", {
    text: [input.text, imageNote].filter(Boolean).join("\n\n"),
  });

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
        timeStyle: "short",
      }).format(new Date()),
    }),
    messages: modelMessages,
    tools,
    stopWhen: isStepCount(AGENT_MAX_STEPS),
    onError: ({ error }) => {
      console.error("[assistant] stream failed", {
        provider: agent.provider,
        model: agent.modelId,
        status: modelErrorStatus(error),
        name: error instanceof Error ? error.name : "Unknown",
      });
    },
    onEnd: async ({ text }) => {
      if (text.trim())
        await saveMessage(ctx, sessionId, "assistant", { text } as Json);
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: modelErrorMessage,
    }),
    headers: { ...noStore, "X-Agent-Session": sessionId },
  });
}
