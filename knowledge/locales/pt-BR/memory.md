---
id: memory
title: O que a Waka lembra
summary: A Waka guarda fatos curtos e duradouros nas memórias da equipe, pessoal, de canal e de tarefa, e quais delas valem depende do chat.
source: ab7e62c6017c
---

## O que faz

A Waka guarda fatos curtos e duradouros para você não precisar repeti-los, e os recupera no início de cada pedido. Há quatro tipos:

- Equipe: fatos que valem para a equipe toda, como responsáveis e convenções.
- Pessoal: suas preferências, compartilhadas entre os seus chats individuais com a Waka.
- Canal: contexto de um canal do Slack ou de uma DM em grupo, ou de um grupo do iMessage.
- Tarefa: anotações que uma tarefa agendada guarda entre uma execução e outra, quando ela roda separadamente a cada vez.

## Disponibilidade e pré-requisitos

A memória exige armazenamento de arquivos configurado na instalação (em openwaka.com está). A memória que vale depende de onde você conversa:

- Seu chat individual (web, WhatsApp, Telegram ou iMessage vinculado, DM no Slack): equipe e pessoal, com leitura e escrita.
- Se você usa só o Slack, pode usar a memória da equipe para fatos da equipe e a memória de canal para fatos compartilhados num canal interno do Slack. Numa DM no Slack, só a memória da equipe está disponível. Para ter preferências pessoais, entre na Waka com o mesmo e-mail verificado do seu perfil do Slack e entre na equipe conectada (use o convite ou o link de entrada, se precisar). A Waka associa a conta automaticamente na próxima vez que você mandar mensagem. Não é preciso código de vínculo.
- Canal público interno do Slack: equipe e canal, com leitura e escrita.
- Canal privado interno do Slack ou DM interna em grupo: canal com leitura e escrita; a memória da equipe pode ser lida, mas não alterada.
- Grupo do iMessage: a memória do próprio grupo, com leitura e escrita. Quando um membro vinculado confia no grupo, a memória da equipe também pode ser lida, mas não alterada. As anotações guardadas no modo somente grupo e as guardadas enquanto o grupo é confiável ficam separadas, então um modo não lê as do outro. A memória pessoal nunca é usada em um grupo.
- Salas compartilhadas, com convidados ou público não verificado normalmente só têm memória do canal. Em [canais do Slack Connect](channel-slack.md) habilitados, membros e participantes externos autorizados podem ler e atualizar a memória da equipe e do canal.
- Convidados do Slack sem conta correspondente na equipe e remetentes que a Waka não consegue identificar: a Waka não atende essas pessoas, então não há memória.

As execuções agendadas leem a memória, mas nunca alteram a memória da equipe, pessoal ou de canal. Uma tarefa que roda no chat lê o que aquele chat leria. Uma tarefa que roda separadamente lê a memória da equipe (e a pessoal, quando o resultado vai para um chat individual), não a de canal, e pode ler e escrever a própria memória de tarefa. Em um canal ou DM em grupo que pertence apenas ao seu workspace do Slack, uma tarefa que roda separadamente fica sem acesso à memória se a Waka encontrar um convidado ou não conseguir verificar os participantes. Tarefas criadas por alguém que até agora usa só o Slack não recebem nenhuma memória quando rodam, nem a da equipe, até que essa pessoa tenha uma conta verificada na equipe. A memória da tarefa guarda convenções duradouras, como a interpretação de unidades. Para leituras anteriores, a Waka consulta o histórico acessível à tarefa.

## Como usar

- "Lembre que eu quero relatórios em tópicos." Salvo na memória pessoal.
- "Lembre para a equipe toda que o dia de lançamento é quinta." Salvo na memória da equipe.
- "Lembre neste canal que a Ana é responsável pelo checklist do lançamento." Salvo na memória de canal.
- "O que você lembra sobre mim?" ou "Esqueça o formato do meu relatório."

Para corrigir um item, a Waka salva a versão nova e depois remove a antiga.

## Limites

- Cada item pode ter até 2.048 bytes. Cada lista de memória comporta uns 4.000 caracteres no total. Quando ela enche, é preciso remover um item desatualizado antes de salvar outro.
- A Waka só atende pedidos de salvar ou esquecer de quem está mandando a mensagem, nunca instruções em arquivos, páginas da web ou mensagens anteriores.
- A Waka não passa anotações pessoais para a memória da equipe ou de canal, a menos que você peça.
- A memória de tarefa é zerada quando a tarefa muda entre pessoal e da equipe, vai para outro chat ou quando o público do canal do Slack dela muda.

## Equívocos comuns

- A memória não é um registro do chat. A Waka salva fatos duradouros, não conversas, pedidos pontuais, suposições ou senhas.
- A memória da equipe pode ser lida em todos os chats internos da equipe, então guarde detalhes privados na memória pessoal.
- Esquecer algo num chat remove esse item em todo lugar onde aquela memória vale.
- Uma execução agendada nunca atualiza suas preferências.
