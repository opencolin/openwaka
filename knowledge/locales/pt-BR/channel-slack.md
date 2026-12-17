---
id: channel-slack
title: A Waka no Slack
summary: Como conectar o Slack (admins da equipe, "Adicionar ao Slack") e usar a Waka lá: DMs e @menções, threads que ela acompanha por 7 dias, mensagem de apresentação nos canais e quem pode usar.
source: abb171d80877
---

## O que faz

Um admin conecta o workspace com "Adicionar ao Slack". Membros plenos podem mandar DM para a Waka, mencioná-la com @ nos canais dos quais ela participa ou responder nas threads que ela acompanha. A Waka lê a thread para ter contexto e mantém uma sessão separada para cada pessoa.

Ao mencionar a Waka em uma nova mensagem fora de uma thread, ela pode consultar até 20 mensagens das últimas 24 horas. Mesmo em uma thread, você pode pedir que a Waka confira mensagens anteriores ou outras threads do mesmo canal, se o Slack permitir.

Ao entrar em um canal público ou privado, a Waka se apresenta e acompanha a thread de apresentação. A mensagem fixa explica como chamar a Waka e as restrições para convidados. Usa o idioma de resposta da equipe (inglês por padrão) e não consome créditos.

## Disponibilidade e pré-requisitos

- O Slack precisa estar configurado na sua instalação (no openwaka.com está); se não estiver, a página "Apps de mensagens" mostra o Slack como não configurado.
- Só admins da equipe podem conectar ou desconectar o Slack, e eles precisam de permissão no Slack para instalar apps. Os membros veem o status da conexão.
- Um workspace do Slack se conecta a uma equipe, e uma equipe a um workspace.
- Não há código de vinculação. A Waka confere o seu perfil do Slack: se o e-mail verificado corresponde a uma conta que já está na equipe, a Waka usa essa conta. Caso contrário, para um membro pleno do workspace, a primeira DM ou @menção cria uma participação só pelo Slack na equipe.
- A mensagem de apresentação exige que o app do Slack seja avisado quando entra num canal (o evento member_joined_channel). Os apps criados pela configuração de app do Slack da Waka já são; um app mais antigo pode ativar isso nas configurações do app no Slack, sem reinstalar.
- Os recursos de Agent do Slack (selo Agent, prompts iniciais em DMs, status em tempo real de execução/espera e o botão nativo de parar durante uma resposta) exigem que o app do Slack tenha a experiência de mensagens de Agent (`agent_view`) e o evento `agent_session_stopped` ativados. Apps do Slack mais antigos sem essas opções continuam funcionando normalmente com DMs, @menções e threads acompanhadas.

## Como usar

1. Conectar (admins): peça para a Waka no chat da web conectar o Slack (a Waka mostra um botão de conexão diretamente no chat) ou, no console web, abra "Apps de mensagens", escolha "Adicionar ao Slack" em "Apps da equipe" e aprove a Waka no Slack em até 10 minutos, no mesmo navegador. O card do Slack passa a mostrar o workspace conectado. Quem não é admin pode perguntar à Waka quem são os admins da equipe.
2. Convide a Waka para cada canal em que as pessoas devem mencioná-la, por exemplo com /invite @Waka. DMs funcionam sem isso.
3. Mande DM para a Waka ou mencione-a com @ num canal ou thread. O botão "Abrir conversa" no card do Slack leva até a Waka no workspace. Quando o app do Slack estiver com o modo Agent ativado, você também pode começar pelos prompts iniciais nas DMs e usar o botão Parar do Slack para cancelar a sua resposta ativa na thread.
4. Acompanhamento de threads: a Waka acompanha uma thread enquanto tiver postado nela nos últimos 7 dias (uma resposta, um arquivo ou um resultado agendado). Cada nova postagem da Waka reinicia os 7 dias; mensagens de outras pessoas não. Numa thread acompanhada, você pode responder sem @menção. A Waka responde quando a mensagem é para ela e fica em silêncio quando as pessoas estão conversando entre si.
5. Em canais com revisão de respostas, procure os botões de aprovação e login nas suas DMs. Tarefas agendadas que você cria no Slack entregam o resultado na mesma thread ou DM.

Para desconectar, um admin escolhe "Desconectar" no card do Slack. A Waka sai do workspace e para de responder; remover o app de dentro do Slack tem o mesmo efeito. Adicionar de novo ao mesmo workspace renova a conexão.

## Limites

- Em uma DM individual verificada, a Waka pode usar seus recursos pessoais e os da equipe. Canais internos verificados e DMs em grupo podem usar arquivos, conexões, tarefas, Docs, servidores MCP e habilidades da equipe.
- Por padrão, o Slack Connect e salas com convidados ou público não verificado usam arquivos temporários. Confira o rascunho, os arquivos e os novos Docs na DM em até 24 horas. Publicar libera os novos Docs para qualquer pessoa com o link. **Rejeitar** exclui o rascunho e os novos Docs.
- Um workspace que já está conectado a outra equipe da Waka precisa ser desconectado lá primeiro. Se você cancelar no Slack ou os 10 minutos passarem, nada é conectado; escolha "Adicionar ao Slack" de novo.
- Respostas sem @menção só chegam à Waka quando vêm de membros plenos do workspace que já estão na equipe (com uma conta correspondente ou uma DM ou @menção anterior). Bots, remetentes novos e mensagens no canal fora de thread sem menção são ignorados, sem aviso.
- Se você já tem uma resposta em andamento, ou uma aprovação ou pergunta aberta, naquela thread, uma resposta sem menção é ignorada para não cancelar esse pedido. Uma @menção ainda chega à Waka.
- Membros só do Slack não podem entrar no console web e não têm função de admin. Eles não têm memória pessoal, mas podem usar a memória da equipe e do canal. Quando uma conta web verificada com o mesmo e-mail entra na equipe, a Waka passa a usar essa conta, incluindo a memória pessoal dela.
- Convidados do Slack não podem usar a Waka, a menos que o e-mail verificado no Slack corresponda a uma conta que já está na equipe; nesse caso, usam essa conta. A Waka não cria contas na equipe para os outros convidados.
- Quando as permissões do Slack Connect estão disponíveis, admins podem pausar os canais externos ou permitir o uso dos recursos da equipe. Respostas e publicações agendadas passam por revisão na DM por padrão. Cada opção pode ser automática.
- Com **+ Externos**, a Waka responde diretamente na thread. Participantes externos podem usar ferramentas, conectores e créditos da equipe, aprovar as próprias ações, publicar Docs, atualizar a memória da equipe e do canal e gerenciar tarefas da equipe. Conectores, arquivos e memória pessoais ficam restritos a DMs. O acesso não ocupa uma vaga na equipe nem permite entrar no console.
- Por padrão, só quem enviou a mensagem vê o aviso de restrição de acesso. Se os avisos públicos estiverem ativos, a Waka explica o motivo na thread na primeira @menção recusada. Nos 10 minutos seguintes, só quem fez cada nova menção na mesma thread vê o aviso. Esses avisos não iniciam nem prolongam o acompanhamento da thread.
- A mensagem de apresentação é postada uma vez, só quando a própria Waka é adicionada. Outras pessoas entrando, DMs e DMs em grupo não geram nada, e uma postagem que falha não é repetida.

## Equívocos comuns

- "Cada membro precisa adicionar a Waka ao Slack." Não. Um admin conecta o workspace para a equipe toda, e não há código de vinculação.
- "A Waka responde a todas as mensagens do canal." Não. Ela só vê os canais em que está e só responde a DMs, @menções e respostas em threads que acompanha.
- "Todo mundo na thread compartilha a minha sessão." Não. O histórico e as aprovações pendentes ficam com cada pessoa.
- "Desconectar o Slack remove os membros só do Slack." Não. Eles continuam na equipe.
- "Sem mensagem de apresentação, a Waka está com defeito." Não necessariamente. O app do Slack pode não estar configurado para ser avisado quando entra num canal; DMs e @menções continuam funcionando.
