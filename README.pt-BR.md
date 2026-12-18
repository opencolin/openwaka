<div align="center" id="openwaka">

# <img src="apps/web/app/icon.svg" width="40" height="40" align="absmiddle" alt=""> OpenWaka<br><sub><sup>A alternativa de código&nbsp;aberto&nbsp;ao&nbsp;Viktor</sup></sub>

Oi, eu sou a Waka, a funcionária de IA da sua equipe. Me contrate no chat que vocês já usam.<br>
Conecte seus apps e me diga do que precisa. Eu faço o trabalho e entrego o resultado.

https://github.com/user-attachments/assets/55673b83-56bd-462c-9376-cb94fe657dba

Se eu te ajudei, [**me dê uma estrela ⭐**](https://github.com/openwaka/openwaka) no GitHub. Isso faz toda a diferença!

<a href="https://discord.gg/2gqB7tdAzh"><img src="docs/media/join-discord-pt-BR.svg" width="246" height="44" alt="Entrar no Discord"></a>&nbsp;&nbsp;<a href="https://openwaka.com/deploy?utm_source=github&amp;utm_medium=readme&amp;utm_campaign=launch&amp;utm_content=pt-BR"><img src="docs/media/deploy-vercel-pt-BR.svg" width="246" height="44" alt="Implantar na Vercel"></a>

[Experimente](https://openwaka.com/login) · [Primeiros passos](#como-contratar-uma-funcionária-de-ia) · [Rode com Docker](#como-rodar-com-docker-compose) · [Documentação](#documentação) · [Integrações](#mais-de-1700-integrações-com-apps) · [English](README.md) · [简体中文](README.zh-CN.md) · [Deutsch](README.de.md)

[![License](https://img.shields.io/badge/license-OpenWaka_License-blue)](#licença)
[![Release](https://img.shields.io/github/v/release/openwaka/openwaka?sort=date&display_name=tag&label=release)](https://github.com/openwaka/openwaka/releases)
[![CI](https://github.com/openwaka/openwaka/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/openwaka/openwaka/actions/workflows/ci.yml)
[![GitHub Discussions](https://img.shields.io/github/discussions/openwaka/openwaka?logo=github&label=discussions)](https://github.com/openwaka/openwaka/discussions)
[![Follow on X](https://img.shields.io/badge/follow-%40openwaka-000?logo=x)](https://x.com/openwaka)

</div>

## Por que escolher o OpenWaka?

- **Uma funcionária de IA por equipe, não um bot por pessoa.** Habilidades, documentos, arquivos e apps conectados são configurados uma vez, e todas as conversas da equipe usam esses recursos.
- **Conversas privadas.** Cada pessoa conversa com a Waka individualmente. O histórico não passa de uma pessoa para outra nem entre equipes, mesmo em uma conversa compartilhada no Slack.
- **Pede aprovação antes do que é difícil desfazer.** Envios, publicações, exclusões, pagamentos e tarefas recorrentes esperam a aprovação de alguém da equipe no chat ([o que precisa de aprovação](docs/security.md#actions-that-need-a-members-approval)).

Com o OpenWaka, você tem acesso ao código de ponta a ponta, do agente ao console da equipe. Dá para adaptar a Waka à rotina da sua empresa e [hospedar sua própria versão](#como-publicar-na-vercel) na Vercel.

| O que comparar | OpenWaka | Viktor |
| --- | --- | --- |
| **Custo** | **Código aberto · sem taxa de licença** para uma única equipe em instalação própria, conforme a [licença do OpenWaka](#licença). | Tem plano gratuito. Os planos Team pagos começam em US$ 50/mês (20.000 créditos compartilhados), com faixas maiores como US$ 100/mês (40.000 créditos). |
| **Código e personalização** | Faça um fork do repositório e personalize o agente e o console. | Configure o espaço de trabalho no serviço hospedado pelo Viktor. |
| **Pesquisa de mercado** | Cruze suas vendas com dados de preços, anúncios e buscas de [mais de 6.000 APIs de dados externos](#mais-de-6000-apis-de-dados-externos). | Pesquise na web e consulte os apps conectados. |
| **Integrações** | [Mais de 1.700 apps](#mais-de-1700-integrações-com-apps) pelo [OpenConnector](https://github.com/oomol-lab/open-connector), além de qualquer servidor MCP remoto que a equipe adicionar. | Mais de 9.800 integrações. |
| **Onde conversar** | Navegador, Slack, WhatsApp, Telegram e iMessage | Navegador, Slack, Microsoft Teams, Discord e e-mail |

<sub>A hospedagem e o uso dos modelos são cobrados à parte. Mantenha a marca Waka e os avisos de direitos autorais na interface. Para atender mais de uma equipe na mesma instalação, é preciso ter uma licença comercial. Informações do Viktor consultadas em viktor.com em dezembro de 2026; os nomes de produtos pertencem aos seus donos.</sub>

## Para quem usa <img src="docs/media/chat-apps.svg" width="84" height="24" align="absmiddle" alt="Slack, WhatsApp e Telegram">

Mencione a Waka em uma conversa no Slack ou mande uma mensagem no privado pelo WhatsApp, Telegram ou iMessage. Ela entrega o resultado na mesma conversa.

- **Fundadores e líderes de operações** chegam à reunião de segunda com o resumo das receitas e despesas da semana anterior.
- **Equipes de e-commerce e atendimento** conferem o pedido, a política de devolução e o histórico da conversa antes de responder ao cliente.
- **Gestores de tráfego e equipes de growth** comparam suas campanhas com os anúncios e as ofertas da concorrência.
- **Equipes comerciais** sabem quais leads priorizar e por quê.
- **Agências e gerentes de contas** transformam a proposta assinada em um plano de entregas com prazos e responsáveis.

<p align="center">
  <img src="docs/images/demo.webp" width="800" alt="Exemplo animado: depois que Mia aprova no Slack, a Waka envia o relatório da loja por e-mail; no WhatsApp, responde sobre os anúncios de um concorrente com uma planilha; no Telegram, agenda um relatório de segunda-feira que a pessoa aprova com um toque">
  <br><sub>Conversas de exemplo da página inicial do openwaka.com</sub>
</p>

| | Chat na web | Slack | WhatsApp | Telegram | iMessage |
| --- | --- | --- | --- | --- | --- |
| Configuração | Nenhuma | Um administrador da equipe clica em **Add to Slack** | A instalação conecta um número da API de Nuvem da Meta | A instalação adiciona o token de um bot | A instalação conecta uma linha da Linq ou da Photon |
| Como as pessoas entram | Login no console | Pelo e-mail verificado, ou na primeira mensagem, se forem membros plenos do workspace | Código de vínculo de uso único | Código de vínculo com `/start` | Código de vínculo de uso único, depois SIM |
| Onde pedir | Na própria conversa | Mensagens diretas, menções em canais e respostas em conversas que a Waka acompanha | Conversa privada | Conversa privada | Conversa privada |
| Respostas | Em tempo real | Enviadas ao terminar | Enviadas ao terminar | Rascunho ao vivo, depois a mensagem final | Enviadas ao terminar |
| Aprovações | Caixas de seleção e botões | Botões do Block Kit | Resposta com o número da opção | Botões na mensagem | Resposta com o número da opção |

Detalhes, incluindo arquivos e resultados agendados fora da janela de 24 horas do WhatsApp: [Canais](docs/channels.md).

### Política do WhatsApp para IA

Se você hospeda o OpenWaka, antes de ativar o WhatsApp, confira se os [Termos da Solução do WhatsApp Business](https://www.whatsapp.com/legal/business-solution-terms) permitem o uso do seu assistente de IA em cada mercado atendido. Por padrão, o OpenWaka verifica o país do remetente e permite conversas com IA no Brasil, nos países da União Europeia, na Islândia, em Liechtenstein, na Noruega e na Turquia. Para desativar essa verificação, defina `WHATSAPP_AI_REGION_RESTRICTION=false`. O valor aceita letras maiúsculas e minúsculas. Consulte a [lista de mercados e as exceções por número](docs/channels.md#ai-region-allow-list).

## O que a Waka pode fazer por você?

Faça uma pergunta ou envie um arquivo pelo [chat na web](docs/channels.md#web-chat). Em [Apps de mensagens](docs/channels.md#chat-apps-page), cada pessoa pode vincular seu WhatsApp, Telegram ou iMessage. Quem administra a equipe pode conectar o Slack para todos.

<table width="100%">
  <thead>
    <tr><th align="left" width="34%">Situação e recursos</th><th align="left">O que pedir à Waka</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>Pendências no Slack</strong><br><sub><a href="docs/channels.md">Chat</a> · <a href="docs/scheduled-tasks.md">Tarefas agendadas</a></sub></td>
      <td>Resume essa conversa pra mim. Quem ficou de fazer o quê? O que ainda falta decidir? Amanhã às 10h, me lembra por aqui de acompanhar as pendências.</td>
    </tr>
    <tr>
      <td><strong>Relatório de segunda-feira</strong><br><sub><a href="docs/scheduled-tasks.md">Tarefas agendadas</a> · <a href="docs/integrations.md#setup">Integrações</a></sub></td>
      <td>Toda segunda às 9h, no horário de Brasília, compare os recebimentos pela Stripe e os gastos com Google Ads da última semana com os da semana anterior. Mande a planilha aqui nesta conversa do Slack.</td>
    </tr>
    <tr>
      <td><strong>Desempenho das campanhas</strong><br><sub><a href="docs/agent.md#files-and-sandbox">Arquivos e sandbox</a> · <a href="#mais-de-1700-integrações-com-apps">Google Ads</a></sub></td>
      <td>Rode um script no sandbox para comparar este CSV do Google Ads com o da semana passada, que está nos arquivos da equipe. Destaque as campanhas que gastaram mais e tiveram menos cliques. Me envie a planilha.</td>
    </tr>
    <tr>
      <td><strong>Análise da concorrência</strong><br><sub><a href="docs/architecture.md#published-docs">Documentos</a> · <a href="#mais-de-6000-apis-de-dados-externos">Dados externos</a></sub></td>
      <td>Compare os tênis de corrida da Nike e da Adidas vendidos no Brasil. Atualize o documento da equipe com preços em reais, promoções dos anúncios e reclamações dos clientes. Inclua os links das fontes e me envie a nova versão em PDF.</td>
    </tr>
    <tr>
      <td><strong>Prospecção de clientes</strong><br><sub><a href="docs/agent.md#files-and-sandbox">Arquivos e sandbox</a> · <a href="#mais-de-6000-apis-de-dados-externos">Dados de empresas</a></sub></td>
      <td>Quais empresas deste CSV vendem para pequenos lojistas no interior de São Paulo? Inclua uma fonte para cada empresa selecionada. Salve a lista e três rascunhos de e-mail nos meus arquivos pessoais.</td>
    </tr>
    <tr>
      <td><strong>Devoluções e reembolsos</strong><br><sub><a href="docs/integrations.md#setup">Integrações</a> · <a href="docs/security.md#actions-that-need-a-members-approval">Aprovações</a></sub></td>
      <td>Cruze os chamados do fim de semana no Zendesk com os pedidos da Shopify. Prepare as respostas com base na nossa política de devolução. Sinalize as exceções e espere minha aprovação antes de enviar qualquer mensagem.</td>
    </tr>
    <tr>
      <td><strong>Início de projetos com novos clientes</strong><br><sub><a href="docs/skills.md">Habilidades</a> · <a href="docs/architecture.md#published-docs">Documentos</a></sub></td>
      <td>Transforme o passo a passo que acabamos de usar em uma habilidade da equipe. A cada novo cliente, leia a proposta assinada e publique em Documentos o plano dos primeiros 30 dias, com prazos e responsáveis.</td>
    </tr>
  </tbody>
</table>

Quem administra a equipe pode [criar habilidades pelo chat](docs/skills.md#creating-and-changing-skills), enviar um arquivo ZIP ou instalar uma habilidade de um repositório público. Autores e administradores podem [restaurar versões anteriores](docs/architecture.md#published-docs) de um documento, restringir o acesso à equipe ou compartilhar o documento publicamente.

### Recursos para a equipe

- **[Aprovações](docs/security.md#actions-that-need-a-members-approval)** — Ações de conectores que enviam algo para fora ou são destrutivas, ferramentas MCP que não são somente leitura, consultas pagas acima do orçamento, a maioria das novas tarefas agendadas e o limite de gasto da sessão esperam a aprovação de alguém da equipe. Uma execução agendada não pode aprovar nada, então essas ações são recusadas nela.
- **[Habilidades incluídas](docs/skills.md#waka-provided-skills)** — Word, Excel, PowerPoint e PDF, além de pesquisas sobre bibliotecas de anúncios, categorias da Amazon, leads B2B, contato com influenciadores, sites da concorrência, palavras-chave, tendências nas redes, sinais de demanda, avaliações de clientes, acompanhamento de contas, conteúdo em redes sociais chinesas e visibilidade em buscas com IA.
- **[Memória](docs/agent.md#conversation-memory)** — Memória da equipe, pessoal e de canal: o que uma pessoa ensina à Waka ajuda a equipe toda, sem expor informações privadas.
- **[Modelos](docs/deploy/env.md)** — Qualquer modelo do Vercel AI Gateway, definido em `WAKA_MODEL`. O padrão é o Claude Sonnet 5.5.
- **[Equipe](docs/auth-and-teams.md)** — Administradores podem convidar pessoas, atribuir funções e conectar ferramentas internas por meio de [servidores MCP personalizados](docs/integrations.md#custom-mcp-servers). Escolha os [métodos de login](docs/auth-and-teams.md#sign-in-methods) ao configurar a instalação.
- **[Créditos](docs/billing.md)** — Se a cobrança estiver ativa, consulte o saldo pré-pago da equipe e o consumo em **Cobrança**. Com a Stripe configurada, administradores também podem gerenciar as recargas.
- **[Idioma do console](knowledge/locales/pt-BR/console-overview.md)** — Em **Perfil**, escolha português do Brasil, inglês, chinês simplificado ou alemão. A Waka responde no idioma da sua última mensagem.

<details>
<summary><strong>Veja o chat na web, as tarefas agendadas e uma aprovação</strong></summary>

<p align="center">
  <img src="docs/images/web-chat.png" width="860" alt="No chat, a Waka responde a uma dúvida sobre um pedido e depois entrega o resultado de uma tarefa agendada." />
</p>

<table>
  <tr>
    <td width="55%"><img src="docs/images/scheduled-tasks.png" alt="Página de tarefas agendadas com três tarefas" /></td>
    <td width="45%"><img src="docs/images/approval.png" alt="Exemplo de aprovação: a Waka exporta 30 produtos descontinuados para uma planilha e espera Mia confirmar a exclusão" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Tarefas agendadas</sub></td>
    <td align="center"><sub>Aprovação antes de uma ação destrutiva (exemplo)</sub></td>
  </tr>
</table>

</details>

## Apps e dados

### Mais de 1.700 integrações com apps

Conecte as contas que sua equipe usa em 14 categorias de apps. A Waka pode buscar pedidos na Shopify, conferir os pagamentos na Stripe e mandar o relatório semanal no Slack. Você escolhe quais contas ficam só com você e quais a equipe pode usar.

[![A Waka prepara um relatório semanal no Slack com dados de apps conectados. O diagrama mostra 56 exemplos em 14 categorias, entre elas e-commerce, finanças, marketing e análise de dados.](docs/media/app-integrations-pt-BR.svg)](docs/media/app-integrations-pt-BR.svg)

As integrações usam o [OpenConnector](https://github.com/oomol-lab/open-connector), o gateway de conectores de código aberto da [OOMOL](https://oomol.com). O OpenWaka usa o serviço hospedado da OOMOL, então uma instalação própria precisa de uma chave de API da OOMOL ([guia de configuração dos conectores](docs/integrations.md#setup)). As permissões de cada conta determinam quais ações a Waka pode executar. O número vem do [catálogo de apps da OOMOL](https://oomol.com/apps).

### Mais de 6.000 APIs de dados externos

Faça uma pesquisa de mercado sem sair da conversa. Peça à Waka que compare preços na Amazon, confira as ofertas na Biblioteca de Anúncios da Meta e veja o que os consumidores estão dizendo no Reddit. Para conferir os dados, peça também os links das fontes.

[![A Waka compara duas marcas com dados de 48 fontes em 12 categorias, como buscas, anúncios, avaliações, perfis de empresas e registros públicos.](docs/media/data-sources-pt-BR.svg)](docs/media/data-sources-pt-BR.svg)

Em uma instalação própria, configure `AISA_API_KEY` ([variáveis de ambiente](docs/deploy/env.md)) para habilitar as ferramentas de dados externos. O número vem da aba Data do [catálogo da AIsa](https://aisa.one/catalog/connectors).

## Como contratar uma funcionária de IA

| Quero… | Por onde começar |
| --- | --- |
| Pedir uma tarefa à Waka agora | [**Comece grátis no OpenWaka.com →**](https://openwaka.com/login) Entre e abra o chat na web. A gente cuida da hospedagem e das atualizações. |
| Hospedar a versão de código aberto para a equipe | [**Publique na Vercel**](#como-publicar-na-vercel) para ter uma URL de produção e controlar o código, o armazenamento e as configurações. |
| Testar o conjunto completo na minha máquina | [**Rode com Docker Compose**](#como-rodar-com-docker-compose) para iniciar o app, o banco de dados, o armazenamento e o sandbox com um só comando. |

### Como publicar na Vercel

A Vercel é a única plataforma com suporte para produção. Você pode publicar o projeto direto do GitHub, sem precisar rodá-lo no seu computador antes.

[![Implantar na Vercel](https://vercel.com/button)](https://openwaka.com/deploy?utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=pt-BR)

1. **Crie o projeto.** Escolha a equipe na Vercel e a conta Git. A Vercel copia o repositório. Mantenha `apps/web` em **Root Directory** e marque **Include files outside the root directory in the Build Step**.
2. **Conecte o banco e o armazenamento.** Quando a Vercel solicitar, adicione o Neon Postgres e o Amazon S3 pelo Vercel Marketplace. Eles fornecem as variáveis de ambiente para o build.
3. **Crie a conta de administrador.** O build aplica as migrações do banco. Ao terminar, abra a URL de produção e cadastre-se com uma senha. A primeira pessoa a se cadastrar passa a administrar a equipe.
4. **Ative as respostas da IA.** Confira se a equipe na Vercel tem créditos no AI Gateway. Se a conta for nova, cadastre um cartão em **AI Gateway**. O projeto usa OIDC para se autenticar, então você pode deixar `AI_GATEWAY_API_KEY` em branco.
5. **Mande a primeira mensagem** em `/chat`. Se quiser, conecte o Slack, o Telegram, o iMessage ou o [WhatsApp](#política-do-whatsapp-para-ia) e [configure o envio de e-mails](docs/deploy/self-host-on-vercel.md#set-up-email) para os códigos de acesso e os convites.

[Guia completo de instalação](docs/deploy/self-host-on-vercel.md) · [Fazer deploy na Wasmer](https://openwaka.com/deploy/wasmer?utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=pt-BR) · [Variáveis de ambiente](docs/deploy/env.md)

### Como rodar com Docker Compose

A maneira mais fácil de testar o OpenWaka na sua máquina é com o [Docker Compose](docker/docker-compose.yaml). Ele inicia de uma vez o app, o PostgreSQL, um armazenamento compatível com S3 e o sandbox da Waka, sem precisar instalar mais nada.

> Antes de começar, confira se a sua máquina tem:
>
> - O [Docker](https://docs.docker.com/get-docker/) em execução e o [Docker Compose](https://docs.docker.com/compose/install/) 2.24 ou mais recente
> - Cerca de 10 GB de espaço livre em disco
> - Uma [chave de API do Vercel AI Gateway](https://vercel.com/docs/ai-gateway) para as respostas da IA

```bash
git clone https://github.com/openwaka/openwaka.git
cd openwaka/docker
cp .env.example .env          # defina AI_GATEWAY_API_KEY
docker compose up -d
docker compose logs -f web    # aguarde "start OpenWaka"
```

A primeira inicialização cria a imagem e o sandbox da Waka, o que leva alguns minutos. Quando os serviços estiverem rodando, abra [http://localhost:3000/login](http://localhost:3000/login) e cadastre-se com uma senha. A primeira pessoa a se cadastrar passa a administrar a equipe. O conjunto gera os próprios segredos, então nenhuma outra configuração é necessária.

Para configurações, serviços e limites, consulte o [guia do Docker Compose](docker/README.md). Se tiver problemas, pergunte no [GitHub Discussions](https://github.com/openwaka/openwaka/discussions) ou no [Discord](https://discord.gg/2gqB7tdAzh).

> Este conjunto serve para teste e avaliação. Em produção, [publique na Vercel](#como-publicar-na-vercel). Se quiser contribuir com o OpenWaka ou mexer no código, veja [como rodar a partir do código-fonte](CONTRIBUTING.md#set-up) (em inglês).

## Documentação

Comece pelo [guia em português](knowledge/locales/pt-BR/getting-started.md). A documentação técnica abaixo está em inglês.

| Quero… | Guias |
| --- | --- |
| Começar com a equipe | [Documentação do produto](https://openwaka.com/pt-br/docs) · [Canais de conversa](docs/channels.md) · [Contas e permissões](docs/auth-and-teams.md) |
| Automatizar tarefas | [Integrações e MCP](docs/integrations.md) · [Habilidades](docs/skills.md) · [Tarefas agendadas](docs/scheduled-tasks.md) |
| Gerenciar a instalação | [Vercel](docs/deploy/self-host-on-vercel.md) · [Docker Compose](docker/README.md) · [Variáveis de ambiente](docs/deploy/env.md) · [Cobrança](docs/billing.md) |
| Conferir o acesso aos dados | [Segurança e aprovações](docs/security.md) · [Privacidade e telemetria](docs/privacy.md) · [Observabilidade](docs/observability.md) |
| Trabalhar no código | [CONTRIBUTING.md](CONTRIBUTING.md) · [Arquitetura](docs/architecture.md) · [Agente e sandbox](docs/agent.md) · [Testes](docs/testing.md) · [AGENTS.md](AGENTS.md) |

## Perguntas frequentes

### Por que só a Vercel? Posso usar Docker ou uma VPS em produção?

O Docker funciona para [desenvolvimento local](CONTRIBUTING.md#set-up), e o [Docker Compose](#como-rodar-com-docker-compose) roda o conjunto completo em uma única máquina para teste. Em produção, o OpenWaka depende de serviços da Vercel. O [Eve](https://www.npmjs.com/package/eve) executa cada interação em uma sessão durável no Vercel Workflow e agenda tarefas pelo Vercel Schedules. Outra plataforma precisaria oferecer recursos equivalentes, além da [montagem de arquivos no sandbox](apps/web/agent/sandbox.ts) e das credenciais para o AI Gateway e o S3. Ainda não há planos de oferecer suporte a outras plataformas de produção. Se precisar dessa opção, abra uma issue ou inicie uma discussão no GitHub.

<details>
<summary><strong>Compare a produção na Vercel com o desenvolvimento local</strong></summary>

| Serviço | Produção na Vercel | Desenvolvimento local |
| --- | --- | --- |
| Sandbox | O Vercel Sandbox executa `bash` e as ferramentas de arquivos com os arquivos da equipe e dos membros montados a partir do S3. | O Docker fornece apenas o diretório `/workspace`, sem essas montagens. |
| AI Gateway | O projeto usa OIDC. A variável `WAKA_MODEL` define o modelo do gateway. | Exige `AI_GATEWAY_API_KEY`. Não há suporte para conexão direta com o provedor. |
| OIDC | Dá acesso ao AI Gateway, permite assumir a função da AWS para usar o S3 e identifica o plano que define a frequência de execução das tarefas. | Indisponível. |
| Armazenamento | O Amazon S3 guarda os arquivos da equipe e dos membros, as habilidades e os documentos publicados. | Use um diretório local ou um bucket S3 de desenvolvimento com credenciais da AWS. |
| Tarefas agendadas | O Vercel Schedules verifica as tarefas mesmo com o seu computador desligado. | As tarefas rodam enquanto o servidor de desenvolvimento está ativo. |
| Proteção do login | BotID e [limites por IP](docs/auth-and-teams.md#rate-limiting-and-bot-protection) do WAF. | As proteções da Vercel ficam indisponíveis. |

</details>

### Como corrigir a conexão com o S3?

Se faltarem variáveis `WAKA_S3_*` no primeiro build, a instalação com um clique pode ter omitido o prefixo `WAKA`. Como o Neon também define `AWS_REGION`, o bucket do S3 pode ficar desconectado. No painel da Vercel, abra **Storage → `aws-s3-*` → Connect Project**, preencha **Connection Name** com **`WAKA`** e clique em **Redeploy**. [Confira a conexão](docs/deploy/self-host-on-vercel.md#recover-an-existing-s3-connection).

### O console abriu, mas a Waka não responde. O que faço?

**Com o Docker Compose**, confira `AI_GATEWAY_API_KEY` em `docker/.env` e rode `docker compose up -d` de novo. **A partir do código-fonte**, confira a variável no `.env` da raiz do repositório e reinicie o servidor com `pnpm dev:all`. **Na Vercel**, se aparecer “Waka’s AI needs a payment method before it can reply.”, peça a quem administra a equipe que cadastre um cartão em **AI Gateway** e confira os créditos disponíveis.

## Comunidade e contribuições

- **Dúvidas e ideias:** [GitHub Discussions](https://github.com/openwaka/openwaka/discussions)
- **Converse com a equipe e outras pessoas que usam a Waka:** [Discord](https://discord.gg/2gqB7tdAzh)
- **Bugs:** [GitHub Issues](https://github.com/openwaka/openwaka/issues)
- **Novidades:** [X](https://x.com/openwaka) e [LinkedIn](https://www.linkedin.com/company/openwaka/)

Toda contribuição é bem-vinda:

- **Código:** leia o [CONTRIBUTING.md](CONTRIBUTING.md) (ambiente, comandos e estrutura do projeto) e escolha uma [good first issue](https://github.com/openwaka/openwaka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22).
- **Habilidades:** adicione uma habilidade em [`skills/`](skills) ([formato](docs/skills.md#format)).
- **Traduções:** os textos do console ficam em [`apps/web/messages/`](apps/web/messages) e as traduções da documentação do produto em [`knowledge/locales/`](knowledge/README.md#translations).

<a href="https://github.com/openwaka/openwaka/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=openwaka/openwaka" alt="Pessoas que contribuem com o OpenWaka" />
</a>

## Agradecimentos

Obrigado à [OOMOL](https://oomol.com) pelo [OpenConnector](https://github.com/oomol-lab/open-connector), que faz funcionar as [integrações com apps](#mais-de-1700-integrações-com-apps) da Waka.

## Segurança

Comunique vulnerabilidades em particular pelo recurso de relatório privado de vulnerabilidades do GitHub, como explica o [SECURITY.md](SECURITY.md). Não use issues, discussões ou pull requests públicos. Como o agente é contido: [visão geral de segurança](docs/security.md).

## Licença

O OpenWaka usa a [licença do OpenWaka](LICENSE): a licença Apache 2.0 com condições adicionais. Em resumo:

| Você quer | É permitido? |
| --- | --- |
| Usar o OpenWaka na sua empresa ou equipe, inclusive para fins comerciais | Sim |
| Ter uma instalação separada para cada cliente, com uma equipe em cada | Sim |
| Hospedar mais de uma equipe na mesma instalação, por exemplo como serviço para várias equipes | Precisa de uma licença comercial da AIsa |
| Remover ou alterar o logotipo da Waka ou os avisos de direitos autorais no console ou no chat na web | Precisa de uma licença comercial da AIsa (vale quando você usa a interface web) |

Para consultas sobre licença comercial, escreva para [developer@aisa.one](mailto:developer@aisa.one).

Ao contribuir, você concorda que a AIsa pode mudar a licença e usar suas contribuições comercialmente, inclusive no serviço hospedado. O texto que vale é o do arquivo [LICENSE](LICENSE). O código e os demais recursos de terceiros mantêm suas respectivas licenças. Consulte [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

<div align="center">
<sub>Feito pela <a href="https://aisa.one">AIsa</a>.</sub>
</div>
