---
id: files-and-code
title: Arquivos, código e mídia
summary: A Waka trabalha com arquivos no espaço da equipe e no seu espaço privado, executa código, lida com documentos e mídia, lê páginas públicas e envia arquivos no chat.
source: 6055dcb6f242
---

## O que faz

A Waka guarda arquivos em dois lugares:

- Arquivos da equipe ficam disponíveis em chats individuais, conversas internas verificadas do Slack, [canais do Slack Connect](channel-slack.md) habilitados e tarefas da equipe nesses chats.
- Seus arquivos privados são seus. Só os seus chats e as suas tarefas agendadas pessoais conseguem abri-los.

Por padrão, a Waka trabalha nos seus arquivos privados (nos arquivos da equipe, em uma conversa interna do Slack ou tarefa da equipe) e mantém rascunhos separados do trabalho pronto.

Em canais do Slack Connect sem acesso à equipe, com convidados ou cujo público a Waka não consegue verificar, os arquivos da equipe e os privados ficam indisponíveis. A Waka pode executar scripts e criar arquivos em uma pasta temporária. Para relatórios longos, peça um novo Doc ou um PDF. Confira o conteúdo na DM do Slack antes de compartilhar. Aprovar um Doc o torna público para qualquer pessoa com o link.

A Waka executa comandos e código, como scripts em Python, num sandbox isolado que enxerga os mesmos arquivos. Ela tem ferramentas para documentos de escritório, PDFs, imagens, áudio e vídeo, além de reconhecimento de texto (OCR) para inglês e chinês simplificado. A Waka também consegue ver imagens (PNG, JPEG, GIF, WebP) e PDFs, inclusive os que você manda por um app de mensagem.

A Waka consegue ler páginas públicas da web e mandar arquivos prontos de volta no seu chat.

## Disponibilidade e pré-requisitos

As ferramentas de arquivos e a leitura da web funcionam em todos os apps de mensagem. Guardar arquivos entre sessões exige armazenamento de workspace configurado na sua instalação. Sem isso, os arquivos só existem durante a sessão.

Você pode mandar anexos no chat na web, no WhatsApp, no Telegram, no iMessage e no Slack. No chat na web, anexe imagens ou arquivos com o botão de clipe, arrastando-os ou colando; a Waka guarda uma cópia nos seus arquivos privados. No WhatsApp, a Waka também pode salvar um anexo que você manda nos seus arquivos privados e transcrever áudios; no iMessage, ainda não.

## Como usar

- "Encontre o e-mail de contato nas notas em Markdown da pasta do meu projeto."
- "Transforme este CSV num gráfico e me mande."
- "Salve o modelo de reunião na pasta da equipe."
- "Converta este arquivo do Word para PDF."
- "Leia o texto desta página digitalizada."
- "Resuma esta página", com um link público.

## Limites

- Em openwaka.com, quando um membro é removido da equipe, as conversas abertas dele perdem na hora o acesso aos arquivos.
- Em openwaka.com, a Waka encontra arquivos pelo nome e busca dentro de arquivos de texto comuns de até cerca de 250 KB cada. Numa pasta grande, restrinja a busca por subpasta, nome ou tipo de arquivo.
- Se o Waka enviar o mesmo arquivo mais de uma vez ao responder a um pedido, você recebe uma única cópia. Uma versão revisada pode chegar com o mesmo nome.
- A Waka pode enviar arquivos de até 100 MB cada no Slack e de até 25 MB cada no chat na web, no WhatsApp, no Telegram e no iMessage. Se o arquivo for maior, comprima as imagens, divida os dados ou compartilhe só os trechos que quer alterar. No chat na web, você recebe um link de download que só você consegue abrir, e imagens e vídeos também aparecem na resposta. Nos outros chats, você recebe um anexo. Arquivos nunca são enviados automaticamente. Um download privado não publica um Doc da equipe. Peça para compartilhar se quiser. Se uma cópia anterior foi editada, use outro nome para anexar o original.
- A leitura da web cobre só páginas públicas HTTP e HTTPS, não páginas que pedem login. Páginas longas são cortadas depois de uns 50 KB.
- Só os admins da equipe podem alterar as habilidades da equipe, mesmo que elas fiquem guardadas junto com os arquivos da equipe.

## Equívocos comuns

- Seus colegas não veem seus arquivos privados, mas todos os membros veem os arquivos da equipe.
- Arquivos temporários que a Waka cria fora dos seus arquivos privados e dos arquivos da equipe não são guardados depois da sessão.
- Ler uma página da web não é fazer uma busca na web.
- Arquivos não são Docs online. Para compartilhar uma página formatada com um link, peça para a Waka escrever um Doc.
