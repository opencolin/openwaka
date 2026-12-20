---
id: getting-started
title: Primeiros passos
summary: Do cadastro ao primeiro resultado: entre, crie uma equipe ou entre numa, converse no console ou num app de mensagem vinculado, conecte um serviço se quiser e faça um pedido à Waka.
source: 984f69052890
---

## O que faz

A Waka é uma colega de IA que você encontra no console web e, depois de configurada, no WhatsApp, no Telegram, no iMessage e no Slack. Este artigo leva você do primeiro login até o primeiro resultado.

## Disponibilidade e pré-requisitos

- Você precisa de um endereço de e-mail. No serviço hospedado, cadastre-se em openwaka.com. Se a sua organização roda a própria instalação da Waka, use o endereço que o admin dela passar.
- Em openwaka.com, o Slack, os serviços conectados, os dados da web em tempo real e a cobrança já estão configurados; a página "Apps de mensagens" mostra quais outros apps de mensagens você pode vincular. Numa instalação própria, o admin decide quais desses recursos ficam disponíveis, e o que não estiver configurado aparece como não configurado no console.
- Tudo o que você faz acontece dentro de uma equipe. Seus chats, os arquivos da equipe, as conexões e os créditos pertencem à equipe em que você está trabalhando.

## Como usar

Se começar na página do Slack, clique em Adicionar ao Slack e entre na sua conta. Escolha uma equipe que você administra ou dê um nome à nova equipe. Em Apps de mensagens, clique em Adicionar ao Slack e confira as permissões no Slack. Depois de aprovar, envie uma mensagem direta à Waka.

1. Entre. Na página de login, digite seu e-mail e uma senha (escolha "Criar conta" na primeira vez; a senha precisa ter pelo menos 12 caracteres) ou, onde o login por e-mail estiver disponível, digite seu e-mail e o código de 6 dígitos que chega nele. Você também pode ver "Continuar com Google" ou "Continuar com AIsa".
2. Tenha uma equipe. Se alguém mandou um convite ou um link de entrada na equipe, abra-o primeiro: você entra nessa página e cai direto na equipe da pessoa. Caso contrário, dê um nome à sua equipe e escolha onde ela vai conversar com a Waka: Slack, seu próprio WhatsApp, Telegram ou iMessage, ou só a web por enquanto. A lista mostra apenas os apps que a sua instalação configurou. Você vira admin da equipe. Se você entrou por um link que a Waka mandou, como o link numa conversa do Telegram ainda não vinculada, a Waka cria uma equipe chamada Default e abre esse link. Onde a instalação permite várias equipes (openwaka.com permite), você pode criar outras depois no menu de equipes, no topo da barra lateral, com "Criar equipe". Uma instalação que a sua organização roda tem uma só equipe por padrão: a primeira conta cria a equipe, e as demais pessoas entram nela com um convite ou link de entrada.
3. Configure sua equipe. Uma equipe nova abre numa página de configuração com quatro passos: vincular o app de mensagens que você escolheu (Telegram e iMessage se vinculam ali mesmo), conectar uma ferramenta e pedir uma tarefa para a Waka, transformar em rotina e convidar seus colegas. Um passo aparece como "Concluído" quando já vale para você. "Deixar a Waka fazer" envia o que você escreveu como uma tarefa única: ela começa em um ou dois minutos, e o resultado chega no app de mensagens que você vinculou ou no chat da web. Todos os passos são opcionais; "Concluir configuração" abre o Chat. A etapa de ferramentas exige uma conta privada ou da equipe ativa que você possa usar ou um servidor MCP personalizado habilitado. Contas expiradas ou em reconexão não contam. Uma ferramenta OAuth só conta na configuração quando está ativa e autorizada.
4. Convide seus colegas (admins). Na página "Membros", escolha "Convidar pessoas" para convidar por e-mail ou compartilhe o link de entrada na equipe.
5. Comece a conversar. A página "Chat" abre depois da configuração e sempre que você entra. Numa conversa nova, a Waka começa com uma breve apresentação e algumas coisas que pode fazer pela sua equipe.
6. Se quiser, use um app de mensagem. Em "Apps de mensagens", vincule sua conta do WhatsApp, do Telegram ou do iMessage ou, se você for admin, conecte o workspace do Slack da equipe com "Adicionar ao Slack".
7. Se quiser, conecte um serviço. Na página "Integrações", conecte uma conta de um serviço externo para a Waka poder ler e agir nele.
8. Faça um pedido. Escreva o que precisa com palavras simples, por exemplo "Resuma esta página para mim" com um link, ou "Toda segunda às 9h, me mande a lista de tarefas em aberto". Antes de fazer algo que precisa do seu OK, a Waka pede sua aprovação.
9. Encontre o resultado. A Waka responde no chat onde você pediu. Os arquivos que ela manda chegam como link de download privado no chat na web e como anexo nos apps de mensagem. Por padrão, os resultados agendados voltam para esse chat. No Slack, você pode pedir uma publicação em um canal ou aprovar uma DM para um colega. Você também pode aprovar a mudança de canal do seu relatório de equipe. Envie `!stop` para interromper uma resposta ou `!mute` para pausar as respostas automáticas na thread de um canal.

## Limites

- O WhatsApp, o Telegram, o iMessage e o Slack só aparecem depois de configurados para a sua instalação.
- Se os códigos por e-mail estiverem ativados e o envio estiver indisponível, tente novamente quando o serviço voltar. Para vincular um provedor de login ou adicionar um e-mail, é preciso ter entrado nos últimos 15 minutos. Na primeira verificação de e-mail de uma conta existente, vincule novamente o WhatsApp, o Telegram e o iMessage em Apps de chat.
- No login com senha não há como redefinir a senha, então guarde-a bem.
- Um link de entrada na equipe sempre faz de você membro; só um convite pode fazer de você admin. Um convite só funciona para o endereço de e-mail para o qual foi enviado.
- Uma instalação que a sua organização roda tem uma só equipe, a menos que quem opera a instalação ative várias equipes. Nela, quem se cadastra sem convite ou link de entrada vê "Peça um convite" em vez de criar uma equipe.
- Uma equipe pode ter até 100 membros, sem contar quem usa a Waka só pelo Slack.
- Onde a cobrança está ativada (em openwaka.com está), a primeira equipe que você cria pode receber créditos iniciais: por padrão US$ 2,50 no começo, mais US$ 10 ao conectar o Slack, mais US$ 2,50 ao vincular um app de mensagem e mais US$ 10 quando alguém entra na equipe ou a equipe assina um plano. Veja [Créditos e cobrança](credits-and-billing.md). As próximas começam com saldo zero.

## Equívocos comuns

- "Preciso de um app de mensagem para usar a Waka." Não. O chat na web funciona logo depois do login, sem configuração.
- "Para entrar na equipe de um colega, preciso me cadastrar antes." Não. Abra o convite ou o link de entrada e entre ou crie sua conta nessa mesma página.
- "Cada app de mensagem é uma Waka diferente." Não. Chat na web, WhatsApp, Telegram, iMessage e Slack levam todos à mesma Waka da equipe. Cada app mantém a própria conversa, enquanto arquivos e memória valem em todos.
