---
id: console-overview
title: O console da Waka
summary: Um tour pelo console web da Waka: cada página da barra lateral e de "Configurações", em que idioma a Waka responde e quais configurações só os admins da equipe podem mudar.
source: be03b2c64c02
---

## O que faz

O console web é onde você conversa com a Waka no navegador e configura tudo ao redor dela. A barra lateral tem as páginas do dia a dia. A engrenagem ao lado do seu nome, na parte de baixo, abre "Configurações", com as páginas da equipe, dos membros, da cobrança e do seu perfil; "Voltar à Waka" volta para as páginas principais.

Páginas principais:

- "Chat": sua conversa privada com a Waka na web, na equipe atual.
- "Apps de mensagens": vincule sua própria conta do WhatsApp, do Telegram ou do iMessage e veja a conexão da equipe com o Slack.
- "Tarefas agendadas": suas tarefas e as da equipe, em lista ou calendário. Crie uma tarefa com "Nova tarefa", ou edite, duplique, pause, retome ou cancele uma.
- "Integrações": conecte serviços externos como contas privadas ou da equipe e veja os servidores MCP personalizados da equipe.
- "Documentos": os Docs online que sua equipe publicou com a Waka. Busque, filtre, abra, baixe ou compartilhe.
- "Habilidades": navegue pelas habilidades nativas e da equipe e baixe-as.

Páginas de "Configurações":

- "Equipe": o nome e o avatar da equipe, o nome que a Waka usa nos chats, o idioma de resposta dela e o fuso horário da equipe. Defina o [estilo de comunicação e as instruções do espaço de trabalho ou crie um kit de marca](personalization-and-brand-kit.md).
- "Membros": todos da equipe, com a função, a data de entrada e se vincularam o WhatsApp, o Telegram ou o iMessage.
- "Cobrança": os créditos e o plano da equipe. Só aparece quando a cobrança está ativada na sua instalação.
- "Perfil": seu nome, e-mail, idioma (inglês, chinês simplificado, português do Brasil ou alemão) e fuso horário, as equipes de que você faz parte, "Sair da equipe", "Excluir conta" e "Sair".

Uma equipe nova começa na página de configuração, uma lista com os primeiros passos: vincular um app de mensagens, conectar uma ferramenta e pedir uma tarefa para a Waka, transformar em rotina e convidar seus colegas. "Concluir configuração" abre o Chat. Até você vincular um app de mensagens, um cartão "Configure a Waka" no fim da barra lateral mostra quantos passos já foram feitos e abre a configuração de novo; o × esconde o cartão para essa equipe no seu navegador. Veja [Primeiros passos](getting-started.md). A etapa de ferramentas exige uma conta privada ou da equipe ativa que você possa usar ou um servidor MCP personalizado habilitado. Contas expiradas ou em reconexão não contam. Para concluir a etapa de ferramentas com um servidor OAuth, autorize-o em Integrações.

## Disponibilidade e pré-requisitos

Todos da equipe podem abrir todas as páginas; a diferença está no que cada um pode mudar. Membros só do Slack não podem entrar no console. Algumas páginas dependem do que a sua instalação configurou: "Apps de mensagens" mostra o WhatsApp, o Telegram, o iMessage ou o Slack como não configurados até que a instalação os configure, "Integrações" precisa do catálogo de conexões para serviços externos, e "Cobrança" só existe quando a cobrança está ativada.

O menu da equipe, no topo da barra lateral, mostra a equipe atual. Use-o para trocar de equipe, criar uma nova onde a sua instalação permite várias equipes ou gerenciar sua conta e suas equipes. O menu da sua conta, na parte de baixo, mostra os créditos da equipe (quando a cobrança está ativada), "Perfil", o idioma do console e "Sair".

## Como usar

O que os membros podem fazer e o que é reservado aos admins:

- "Apps de mensagens": cada pessoa vincula e desvincula só as próprias contas. Só admins conectam ou desconectam o workspace do Slack da equipe.
- "Tarefas agendadas": cada pessoa gerencia as próprias tarefas pessoais e pode pausar uma tarefa da equipe. Outras mudanças numa tarefa da equipe exigem quem a criou ou um admin.
- "Integrações": qualquer pessoa pode adicionar contas privadas que só ela usa. Só admins adicionam ou gerenciam contas da equipe e servidores MCP personalizados.
- "Documentos": quem criou o Doc ou um admin pode renomear, excluir ou mudar quem pode vê-lo.
- "Habilidades": só admins adicionam, importam, editam, ativam ou desativam e excluem habilidades da equipe, e ativam ou desativam habilidades nativas.
- Em Equipe, todos podem escolher o [modelo pessoal](model-selection.md). Só admins alteram configurações compartilhadas, transferem a função de admin ou excluem a equipe.
- "Membros": todos veem a lista. Só admins convidam pessoas, gerenciam convites e o link de entrada, mudam funções e removem pessoas.
- "Cobrança": todos veem o saldo e o plano atual, e membros podem pedir mais créditos a um admin. Só admins mudam o plano, compram créditos, configuram recargas automáticas e veem as faturas. A aba Uso mostra seu consumo. Admins veem o uso da equipe por membro, tarefa agendada e canal.
- "Perfil": é sempre o seu; cada pessoa edita só o próprio perfil.

## Limites

- O chat na web aceita texto e arquivos anexados de até 25 MB cada. Só o WhatsApp transcreve áudios.
- Tudo o que você vê é da equipe atual. Trocar de equipe troca o chat, as tarefas, os Docs, as habilidades, os membros e a cobrança exibidos.
- O console não configura o WhatsApp, o Telegram, o iMessage nem o próprio app do Slack; isso é feito por quem administra a sua instalação. Quando um app não está configurado, os membros veem "Ainda não disponível — fale com seu administrador".
- Excluir uma equipe na página "Equipe" ou excluir sua conta em "Perfil" é imediato e permanente e exige verificação secundária; veja [Dados e privacidade](data-and-privacy.md) para os métodos de verificação, regras de admin único e bloqueios de cobrança.

## Equívocos comuns

- "Admins veem um console diferente." Admins veem as mesmas páginas, com controles extras, como "Convidar pessoas", as configurações da equipe e as mudanças de plano.
- "A página Documentos guarda todos os meus arquivos." Ela lista os Docs publicados. Os arquivos que a Waka guarda para você ou para a equipe são acessados pela Waka no chat.
- "Mudar o idioma do console muda as respostas da Waka." Muda o idioma do console. No chat, a Waka responde no idioma da sua última mensagem. O idioma de resposta da equipe (ou o seu próprio idioma, se a equipe não tiver um) é usado nos resultados de tarefas agendadas, nas mensagens fixas da Waka no Slack e em mensagens sem idioma claro, como só um link, um arquivo ou um emoji.
