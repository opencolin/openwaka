---
id: who-can-use-waka
title: Quem pode usar a Waka
summary: Quem pode falar com a Waka em cada app e quando o Slack Connect permite participantes externos.
source: 007b706949c4
---

## O que faz

A Waka verifica a pessoa e a equipe antes de atender a um pedido. Só membros têm acesso, salvo quando um admin permite pedidos externos em um canal verificado do Slack Connect.

Cada membro tem conversas separadas e pode usar arquivos e contas pessoais em chats individuais.

## Disponibilidade e pré-requisitos

Quem pode falar com a Waka, em cada app:

- Chat na web: qualquer pessoa com login no console que seja membro da equipe. Cada pessoa tem a própria conversa em cada equipe.
- WhatsApp: membros da equipe que vincularam a conta do WhatsApp na página "Apps de mensagens". Um número não vinculado recebe uma resposta com um link para configurar, e nenhum pedido é executado.
- Telegram: membros da equipe que vincularam a conta do Telegram em "Apps de mensagens". Uma conta não vinculada recebe o aviso para vincular primeiro em "Apps de mensagens".
- iMessage: membros da equipe que vincularam o número de telefone em "Apps de mensagens" e confirmaram a equipe com SIM. Um número não vinculado recebe no máximo uma resposta por dia com um link para configurar, e nenhum pedido é executado. Quando o administrador passa o número do iMessage, um número que ele não adicionou não recebe resposta nenhuma. Em um grupo do iMessage em que um membro vinculado usa a Waka, pessoas não vinculadas também podem perguntar à Waka, com os limites abaixo.
- Slack: pessoas do workspace do Slack que o admin da sua equipe conectou. Uma pessoa cujo e-mail verificado no Slack bate com uma conta que já está na equipe usa essa conta. Qualquer outro membro pleno do workspace vira membro só do Slack da equipe na primeira DM ou @menção.

O WhatsApp, o Telegram e o iMessage precisam estar configurados na sua instalação, e o Slack precisa ser conectado por um admin da equipe, antes que alguém possa usá-los.

## Como usar

- Para dar acesso a um colega, um admin da equipe convida a pessoa por e-mail ou compartilha o link de convite da equipe na página "Membros". Num workspace do Slack conectado, os membros plenos do workspace podem simplesmente mandar uma DM ou @mencionar a Waka.
- Se a Waka responder que você precisa vincular a sua conta, abra "Apps de mensagens" no console na web e vincule o WhatsApp, o Telegram ou o iMessage por lá.
- Se você usa só o Slack e quer ter a sua memória pessoal e as suas contas privadas, entre no console com o mesmo e-mail verificado do seu perfil do Slack e entre na equipe. A partir daí, a Waka reconhece você como essa conta no Slack.

## Limites

- Convidados do Slack (de um canal ou de vários canais) não podem usar a Waka, a menos que o e-mail verificado deles no Slack bata com uma conta que já está na equipe; nesse caso, usam essa conta. A Waka avisa aos demais que eles precisam de uma conta de equipe verificada na Waka com o mesmo e-mail.
- Pessoas externas precisam mencionar a Waka com @ em um canal habilitado. Elas não se tornam membros da equipe. Bots e contas excluídas não podem fazer pedidos.
- Por padrão, só quem enviou a mensagem vê o aviso de restrição de acesso. Se os avisos públicos estiverem ativos, todos na thread veem a primeira recusa. Nos 10 minutos seguintes, só quem fez cada nova menção na mesma thread vê o aviso.
- Por padrão, canais compartilhados usam apenas a memória do canal. As [permissões do Slack Connect](channel-slack.md) também podem permitir ler e atualizar a memória da equipe.
- A memória pessoal só é usada em conversas individuais: chat na web, WhatsApp, Telegram ou iMessage vinculados e DMs no Slack (para quem tem conta completa). Nos canais, a Waka usa a memória da equipe e do canal, conforme o canal permitir. Em um grupo do iMessage, a Waka usa a memória do próprio grupo e também a memória da equipe quando o grupo é confiável.
- As respostas de IA no WhatsApp são limitadas por região. Por padrão, só números da UE, da Islândia, de Liechtenstein, da Noruega, do Brasil e da Turquia recebem respostas. Outros números podem ser vinculados, mas recebem um aviso "unavailable for this number". O admin da instalação pode desativar essa verificação ou liberar uma equipe para que seus membros vinculados conversem de qualquer região.
- WhatsApp e Telegram são apenas para conversas privadas: a Waka não participa de grupos no WhatsApp ou no Telegram. No iMessage (Linq), a Waka pode participar de grupos quando chamada pelo nome ou respondida diretamente: cada grupo usa uma sessão compartilhada própria, sem memória pessoal, contas pessoais ou aprovações no grupo; todo grupo começa no modo somente grupo, sem memória da equipe, arquivos da equipe ou contas da equipe, e um membro vinculado liga ou desliga os recursos da equipe (`Waka, trust this group`, `Waka, untrust this group`, `Waka, confirm group`, `Waka, group status`); pessoas não vinculadas só podem perguntar no modo somente grupo, sem dados da equipe e sem dados pagos da web em tempo real, e as anotações guardadas no modo somente grupo ficam separadas das guardadas enquanto o grupo é confiável; pedidos que envolvem dados pessoais são encaminhados ao chat individual da pessoa no iMessage.
- Uma conta do WhatsApp, uma conta do Telegram ou um número do iMessage pertence a um membro da equipe por vez. Para transferir o vínculo para outro membro, confirme no chat vinculado.

## Equívocos comuns

- "Qualquer pessoa que encontrar o número do WhatsApp, o bot do Telegram ou o número do iMessage pode usar a nossa Waka." Não. Em uma conversa individual, contas não vinculadas recebem instruções de configuração, não respostas. Em um grupo do iMessage em que um membro vinculado usa a Waka, os outros participantes podem perguntar à Waka, mas não recebem dados da equipe.
- Entrar em um canal do Slack não dá aos convidados acesso automático à Waka.
- "Membros só do Slack são iguais aos membros completos." Eles podem conversar no Slack e usar a memória da equipe e do canal, mas não podem entrar no console, não têm memória pessoal e não podem ser admins até entrarem com uma conta verificada correspondente.
- Permitir pedidos externos deixa a Waka usar o conhecimento da equipe em respostas visíveis a pessoas de fora. Confira o público do canal antes.
