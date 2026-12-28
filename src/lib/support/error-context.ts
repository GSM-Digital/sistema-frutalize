import type { Json } from "@/lib/inventory/types";

export const supportSourcePathPattern =
  /^\/(dashboard|terminal|gestao|portal|login|primeiro-acesso|convite|suporte|visualizar)(\/[a-zA-Z0-9._-]+)*\/?$/;

const secretKey =
  /(password|senha|token|secret|authorization|cookie|pin_hash|service_role)/i;

export type SupportErrorContext = {
  kind: "error_report";
  action: string;
  error_message: string;
  error_code?: string;
  path: string;
  occurred_at: string;
  user_agent?: string;
  viewport?: string;
  actor?: {
    id?: string;
    name?: string;
    email?: string;
    role?: string;
  };
  details?: Json;
};

export function isSupportSourcePath(value: string) {
  return value.length <= 500 && supportSourcePathPattern.test(value);
}

export function sanitizeSupportValue(value: unknown, depth = 0): Json {
  if (depth > 5) return "[conteúdo omitido]";
  if (value == null) return null;
  if (typeof value === "boolean" || typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") return value.slice(0, 500);
  if (Array.isArray(value))
    return value
      .slice(0, 20)
      .map((item) => sanitizeSupportValue(item, depth + 1));
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).slice(
      0,
      40,
    );
    const result: Record<string, Json> = {};
    for (const [key, item] of entries) {
      if (secretKey.test(key)) continue;
      result[key.slice(0, 80)] = sanitizeSupportValue(item, depth + 1);
    }
    return result;
  }
  return String(value).slice(0, 200);
}

export function parseSupportErrorContext(
  raw: unknown,
): SupportErrorContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const errorMessage = String(input.error_message ?? input.errorMessage ?? "")
    .trim()
    .slice(0, 500);
  if (!errorMessage) return null;
  const path = String(input.path ?? "")
    .trim()
    .slice(0, 500);
  const action = String(input.action ?? "ação não identificada")
    .trim()
    .slice(0, 160);
  const occurredAt = String(input.occurred_at ?? input.occurredAt ?? "")
    .trim()
    .slice(0, 40);
  const context: SupportErrorContext = {
    kind: "error_report",
    action: action || "ação não identificada",
    error_message: errorMessage,
    path: path || "/",
    occurred_at: occurredAt || new Date().toISOString(),
  };
  const errorCode = String(input.error_code ?? input.errorCode ?? "")
    .trim()
    .slice(0, 80);
  if (errorCode) context.error_code = errorCode;
  const userAgent = String(input.user_agent ?? input.userAgent ?? "")
    .trim()
    .slice(0, 300);
  if (userAgent) context.user_agent = userAgent;
  const viewport = String(input.viewport ?? "")
    .trim()
    .slice(0, 40);
  if (viewport) context.viewport = viewport;
  if (input.actor && typeof input.actor === "object") {
    const actor = input.actor as Record<string, unknown>;
    context.actor = {
      id: String(actor.id ?? "").slice(0, 80) || undefined,
      name: String(actor.name ?? "").slice(0, 120) || undefined,
      email: String(actor.email ?? "").slice(0, 254) || undefined,
      role: String(actor.role ?? "").slice(0, 40) || undefined,
    };
  }
  if ("details" in input) context.details = sanitizeSupportValue(input.details);
  return context;
}

export function buildErrorReportDescription(
  context: SupportErrorContext,
  comment = "",
) {
  const lines = [
    "Relato automático de erro",
    `Ação: ${context.action}`,
    `Mensagem: ${context.error_message}`,
    `Tela: ${context.path}`,
    `Horário: ${context.occurred_at}`,
  ];
  if (context.error_code) lines.push(`Código: ${context.error_code}`);
  const note = comment.trim();
  if (note) lines.push("", "Comentário:", note);
  return lines.join("\n").slice(0, 4000);
}

export function formatSupportErrorContext(context: unknown) {
  try {
    return JSON.stringify(context, null, 2);
  } catch {
    return String(context);
  }
}
