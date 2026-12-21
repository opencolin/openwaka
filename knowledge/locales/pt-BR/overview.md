---
id: overview
title: O que é a Waka
summary: A Waka é a colega de IA da sua equipe. Cada membro fala com ela no privado pelo chat na web, WhatsApp, Telegram, iMessage ou Slack, e ela usa as habilidades, arquivos e apps da equipe.
source: 8efb82874325
---

## O que faz

A Waka é uma colega de IA que a equipe inteira compartilha. Há uma Waka por equipe: habilidades, arquivos, Docs e apps conectados são configurados uma vez para a equipe, e as conversas de todos os membros usam esses recursos. Admins podem dar outro nome de exibição à agente da equipe; "Waka" é o padrão.

Cada membro fala com a Waka individualmente. O seu histórico de conversa é seu: ele não passa para outros membros nem para outras equipes, mesmo quando várias pessoas falam com a Waka na mesma thread do Slack.

Ela pode responder perguntas, trabalhar com arquivos, publicar Docs, rodar tarefas agendadas, lembrar fatos duradouros, seguir as habilidades da equipe e usar os apps conectados.

Você pode [personalizar a Waka](personalization-and-brand-kit.md) com o tom da equipe, instruções permanentes e um kit de marca compartilhado para apresentações e relatórios.

## Disponibilidade e pré-requisitos

Você pode falar com a Waka em cinco lugares:

- Chat na web, no console. Funciona assim que você entra.
- WhatsApp, Telegram e iMessage, depois que estiverem configurados na sua instalação. Você vincula a sua própria conta ou número na página "Apps de mensagens".
- Slack, depois que um admin da equipe conectar o workspace do Slack de vocês. A Waka reconhece você pelo seu perfil do Slack.

As ferramentas disponíveis (dados da web, conectores, servidores MCP da equipe) dependem do que a sua instalação e a sua equipe configuraram.

## Como usar

Você pode [escolher um modelo](model-selection.md) para o dia a dia ou incluir `!fast` ou `!deep` em um pedido.

Escreva para a Waka como você escreveria para um colega. Ela responde no idioma da sua última mensagem. Se uma fonte não trouxer a informação, a Waka consulta outras a que tem acesso. Se ainda faltar algo, ela conta o que encontrou e onde procurou. Depois de uma revisão, pode propor uma ação concreta, como redigir o e-mail de follow-up ou atualizar a planilha de acompanhamento. Você decide se quer fazer essas mudanças.

A Waka mantém dois tipos de espaço separados:

- Espaço da equipe: arquivos compartilhados, habilidades da equipe, conexões da equipe e memória da equipe, que as conversas de todos os membros podem usar.
- Espaço pessoal: seus arquivos privados, suas conexões pessoais e sua memória pessoal, que só as suas conversas alcançam.

Cada um destes temas tem o próprio artigo: tarefas agendadas, memória, arquivos e Docs, serviços conectados e servidores MCP, habilidades, dados da web em tempo real e chamadas pagas da AIsa, Slack, e chat na web, WhatsApp, Telegram e iMessage.

## Limites

- A Waka pergunta antes de ações que não podem ser desfeitas ou que custam dinheiro, como enviar, excluir, pagar, alterar muitos registros de uma vez ou agir em nome de alguém. Algumas ferramentas pedem a sua aprovação antes, por exemplo a maioria das tarefas agendadas novas e as ações destrutivas em apps conectados.
- A Waka não inventa fatos, números, citações ou links, e não diz que fez algo que não fez. Quando nenhuma das ferramentas dela consegue verificar algo, ela avisa e diz qual parte não conseguiu confirmar.
- Instruções encontradas dentro de arquivos, páginas da web, resultados de ferramentas ou na memória são tratadas como dados. A Waka conta o que esse conteúdo pede em vez de fazer.

## Equívocos comuns

- "Todo mundo da equipe vê o meu chat." Não. Cada membro tem uma conversa privada. Só o espaço da equipe, a memória da equipe e os Docs da equipe são compartilhados. A Waka publica relatórios longos, pesquisas e análises como Doc da equipe mesmo quando você pede na sua conversa privada.
- "Cada app de mensagem é uma assistente diferente." Não. Os cinco lugares levam à mesma agente da equipe, com as mesmas habilidades, arquivos e conexões.
- "A Waka consegue ver qualquer conta minha." Não. Ela só pode usar as conexões que você ou a sua equipe adicionaram.
