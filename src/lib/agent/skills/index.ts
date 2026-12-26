/**
 * Skills (procedimentos) do agente, carregadas sob demanda pela tool `ler_skill`.
 *
 * Origem: GSM-Digital/frutalize-cerebro, pasta skills/<slug>/SKILL.md
 * (branch chore/reorganizar-estrutura-cerebro, 12/12/2026, estado "rascunho").
 * Versão condensada e ajustada ao código atual: onde a skill diverge do banco,
 * vale o banco (ex.: recebimento e baixa hoje exigem papel admin).
 */
import { productionTerminalPaused } from "../../production/status";

export const agentSkills = {
  "receber-mercadoria": {
    when: "Dar entrada em fruta, embalagem ou material recebido de fornecedor.",
    tool: "receber_mercadoria",
    steps: [
      "Papel exigido hoje: administrador (can_manage_inventory).",
      "Colete fornecedor, referência (nota ou identificação da entrega) e, por item: produto/variante, local, quantidade, unidade, preço total em reais e validade quando aplicável.",
      "Confirme os nomes com o usuário e resolva os identificadores apenas nas ferramentas. Use uma busca por tipo: o nome da fruta filtra os itens, o nome do fornecedor filtra os fornecedores e o nome do local filtra os locais. Se o fornecedor ainda não foi informado, pergunte o nome. Para opções parecidas, liste os nomes legíveis.",
      "Aceite a validade em DD/MM/AAAA. Para frutas, sugira cinco dias após o recebimento e peça confirmação ou alteração antes de registrar. A validade é definida pela Frutalize; não pergunte a origem.",
      "Unidades: kg, g, l, un, pct, cx. Não existe 'saco': pergunte se é 1 un com peso líquido ou a quantidade em kg. un, pct e cx exigem inteiro.",
      "Se o usuário citou o peso, registre net_weight_kg: sem ele o rendimento do preparo não é medido depois.",
      "A conferência (inspection_notes) é obrigatória e vem do usuário. Nunca invente; se faltar, pergunte.",
      "Validade não pode ser anterior ao recebimento. Se o usuário não souber, pergunte; não invente.",
      "Entregue: fornecedor, itens com quantidade, custo total e custo por unidade, validade, local e status (executado ou aguardando confirmação).",
    ],
  },
  "registrar-saida-ou-perda": {
    when: "Baixar um lote por perda/descarte ou por saída externa.",
    tool: "movimentar_estoque",
    steps: [
      "Papel exigido hoje: administrador.",
      "Identifique o lote com consultar_saldos_estoque ou consultar_lotes_a_vencer e confirme produto, validade e saldo. A quantidade não pode passar do saldo.",
      "Tipo: loss (perda; o sistema classifica o motivo) ou external_dispatch (saída externa).",
      "Saída externa exige destino da lista: Devolução ao fornecedor, Doação, Uso interno, Outra saída. Se faltar, pergunte.",
      "Não use perda para esconder diferença de rendimento do preparo. Devolução comercial de cliente não é esta skill.",
      "Entregue: lote (nome e validade), tipo, quantidade e status.",
    ],
  },
  "enviar-fruta-para-preparo": {
    when: "Registrar o início ou a conclusão do preparo de um lote de fruta.",
    tool: productionTerminalPaused ? null : "preparar_fruta",
    steps: productionTerminalPaused
      ? [
          "Oriente o administrador a abrir Esteira de produção e usar Enviar para preparação no cartão da fruta.",
          "Quando terminar, use Concluir preparo, informe o peso da balança e a foto. O lote inteiro daquela preparação ficará em Aguardando produção.",
          "O histórico do cartão registra o usuário e o tempo em cada etapa.",
        ]
      : [
          "Iniciar reserva a quantidade do lote; concluir cria um lote por balde ligado à origem; o não preparado volta ao lote.",
          "A fruta precisa de guia de preparo aprovado. Sem guia, avise e não prossiga.",
          "Para concluir: quantidade processada, número de baldes, destino (freezer ou pulping), local e, só se medidos, os pesos dos baldes. Não invente pesos.",
          "PIN nunca entra no chat. Se o usuário digitar um PIN na conversa, não use, não repita e oriente a trocá-lo.",
          "Não dê instrução sanitária nem técnica: o POP aprovado é a referência.",
        ],
  },
  "consultar-saldo-de-estoque": {
    when: "Quanto há de um produto, fruta, embalagem ou local; quais lotes existem.",
    tool: "consultar_saldos_estoque",
    steps: [
      "Resolva produto ou local; se houver ambiguidade, pergunte.",
      "Use a ferramenta de saldo (até 20 linhas). Se houver mais, diga quantas faltam e ofereça filtrar.",
      "Entregue lista curta: produto, lote, saldo e unidade, validade, local. Diga que os valores são do sistema no momento da consulta.",
      "Nunca estime nem some de memória.",
    ],
  },
  "consultar-lotes-a-vencer": {
    when: "O que vence em breve, o que está vencido, o que usar primeiro.",
    tool: "consultar_lotes_a_vencer",
    steps: [
      "Se o usuário não disser a janela, use 7 dias e avise.",
      "Separe vencidos de a vencer, em ordem de validade.",
      "Balde preparado herda a validade do lote bruto; não conclua se a fruta está boa. Descarte é decisão humana.",
    ],
  },
  "registrar-lancamento-financeiro": {
    when: "Lançar conta, Pix, comprovante, venda ou recebimento no Financeiro a partir de texto, foto ou PDF.",
    tool: "criar_lancamento_financeiro",
    steps: [
      "Papel exigido: administrador (can_manage_inventory).",
      "Leia o comprovante: valor, data, vencimento, fornecedor ou pagador e descrição. Não invente números.",
      "Saída usa kind payable e categoria funcionarios, energia, manutencao, embalagens, materia_prima ou outras. Entrada usa receivable.",
      "Se já foi pago ou recebido, paid=true e informe a data e a forma de pagamento. A conta sai do cadastro dessa forma. Se está a pagar, paid=false e due_on é obrigatório.",
      "Se todos os dados essenciais estiverem claros, grave direto e resuma valor, categoria, status, data e referência. Se houver dúvida, pergunte antes.",
      "Passe attachment_ids quando o comprovante tiver sido armazenado nesta conversa.",
    ],
  },
  "consultar-status-de-producao": {
    when: "Andamento de preparos e ordens de produção.",
    tool: "consultar_status_producao_preparo",
    steps: [
      "Resuma por estado (em preparo, em produção, concluído) com lote de origem.",
      "Rendimento só se houver pesos registrados nos dois lados; se não houver, diga que o sistema não tem o dado.",
      "Não invente parâmetros de qualidade, temperaturas ou receitas.",
    ],
  },
} as const;

export type AgentSkill = keyof typeof agentSkills;
export const agentSkillIds = Object.keys(agentSkills) as [
  AgentSkill,
  ...AgentSkill[],
];

export function readSkill(slug: AgentSkill) {
  const skill = agentSkills[slug];
  return {
    skill: slug,
    quando_usar: skill.when,
    ferramenta: skill.tool,
    passos: [...skill.steps],
  };
}

export function skillIndex() {
  return agentSkillIds
    .map((id) => `- ${id}: ${agentSkills[id].when}`)
    .join("\n");
}
