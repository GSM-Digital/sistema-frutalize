import {
  createUIMessageStream,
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
import {
  AgentInputError,
  prepareModelHistory,
  readAgentInput,
} from "@/lib/agent/message-input";
import {
  AgentConfigurationError,
  createAgentModel,
  defaultModels,
  modelErrorMessage,
  modelErrorStatus,
} from "@/lib/agent/provider";
import { personalProfileReply } from "@/lib/agent/personal-profile";
import { ensureSession, saveMessage } from "@/lib/agent/sessions";
import { storeFinanceAttachments } from "@/lib/agent/finance-attachments";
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

  const profileReply =
    input.images.length || input.documents.length
      ? null
      : personalProfileReply(input.text, access.ownProfile);
  if (profileReply) {
    const sessionId = await ensureSession(access.ctx);
    await saveMessage(access.ctx, sessionId, "user", {
      text: input.text,
      localOnly: true,
    });
    await saveMessage(access.ctx, sessionId, "assistant", {
      text: profileReply,
      localOnly: true,
    });
    const id = crypto.randomUUID();
    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute({ writer }) {
          writer.write({ type: "text-start", id });
          writer.write({ type: "text-delta", id, delta: profileReply });
          writer.write({ type: "text-end", id });
        },
      }),
      headers: { ...noStore, "X-Agent-Session": sessionId },
    });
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
  const stored =
    ctx.member.role === "admin"
      ? await storeFinanceAttachments(
          ctx,
          input.files.filter((file) =>
            [
              "image/jpeg",
              "image/png",
              "image/webp",
              "application/pdf",
            ].includes(file.type),
          ),
        )
      : [];
  const { history, text } = prepareModelHistory(
    previous.data.reverse(),
    input.text ||
      "Descreva o comprovante que enviei e diga como pode ajudar no Financeiro.",
  );
  const imageParts = await Promise.all(
    input.images.map(async (file) => ({
      type: "image" as const,
      image: new Uint8Array(await file.arrayBuffer()),
      mediaType: file.type,
    })),
  );
  const documentParts = await Promise.all(
    input.documents.map(async (file) => ({
      type: "file" as const,
      data: new Uint8Array(await file.arrayBuffer()),
      mediaType: "application/pdf",
      filename: file.name,
    })),
  );
  const attachmentNote = stored.length
    ? `Comprovantes armazenados (use estes attachment_ids ao lançar): ${stored
        .map((file) => `${file.name}=${file.id}`)
        .join("; ")}.`
    : "";
  const currentMessage: ModelMessage = {
    role: "user",
    content: [
      {
        type: "text",
        text: [text, attachmentNote].filter(Boolean).join("\n\n"),
      },
      ...imageParts,
      ...documentParts,
    ],
  };
  const imageNote = input.files.length
    ? `Arquivos enviados: ${input.files.map((file) => file.name.replace(/[\r\n]/g, " ").slice(0, 120)).join(", ")}.`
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
    messages: [...history, currentMessage],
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
