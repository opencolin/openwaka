---
id: web-chat
title: Chat na web
summary: Converse com a Waka na página Chat: uma conversa privada por equipe, respostas em tempo real, aprovações com clique, downloads privados e cards para conectar WhatsApp/Telegram/Slack.
source: ce62ca35bfe0
---

## O que faz

A página "Chat" do console na web da Waka é uma conversa privada, só entre você e a Waka da sua equipe. Ela usa as mesmas habilidades, arquivos e conexões do WhatsApp, do Telegram, do iMessage e do Slack. As respostas aparecem enquanto a Waka escreve, e os resultados das tarefas agendadas que você criou aqui chegam na mesma conversa.

## Disponibilidade e pré-requisitos

- O chat na web não precisa de configuração. Ele funciona assim que você entra, e a página "Chat" é onde o console abre depois do login.
- Você tem uma conversa por equipe. Trocar de equipe no console abre a conversa daquela equipe.

## Como usar

- Abra "Chat" e digite o seu pedido. Numa conversa nova e vazia, a Waka começa com uma breve apresentação no seu idioma: algumas coisas que ela pode fazer com as habilidades e conexões que a sua equipe realmente tem, e quais apps de mensagem estão disponíveis. Essa primeira resposta conta como um pedido normal.
- Aprovações e perguntas aparecem como botões abaixo da resposta da Waka. Clique num deles, digite o número ou o texto dele ou responda com uma palavra curta de confirmação ou cancelamento no seu idioma para a aprovação ativa (veja [Aprovações](approvals.md)). Os botões travam depois que você escolhe ou quando a conversa segue adiante. Pedidos para entrar num serviço conectado ou conectar o WhatsApp, o Telegram ou o Slack (para admins) aparecem como link ou card com botão no chat.
- Para mandar imagens ou arquivos para a Waka, clique no botão de clipe, arraste-os para a caixa de mensagem ou cole uma captura de tela. Cada arquivo é enviado na hora; mande a mensagem quando estiverem prontos, com ou sem texto. Suas imagens e vídeos aparecem na sua mensagem, e os outros arquivos viram links que só você consegue abrir.
- Interrompa uma resposta em andamento com "Parar".
- Se a resposta for interrompida, por exemplo por queda de conexão, a página mostra "Ainda trabalhando…" e continua buscando a resposta por até 30 minutos. Enquanto isso, você pode mandar outra mensagem.
- Os arquivos que a Waka envia chegam como um link de download que só você consegue abrir. Imagens (PNG, JPEG, GIF, WebP) e vídeos (MP4, WebM, MOV) também aparecem na resposta: clique na imagem, ou no botão de ampliar do vídeo, para ver em tamanho maior. Outros arquivos, incluindo SVG, mostram um ícone do tipo antes do link e ganham um card com o nome e o tipo do arquivo no fim da resposta; clique em qualquer um dos dois para baixar.
- Um link para um [Doc online](online-docs.md) que a Waka envia mostra o ícone de Doc antes do link e ganha um card no fim da resposta; clique em qualquer um dos dois para abrir o Doc em uma nova aba.
- Cada arquivo ou Doc ganha um único card, na ordem em que a resposta o cita pela primeira vez, não importa quantas vezes apareça. Os cards aparecem quando a resposta termina.
- Acima da caixa de mensagem, o botão "N arquivos" conta todos os arquivos e Docs que a Waka enviou na conversa, do mais recente ao mais antigo. Clique para abrir a lista e clique em um item para abrir ou baixar. O botão só aparece quando há pelo menos um.
- Endereços de e-mail na resposta são copiados quando você clica neles, com um aviso rápido de "Copiado". Eles não abrem o seu app de e-mail.
- Abaixo de cada resposta concluída, "Copiar" copia a resposta inteira em Markdown. Respostas que pedem uma aprovação ou um login não têm esse botão.
- Acima da caixa de mensagem, um aviso pode indicar apps de mensagem que a sua equipe oferece e que você ainda não vinculou. Você pode fechar o aviso.

## Limites

- Uma mensagem pode levar até 10 arquivos de até 25 MB cada. Áudios anexados no chat na web não são transcritos; para mandar um áudio para a Waka, use o WhatsApp, o Telegram ou o Slack.
- Cada arquivo que a Waka envia tem limite de 25 MB.
- "Parar" pede para a Waka cancelar; uma resposta quase pronta ainda pode terminar.
- As respostas exibem Markdown, inclusive tabelas.

## Equívocos comuns

- "Meu chat na web e o WhatsApp têm o mesmo histórico." Não. Cada app tem a própria conversa; arquivos e memória são compartilhados entre eles.
- "Duas abas do navegador me dão duas conversas." Não. As duas abas mostram a mesma conversa, e as mensagens enviadas enquanto a Waka está trabalhando esperam a vez.
