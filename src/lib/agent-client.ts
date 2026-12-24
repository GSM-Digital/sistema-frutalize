// Cliente do endpoint /api/agente. Mensagens com imagens usam multipart.
// O servidor responde com o stream SSE do AI SDK
// (UI message stream), conversa em X-Agent-Session. Ações que pedem
// confirmação chegam como saída de tool com { status:"pending", action_id, card }
// e são resolvidas em POST /api/agente/acoes/[id]/{confirmar,cancelar}.
// Anexos que não são imagens entram no texto como metadados.
import { formatBytes, resolveType, type FileLike } from "./attachments";
import { reminderDraft, type ReminderDraft } from "./agent/reminders";

export const UNAVAILABLE_MESSAGE =
  "O assistente ainda não está disponível neste ambiente.";

export type AgentCard = {
  title: string;
  lines: { label: string; value: string }[];
  needsPin: boolean;
  edits?: { path: string; before: string; after: string }[];
};
export type AgentAction = {
  key: string;
  actionId?: string;
  status: "pending" | "confirmed" | "cancelled" | "failed";
  card: AgentCard;
  error?: string;
  repositoryProof?: string;
};
export type AgentWireMessage = {
  id: string;
  role: "user" | "assistant";
  parts: { type: "text"; text: string }[];
};

export class AgentRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function friendlyError(status: number, serverMessage?: string) {
  if (status === 404 || status === 405) return UNAVAILABLE_MESSAGE;
  if (status >= 500) return serverMessage || UNAVAILABLE_MESSAGE;
  if (status === 401) return "Sua sessão expirou. Entre no sistema novamente.";
  if (status === 403)
    return serverMessage || "Seu acesso não permite usar o assistente.";
  if (status === 400)
    return serverMessage || "Não consegui entender a mensagem.";
  if (status === 413) return "A mensagem é grande demais.";
  if (status === 429)
    return "Muitas mensagens seguidas. Aguarde um instante e tente de novo.";
  return serverMessage || "Não foi possível falar com o assistente.";
}

async function errorFrom(response: Response) {
  let message: string | undefined;
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string") message = data.error;
  } catch {
    // corpo não JSON (ex.: HTML 404)
  }
  // 404 da rota ausente não traz JSON; 404 do flag traz "Assistente desativado."
  return new AgentRequestError(
    friendlyError(response.status, message),
    response.status,
  );
}

export function attachmentNote(files: readonly FileLike[]) {
  if (!files.length) return "";
  const list = files
    .map(
      (file) =>
        `${file.name} (${resolveType(file) || "arquivo"}, ${formatBytes(file.size)})`,
    )
    .join("; ");
  return `[Anexos selecionados pelo usuário, conteúdo não enviado: ${list}]`;
}

export function buildUserMessage(
  id: string,
  text: string,
  files: readonly FileLike[] = [],
): AgentWireMessage {
  const note = attachmentNote(files);
  const body = [text.trim(), note].filter(Boolean).join("\n\n");
  return { id, role: "user", parts: [{ type: "text", text: body }] };
}

/** Parser incremental de SSE: chame push() com cada pedaço de texto. */
export function createSseParser(onData: (data: string) => void) {
  let buffer = "";
  const flush = (block: string) => {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data) onData(data);
  };
  return {
    push(chunk: string) {
      buffer += chunk;
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      blocks.forEach(flush);
    },
    end() {
      if (buffer.trim()) flush(buffer);
      buffer = "";
    },
  };
}

type Handlers = {
  onSession?: (sessionId: string) => void;
  onText?: (fullText: string) => void;
  onAction?: (action: AgentAction) => void;
  onReminder?: (key: string, draft: ReminderDraft) => void;
};

function toAction(toolCallId: string, output: unknown): AgentAction | null {
  if (!output || typeof output !== "object") return null;
  const value = output as Record<string, unknown>;
  const card = value.card as AgentCard | undefined;
  if (!card || typeof card.title !== "string" || !Array.isArray(card.lines))
    return null;
  const status = ["pending", "confirmed", "cancelled", "failed"].includes(
    String(value.status),
  )
    ? (value.status as AgentAction["status"])
    : "failed";
  return {
    key: typeof value.action_id === "string" ? value.action_id : toolCallId,
    actionId: typeof value.action_id === "string" ? value.action_id : undefined,
    status,
    card: {
      title: card.title,
      lines: card.lines,
      needsPin: Boolean(card.needsPin),
      ...(Array.isArray(card.edits) && { edits: card.edits }),
    },
    error: typeof value.error === "string" ? value.error : undefined,
    ...(typeof value.repository_proof === "string" && {
      repositoryProof: value.repository_proof,
    }),
  };
}

export async function publishCodeDraft(proof: string) {
  const response = await fetch("/api/agente/codigo/confirmar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proof }),
  });
  const result = await response.json().catch(() => null);
  if (
    !response.ok ||
    typeof result?.url !== "string" ||
    !/^https:\/\/github\.com\/GSM-Digital\/sistema-frutalize\/pull\/\d+$/.test(
      result.url,
    )
  )
    throw new Error(
      typeof result?.error === "string"
        ? result.error
        : "Não foi possível abrir o pull request.",
    );
  return result.url as string;
}

/** Interpreta um evento (JSON) do stream. Devolve o texto acumulado atualizado. */
export function applyStreamEvent(
  raw: string,
  state: { text: string; hasAction: boolean },
  handlers: Handlers = {},
) {
  if (raw === "[DONE]") return;
  let event: Record<string, unknown> | null;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }
  if (!event || typeof event !== "object") return;
  if (event.type === "text-delta" && typeof event.delta === "string") {
    state.text += event.delta;
    handlers.onText?.(state.text);
  } else if (event.type === "tool-output-available") {
    const key = String(event.toolCallId ?? "");
    const output = event.output as { reminder_draft?: unknown } | undefined;
    if (output?.reminder_draft) {
      const parsed = reminderDraft.safeParse(output.reminder_draft);
      if (parsed.success) {
        state.hasAction = true;
        handlers.onReminder?.(key, parsed.data);
      }
      return;
    }
    const action = toAction(key, event.output);
    if (action) {
      state.hasAction = true;
      handlers.onAction?.(action);
    }
  } else if (event.type === "error") {
    const message =
      typeof event.errorText === "string" ? event.errorText : undefined;
    throw new AgentRequestError(friendlyError(500, message), 500);
  }
}

export async function sendAgentMessage(
  input: {
    messages: AgentWireMessage[];
    images?: readonly File[];
    documents?: readonly File[];
    sessionId?: string | null;
    signal?: AbortSignal;
  },
  handlers: Handlers = {},
  fetchImpl: typeof fetch = fetch,
) {
  const payload = {
    messages: input.messages.slice(
      input.images?.length || input.documents?.length ? -1 : -20,
    ),
    sessionId: input.sessionId ?? null,
  };
  let body: BodyInit = JSON.stringify(payload);
  let headers: HeadersInit | undefined = { "Content-Type": "application/json" };
  if (input.images?.length || input.documents?.length) {
    const form = new FormData();
    form.set("conversation", JSON.stringify(payload));
    for (const image of input.images ?? [])
      form.append(
        "image",
        image.slice(0, image.size, resolveType(image)),
        image.name,
      );
    for (const document of input.documents ?? [])
      form.append(
        "document",
        document.slice(
          0,
          document.size,
          resolveType(document) || document.type,
        ),
        document.name,
      );
    body = form;
    headers = undefined;
  }

  let response: Response;
  try {
    response = await fetchImpl("/api/agente", {
      method: "POST",
      headers,
      body,
      signal: input.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new AgentRequestError(
      "Sem conexão com o assistente. Verifique a internet e tente de novo.",
      0,
    );
  }
  if (!response.ok) throw await errorFrom(response);
  const sessionId =
    response.headers.get("X-Agent-Session") ?? input.sessionId ?? null;
  if (sessionId) handlers.onSession?.(sessionId);
  if (
    !response.body ||
    !response.headers.get("Content-Type")?.includes("text/event-stream")
  )
    throw new AgentRequestError(UNAVAILABLE_MESSAGE, 502);

  const state = { text: "", hasAction: false };
  let finished = false;
  const parser = createSseParser((data) => {
    if (data === "[DONE]") finished = true;
    else applyStreamEvent(data, state, handlers);
  });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.end();
    if (!finished) throw new Error("Stream incompleto");
  } catch (error) {
    if (input.signal?.aborted || error instanceof AgentRequestError)
      throw error;
    throw new AgentRequestError(
      "A resposta foi interrompida. Tente novamente.",
      0,
    );
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!state.text.trim() && !state.hasAction)
    throw new AgentRequestError(
      "O assistente não retornou uma resposta. Tente enviar a pergunta novamente.",
      502,
    );
  return { sessionId, text: state.text };
}

export type ActionOutcome = {
  ok: boolean;
  status: AgentAction["status"];
  error?: string;
};

async function resolveAction(
  id: string,
  verb: "confirmar" | "cancelar",
  body: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<ActionOutcome> {
  let response: Response;
  try {
    response = await fetchImpl(
      `/api/agente/acoes/${encodeURIComponent(id)}/${verb}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  } catch {
    return {
      ok: false,
      status: "pending",
      error: "Sem conexão. Tente de novo.",
    };
  }
  // 422 traz o resultado da ação ({ok:false,status,error}); demais erros são HTTP.
  if (!response.ok && response.status !== 422) {
    const error = await errorFrom(response);
    return { ok: false, status: "pending", error: error.message };
  }
  const data = (await response
    .json()
    .catch(() => ({}))) as Partial<ActionOutcome>;
  return {
    ok: Boolean(data.ok),
    status:
      data.status ??
      (data.ok ? (verb === "confirmar" ? "confirmed" : "cancelled") : "failed"),
    error: typeof data.error === "string" ? data.error : undefined,
  };
}

export const confirmAction = (
  id: string,
  pin?: string,
  fetchImpl: typeof fetch = fetch,
) => resolveAction(id, "confirmar", pin ? { pin } : {}, fetchImpl);

export const cancelAction = (
  id: string,
  reason?: string,
  fetchImpl: typeof fetch = fetch,
) => resolveAction(id, "cancelar", reason ? { reason } : {}, fetchImpl);
