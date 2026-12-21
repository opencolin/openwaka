---
id: team-members-and-roles
title: Membros da equipe e funções
summary: Como consultar o e-mail ou ID do Slack de colegas, entrar numa equipe, convidar ou remover pessoas, gerenciar funções e trocar de equipe.
source: be4ff2f319bc
---

## O que faz

Uma equipe é o grupo de pessoas que compartilha uma Waka: as habilidades, os arquivos da equipe, as conexões da equipe e a memória da equipe. Cada pessoa da equipe tem uma de duas funções:

- Admin: gerencia a equipe. Admins convidam e removem pessoas, mudam funções, editam as configurações da equipe, conectam o Slack, gerenciam as habilidades da equipe, as contas conectadas da equipe e os servidores MCP personalizados e, quando a cobrança está ativada, mudam o plano e compram créditos.
- Membro: usa a Waka no chat na web e nos apps de mensagem que vinculou, vê a lista de membros e as configurações da equipe, adiciona as próprias contas conectadas privadas e gerencia as próprias tarefas agendadas.
- Todos podem consultar o saldo da equipe e o próprio uso. Só admins veem o detalhamento da equipe. Consulte [Créditos e cobrança](credits-and-billing.md).
- Todos podem consultar o [estilo e as instruções](personalization-and-brand-kit.md) e ajudar a montar o kit de marca. Só administradores podem mudar o estilo ou as instruções.

Quem cria a equipe é admin. Toda equipe precisa de pelo menos um. Em conversas internas verificadas, pergunte à Waka sua função, os nomes e e-mails dos admins ou o e-mail ou ID do Slack de um colega. Tarefas agendadas nessas conversas também podem consultar colegas.

Busque por nome, e-mail ou nome de usuário do Slack. A busca inclui membros plenos do workspace conectado que nunca usaram a Waka. Em workspaces grandes, pode ser parcial. Ela não indica quem participa de um canal e fica indisponível no Slack Connect e em conversas com convidados ou participantes não verificados.

## Disponibilidade e pré-requisitos

Em "Configurações" (engrenagem ao lado do seu nome), use "Membros" para pessoas e funções, "Equipe" para ajustes e transferência de administração e "Perfil" para suas equipes.

Com o e-mail configurado, a Waka envia cada convite. Caso contrário, o admin copia o link e o envia em particular.

## Como usar

- Em "Membros", admins escolhem "Convidar pessoas". Na aba "E-mail", cole até 20 endereços separados por vírgula, espaço ou quebra de linha. Escolha "Administrador" ou "Membro". Use o endereço de e-mail da própria pessoa. Cada endereço pode ter apenas um convite pendente por vez.
- Na aba "Link de convite", admins criam um link para qualquer pessoa com conta na Waka entrar como membro. Se vazar, gere outro ou desative-o. O antigo para de funcionar na hora, sem afetar quem já entrou. Se alguém sair ou for removido, o link é desativado.
- A aba "Convites" mostra função, remetente e validade. Admins podem copiar links, revogar convites ou reenviá-los por e-mail se configurado. Convites pendentes expiram se o remetente sair ou perder a administração, ou se o destinatário sair ou for removido.
- Abra o link e entre ou crie uma conta para aceitar. Use o endereço convidado se recebeu o convite por e-mail. Troque de conta se necessário. Você também pode recusar.
- Mudar uma função (admins): escolha "Administrador" ou "Membro" na linha da pessoa em "Membros".
- Remover alguém (admins): use o menu da linha e confirme. A pessoa perde o acesso à equipe, e as contas do WhatsApp, do Telegram ou do iMessage que ela vinculou para essa equipe são desvinculadas. Você pode convidá-la de novo depois.
- Deixar de ser admin: na página "Equipe", na seção "Transferir administração", escolha "Transferir" e o novo administrador; você passa a ser membro.
- Sair de uma equipe: em "Perfil", escolha "Sair da equipe". Você precisa de um novo convite para voltar, e os seus vínculos do WhatsApp, do Telegram ou do iMessage com essa equipe são removidos.
- Troque de equipe pelo menu lateral ou pelo "Perfil". Onde várias equipes são permitidas (inclusive em openwaka.com), use "Criar equipe" para ser admin. A opção some ao atingir o limite de equipes que você administra (três por padrão). Outras associações não contam. Cada equipe tem seu chat, arquivos, memória e configurações.

## Limites

- Uma equipe pode ter até 100 membros. Membros só do Slack (veja abaixo) não contam para esse limite.
- Uma instalação que a sua organização roda tem uma só equipe, a menos que quem opera a instalação ative várias equipes. Nela, "Criar equipe" não aparece, e as pessoas entram na equipe por convite ou link de convite.
- Um link de convite sempre adiciona as pessoas como membros. Só um convite por e-mail pode tornar alguém admin diretamente.
- O último admin não pode sair, ser removido nem virar membro. Passe o papel de admin antes. Excluir sua conta da Waka em "Perfil" segue a mesma regra de admin único quando há outros membros no console; veja [Dados e privacidade](data-and-privacy.md).
- Você não pode mudar a própria função nem se remover na página "Membros"; use "Transferir administração" ou "Sair da equipe".
- Quando o e-mail está configurado, uma equipe pode enviar até 50 e-mails de convite a cada 24 horas, contando os reenvios. O link de convite continua funcionando além disso.
- Membros plenos do Slack sem conta correspondente entram na equipe ao enviar uma DM ou @mencionar a Waka pela primeira vez. Têm a marca Slack em "Membros", sem acesso ao console nem à função de admin. Ao entrarem na equipe com uma conta cujo e-mail verificado coincide com o perfil do Slack, a Waka usa essa conta.
- Após a remoção ou saída da equipe, uma DM ou @menção no Slack não restaura o acesso. Peça um novo convite ao admin e aceite com uma conta que corresponda ao seu e-mail do Slack.

## Equívocos comuns

- "Admins podem ler meus arquivos privados ou usar minhas contas privadas." Não. Os direitos de admin valem para as configurações da equipe e os recursos compartilhados, não para os seus arquivos privados, contas conectadas privadas ou memória pessoal.
- “Só admins podem usar a página Equipe.” Todos podem ver as configurações e escolher seu [modelo pessoal](model-selection.md).
- "Sair de uma equipe apaga a equipe." Não. A equipe e os arquivos compartilhados continuam para todo mundo; só um admin pode excluir uma equipe, na página "Equipe".
- "Desconectar o Slack remove os membros só do Slack." Não. Eles continuam na equipe até um admin removê-los.
