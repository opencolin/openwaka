---
id: model-selection
title: Como escolher o modelo de resposta
summary: Escolha seu modelo, defina padrões para a equipe e os canais do Slack ou use !fast e !deep em uma única resposta.
source: 93d1fc8ffed3
---

## O que faz

Você pode escolher um modelo para o dia a dia e trocar para um pedido específico. Um admin define o modelo do espaço de trabalho e os modelos de `!fast` e `!deep`.

## Disponibilidade e pré-requisitos

Os comandos funcionam no chat web, WhatsApp, Telegram, iMessage e Slack. Se a instalação usa um único modelo, a seção Modelo fica somente para leitura e os comandos mantêm esse modelo.

## Como usar

- Abra **Configurações → Equipe → Modelo**. Escolha **Seu modelo padrão** ou **Padrão do espaço de trabalho** para seguir a equipe. Essa escolha só vale para você nesta equipe.
- Experimente “!fast Resuma este e-mail” ou “!deep Compare estas propostas”. Use o comando como palavra separada em qualquer parte da mensagem. No chat web, digite `!` para ver os modelos.
- Admins podem escolher **Usar modelo padrão** para manter o modelo habitual de um comando. Em **Apps de chat → Slack → Gerenciar canais**, podem escolher um modelo para cada canal em que a Waka entrou, inclusive no Slack Connect. Também podem pedir no chat web ou por DM no Slack e aprovar a mudança.

Em uma conversa interna verificada no Slack, quando o comando se aplica, uma reação temporária ⚡ ou 🧠 indica que a Waka está trabalhando. A resposta final mostra o modelo. Esses sinais ficam ocultos em conversas externas ou não verificadas.

## Limites

Um comando ativo tem prioridade. Depois vêm os modelos do canal do Slack, pessoal e do espaço de trabalho, nessa ordem. Tarefas agendadas usam o modelo do canal ou do espaço de trabalho. No Slack Connect e em conversas com convidados ou pessoas não verificadas, o modelo pessoal e `!deep` não se aplicam. Você ainda pode usar `!fast`.

A Waka ignora comandos em código e em linhas de citação. Se usar os dois comandos juntos, o modelo habitual continua em uso.

## Equívocos comuns

O pedido seguinte volta ao modelo habitual. Os comandos preservam suas configurações.
