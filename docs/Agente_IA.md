# Agente conversacional de IA (base)

**Estado:** base de API e banco, sem tela de chat. Nome do agente ainda não definido: `AGENT_NAME` vazio mostra `[NOME_DO_AGENTE]`.

## Como funciona

- `POST /api/agente`: recebe `{ messages: UIMessage[], sessionId? }` (formato do AI SDK), autentica pela sessão Supabase do usuário e responde em stream (`streamText`, até 5 passos por turno). O id da conversa volta no cabeçalho `X-Agent-Session`.
- `POST /api/agente/acoes/[id]/confirmar`: confirma uma proposta pendente. Corpo opcional `{ pin }` só para preparo, vindo do modal da tela.
- `POST /api/agente/acoes/[id]/cancelar`: cancela sem chamar o modelo. Corpo opcional `{ reason }`.

O agente nunca usa `service_role`. As tools recebem o cliente Supabase do usuário e herdam RLS e papéis. Leituras usam views e RPCs fechadas, nunca SQL gerado pelo modelo.

## Modos de escrita

| `AGENT_REQUIRE_CONFIRMATION` | Comportamento                                                                                                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `false` (padrão)             | Modo livre: `agent_execute_action` grava em `agent_actions` (`execution_mode='direct'`) e executa a RPC real no mesmo pedido. |
| `true`                       | `agent_propose_action` cria proposta `pending`; o usuário confirma ou cancela pelas rotas acima.                              |

Nos dois modos: `request_id` gerado no servidor (idempotente), auditoria com `channel='agent'` e `agent_run_id` em `audit_events`, e cartão com nomes legíveis (fornecedor, item, local, lote) junto dos IDs. Preparo sempre fica pendente até o operador digitar o PIN na tela; o PIN nunca passa pelo modelo nem é gravado.

## Tools

| Tool                                                   | Papel               | Base                                                                                             |
| ------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------ |
| `ler_conhecimento`                                     | todos               | `src/lib/agent/knowledge` (regras vindas do frutalize-cerebro)                                   |
| `ler_skill`                                            | todos               | `src/lib/agent/skills` (procedimentos condensados de `frutalize-cerebro/skills/<slug>/SKILL.md`) |
| `consultar_status_producao_preparo`                    | todos               | `preparation_snapshot`, `inventory_production_runs`                                              |
| `consultar_saldos_estoque`, `consultar_lotes_a_vencer` | admin               | view `inventory_lots`                                                                            |
| `buscar_fornecedores_e_catalogo`                       | admin               | `suppliers`, `inventory_variants`, `storage_locations`                                           |
| `consultar_visao_geral`                                | admin               | `inventory_overview`                                                                             |
| `receber_mercadoria`                                   | admin               | `receive_delivery`                                                                               |
| `movimentar_estoque`                                   | admin               | `move_stock`                                                                                     |
| `salvar_catalogo`                                      | admin               | `save_catalog`                                                                                   |
| `preparar_fruta`                                       | todos (PIN na tela) | `preparation_command` (`start`, `finish`)                                                        |

Ficaram fora desta base: `production_command` (ordens de produção com revisão esperada e PIN), cancelamento de preparo e módulos de gestão (`operations_command`).

## Configurar para testar

1. Aplicar a migração `20261212200000_agent_conversational_base.sql` no Supabase (banco de desenvolvimento ou demonstração primeiro).
2. Definir no servidor (Vercel ou `.env.local`): `GOOGLE_GENERATIVE_AI_API_KEY` (ou outra chave com `LLM_PROVIDER`).
3. Opcional, só em banco de demonstração: rodar `supabase/seeds/agent_demo_seed.sql` (dados 100% fictícios, prefixo DEMO).
