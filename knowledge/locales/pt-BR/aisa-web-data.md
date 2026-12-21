---
id: aisa-web-data
title: Dados da web em tempo real e chamadas pagas da AIsa
summary: A Waka busca na web por conta própria e usa chamadas pagas da AIsa para dados em tempo real (empresas, preços, redes sociais, finanças) e para gerar imagens ou vídeos, informando o preço antes.
source: eb031a8bb28f
---

## O que faz

A Waka pode buscar na web pública e ler páginas públicas por conta própria. Para informações mais aprofundadas ou estruturadas, ela usa a AIsa, um catálogo integrado de serviços pagos de dados em tempo real: notícias, clima, produtos, preços e marketplaces, empresas e pessoas, SEO, finanças e ações, e redes sociais. A AIsa também oferece serviços pagos de geração, como imagens e vídeos curtos. A Waka cita as fontes com exatidão e diz o que não conseguiu verificar.

Ao fazer várias consultas, o Waka informa o que encontrou em cada uma e quais resultados não conseguiu verificar. Um resultado vazio significa que o serviço concluiu a consulta sem encontrar correspondências. Se algumas consultas falharem, você ainda recebe os outros resultados. O Waka indica quais consultas podem ser repetidas depois de corrigir os dados, recuperar o acesso, adicionar saldo ou aguardar o fim do limite temporário de solicitações. Se o serviço enviar respostas conflitantes para uma consulta ou omitir seu estado, o valor cotado conta para o orçamento enquanto a cobrança real permanece sem confirmação. O Waka bloqueia uma nova tentativa paga na mesma conversa ou na mesma execução agendada com orçamento.

## Disponibilidade e pré-requisitos

A AIsa já vem integrada: ninguém precisa conectar uma conta. Ela só funciona se a instalação tiver uma chave da AIsa configurada. Sem ela, a Waka ainda consegue buscar na web e ler um link público que você mandar, mas não consegue usar os serviços de dados e de geração da AIsa.

Encontrar um serviço de dados, ver do que ele precisa e pedir um orçamento é grátis. Rodar uma consulta é pago por chamada. Onde a cobrança está ativada, o custo sai do saldo de créditos compartilhado da equipe.

## Como usar

Faça sua pergunta com palavras simples, por exemplo "quais são as mesas de pé mais vendidas na Amazon agora?". A Waka encontra um serviço de dados adequado, confere as entradas exatas que ele pede, faz um orçamento das chamadas que pretende fazer e depois roda essas chamadas. Ela escolhe a menor chamada que consegue responder à pergunta.

Consultas pequenas rodam sem interromper você. A Waka pede sua aprovação antes quando um novo lote levaria o total do seu pedido acima do limite automático, US$ 0,30 por padrão. Esse total inclui os lotes anteriores do mesmo pedido. O cartão mostra o custo total estimado do novo lote e até cinco consultas, com detalhes como domínios ou exemplos de palavras-chave. Se houver mais de cinco consultas, o cartão também indica quantas ficaram fora da prévia. Só o membro que fez o pedido pode aprovar.

Escolha **Aprovar** para liberar só este lote, **Aprovar até US$1** (ou o valor indicado) para definir um orçamento total ou **Recusar**. Também dá para pedir um valor específico de até US$ 100, por exemplo “Use US$ 3 para esta pesquisa”. Confirme o valor no cartão.

O orçamento vale só para você nesta conversa ou thread do Slack por sete dias. Inclui gastos anteriores e consultas em andamento. Dentro desse orçamento, os limites padrão deixam de valer. Se o próximo lote passar do saldo, a Waka mostra quanto já foi usado e pede nova aprovação. Alterar o orçamento mantém os gastos anteriores. Tarefas agendadas têm orçamentos separados.

## Limites

- A Waka só pode rodar chamadas que orçou no mesmo pedido, com exatamente as mesmas entradas. Se uma nova cotação para a mesma consulta falhar, a Waka precisa obter um novo preço antes de executá-la.
- Um lote tem no máximo 20 chamadas.
- Se alguma consulta não tiver preço máximo, o cartão de aprovação avisa que o custo real pode ser maior, mesmo quando a estimativa é zero.
- Tarefas agendadas não podem responder a aprovações na hora. Por padrão, consultas que levariam a execução acima de US$ 0,30 são recusadas em execuções agendadas, a menos que você pré-aprove um orçamento de dados AIsa por execução ao criar ou editar a tarefa. Definir o orçamento da tarefa como US$ 0,00 bloqueia consultas pagas ou sem teto garantido.
- Com a cobrança ativada, a Waka recusa uma consulta cujo orçamento passa dos créditos que restam à equipe e avisa que a equipe não tem créditos suficientes. Quando o saldo chega a zero, a Waka não aceita pedidos até que créditos sejam adicionados. Admins recebem um link para a página "Cobrança"; os outros membros são orientados a falar com um admin.
- Se uma chamada paga passar do tempo limite, ela pode ter rodado e sido cobrada mesmo assim. No chat e em execuções agendadas com orçamento, a Waka bloqueia repetir a mesma chamada que atingiu o tempo limite e interrompe novas chamadas pagas após dois lotes sem teto com tempo limite excedido na mesma execução.
- Se um serviço recusar uma consulta ou um pedido de preço, a Waka pode explicar o motivo quando o serviço fornecer uma explicação que possa ser compartilhada. Caso contrário, a Waka informa o que não conseguiu verificar.

## Equívocos comuns

- "Toda consulta na web é uma chamada paga da AIsa." Buscas comuns na web e a leitura de um link público não usam a AIsa; as chamadas de dados e de geração da AIsa usam.
- "A Waka pode pular a aprovação se eu pedir." Acima dos limites, a aprovação é sempre exigida de quem fez o pedido.
- "Um orçamento é um preço fixo." É uma estimativa.
- "A AIsa precisa de uma conta conectada." Ela precisa só da chave da instalação, não de uma conexão por membro.
