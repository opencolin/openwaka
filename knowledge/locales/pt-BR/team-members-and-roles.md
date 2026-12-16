---
id: team-members-and-roles
title: Membros da equipe e funções
summary: Como as pessoas entram numa equipe da Waka por convite por e-mail ou link de convite, o que admins e membros podem fazer e como mudar funções, remover pessoas e trocar de equipe.
source: 75799c42520d
---

## O que faz

Uma equipe é o grupo de pessoas que compartilha uma Waka: as habilidades, os arquivos da equipe, as conexões da equipe e a memória da equipe. Cada pessoa da equipe tem uma de duas funções:

- Admin: gerencia a equipe. Admins convidam e removem pessoas, mudam funções, editam as configurações da equipe, conectam o Slack, gerenciam as habilidades da equipe, as contas conectadas da equipe e os servidores MCP personalizados e, quando a cobrança está ativada, mudam o plano e compram créditos.
- Membro: usa a Waka no chat na web e nos apps de mensagem que vinculou, vê a lista de membros e as configurações da equipe, adiciona as próprias contas conectadas privadas e gerencia as próprias tarefas agendadas.

Quem cria uma equipe é o admin dela. Uma equipe sempre mantém pelo menos um admin. Em conversas internas verificadas da equipe, a Waka consegue informar se sua conta é Admin ou Membro e listar os admins atuais da equipe (nome e e-mail).

## Disponibilidade e pré-requisitos

Tudo aqui acontece na área "Configurações" do console na web (a engrenagem ao lado do seu nome, no pé da barra lateral): a página "Membros" para pessoas e funções, a página "Equipe" para as configurações da equipe e a passagem do papel de admin, e "Perfil" para as suas equipes.

O envio dos convites por e-mail depende da instalação. Se o e-mail estiver configurado, cada pessoa convidada recebe um e-mail com o próprio link. Se não estiver, a Waka cria o convite mesmo assim, e o admin copia o link e envia em particular.

## Como usar

- Convidar por e-mail (admins): em "Membros", escolha "Convidar pessoas". Na aba "E-mail", cole até 20 endereços de uma vez, separados por vírgulas, espaços ou quebras de linha, e escolha "Administrador" ou "Membro". Cada endereço recebe o próprio convite.
- Link de convite (admins): na aba "Link de convite", crie um link para a equipe toda. Qualquer pessoa com conta na Waka que abrir o link entra como membro. Gere um novo link se ele vazar (o link antigo para de funcionar na hora, e quem já entrou continua) ou desative o link. Remover um membro ou alguém sair da equipe desativa automaticamente o link de convite para que a pessoa não volte a entrar usando o link antigo.
- Convites pendentes (admins): a aba "Convites" lista cada convite com a função, quem enviou e quando expira. Você pode copiar o link, revogar o convite ou reenviá-lo quando o e-mail estiver configurado. Se um admin sair, for removido ou deixar de ser admin, os convites pendentes enviados por ele são cancelados automaticamente; remover um membro ou alguém sair também cancela convites pendentes enviados para essa pessoa.
- Aceitar: abra o link. Se você não estiver com login feito, entre ou crie uma conta nessa página, e você é adicionado ao voltar. Um convite por e-mail só funciona para o endereço convidado; se você estiver com outra conta, vai ser pedido que troque. Você também pode recusar um convite.
- Mudar uma função (admins): escolha "Administrador" ou "Membro" na linha da pessoa em "Membros".
- Remover alguém (admins): use o menu da linha e confirme. A pessoa perde o acesso à equipe, e as contas do WhatsApp, do Telegram ou do iMessage que ela vinculou para essa equipe são desvinculadas. Você pode convidá-la de novo depois.
- Deixar de ser admin: na página "Equipe", na seção "Transferir administração", escolha "Transferir" e o novo administrador; você passa a ser membro.
- Sair de uma equipe: em "Perfil", escolha "Sair da equipe". Você precisa de um novo convite para voltar, e os seus vínculos do WhatsApp, do Telegram ou do iMessage com essa equipe são removidos.
- Várias equipes: você pode fazer parte de mais de uma equipe. Troque pelo menu de equipes no topo da barra lateral ou pela lista "Equipes" em "Perfil". Onde a instalação permite várias equipes (em openwaka.com permite), selecione "Criar equipe" nesse menu para criar uma equipe e administrá-la. A opção aparece enquanto você administra menos equipes que o limite da instalação (três por padrão). Equipes em que você participa como membro comum não contam. Cada equipe tem o próprio chat, arquivos, memória e configurações.

## Limites

- Uma equipe pode ter até 100 membros. Membros só do Slack (veja abaixo) não contam para esse limite.
- Uma instalação que a sua organização roda tem uma só equipe, a menos que quem opera a instalação ative várias equipes. Nela, "Criar equipe" não aparece, e as pessoas entram na equipe por convite ou link de convite.
- Um link de convite sempre adiciona as pessoas como membros. Só um convite por e-mail pode tornar alguém admin diretamente.
- O último admin não pode sair, ser removido nem virar membro. Passe o papel de admin antes. Excluir sua conta da Waka em "Perfil" segue a mesma regra de admin único quando há outros membros no console; veja [Dados e privacidade](data-and-privacy.md).
- Você não pode mudar a própria função nem se remover na página "Membros"; use "Transferir administração" ou "Sair da equipe".
- Quando o e-mail está configurado, uma equipe pode enviar até 50 e-mails de convite a cada 24 horas, contando os reenvios. O link de convite continua funcionando além disso.
- Membros só do Slack: um membro pleno do workspace do Slack conectado à equipe que não tem uma conta correspondente na Waka vira membro da equipe na primeira vez que manda uma DM ou @menciona a Waka. Essas pessoas aparecem com um rótulo do Slack em "Membros", não conseguem entrar no console na web e não podem virar admins. Quando entram com uma conta cujo e-mail verificado bate com o perfil do Slack e se juntam à equipe, a Waka passa a usar essa conta no Slack.
- Após a remoção ou saída da equipe, uma DM ou @menção no Slack não restaura o acesso. Peça um novo convite ao admin e aceite com uma conta que corresponda ao seu e-mail do Slack.

## Equívocos comuns

- "Admins podem ler meus arquivos privados ou usar minhas contas privadas." Não. Os direitos de admin valem para as configurações da equipe e os recursos compartilhados, não para os seus arquivos privados, contas conectadas privadas ou memória pessoal.
- "Membros não veem as configurações da equipe." Eles podem abrir a página "Equipe"; só admins podem alterá-la.
- "Sair de uma equipe apaga a equipe." Não. A equipe e os arquivos compartilhados continuam para todo mundo; só um admin pode excluir uma equipe, na página "Equipe".
- "Desconectar o Slack remove os membros só do Slack." Não. Eles continuam na equipe até um admin removê-los.
