import type { ModelMessage } from "ai";
import type { Json } from "../inventory/types";
import {
  isAnalysisImage,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  MAX_IMAGE_BYTES,
  resolveType,
} from "../attachments";
import { AGENT_HISTORY_LIMIT } from "./config";

const MAX_MESSAGE_JSON_LENGTH = 200_000;

export function prepareModelHistory(
  recentMessages: readonly { role: string; content: Json }[],
  latest: string,
) {
  const messages: ModelMessage[] = recentMessages.flatMap(
    ({ role, content }) => {
      if (role !== "user" && role !== "assistant") return [];
      const text =
        content && typeof content === "object" && !Array.isArray(content)
          ? content.localOnly === true
            ? null
            : content.text
          : null;
      return typeof text === "string" && text.trim()
        ? [{ role, content: text }]
        : [];
    },
  );
  const answeredThrough = messages.findLastIndex(
    ({ role }) => role === "assistant",
  );
  const unanswered = messages.slice(answeredThrough + 1);
  return {
    history: messages.slice(0, answeredThrough + 1),
    text: unanswered.length
      ? `Mensagens anteriores sem resposta (contexto):\n${JSON.stringify(unanswered.map(({ content }) => content))}\n\nMensagem atual a responder:\n${latest}`
      : latest,
  };
}

export class AgentInputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

type WireBody = {
  messages?: {
    id?: unknown;
    role?: unknown;
    parts?: { type?: unknown; text?: unknown }[];
  }[];
};

export async function readAgentInput(request: Request) {
  let body: WireBody | null;
  let uploads: FormDataEntryValue[] = [];
  try {
    if (
      request.headers.get("content-type")?.startsWith("multipart/form-data")
    ) {
      const form = await request.formData();
      const conversation = form.get("conversation");
      if (
        typeof conversation !== "string" ||
        conversation.length > MAX_MESSAGE_JSON_LENGTH
      )
        throw new Error();
      body = JSON.parse(conversation);
      uploads = [...form.getAll("image"), ...form.getAll("document")];
    } else {
      body = await request.json();
    }
  } catch {
    throw new AgentInputError("Requisição inválida.");
  }

  const messages = Array.isArray(body?.messages)
    ? body.messages.slice(-AGENT_HISTORY_LIMIT)
    : [];
  const message = messages.at(-1);
  if (
    message?.role !== "user" ||
    typeof message.id !== "string" ||
    !message.id ||
    message.id.length > 120 ||
    JSON.stringify(messages).length > MAX_MESSAGE_JSON_LENGTH ||
    !Array.isArray(message.parts) ||
    message.parts.some(
      (part) => part?.type !== "text" || typeof part.text !== "string",
    )
  )
    throw new AgentInputError("Mensagem inválida.");

  const text = message.parts
    .map((part) => part.text as string)
    .join("")
    .trim();
  if (
    (!text && !uploads.length) ||
    new TextEncoder().encode(text).length > 40_000
  )
    throw new AgentInputError("Mensagem inválida.");

  if (uploads.length > MAX_ATTACHMENTS)
    throw new AgentInputError(
      `Envie até ${MAX_ATTACHMENTS} arquivos por mensagem.`,
      413,
    );
  const files = uploads.map((file) => {
    if (typeof file === "string" || !file.size)
      throw new AgentInputError("Arquivo inválido.", 415);
    const type = resolveType(file);
    if (!isAnalysisImage(type) && type !== "application/pdf")
      throw new AgentInputError(
        "Use imagens em PNG, JPEG, WebP, HEIC ou HEIF, ou PDF.",
        415,
      );
    return file;
  });
  const images = files.filter((file) => isAnalysisImage(resolveType(file)));
  const documents = files.filter(
    (file) => resolveType(file) === "application/pdf",
  );
  if (images.reduce((total, file) => total + file.size, 0) > MAX_IMAGE_BYTES)
    throw new AgentInputError(
      "As imagens podem somar até 4 MB por mensagem.",
      413,
    );
  if (documents.some((file) => file.size > MAX_ATTACHMENT_BYTES))
    throw new AgentInputError("O PDF pode ter até 10 MB.", 413);

  return { text, images, documents, files };
}
