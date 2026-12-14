# Assistente conversacional

## Interface e histórico

`/dashboard/assistente` oferece uma conversa persistente, com campo de mensagem no rodapé, lista de conversas recentes e botão para iniciar uma nova. O histórico fica em `agent_sessions` e `agent_messages`, isolado por usuário pelas políticas RLS. As rotas `GET /api/agente/conversas` e `GET /api/agente/conversas/[id]` carregam o histórico; `POST /api/agente` transmite as respostas em stream e grava as mensagens.

## Privacidade do Gemini gratuito

O nível gratuito do Google AI Studio pode usar entradas e respostas para melhorar seus produtos. Por decisão do responsável pela Frutalize, o modelo recebe somente perguntas gerais digitadas no chat, regras gerais revisadas, procedimentos sem dados reais e três documentos previamente revisados do repositório privado `frutalize-cerebro`. Estes documentos estão fixados por SHA em `src/lib/agent/knowledge/private-brain.ts`; novas versões não entram automaticamente. A interface orienta a não digitar dados privados ou pessoais.

O código bloqueia ferramentas que leem dados atuais do Supabase e todas as ferramentas de escrita, mesmo se variáveis antigas de escrita forem configuradas. Portanto, o assistente não consulta saldos, custos, lotes, fornecedores ou produção real. O nome do usuário não é enviado ao modelo. `consultar_cerebro` é visível apenas para o administrador e requer um token GitHub somente de leitura do repositório privado.

Os anexos atuais enviam apenas nome, tipo e tamanho; o conteúdo não é transmitido. O microfone, quando suportado pelo navegador, transcreve localmente para o campo de texto.

## Configuração

1. Aplicar `supabase/migrations/20261212200000_agent_conversational_base.sql`.
2. Configurar `GOOGLE_GENERATIVE_AI_API_KEY` somente no servidor, nunca com prefixo `NEXT_PUBLIC_`. O modelo padrão é `gemini-3.8-flash`.
3. Para a consulta ao subconjunto aprovado do Cérebro, configurar `FRUTALIZE_BRAIN_GITHUB_TOKEN` com permissão de leitura apenas do repositório `GSM-Digital/frutalize-cerebro`.
4. Após configurar as credenciais na Vercel, criar uma nova implantação de produção e testar uma pergunta geral na interface.

Nenhuma chave deve ser colocada no Git ou no chat.
