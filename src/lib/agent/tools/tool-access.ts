import { productionTerminalPaused } from "../../production/status";
import type { AgentRole } from "../context";

/** Quais tools cada papel enxerga. O banco continua sendo a barreira final. */
export const toolAccess: Record<string, readonly AgentRole[]> = {
  ler_conhecimento: ["admin", "manager", "collaborator"],
  preparar_lembrete: ["admin", "manager", "collaborator"],
  consultar_cerebro: ["admin"],
  ler_skill: ["admin", "manager", "collaborator"],
  consultar_status_producao_preparo: ["admin", "manager", "collaborator"],
  consultar_saldos_estoque: ["admin"],
  consultar_lotes_a_vencer: ["admin"],
  buscar_fornecedores_e_catalogo: ["admin", "manager"],
  consultar_visao_geral: ["admin"],
  consultar_modulo: ["admin"],
  criar_lancamento_financeiro: ["admin"],
  listar_lancamentos_financeiros: ["admin"],
  corrigir_lancamento_financeiro: ["admin"],
  receber_mercadoria: ["admin", "manager"],
  movimentar_estoque: ["admin"],
  salvar_catalogo: ["admin", "manager"],
  preparar_fruta: ["admin", "manager", "collaborator"],
};

export const writeTools = new Set([
  "receber_mercadoria",
  "movimentar_estoque",
  "salvar_catalogo",
  "preparar_fruta",
  "criar_lancamento_financeiro",
  "corrigir_lancamento_financeiro",
]);

export function allowedToolNames(
  role: AgentRole,
  options: { writeEnabled: boolean },
) {
  return Object.entries(toolAccess)
    .filter(
      ([name, roles]) =>
        roles.includes(role) &&
        (options.writeEnabled || !writeTools.has(name)) &&
        (!productionTerminalPaused || name !== "preparar_fruta"),
    )
    .map(([name]) => name);
}
