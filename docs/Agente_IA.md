# Liza, assistente da Frutalize

## Conversa e identidade

O nome exibido no chat e usado na apresentação da assistente vem de `AGENT_NAME`. O padrão é **Liza**, conforme a decisão de 15/12/2026 registrada no Frutalize Cérebro.

Cada usuário autenticado tem uma conversa contínua em `/dashboard/assistente`. O banco impõe uma sessão por `user_id` com a migração `20261214233000_agent_single_conversation.sql`. Antes da aplicação, a produção tinha zero sessões; não houve histórico antigo a reunir. O histórico é carregado em páginas de 80 mensagens por `GET /api/agente/conversa`, em ordem cronológica e agrupado por dia na tela. O agente recebe o nome e o papel do usuário diretamente da sessão autenticada, nunca de campos editáveis do navegador. O servidor também carrega as mensagens anteriores diretamente do banco antes de chamar o modelo.

O administrador pode abrir `/dashboard/assistente/equipe` para ler o chat único dos demais usuários. A rota confere o perfil administrador no servidor, e a migração `20261214235000_agent_admin_history.sql` concede leitura das sessões e mensagens à conta administradora pela RLS. Não há lista de conversas nem botão de nova conversa na tela do chat. A liberação do dashboard para outros perfis continua para a futura etapa de permissões; até lá, só o administrador usa esta tela.

## Ferramentas

O administrador pode consultar estoque, recebimentos, produção, inventário físico, equipe, alertas, financeiro, comercial e apontamentos pelas ferramentas já implementadas. As consultas amplas retornam até 20 registros por coleção e informam o total. Ferramentas de escrita existentes cobrem estoque, recebimento, catálogo e preparo; elas criam uma proposta pendente que o usuário precisa confirmar no cartão da tela. A execução usa a identidade do usuário e as regras RLS do Supabase, com auditoria. Os demais comandos de gestão ainda não têm ferramentas no chat. O controle de outras funções e perfis será ampliado quando elas forem implementadas.

`consultar_cerebro` acessa os documentos revisados do repositório privado `frutalize-cerebro`, fixados por SHA em `src/lib/agent/knowledge/private-brain.ts`. O conteúdo das fontes consultadas pode ser enviado ao provedor de IA. O responsável pela Frutalize autorizou esse envio para a integração solicitada.

## Configuração

1. Aplicar `20261212200000_agent_conversational_base.sql`, `20261214233000_agent_single_conversation.sql` e `20261214235000_agent_admin_history.sql` no Supabase.
2. Configurar `GOOGLE_GENERATIVE_AI_API_KEY` somente no servidor da Vercel, nunca com prefixo `NEXT_PUBLIC_`.
3. Para `consultar_cerebro`, configurar `FRUTALIZE_BRAIN_GITHUB_TOKEN` com permissão de leitura apenas do repositório privado.
4. Implantar novamente e testar uma pergunta geral, uma consulta operacional e o histórico após recarregar a página.

## Mudanças de código em rascunho

O administrador pode pesquisar e ler arquivos do [repositório do sistema](https://github.com/GSM-Digital/sistema-frutalize) e propor edições precisas em arquivos existentes de `src`, `docs` e `tests`. O cartão mostra os trechos antes e depois. O clique **Abrir PR em rascunho** publica a mudança em uma branch exclusiva, a partir da revisão lida, sem acionar merge. A proposta vale por 30 minutos na conversa aberta. Se a branch `main` avançar, é necessário conferir o código novamente antes de abrir o PR.

Para liberar o fluxo, configure `FRUTALIZE_SYSTEM_GITHUB_TOKEN` na Vercel de produção com permissões **Contents: Read and write** e **Pull requests: Read and write** somente para `GSM-Digital/sistema-frutalize`. Use a credencial de leitura do [Cérebro privado](https://github.com/GSM-Digital/frutalize-cerebro/blob/main/documentacao/integracoes/agente-sistema.md) apenas para a documentação. Como o repositório do sistema é público, confira os trechos propostos antes de publicar.

O projeto Google Cloud `Frutalize Assistente` foi criado sem faturamento. Em 14/12/2026, o AI Studio informou que o nível gratuito da API Gemini não está disponível para esse projeto. Não habilitar faturamento sem autorização específica.

Nenhuma chave deve ser colocada no Git ou no chat. Imagens coladas no campo de texto ou selecionadas pelo clipe entram no pedido ao modelo quando o usuário envia a mensagem. As imagens podem somar até 4 MB por envio. O histórico registra os nomes das imagens e a resposta, sem armazenar os arquivos. Dos outros anexos, o Assistente recebe apenas nome, tipo e tamanho. O botão de ditado envia a gravação temporária ao Gemini para transcrição. O sistema coloca o texto no campo de mensagem para revisão e descarta o áudio sem anexá-lo ou salvá-lo na conversa.
