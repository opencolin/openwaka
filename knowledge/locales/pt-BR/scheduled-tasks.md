---
id: scheduled-tasks
title: Tarefas agendadas e follow-ups
summary: Agende lembretes ou relatórios recorrentes. Os resultados voltam ao chat por padrão. No Slack, você pode escolher um canal para novas publicações.
source: e32284ce0291
---

## O que faz

A Waka pode executar uma instrução salva mais tarde, como um lembrete ou um relatório semanal. Por padrão, o resultado volta ao chat, à thread ou à DM de origem. No Slack, peça “Publique o relatório de vendas em #vendas toda segunda às 9h”. Uma nova mensagem nesse ou em outro canal do qual a Waka participa sempre exige aprovação como tarefa da equipe. Confira o canal antes de aprovar.

Os agendamentos podem ser únicos, semanais (em dias escolhidos ou todo dia), mensais (do dia 1 ao 31; meses mais curtos usam o último dia) ou a cada N minutos. Os horários seguem o seu fuso horário no momento da criação (o da conta; se não houver, o da equipe; se não houver, UTC).

Tarefas pessoais são o padrão em conversas diretas. Só você as vê e elas podem usar seus arquivos e contas privados. Tarefas da equipe são o padrão nas conversas compartilhadas do Slack e em grupos do iMessage. Todos os membros podem vê-las e elas só usam recursos da equipe. Em conversas internas verificadas, podem consultar colegas e [atualizar Docs da equipe](online-docs.md).

Uma tarefa pessoal pode continuar a conversa ou rodar separadamente. As da equipe sempre rodam separadamente. Uma execução separada começa com a instrução, a memória da tarefa e os três últimos resultados. Tarefas criadas na página de agendamentos são pessoais e rodam separadamente. O resultado vai para o chat na web ou para o WhatsApp, Telegram ou iMessage vinculado que você escolher.

No Slack interno, as tarefas podem [resumir mensagens e arquivos de canais](channel-slack.md). Se faltar um relatório ou uma resposta, a Waka pode agendar uma nova consulta e avisar quando.

## Disponibilidade e pré-requisitos

Disponível no chat na web com login, nos chats vinculados do WhatsApp, do Telegram e do iMessage, no Slack e na página "Tarefas agendadas" do app web. Cada execução conta como um pedido normal. No WhatsApp, um resultado enviado mais de 24 horas depois da sua última mensagem pode ficar esperando até você escrever de novo.

## Como usar

- Criar: "Todo dia útil às 9, resuma as pendências abertas de ontem." A Waka mostra os detalhes e salva depois que você aprovar.
- Listar: "Quais tarefas eu tenho?"
- Edite, pause ou retome uma tarefa no chat. No Slack, peça “Mude meu relatório semanal para #vendas”. Ao aprovar o canal, você mantém a tarefa e o histórico de execuções. O novo destino usa uma memória separada. A Waka precisa estar no canal. Em canais privados ou compartilhados, você também precisa participar.
- Cancelar: é definitivo e precisa de aprovação. Para parar por enquanto, pause; os horários perdidos são pulados.
- E-mail: quando o e-mail está configurado na instalação, uma tarefa que entrega no chat web também envia por e-mail o início de cada novo resultado e um aviso quando uma execução falha. Veja [E-mails da Waka](email-notifications.md).
- Se você clicar em Executar agora outra vez em menos de um minuto, a Waka poderá mostrar a mesma execução e seu resultado. Aguarde um minuto antes de tentar de novo. A aba Execuções atualiza a execução selecionada por até dois minutos enquanto ela estiver em andamento. A tarefa precisa continuar ativa e você ainda precisa ter permissão para gerenciá-la.
- Ao atingir o limite de uso, a Waka encerra a execução e envia um aviso. Divida a tarefa em etapas menores ou peça a um administrador para aumentar o limite.
- Se a entrega no Telegram falhar, abra Apps de mensagens pelo histórico. Restabeleça o vínculo ou peça a um administrador para configurar o bot se ele estiver ausente.
- Em Execuções, cada execução tem um único status. Se aparecer “Parcialmente concluída” ou “Tarefa bloqueada”, veja na mensagem o que a Waka não conseguiu verificar.
- Exportar CSV inclui as últimas 50 execuções e também a selecionada, se for mais antiga. No chat web, o histórico mostra os nomes dos arquivos entregues, inclusive PDFs exportados. No Slack e em chats privados de outros apps, mostra apenas o status e o motivo, sem mensagens nem nomes de arquivos.
- Editar outro campo preserva o orçamento exato. Use até seis casas decimais em USD. A cópia de uma tarefa única futura mantém o instante original. Ao mudar o horário de verão, confira o fuso exibido no formulário.

## Limites

- Tarefas pessoais no Slack exigem uma DM verificada. Membros podem agendar tarefas da equipe em canais internos verificados, DMs em grupo e [canais do Slack Connect](channel-slack.md) habilitados. No Slack Connect, quem criou a tarefa recebe uma prévia por DM por padrão. Com pedidos externos e envio automático habilitados, participantes externos só podem agendar e gerenciar tarefas da equipe nesse canal, no fuso do workspace. Voltar à prévia bloqueia essas postagens até que um membro crie uma tarefa ou o envio automático seja reativado. Destinos externos pausados ou não verificados bloqueiam a entrega.
- Em um grupo confiável do iMessage, membros vinculados podem agendar tarefas da equipe entregues no grupo. Tarefas pessoais exigem um chat 1:1.
- Até 30 tarefas ativas ou pausadas por membro em cada equipe, ao criar pelo chat.
- Repetição a cada N minutos: no mínimo 10 minutos (30 minutos em algumas instalações próprias) e no máximo 31 dias.
- Títulos de até 60 caracteres e instruções de até 2.000.
- Um follow-up só é salvo sem aprovação se for pessoal, único, para este chat, com prazo de até 7 dias, sem orçamento personalizado de dados AIsa, e se você tiver menos de 5 tarefas pessoais únicas ativas.
- Uma tarefa pode ter um orçamento pré-aprovado de dados AIsa por execução, definido com sua aprovação no chat ou na página "Tarefas agendadas". Consultas pagas da AIsa dentro desse orçamento rodam automaticamente em cada execução agendada; aumentar ou habilitar o orçamento, ou alterar a instrução, o agendamento, a visibilidade ou retomar a tarefa no chat pede sua aprovação. Voltar uma tarefa da equipe para pessoal também exige informar a instrução completa para você revisar o que rodará em seu nome.
- Uma execução não pode criar tarefas nem fazer outras ações que precisam de aprovação. Ela pode cancelar a própria tarefa pessoal ou adiar uma tarefa única (até 3 vezes dentro de 7 dias após a criação, quando a tarefa não tem orçamento positivo explícito de dados AIsa).
- Só quem criou uma tarefa pessoal pode gerenciá-la. Qualquer membro pode pausar uma tarefa da equipe; as outras alterações precisam de quem a criou ou de um admin.
- Só quem criou uma tarefa no WhatsApp, Telegram, iMessage ou Slack pode mudar a instrução. Na web, não é possível mover essas tarefas nem executá-las na hora. No Slack, quem criou uma tarefa de equipe do Slack pode mudar a entrega para novas mensagens neste ou em outro canal do qual a Waka participa. Participantes externos só podem fazer isso no canal original. Para receber em uma DM ou em outro app, crie uma tarefa lá e cancele a anterior separadamente.

## Equívocos comuns

- Uma execução sem nada a relatar pode não mandar mensagem. Silêncio não é falha.
- Uma execução que não conseguiu verificar algo (uma fonte falhou, uma conta expirou) diz quais verificações não fez; ela nunca trata isso como se nada tivesse mudado.
- A Waka não "lembra de checar depois" a menos que tenha agendado um follow-up.
- Responder a um resultado de execução separada continua o seu chat normal, que não viu essa execução.
- Mudar o seu fuso horário não muda o horário das tarefas existentes.
