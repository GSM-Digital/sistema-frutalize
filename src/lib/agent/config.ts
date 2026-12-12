// Feature flags do agente. Ausente = padrão de cada flag.
function flag(value: string | undefined, fallback: boolean) {
  if (value === undefined || value.trim() === "") return fallback;
  return ["1", "true", "yes", "on", "sim"].includes(value.trim().toLowerCase());
}

export function agentFlags(
  env: Record<string, string | undefined> = process.env,
) {
  return {
    /** Liga a rota /api/agente. Padrão: ligado. */
    enabled: flag(env.AGENT_ENABLED, true),
    /** Expõe ao modelo as tools de escrita. Padrão: ligado. */
    writeEnabled: flag(env.AGENT_WRITE_ENABLED, true),
    /**
     * Padrão false (modo livre, um único usuário testando): escrita executa
     * direto, com auditoria. true: cria propostas pendentes com Confirmar/Cancelar.
     * Preparo sempre espera o PIN digitado na tela, nos dois modos.
     */
    requireConfirmation: flag(env.AGENT_REQUIRE_CONFIRMATION, false),
  };
}

/** Limite de passos (chamadas de tool + respostas) por turno de conversa. */
export const AGENT_MAX_STEPS = 5;
/** Máximo de linhas devolvidas por uma tool de leitura ao modelo. */
export const AGENT_MAX_ROWS = 20;
/** Quantas mensagens anteriores entram no contexto do modelo. */
export const AGENT_HISTORY_LIMIT = 20;
