import type { AgentRole } from "../context";

/** Quais tools cada papel enxerga. O banco continua sendo a barreira final. */
export const toolAccess: Record<string, readonly AgentRole[]> = {
  ler_conhecimento: ["admin", "manager", "collaborator"],
  consultar_cerebro: ["admin"],
  ler_skill: ["admin", "manager", "collaborator"],
  consultar_status_producao_preparo: ["admin", "manager", "collaborator"],
  consultar_saldos_estoque: ["admin"],
  consultar_lotes_a_vencer: ["admin"],
  buscar_fornecedores_e_catalogo: ["admin"],
  consultar_visao_geral: ["admin"],
  receber_mercadoria: ["admin"],
  movimentar_estoque: ["admin"],
  salvar_catalogo: ["admin"],
  preparar_fruta: ["admin", "manager", "collaborator"],
};

export const writeTools = new Set([
  "receber_mercadoria",
  "movimentar_estoque",
  "salvar_catalogo",
  "preparar_fruta",
]);

export function allowedToolNames(
  role: AgentRole,
  options: { writeEnabled: boolean },
) {
  void options;
  const safe = new Set(["ler_conhecimento", "ler_skill", "consultar_cerebro"]);
  return Object.entries(toolAccess)
    .filter(([name, roles]) => roles.includes(role) && safe.has(name))
    .map(([name]) => name);
}
