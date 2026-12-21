---
id: online-docs
title: Docs online
summary: A Waka pode publicar, encontrar, atualizar e excluir Docs online formatados com gráficos, blocos de código, imagens, anexos para download, histórico de versões e exportação em PDF.
source: bfe228ff040b
---

## O que faz

Quando você pede um documento, a Waka pode publicá-lo como um Doc online: uma página formatada com link próprio, sumário, tabelas, blocos de código com destaque de sintaxe, diagramas e gráficos Mermaid, imagens e anexos opcionais para download. Ela responde com o link no chat. Todos os membros da sua equipe podem abrir o Doc, e quem o criou ou um admin da equipe pode atualizá-lo no mesmo link ou compartilhá-lo publicamente.

Para relatórios longos, pesquisas e análises, a Waka publica um Doc mesmo sem você pedir, tanto em conversas diretas quanto em conversas da equipe, com os arquivos de dados (como CSV ou Excel) anexados ao Doc, a menos que você peça um arquivo. Um Doc novo fica visível para todos os membros da equipe.

A Waka também pode buscar Docs da equipe pelo título, carregar uma versão publicada em um rascunho no espaço de trabalho para fazer edições pontuais e publicar uma nova versão no mesmo link. Cada Doc guarda suas versões, pode ser baixado em HTML ou exportado em PDF e aparece na página "Documentos" do console na web.

## Disponibilidade e pré-requisitos

Membros que entraram na conta ou vincularam o app podem publicar e exportar em qualquer app de mensagens. Em conversas internas verificadas, tarefas da equipe podem localizar e ler Docs, exportar PDFs e publicar Docs só para a equipe. Podem atualizar um Doc interno sem dono individual. Se um membro criou o Doc, quem agendou a tarefa precisa continuar na equipe e ser o autor do Doc ou admin. Nenhuma tarefa agendada pode atualizar um Doc público.

Um Doc novo fica visível só para os membros da equipe; qualquer outra pessoa precisa entrar com uma conta da equipe. Quem criou o Doc ou um admin da equipe pode ativar o compartilhamento público. Aí qualquer pessoa com o link pode ler e baixar o Doc sem entrar, inclusive as versões futuras. Desativar o compartilhamento público bloqueia novos acessos, mas não dá para recuperar cópias que já foram baixadas.

Na versão hospedada da OpenWaka, os links da equipe e as prévias no Slack abrem em openwaka.com. Os links públicos abrem em openwaka.ai sem usar a sua sessão, mesmo que você tenha entrado no site principal. Para gerenciar um Doc ou consultar versões anteriores, abra a página de Docs em openwaka.com.

## Como usar

- "Transforme isso num Doc." A Waka publica e responde com o link.
- "Encontre o Doc de onboarding e adicione uma seção sobre segurança." A Waka localiza o Doc, carrega o Markdown atual num rascunho do espaço de trabalho, faz a edição e publica uma nova versão no mesmo link. Se o Doc estiver compartilhado publicamente, a Waka pede sua aprovação antes de publicar a atualização.
- "Inclua os dados CSV como anexo para download." A Waka pode empacotar arquivos do espaço de trabalho na versão publicada para que os leitores façam o download direto no Doc.
- "Me mande o Doc de onboarding em PDF." Indique o Doc pelo link ou pelo título. Você também pode pedir uma versão específica. Se vários títulos corresponderem, cole o link do Doc desejado.
- "Exclua o Doc de onboarding." Só quem criou o Doc ou um admin da equipe pode pedir a exclusão. Confira o título antes de confirmar. A Waka avisa se o link público vai parar de funcionar. Só você pode responder.
- Na página "Documentos", busque Docs, filtre por compartilhamento ou por criador e ordene pela data de criação ou de atualização.
- Abra um Doc para copiar o link, baixar em HTML ou PDF ou ver o histórico de versões.
- Se você criou o Doc ou é admin, também pode compartilhar, renomear (o link continua o mesmo), restaurar uma versão anterior ou excluir. Restaurar adiciona o conteúdo antigo como uma nova versão e mantém todo o histórico; num Doc público, o conteúdo restaurado fica público na hora. Excluir apaga todas as versões, e o link para de funcionar imediatamente. Não dá para desfazer.

## Limites

- Tarefas agendadas não podem excluir Docs. No Slack, peça a exclusão por mensagem direta verificada ou em um canal interno. Essa opção fica indisponível no Slack Connect, em salas não verificadas e em conversas que exigem revisão por mensagem direta.
- Para Docs criados por membros, só quem criou o Doc ou um admin da equipe pode publicar uma nova versão. Atualizar um Doc atualmente compartilhado publicamente espera a aprovação do membro que pediu, porque qualquer pessoa com o link público vê a nova versão imediatamente.
- O texto em Markdown pode ter até 2 MB. As imagens podem usar links HTTPS ou até 32 arquivos locais estáticos PNG, JPEG ou WebP (10 MB no total, até 20 milhões de pixels cada, sem animação). Uma versão pode incluir até 16 anexos para download (10 MB no total; atualizações mantêm os anexos da versão anterior se você não os substituir ou remover).
- Publicar texto, imagens e anexos sem alterações não cria uma versão duplicada.
- A exportação em PDF chega como arquivo no WhatsApp, no Telegram, no iMessage e no Slack, e como link de download no chat na web. No Slack, listar, ler, atualizar ou exportar um Doc existente exige uma DM verificada, uma sala interna ou um canal habilitado do Slack Connect. Exportar PDF no Slack Connect exige respostas automáticas. Se um título corresponder a mais de um Doc, a Waka pergunta qual é.
- No chat, a Waka só exporta Docs da equipe atual. Para baixar um Doc público de outra equipe, abra o link de leitura.

## Equívocos comuns

- Canais habilitados do Slack Connect podem ler Docs da equipe. Participantes externos autorizados podem publicar Docs da equipe e atualizar Docs sem um membro como criador. Isso não dá acesso ao console. No modo de prévia ou em salas com convidados ou público não verificado, a Waka envia os links dos novos Docs por DM. Entre com a conta da equipe para ver a prévia. A aprovação na DM torna os Docs públicos para qualquer pessoa com o link e os compartilha na thread indicada na prévia. Pedir uma publicação separada no canal não torna público um Doc da equipe. Se algum Doc mudar após a prévia, a Waka não publica nada e pede uma nova revisão por DM. **Rejeitar** exclui apenas rascunhos sem alterações. Após 24 horas, a revisão expira e a Waka remove esses rascunhos na próxima revisão ou ao clicar no botão. Nos demais casos, use o app web para tornar os Docs públicos.
- Renomear um Doc não muda o link.
- Um Doc não é um arquivo da equipe nem um arquivo privado seu. Ele fica na página "Documentos".
