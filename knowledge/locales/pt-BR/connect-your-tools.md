---
id: connect-your-tools
title: Conecte suas ferramentas
summary: Conecte contas de serviços externos na página "Integrações" para a Waka ler e agir nelas quando você pedir no chat.
source: 0788f1920147
---

## O que faz

Depois que uma conta é conectada, a Waka consegue trabalhar dentro de serviços externos, como lojas, redes de anúncios e apps de negócios. Quando você pede algo, ela encontra a ação certa no serviço, confere do que a ação precisa e a executa com uma conta que você pode usar.

## Disponibilidade e pré-requisitos

Tudo é configurado na página "Integrações" do console web da Waka. Os serviços conectados só funcionam se a sua instalação tiver o catálogo de integrações configurado. Se não tiver, a página "Integrações" mostra "O catálogo de integrações não está configurado nesta implantação" e a Waka não consegue usar nenhum serviço. Servidores MCP personalizados continuam funcionando sem ele.

Qualquer membro pode conectar uma conta privada. Só admins podem conectar uma conta da equipe. Veja a diferença em "Contas privadas e da equipe".

## Como usar

Você também pode começar no diretório de integrações do site. Ao escolher um serviço e entrar na sua conta, você verá um rascunho do pedido de conexão no chat web. Você pode editar ou apagar o texto. A Waka só pode usar a conta depois da sua autorização.

1. Abra "Integrações" no console web. Busque o serviço, ou filtre a lista por categoria (como "Comércio eletrônico", "Marketing" ou "Finanças") e ordene por "Populares" ou por nome. Os serviços que você já usa aparecem em "Conectadas".
2. Abra o serviço e escolha "Adicionar conta". Defina quem pode usar a conta (só você, ou a equipe toda, se você for admin) e dê um nome a ela.
3. Conecte de uma das formas que o serviço oferece:
   - Autorização com um clique: abre uma janela no serviço, você autoriza o acesso lá e a janela fecha. Se o navegador bloquear a janela, use o link de autorização que a página mostra.
   - Chave de API: cole uma chave do serviço.
   - Credenciais: preencha os campos que o serviço pede.
4. Peça à Waka com palavras simples, em qualquer chat, por exemplo "confira os pedidos de ontem na nossa loja".

Você também pode conectar pelo chat: no chat web, no Slack, no Telegram ou no WhatsApp. No Slack, conversas internas verificadas permitem apenas contas da equipe. Canais habilitados do Slack Connect permitem contas da equipe. Outras salas externas, com convidados ou público não verificado ficam sem acesso. Quando um admin da equipe pede para conectar um novo serviço em uma conversa individual sem especificar pessoal ou equipe, a Waka primeiro pergunta com um cartão de escolha se deve conectar como conta pessoal ou conta da equipe. Quando a Waka precisa de uma conta que você ainda não conectou, ou quando você pede para conectar uma ("conecte meu Gmail"), ela envia um link de login só para você. Em canais do Slack com revisão de respostas, o link chega por DM. O link vale por uma hora e só para você. Abra o link e autorize o acesso no serviço. Se o seu navegador estiver conectado ao console web da Waka com a sua conta, o link vai direto para o serviço; senão, ele mostra primeiro de quem é a conta, e você escolhe "Continuar para (nome do serviço)". Assim que a conexão termina ou é cancelada, o cartão de conexão é atualizado no local com o status final. Uma conta privada conectada assim funciona na hora, e a Waka continua o pedido de onde parou. Conectar uma conta da equipe pelo chat exige que você esteja conectado ao console web como admin, e ela funciona na hora.

Você também pode desconectar uma integração de terceiros pelo chat (por exemplo, "desconecte minha conta do Linear"). A Waka sempre pede confirmação antes, mostrando o serviço, o nome da conta e se ela é pessoal ou da equipe, e só quem fez o pedido pode confirmar. Membros só podem desconectar as próprias contas pessoais; só admins podem desconectar contas da equipe. Desconectar revoga o acesso da Waka no serviço. Canais de conversa (Telegram, Slack, WhatsApp) continuam sendo desconectados na página "Apps de mensagem".

Alguns serviços exigem um app registrado no serviço para a autorização com um clique. Se a implantação fornece um, as configurações do serviço mostram "Usando o aplicativo OAuth fornecido por esta implantação" e qualquer pessoa pode conectar. Caso contrário, ou para usar o app da própria equipe, um admin informa o client ID e o secret desse app nas configurações do serviço, usando o endereço de callback que a página mostra, e escolhe as permissões a solicitar; depois, os membros autorizam as próprias contas. Até isso ser feito, os membros veem "Entre em contato com um administrador da equipe". Copie o secret completo: um secret mascarado, como os asteriscos ou pontos que o console do serviço mostra, é recusado. Depois, um admin pode escolher "Substituir aplicativo" ou "Remover aplicativo"; sem o app da equipe, o serviço usa o app da implantação ou da plataforma, se houver, e caso contrário precisa dessa configuração de novo. Nos dois casos, todas as contas conectadas pelo app antigo da equipe, inclusive as contas privadas dos membros, aparecem como "Sessão expirada" até serem reconectadas.

Preencha os outros campos do app que o serviço solicitar. No QuickBooks Online, mantenha o ambiente em `production` para chaves de produção ou digite `sandbox` para chaves de desenvolvimento. Nas listas, insira um item por linha. Ao substituir o app, informe os segredos novamente.

## Limites

- Serviços que exigem chave de API ou credenciais são conectados na página "Integrações"; um link do chat não consegue adicioná-los.
- Um link de conexão expirado ou já usado não faz nada. Peça um novo à Waka. Tarefas agendadas nunca enviam links de conexão.
- A Waka só executa ações que o serviço oferece. A Waka espera sua aprovação antes de enviar mensagens, agir em seu nome junto a outras pessoas ou executar ações marcadas como destrutivas.
- Se uma alteração passar do tempo limite, a Waka não tem como saber se ela foi feita. Ela confere o resultado antes de tentar de novo.
- Chaves de API e credenciais vão para o provedor de integração que cuida do login e das ações. A Waka não as guarda.

## Equívocos comuns

- "Conectar pelo chat significa mandar minha senha ou chave para a Waka." O chat só dá um link: você entra no próprio serviço, e chaves são informadas na página "Integrações", nunca no chat.
- "Todo serviço do catálogo já está pronto para uso." Um serviço só funciona depois que alguém conecta uma conta nele.
- "Serviços conectados e servidores MCP personalizados são a mesma coisa." Servidores MCP personalizados são adicionados à parte pelos admins, na aba "MCP personalizado".
