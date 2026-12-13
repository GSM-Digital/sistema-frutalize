import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export const providers = ["gemini", "claude", "openai", "groq"] as const;
export type AgentProvider = (typeof providers)[number];

// Padrões conferidos nos pacotes instalados. Troque com LLM_MODEL sem mexer nas tools.
export const defaultModels: Record<AgentProvider, string> = {
  gemini: "gemini-3.8-flash",
  claude: "claude-sonnet-5-5",
  openai: "gpt-5.4-mini",
  groq: "openai/gpt-oss-120b",
};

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
  const model =
    provider === "gemini"
      ? createGoogleGenerativeAI({ apiKey })(modelId)
      : provider === "claude"
        ? createAnthropic({ apiKey })(modelId)
        : provider === "openai"
          ? createOpenAI({ apiKey })(modelId)
          : createGroq({ apiKey })(modelId);
  return { model, provider, modelId };
}
