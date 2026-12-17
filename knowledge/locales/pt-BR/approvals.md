---
id: approvals
title: Aprovações
summary: Algumas ações esperam sua aprovação antes de a Waka rodá-las; você aprova ou recusa no chat, e execuções agendadas nunca aprovam sozinhas.
source: 298d31fe02f0
---

## O que faz

Antes de certas ações, a Waka pausa e pede sua aprovação. A ação não começa até você responder e nunca roda se você recusar. A Waka decide quando perguntar por regras fixas, então ninguém consegue convencê-la a não perguntar.

Estas ações esperam aprovação:

- Num serviço conectado, enviar ou encaminhar mensagens e e-mails, publicar posts ou boletins, transmitir atualizações, notificar pessoas, postar comentários, solicitar pagamentos, emitir documentos fiscais (como NF-e ou NFS-e), convidar pessoas ou compartilhar acesso. Alterações no calendário com participantes ou notificações ativadas também pedem aprovação. Ações marcadas como destrutivas também pedem aprovação.
- Desconectar uma conta conectada de terceiros pelo chat. A aprovação mostra o serviço, o nome da conta e se ela é pessoal ou da equipe.
- Num servidor MCP personalizado, qualquer ferramenta que o servidor não marca como somente leitura.
- Criar uma tarefa agendada. A exceção é um lembrete curto para este chat: uma tarefa pessoal única, para os próximos 7 dias e sem orçamento personalizado de dados AIsa, enquanto você tiver menos de 5 tarefas únicas ativas.
- Atualizar uma tarefa agendada no chat para alterar instrução, agendamento, visibilidade, retomá-la ou aumentar/habilitar o orçamento AIsa (pausar, renomear ou reduzir o orçamento dispensa aprovação).
- Cancelar uma tarefa agendada de vez. A aprovação mostra o nome da tarefa e a próxima execução.
- Atualizar um Doc online existente que esteja atualmente compartilhado publicamente. A aprovação mostra o nome e a versão do Doc e confirma que qualquer pessoa com o link público verá a nova versão imediatamente.
- Consultas pagas na web acima de US$ 0,30 por pedido por padrão. Se houver um orçamento aprovado para a conversa ou tarefa agendada, vale o saldo desse orçamento. No chat, você pode aprovar só o lote, aprovar um total para a conversa por sete dias ou recusar. Definir ou alterar o orçamento da conversa sempre exige aprovação.

Uma conversa longa também pode pausar para perguntar se deve continuar quando o uso chega a um limite definido pela sua instalação (US$ 5, se não foi alterado). Cada vez que você continua, a próxima pausa vem no dobro do valor.

Quando a Waka precisa que você escolha entre opções concretas em um chat interativo (por exemplo, quando um admin decide conectar uma integração como conta pessoal ou da equipe), ela também pode mostrar um cartão de escolha com botões ou lista numerada e aguardar a sua decisão.

## Disponibilidade e pré-requisitos

As aprovações funcionam em todos os apps de mensagem. Só quem fez o pedido pode aprovar ou recusar. Os botões e os rótulos de status seguem o idioma da conversa. Quando você tiver apenas uma aprovação aberta, também pode responder com uma palavra curta de confirmação ou cancelamento no seu idioma (como sim, confirmo, cancelar, não, yes ou 同意); quando houver mais de uma aprovação aberta ao mesmo tempo, toque no botão do cartão que deseja responder.

- Chat na web: o pedido aparece no fim da resposta da Waka com botões no idioma da conversa, como "Aprovar" e "Recusar". Você também pode digitar o número, o nome da opção ou uma palavra curta de confirmação ou cancelamento. Os botões travam depois que você escolhe ou a conversa segue em frente. Se a conexão cair, os botões voltam na próxima vez que o chat verificar o pedido pendente.
- WhatsApp: o pedido chega com botões de resposta no idioma da conversa ou uma lista numerada; toque num botão, responda com o número ou com uma palavra curta de confirmação ou cancelamento.
- iMessage: como no WhatsApp, mas sempre como lista numerada, sem botões.
- Telegram: o pedido tem botões no idioma da conversa abaixo da mensagem. Só a sua conta vinculada, no seu chat privado com a Waka, pode tocar neles ou responder com uma palavra curta de confirmação ou cancelamento, e um botão de um pedido antigo não responde a um novo.
- No Slack, só quem pediu a ação pode aprová-la, inclusive participantes externos autorizados. Quando as respostas passam por revisão, use os botões na DM para continuar na thread original. Só o membro que recebe a prévia pode publicar ou rejeitar o conteúdo. No [Slack Connect](channel-slack.md), respostas e publicações agendadas passam pela DM por padrão, salvo no modo automático. Aprovar envia o rascunho e os arquivos à thread original e libera os novos Docs para qualquer pessoa com o link. **Rejeitar** exclui o rascunho e os novos Docs. Os botões expiram em 24 horas.

## Como usar

Leia o que o pedido diz que vai fazer e depois aprove ou recuse. Se você recusar, a Waka fica sabendo que a ação foi negada e segue sem ela.

Se você mandar uma nova mensagem para a Waka em vez de responder, o pedido aberto é cancelado e a ação não roda; a Waka lê a sua nova mensagem. Numa thread do Slack, só uma resposta que menciona a Waka com @ conta como nova mensagem; uma resposta sem @menção numa thread que a Waka acompanha deixa o pedido aberto. O card continua lá e os botões ainda funcionam.

Um pedido não expira por tempo. Ele fica aberto até você responder ou seguir com a conversa.

## Limites

- Tarefas agendadas rodam sem supervisão, então ações que exigem aprovação são recusadas (exceto consultas pagas da AIsa dentro do orçamento pré-aprovado da tarefa) e pedem que você as solicite no chat. Execuções que precisem de resposta param da mesma forma.
- Uma execução agendada ainda pode cancelar a própria tarefa pessoal, ou adiar uma tarefa única (até 3 vezes em 7 dias, sem orçamento AIsa explícito), sem aprovação.
- Se a solicitação ao conector incluir uma mensagem bruta codificada, cabeçalhos ou credenciais, a Waka para antes de mostrar a aprovação. Para enviar uma mensagem, informe os destinatários e o conteúdo em campos separados.
- Para 2–20 ações de saída na mesma conta conectada, uma aprovação mostra cada item em uma linha. Para e-mails, você pode conferir os destinatários, os assuntos e um trecho de cada mensagem antes do envio. Marque os itens na web ou no Slack. No Telegram, toque nos botões numerados. No WhatsApp e no iMessage, responda com os números, ALL ou NONE. Só os itens selecionados são enviados. A Waka informa quais foram ignorados e quais falharam. Alterar a lista exige nova aprovação.
- Aprovação é consentimento, não permissão. Uma ação aprovada continua rodando só com as contas e os acessos que você já tem.

## Equívocos comuns

- "A Waka pergunta antes de qualquer mudança." Só as ações listadas acima perguntam. Outras ações, como gravar arquivos ou salvar um rascunho num serviço conectado, rodam sem perguntar.
- "Um colega pode aprovar o meu pedido." Só quem pediu pode responder.
- "Posso mandar a Waka pular a aprovação." As regras são fixas; pedir no chat não as desliga.
- "Minha tarefa agendada vai esperar eu aprovar." Ela é recusada. Peça a ação no chat.
