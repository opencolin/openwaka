---
id: skills
title: Habilidades
summary: Habilidades são procedimentos escritos que ensinam a Waka a fazer um tipo de trabalho, de arquivos do Office e relatórios de pesquisa aos fluxos da sua equipe.
source: 7a587b164435
---

## O que faz

Uma habilidade é um procedimento curto por escrito, com scripts e arquivos de referência opcionais, que diz à Waka como fazer um tipo de trabalho. Quando o seu pedido combina com uma habilidade, a Waka carrega essa habilidade primeiro.

A Waka vem com estas habilidades nativas, todas ativadas por padrão:

- Documentos do Word: criar, ler e editar arquivos e modelos do Word.
- O [kit de marca](personalization-and-brand-kit.md) reúne diretrizes e materiais reutilizáveis. Comece nas configurações da equipe.
- PDF: ler, juntar, dividir, preencher, colocar marca d'água, criar e fazer OCR de arquivos PDF.
- PowerPoint: criar, ler e editar apresentações e modelos.
- Excel: criar, limpar, corrigir e converter planilhas e arquivos CSV.
- Checagem de visibilidade em IA: fazer as perguntas dos seus compradores ao ChatGPT, ao Gemini, ao Perplexity e ao Google AI Mode e ver se a sua marca é recomendada, em que posição e com quais fontes, com uma grade de respostas em Excel e três correções.
- Análise de biblioteca de anúncios: auditar os anúncios ativos da concorrência na Meta, no TikTok e no Google, com um documento e uma planilha de acompanhamento em Excel.
- Relatório de categoria da Amazon: pesquisar uma categoria da Amazon para seleção de produtos e entregar um relatório com arquivos CSV.
- Busca de leads B2B: encontrar distribuidores, revendedores ou empresas-alvo em qualquer lugar, ou o fundador ou responsável de marketing de empresas que você indicar, com e-mail corporativo verificado, e entregar uma lista de prospects em Excel.
- Comparação de sites da concorrência: comparar até três sites em visitas, tráfego de busca, links e palavras-chave, com três próximos passos e uma pasta de trabalho do Excel.
- Contato com influenciadores: encontrar e avaliar criadores no TikTok, no Instagram ou no YouTube e entregar uma seleção em Excel.
- Pesquisa de palavras-chave e nichos: checar as buscas no Google, o custo por clique, a dificuldade, a tendência e o top 10 de uma palavra-chave e dar um veredito, com uma planilha de palavras-chave e concorrentes em Excel.
- Radar de tendências nas redes: encontrar os posts com mais engajamento sobre um tema no X, no Reddit, no YouTube, no TikTok, no Xiaohongshu ou no Douyin, ou os posts mais recentes de uma lista de contas do X, agrupados em temas com próximos passos, e repetir isso como um resumo diário ou semanal.
- Rastreador de contas: acompanhar uma lista de contas de marcas ou criadores no Instagram, no TikTok, no YouTube, no Xiaohongshu ou no Douyin, ver o que cada uma postou, quais posts tiveram pelo menos o dobro do engajamento habitual daquela conta e como os seguidores mudaram desde a última execução, com uma planilha de acompanhamento em Excel, e repetir isso como um resumo semanal.
- Pesquisa em redes sociais chinesas: pesquisar um tema no Xiaohongshu, nas contas oficiais do WeChat, no Zhihu, no Weibo e no Bilibili, ler os comentários dos posts principais e receber os temas, as contas por trás deles e uma pasta de trabalho em Excel, toda semana se você quiser.
- Radar de demandas e dores: encontrar pessoas no Reddit e no X pedindo, abandonando ou reclamando de um problema ou ferramenta, com as dores, os recursos desejados, as alternativas citadas e os preços, um veredito sobre a força da demanda e uma planilha em Excel com os links, e repetir isso como um feed semanal de novas conversas.
- Minerador de avaliações e comentários: ler as avaliações e os comentários sobre um produto, app, lugar ou post (App Store, Google Play, Amazon, Google Maps, Reddit, TikTok, YouTube ou Xiaohongshu), agrupar com contagens o que as pessoas reclamam, pedem e elogiam, dizer o que corrigir, entregar uma pasta de trabalho em Excel e repetir isso como um resumo semanal das novas avaliações.

## Disponibilidade e pré-requisitos

As habilidades de pesquisa usam o serviço pago de dados da web da Waka, então ele precisa estar disponível na sua instalação. As habilidades de busca de leads e de influenciadores também podem redigir e-mails de contato se houver uma conta de e-mail conectada, e só os enviam depois que você confirma.

Todo mundo pode ver as habilidades e baixá-las como arquivos ZIP na página "Habilidades". Só admins podem adicionar, editar, desativar, ativar ou excluir habilidades da equipe, e ativar ou desativar habilidades nativas para a equipe. Se a equipe atingir o limite de arquivos, a habilidade que você tentar desativar continuará ativa. Libere espaço para um arquivo e tente de novo.

## Como usar

É só pedir o trabalho; a Waka escolhe a habilidade certa. Para pedir uma habilidade específica, comece a mensagem com uma barra e o nome dela, por exemplo "/xlsx limpe esta planilha". No Slack, inclusive em mensagens diretas, mencione a Waka primeiro e depois use o comando com barra.

As equipes podem adicionar as próprias habilidades da equipe, compartilhadas com todos os membros. Um admin pode pedir à Waka no chat para criar, alterar, remover ou instalar uma ("transforme o que acabamos de fazer numa habilidade da equipe"), ou importar um ZIP, uma pasta ou um repositório público do GitHub na página "Habilidades".

Para personalizar uma habilidade nativa, um admin copia essa habilidade para uma habilidade da equipe com outro nome e edita a cópia. Uma habilidade da equipe com o mesmo nome de uma nativa substitui a nativa naquela equipe.

## Limites

- Membros que não são admins não podem alterar habilidades da equipe. A Waka pode salvar o rascunho de um membro nos arquivos privados dele, para um admin publicar depois.
- Uma habilidade importada entra na equipe na hora, sem revisão. Os admins devem conferir os arquivos antes de importar.
- As importações têm limite de uma habilidade por envio, ZIP de 4 MB, 100 arquivos, 1 MB por arquivo e 5 MB por habilidade.
- As alterações valem a partir da próxima resposta da Waka.

## Equívocos comuns

- "Desativar uma habilidade apaga a habilidade." Desativar só esconde a habilidade da Waka; os arquivos continuam lá.
- "Editar uma habilidade nativa muda a habilidade para todo mundo." Habilidades nativas não podem ser editadas; copie primeiro.
