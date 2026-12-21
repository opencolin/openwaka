---
id: approvals
title: Aprovações
summary: Algumas ações esperam sua aprovação antes de a Waka rodá-las; você aprova ou recusa no chat, e execuções agendadas nunca aprovam sozinhas.
source: c55d9fb1fde5
---

## O que faz

A Waka espera sua aprovação antes de certas ações. Se você recusar, a ação não acontece. Essas regras são fixas.

Estas ações esperam aprovação:

- Toda DM que você pedir à Waka para enviar no Slack, inclusive respostas a colegas ou mensagens para você. Confira o destinatário e a prévia.
- Mudar o [estilo de comunicação ou as instruções](personalization-and-brand-kit.md) no chat exige aprovação de quem pediu a mudança, que deve ser administrador.
- Num serviço conectado, enviar ou encaminhar mensagens e e-mails, publicar posts ou boletins, transmitir atualizações, notificar pessoas, postar comentários, solicitar pagamentos, emitir documentos fiscais (como NF-e ou NFS-e), convidar pessoas ou compartilhar acesso. Alterações no calendário com participantes ou notificações ativadas também pedem aprovação. Ações marcadas como destrutivas também pedem aprovação.
- Desconectar uma conta conectada de terceiros pelo chat. A aprovação mostra o serviço, o nome da conta e se ela é pessoal ou da equipe.
- Num servidor MCP personalizado, qualquer ferramenta que o servidor não marca como somente leitura.
- Criar uma tarefa agendada. A exceção é um lembrete curto para este chat: uma tarefa pessoal única, para os próximos 7 dias e sem orçamento personalizado de dados AIsa, enquanto você tiver menos de 5 tarefas únicas ativas.
- No chat, alterar a instrução, o agendamento, a visibilidade ou o canal do Slack de uma tarefa, retomá-la ou ativar ou aumentar o orçamento AIsa. Pausar, renomear ou reduzir o orçamento dispensa aprovação.
- Cancelar uma tarefa agendada de vez. A aprovação mostra o nome da tarefa e a próxima execução.
- Atualizar um Doc público. A Waka mostra o Doc e a versão. O link exibe a atualização na hora.
- Excluir qualquer [Doc online](online-docs.md). A Waka mostra o título e avisa se o link público vai parar de funcionar imediatamente.
- Consultas pagas acima de US$ 0,30 por pedido por padrão ou acima do orçamento da conversa ou tarefa. O cartão avisa se o custo puder superar a estimativa. Aprove o lote, defina um orçamento para sete dias de conversa ou recuse. Alterações no orçamento da conversa sempre exigem aprovação.

Por padrão, após 15 minutos de trabalho, a Waka faz uma pausa. Escolha **Aprovar** para continuar ou **Parar**. O aviso usa o idioma de resposta da equipe ou, na falta dele, o da sua conta. Limites de gastos são opcionais. Tarefas agendadas param sem perguntar.

A Waka pode oferecer botões ou uma lista numerada. Se várias contas corresponderem, escolha uma antes de aprovar. Confira o nome e se a conta é pessoal ou da equipe. Reconectar ou trocar a conta exige nova aprovação.

## Disponibilidade e pré-requisitos

Em todos os apps, só quem pediu pode aprovar ou recusar. Botões e status seguem o idioma do chat. Com um pedido aberto, basta uma palavra como sim, confirmo, cancelar, não, yes ou 同意. Com vários, toque no botão do cartão certo.

- No chat na web, use **Aprovar** ou **Recusar** no fim da resposta, ou digite o número, o nome da opção ou uma confirmação ou recusa curta. Os botões travam após a escolha ou uma nova mensagem. Se a conexão cair, reaparecem na próxima verificação de pedidos pendentes.
- No WhatsApp, toque no botão no seu idioma, envie o número da lista ou responda com uma palavra de confirmação ou recusa.
- iMessage: como no WhatsApp, mas sempre como lista numerada, sem botões.
- No Telegram, use sua conta vinculada no chat privado com a Waka. Toque no botão abaixo da mensagem ou confirme ou recuse com uma palavra. Botões antigos não valem para novos pedidos.
- No Slack, só quem pediu a ação pode aprová-la, inclusive participantes externos autorizados. Ao digitar uma decisão, mencione apenas a Waka. Se mencionar um colega ao responder sim ou não, o pedido continuará aberto. No [Slack Connect](channel-slack.md), respostas e novas publicações passam por revisão na DM, salvo no modo automático. Só o membro que recebe a prévia pode decidir, em até 24 horas. Aprovar envia o rascunho e os arquivos à thread ou ao canal da prévia e libera os novos Docs para quem tem o link. Um Doc alterado exige outra revisão. **Rejeitar** exclui o rascunho e os novos Docs sem alterações.

## Como usar

Confira a ação e aprove ou recuse. Se recusar, a Waka segue sem executar a ação.

Um novo pedido seu retira sua aprovação pendente. Em uma thread compartilhada do Slack, mensagens de colegas deixam o cartão aberto. Se mencionarem a Waka, receberão um aviso privado para tentar de novo após sua resposta. Em uma thread do Slack que a Waka acompanha, basta escrever “Encurte o e-mail” sem usar @Waka. Para aprovar, use o botão ou escreva “@Waka sim”. Um “sim” sozinho, uma resposta que menciona um colega ou grupo e o comando `!mute` deixam o cartão aberto. Nem `!stop` nem `!mute` aprovam ações.

Um pedido não expira por tempo. Ele fica aberto até você responder ou seguir com a conversa.

## Limites

- Tarefas agendadas param quando precisam de aprovação ou resposta. Peça a ação no chat. Consultas pagas da AIsa dentro do orçamento pré-aprovado da tarefa são a exceção.
- Uma execução agendada ainda pode cancelar a própria tarefa pessoal, ou adiar uma tarefa única (até 3 vezes em 7 dias, sem orçamento AIsa explícito), sem aprovação.
- A Waka recusa mensagens brutas codificadas, cabeçalhos e credenciais nas prévias. Informe destinatários e conteúdo separadamente.
- Para 2–20 ações na mesma conta, confira cada linha. Os e-mails mostram destinatários, assuntos e prévias. Marque os itens na web ou no Slack. No Telegram, toque nos números. No WhatsApp e no iMessage, responda com os números, ALL ou NONE. A Waka só envia os itens selecionados e informa quais foram ignorados ou falharam. Se o acesso expirar, o envio para. Alterar a lista exige nova aprovação. Em envios individuais ou em lote, o texto aparece inteiro quando cabe. Se houver apenas um trecho, peça o texto completo antes de aprovar.
- Aprovação é consentimento, não permissão. Uma ação aprovada continua rodando só com as contas e os acessos que você já tem.

## Equívocos comuns

- Salvar um rascunho ou gravar um arquivo dispensa aprovação. Enviar um rascunho salvo exige aprovação.
- "Um colega pode aprovar o meu pedido." Só quem pediu pode responder.
- "Posso mandar a Waka pular a aprovação." As regras são fixas; pedir no chat não as desliga.
- "Minha tarefa agendada vai esperar eu aprovar." Ela é recusada. Peça a ação no chat.
