import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import {
  APICallError,
  RetryError,
  wrapLanguageModel,
  type LanguageModel,
} from "ai";

export const providers = ["gemini", "claude", "openai", "groq"] as const;
export type AgentProvider = (typeof providers)[number];

// Padrões conferidos nos pacotes instalados. Troque com LLM_MODEL sem mexer nas tools.
export const defaultModels: Record<AgentProvider, string> = {
  gemini: "gemini-3.8-flash",
  claude: "claude-sonnet-5-5",
  openai: "gpt-5.4-mini",
  groq: "openai/gpt-oss-120b",
};

export const geminiFallbackModel = "gemini-3.5-flash-lite";
const geminiFirstRequestMs = 10_000;
const temporaryModelErrors = new Set([429, 502, 503, 504]);
const geminiFallbackStatuses = new Set([404, 429, 500, 502, 503, 504]);

export function modelErrorStatus(error: unknown) {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) ? cause.statusCode : undefined;
}

export function isGeminiFallbackError(error: unknown) {
  const status = modelErrorStatus(error);
  if (status != null && geminiFallbackStatuses.has(status)) return true;
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError")
      return true;
    if (/timeout|aborted|unavailable|not found/i.test(error.message))
      return true;
  }
  return false;
}

export function modelErrorMessage(error: unknown) {
  const status = modelErrorStatus(error);
  if (status === 429)
    return "O serviço atingiu um limite de uso. Aguarde um pouco e tente de novo.";
  if (status && temporaryModelErrors.has(status))
    return "O serviço de IA está temporariamente indisponível. Tente novamente em instantes.";
  return "Não foi possível concluir a resposta do assistente. Tente novamente.";
}

type StreamModel = Extract<LanguageModel, { specificationVersion: "v4" }>;

export function withGeminiFallback(
  primary: StreamModel,
  fallback: StreamModel,
  firstRequestMs = geminiFirstRequestMs,
) {
  let selected = primary;
  let accepted = false;

  async function withFallback<T>(
    params: { abortSignal?: AbortSignal },
    run: (model: StreamModel, signal?: AbortSignal) => PromiseLike<T>,
  ): Promise<T> {
    // Keep the model fixed after it has accepted any step in this turn.
    if (accepted || selected === fallback) return await run(selected);

    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), firstRequestMs);
    try {
      const response = await run(
        primary,
        params.abortSignal
          ? AbortSignal.any([params.abortSignal, deadline.signal])
          : deadline.signal,
      );
      accepted = true;
      return response;
    } catch (error) {
      if (
        params.abortSignal?.aborted ||
        (!deadline.signal.aborted && !isGeminiFallbackError(error))
      )
        throw error;
      selected = fallback;
      console.warn("[assistant] using Gemini fallback", {
        reason: deadline.signal.aborted ? "timeout" : modelErrorStatus(error),
      });
    } finally {
      clearTimeout(timer);
    }
    return await run(fallback);
  }

  return wrapLanguageModel({
    model: primary,
    middleware: {
      specificationVersion: "v4",
      async wrapGenerate({ params }) {
        return await withFallback(params, (model, abortSignal) =>
          model.doGenerate(abortSignal ? { ...params, abortSignal } : params),
        );
      },
      async wrapStream({ params }) {
        return await withFallback(params, (model, abortSignal) =>
          model.doStream(abortSignal ? { ...params, abortSignal } : params),
        );
      },
    },
  });
}

const keyNames: Record<AgentProvider, string> = {
  gemini: "GOOGLE_GENERATIVE_AI_API_KEY",
  claude: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  groq: "GROQ_API_KEY",
};

export class AgentConfigurationError extends Error {}

export function resolveProvider(
  env: Record<string, string | undefined> = process.env,
) {
  const raw = (env.LLM_PROVIDER ?? "gemini").trim().toLowerCase();
  if (!(providers as readonly string[]).includes(raw))
    throw new AgentConfigurationError(
      `LLM_PROVIDER inválido: use ${providers.join(", ")}.`,
    );
  const provider = raw as AgentProvider;
  const modelId = env.LLM_MODEL?.trim() || defaultModels[provider];
  const keyName = keyNames[provider];
  const apiKey = env[keyName]?.trim();
  return { provider, modelId, keyName, apiKey };
}

/** Cria o modelo configurado por env. Só roda no servidor. */
export function createAgentModel(
  env: Record<string, string | undefined> = process.env,
): { model: LanguageModel; provider: AgentProvider; modelId: string } {
  const { provider, modelId, keyName, apiKey } = resolveProvider(env);
  if (!apiKey)
    throw new AgentConfigurationError(`Configure ${keyName} no servidor.`);
  if (provider === "gemini") {
    const google = createGoogleGenerativeAI({ apiKey });
    const primary = google(modelId);
    const model =
      modelId !== geminiFallbackModel
        ? withGeminiFallback(primary, google(geminiFallbackModel))
        : primary;
    return { model, provider, modelId };
  }
  const model =
    provider === "claude"
      ? createAnthropic({ apiKey })(modelId)
      : provider === "openai"
        ? createOpenAI({ apiKey })(modelId)
        : createGroq({ apiKey })(modelId);
  return { model, provider, modelId };
}
