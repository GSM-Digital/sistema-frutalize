import { tool, type ToolSet } from "ai";
import { z } from "zod";
import type { AgentContext } from "../context";
import { knowledgeTopicIds, readKnowledge } from "../knowledge";
import {
  privateBrainConfigured,
  searchPrivateBrain,
} from "../knowledge/private-brain";
import { agentSkillIds, readSkill } from "../skills";
import {
  buscarFornecedoresECatalogo,
  consultarLotesAVencer,
  consultarSaldosEstoque,
  consultarStatusProducaoPreparo,
  consultarVisaoGeral,
} from "./read";
import {
  moveStockSchema,
  preparationSchema,
  receiveDeliverySchema,
  saveCatalogSchema,
} from "./schemas";
import { allowedToolNames } from "./tool-access";
import {
  movimentarEstoque,
  prepararFruta,
  receberMercadoria,
  salvarCatalogo,
  type WriteMode,
} from "./write";

export type AgentToolOptions = WriteMode & { writeEnabled: boolean };

export function buildAgentTools(
  ctx: AgentContext,
  options: AgentToolOptions,
): ToolSet {
  const mode: WriteMode = { requireConfirmation: options.requireConfirmation };
  const writeNote = options.requireConfirmation
    ? "Cria uma proposta pendente; o usuário confirma no cartão da tela."
    : "Executa direto no sistema (modo livre), com auditoria. Confirme os dados com o usuário antes se houver dúvida.";
  const all: ToolSet = {
    ler_conhecimento: tool({
      description:
        "Lê regras e conhecimento de domínio da Frutalize sob demanda.",
      inputSchema: z.object({ topico: z.enum(knowledgeTopicIds) }),
      execute: async ({ topico }) => readKnowledge(topico),
    }),
    consultar_cerebro: tool({
      description:
        "Busca somente documentos gerais revisados do Frutalize Cérebro. Não acessa pessoas, finanças, empresa nem decisões privadas; cite o caminho da fonte.",
      inputSchema: z.object({ consulta: z.string().min(2).max(200) }),
      execute: async ({ consulta }) => {
        try {
          return await searchPrivateBrain(consulta);
        } catch (error) {
          return {
            error:
              error instanceof Error ? error.message : "Cérebro indisponível.",
          };
        }
      },
    }),
    ler_skill: tool({
      description:
        "Lê o procedimento (skill) de uma tarefa antes de executá-la: dados obrigatórios, perguntas e formato de entrega.",
      inputSchema: z.object({ skill: z.enum(agentSkillIds) }),
      execute: async ({ skill }) => readSkill(skill),
    }),
    consultar_saldos_estoque: tool({
      description:
        "Saldos de estoque por lote (view inventory_lots). Filtre por produto ou local.",
      inputSchema: z.object({
        produto: z.string().max(60).optional(),
        local: z.string().max(60).optional(),
        limite: z.number().int().min(1).max(20).optional(),
      }),
      execute: (input) => consultarSaldosEstoque(ctx, input),
    }),
    consultar_lotes_a_vencer: tool({
      description:
        "Lotes com saldo que vencem nos próximos N dias e quantidade de vencidos.",
      inputSchema: z.object({
        dias: z.number().int().min(0).max(365),
        limite: z.number().int().min(1).max(20).optional(),
      }),
      execute: (input) => consultarLotesAVencer(ctx, input),
    }),
    consultar_status_producao_preparo: tool({
      description:
        "Preparos ativos (e concluídos, se pedido) e ordens de produção recentes.",
      inputSchema: z.object({ incluir_concluidos: z.boolean().optional() }),
      execute: (input) => consultarStatusProducaoPreparo(ctx, input),
    }),
    buscar_fornecedores_e_catalogo: tool({
      description:
        "Busca fornecedores, itens (variantes) e locais ativos para resolver IDs e ambiguidades.",
      inputSchema: z.object({
        termo: z.string().max(60).optional(),
        tipo: z.enum(["fornecedores", "itens", "locais", "todos"]),
      }),
      execute: (input) => buscarFornecedoresECatalogo(ctx, input),
    }),
    consultar_visao_geral: tool({
      description:
        "Resumo do estoque: produtos ativos, lotes com saldo, vencendo em 30 dias e vencidos.",
      inputSchema: z.object({}),
      execute: () => consultarVisaoGeral(ctx),
    }),
    consultar_modulo: tool({
      description:
        "Consulta dados atuais dos módulos inventário, recebimentos, equipe, alertas, financeiro, comercial e apontamentos. Devolve até 20 registros por coleção; informe quando houver mais.",
      inputSchema: z.object({
        modulo: z.enum([
          "inventory",
          "receiving",
          "staff",
          "alerts",
          "finance",
          "commercial",
          "time",
        ]),
      }),
      execute: async ({ modulo }) => {
        const { data, error } = await ctx.supabase.rpc("operations_snapshot", {
          p_module: modulo,
        });
        if (error) return { error: "Não foi possível consultar este módulo." };
        const snapshot = data as Record<string, unknown> | null;
        if (!snapshot || typeof snapshot !== "object")
          return { error: "Módulo sem dados disponíveis." };
        return Object.fromEntries(
          Object.entries(snapshot).map(([key, value]) =>
            Array.isArray(value)
              ? [key, { total: value.length, registros: value.slice(0, 20) }]
              : [key, value],
          ),
        );
      },
    }),
    receber_mercadoria: tool({
      description: `Registra recebimento de mercadoria (receive_delivery): cria lotes e dá entrada no estoque. ${writeNote}`,
      inputSchema: receiveDeliverySchema,
      execute: (input) => receberMercadoria(ctx, mode, input),
    }),
    movimentar_estoque: tool({
      description: `Perda/descarte ou saída externa de um lote (move_stock). ${writeNote}`,
      inputSchema: moveStockSchema,
      execute: (input) => movimentarEstoque(ctx, mode, input),
    }),
    salvar_catalogo: tool({
      description: `Cria ou altera fornecedor, local, categoria, produto ou variante (save_catalog). ${writeNote}`,
      inputSchema: saveCatalogSchema,
      execute: (input) => salvarCatalogo(ctx, mode, input),
    }),
    preparar_fruta: tool({
      description:
        "Inicia ou conclui um preparo de frutas. Sempre fica pendente até o operador digitar o PIN na tela. Nunca peça o PIN na conversa.",
      inputSchema: preparationSchema,
      execute: (input) => prepararFruta(ctx, mode, input),
    }),
  };
  const allowed = new Set(allowedToolNames(ctx.member.role, options));
  if (!privateBrainConfigured()) allowed.delete("consultar_cerebro");
  return Object.fromEntries(
    Object.entries(all).filter(([name]) => allowed.has(name)),
  );
}

export { allowedToolNames, toolAccess, writeTools } from "./tool-access";
