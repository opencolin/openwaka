---
id: credits-and-billing
title: Créditos e cobrança
summary: Consulte o saldo da equipe, o plano e o uso de créditos em Cobrança ou no chat. Veja quem pode consultar os detalhes, o que consome créditos e o que acontece ao chegar a zero.
source: 8b520c65d221
---

## O que faz

Quando a cobrança está ativada, cada equipe gasta de um único saldo compartilhado de créditos pré-pagos. Todo o trabalho que a Waka faz para qualquer pessoa da equipe sai desse saldo, seja qual for o app de mensagem usado.

Consomem créditos:

- O trabalho do modelo de IA em cada pedido: cada resposta, incluindo os passos que a Waka dá com as ferramentas no caminho.
- Chamadas pagas da AIsa (dados, imagens, vídeo), pelo custo real.
- As execuções de tarefas agendadas, pessoais e da equipe, do mesmo jeito que um pedido no chat.

Um pedido custa mais quando dá mais trabalho, como conversas longas, arquivos grandes ou muitos passos. Só a primeira equipe que você cria pode receber créditos iniciais. Eles nunca expiram e são liberados em quatro etapas, por padrão até US$ 25 no total:

- US$ 2,50 ao começar.
- Mais US$ 10 quando a equipe conecta o Slack.
- Mais US$ 2,50 quando um membro vincula um app de mensagem (WhatsApp, Telegram ou iMessage).
- Mais US$ 10 quando um segundo membro entra na equipe ou a equipe assina um plano pago.

As etapas podem ser liberadas em qualquer ordem, e uma etapa liberada continua valendo mesmo que depois você desconecte o Slack ou o app de chat, ou o membro saia. A página "Cobrança" lista as etapas que faltam. Quem administra a instalação pode alterar os valores ou desativar o bônus. As equipes seguintes começam com saldo zero, mesmo que você exclua a primeira equipe ou exclua e recrie sua conta.

## Disponibilidade e pré-requisitos

A cobrança está ativa em openwaka.com. Com a cobrança desativada, o uso do espaço não é medido, não é preciso recarregar e a página de Cobrança e os créditos ficam ocultos. Outros serviços ainda podem cobrar. Planos, recargas e faturas exigem pagamentos online (Stripe). Sem o Stripe, a página mostra o saldo e o uso, e o administrador da instalação adiciona os créditos.

Onde ver seus créditos:

- O menu da conta, no fim da barra lateral, mostra o saldo atual da equipe.
- A página "Cobrança", em "Configurações", mostra o saldo dividido em créditos acumulados do mês anterior, do plano deste mês, de recarga e grátis, com a data em que cada parte expira ou é renovada. Com base no uso dos últimos 7 dias, ela estima quando os créditos vão acabar.

Todos da equipe podem abrir a página "Cobrança". Membros veem o saldo, o plano atual com os créditos mensais e a data de renovação ou de término, e um botão "Pedir mais a um administrador". Admins também escolhem e trocam o plano, compram créditos, configuram recargas automáticas e veem as faturas.

## Como usar

- Em Cobrança, abra Uso ao lado de Visão geral para ver o gasto diário em 7, 30 ou 90 dias ou no ciclo atual. Sem ciclo ativo, aparecem os últimos 30 dias. Admins veem o uso da equipe por membro, tarefa agendada e canal. As tarefas privadas de outras pessoas aparecem juntas, sem título. Membros veem apenas o próprio uso. Gastos antigos podem não ter o nome da tarefa.
- Em qualquer conversa interna verificada, pergunte ao Waka pelo saldo, plano ou detalhamento do uso. Valem as mesmas permissões. Em conversas compartilhadas, os nomes das tarefas privadas ficam ocultos. A consulta não está disponível no Slack Connect, em conversas com convidados ou sem verificação, nem em tarefas agendadas. Se o saldo acabar, abra Cobrança.
- Planos: a equipe começa no plano Grátis. Um admin pode fazer upgrade para o Team, que adiciona créditos todo mês. A página "Cobrança" lista os tamanhos de plano com preços e créditos mensais. Os preços são em dólares americanos, ou em reais para equipes no Brasil.
- Para uma equipe no plano Grátis, a quantidade mensal de créditos escolhida na página inicial ou na página de preços já aparece selecionada em Cobrança, se estiver disponível. Um admin pode conferir o preço local, mudar a seleção e confirmar o upgrade. A escolha por si só não inicia uma assinatura.
- Ao iniciar uma assinatura do Team, um admin pode inserir um código promocional no checkout da Stripe. Os códigos não valem para recargas nem mudanças de plano.
- No teste do Team, a equipe compartilha os créditos do menor plano Team, sem cartão nem renovação automática. A página de cobrança mostra o saldo e o fim do teste. Mesmo após um upgrade, os créditos do teste vencem na data original.
- Acúmulo: os créditos não usados do plano Team ficam acumulados por um mês e depois expiram.
- A Waka usa primeiro os créditos que vencem mais cedo, depois os de recarga e por último os grátis.
- Mudança de tamanho: um plano maior começa na hora, com valor proporcional aos dias que faltam no ciclo. Um tamanho menor começa na próxima renovação.
- Cancelamento: o plano Team continua até o fim do período. Aí os créditos do plano e os acumulados deixam de valer; os de recarga continuam. A troca de cartão ou de forma de pagamento e o cancelamento são feitos no portal de cobrança da Stripe.
- Membros com pouco saldo escolhem "Pedir mais a um administrador". A Waka manda um e-mail para os admins da equipe que têm e-mail verificado. Cada membro pode enviar um pedido a cada 10 minutos.
- Para adicionar créditos entre renovações, veja Recargas e recarga automática.

## Limites

- Com zero créditos, a Waka pausa para a equipe toda. Pedidos novos recebem um aviso curto em vez de resposta: admins recebem um link para "Cobrança", e membros são orientados a falar com um admin. Um pedido que já está em andamento para no próximo passo.
- Quando o saldo da equipe está igual ou abaixo de US$ 0,50 e a recarga automática no cartão está desativada, apenas um pedido roda por vez nessa equipe. Um pedido paralelo orienta a tentar novamente quando o anterior terminar ou adicionar créditos.
- Tarefas agendadas que vencem enquanto a equipe está sem créditos são puladas, não executadas depois. Quem criou a tarefa recebe uma mensagem dizendo que ela não pôde rodar.
- A Waka volta a funcionar assim que créditos são adicionados.
- Enquanto uma fatura de renovação do Team não é paga, a Waka libera apenas uma carência temporária limitada (10% dos créditos mensais do plano, com teto de US$ 25) por até 7 dias e mostra um aviso com o prazo em "Cobrança". O pagamento adiciona o restante dos créditos do plano e restaura o prazo normal; sem pagamento, a carência não usada expira. Um reembolso parcial ou contestação de pagamento limita o saldo restante da fatura à parcela não reembolsada e não contestada. Um reembolso total, contestação total, fatura anulada ou marcada como incobrável retira os créditos restantes dessa fatura.
- Pedir créditos a um admin exige e-mail configurado na instalação e pelo menos um admin com e-mail verificado.
- Uma equipe com assinatura Stripe pendente ou ativa ou fatura Pix de upgrade pendente não pode ser excluída (inclusive por exclusão de conta de admin único) até cancelar a assinatura em "Cobrança"; veja [Dados e privacidade](data-and-privacy.md).
- Por padrão, a Waka faz uma pausa após 15 minutos de trabalho em um pedido. Escolha **Aprovar** para continuar ou **Parar** para encerrar o pedido. Os limites de custo do modelo por pedido e por conversa vêm desativados. Quem administra a instalação pode alterar essas opções. Aprovar a continuação não adiciona créditos nem autoriza consultas pagas. Veja [Aprovações](approvals.md).

## Equívocos comuns

- "Cada membro tem os próprios créditos." Não. O saldo é da equipe, e os pedidos de todos saem dele.
- "Só mensagens no chat gastam créditos." Execuções de tarefas agendadas e chamadas pagas da AIsa também gastam.
- "Membros podem comprar créditos." Só admins trocam o plano ou compram créditos. Membros podem pedir a um admin na página "Cobrança".
- "A Waka pode adicionar créditos para mim." Não. Os créditos são adicionados por um admin na página "Cobrança".
