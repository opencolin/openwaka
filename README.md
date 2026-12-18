# <div align="center"><img src="apps/web/app/icon.svg" width="40" height="40" align="absmiddle" alt=""> OpenWaka<br><sub><sup>The Open Source Alternative&nbsp;to&nbsp;Viktor</sup></sub></div>

<div align="center" id="openwaka">

Hi, I’m Waka, your team’s AI employee. Hire me where your team works and connect your apps.<br>
Tell me what you need. I’ll do the work and deliver the results.

https://github.com/user-attachments/assets/55673b83-56bd-462c-9376-cb94fe657dba

If you find me useful, please [**give me a star ⭐**](https://github.com/openwaka/openwaka). It really helps!

<a href="https://discord.gg/2gqB7tdAzh"><img src="docs/media/join-discord.svg" width="228" height="44" alt="Join Discord"></a>&nbsp;&nbsp;<a href="https://openwaka.com/deploy?utm_source=github&amp;utm_medium=readme&amp;utm_campaign=launch"><img src="docs/media/deploy-vercel.svg" width="228" height="44" alt="Deploy on Vercel"></a>

[Try OpenWaka](https://openwaka.com/login) · [Get started](#how-to-hire-an-ai-employee) · [Run with Docker](#run-with-docker-compose) · [Documentation](#documentation) · [Integrations](#1700-app-integrations) · [简体中文](README.zh-CN.md) · [Português (Brasil)](README.pt-BR.md) · [Deutsch](README.de.md)

[![License](https://img.shields.io/badge/license-OpenWaka_License-blue)](#license)
[![Release](https://img.shields.io/github/v/release/openwaka/openwaka?sort=date&display_name=tag&label=release)](https://github.com/openwaka/openwaka/releases)
[![CI](https://github.com/openwaka/openwaka/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/openwaka/openwaka/actions/workflows/ci.yml)
[![GitHub Discussions](https://img.shields.io/github/discussions/openwaka/openwaka?logo=github&label=discussions)](https://github.com/openwaka/openwaka/discussions)
[![Follow on X](https://img.shields.io/badge/follow-%40openwaka-000?logo=x)](https://x.com/openwaka)

</div>

## Why OpenWaka?

- **One AI employee per team, not one bot per person.** Skills, Docs, files and connected apps are set up once, and every member's conversations use them.
- **Private conversations.** Each member talks to Waka on their own. History never crosses members or teams, even in a shared Slack thread.
- **Asks before anything hard to undo.** Sending, posting, deleting, paying and recurring tasks wait for a member's approval in the chat ([what needs approval](docs/security.md#actions-that-need-a-members-approval)).

From the agent to the team console, you can inspect the code, change how Waka works and [deploy your own copy](#deploy-on-vercel) on Vercel.

| Comparison | OpenWaka | Viktor |
| --- | --- | --- |
| **Cost** | **Open source · $0 license fee** for one self-hosted team under the [OpenWaka License](#license). | Free tier available. Paid Team plans start at $50/month (20,000 shared credits), with higher tiers such as $100/month (40,000 shared credits). |
| **Source code** | Fork the repo and customize the agent and console. | Set up a workspace in Viktor’s hosted service. |
| **Market research** | Combine your sales data with [6,000+ external data APIs](#6000-external-data-apis) covering prices, ads, search demand and more. | Research the web and use connected business apps. |
| **Integrations** | [1,700+ apps](#1700-app-integrations) through [OpenConnector](https://github.com/oomol-lab/open-connector), plus any remote MCP server your team adds. | 9,800+ integrations. |
| **Chat** | Web, Slack, WhatsApp, Telegram and iMessage | Web, Slack, Microsoft Teams, Discord and email |

<sub>Hosting and model usage cost extra. Keep the Waka branding and copyright notices in the frontend. Hosting multiple teams in one deployment requires a commercial license. Viktor details from viktor.com in December 2026; product names belong to their owners.</sub>

## Built for Teams on <img src="docs/media/chat-apps.svg" width="84" height="24" align="absmiddle" alt="Slack, WhatsApp and Telegram">

Mention Waka in a Slack thread or send a direct message on WhatsApp, Telegram or iMessage. Waka brings the result back to the same conversation.

- **Founders and operators** get a weekly breakdown of revenue and spending before Monday’s meeting.
- **E-commerce and support teams** check orders, return policies and past conversations before replying.
- **Media buyers and growth teams** compare their campaigns with competitors’ ads and offers.
- **Sales teams** see which leads to call first and why.
- **Agencies and account managers** turn a signed proposal into a delivery plan with owners and deadlines.

<p align="center">
  <img src="docs/images/demo.webp" width="800" alt="Animated sample: Waka emails a store report from Slack after Mia approves, answers a competitor-ads question in WhatsApp with a spreadsheet, and sets up a Monday report in Telegram that a member approves with a tap">
  <br><sub>Sample conversations from the openwaka.com homepage</sub>
</p>

| | Web chat | Slack | WhatsApp | Telegram | iMessage |
| --- | --- | --- | --- | --- | --- |
| Setup | None | A team admin clicks **Add to Slack** | The deployment connects one Meta Cloud API number | The deployment adds one bot token | The deployment connects one Linq or Photon line |
| How members join | Console sign-in | Matched by verified email, or added on first message as a full workspace member | One-time link code | `/start` link code | One-time link code, then YES |
| Where to ask | Their own conversation | DMs, @mentions in channels and replies in threads Waka follows | Private chat | Private chat | Private chat |
| Replies | Streamed | Posted when complete | Posted when complete | Live draft, then final message | Posted when complete |
| Approvals | Checkboxes and buttons | Block Kit buttons | Numbered text reply | Inline buttons | Numbered text reply |

Details, including files and scheduled results outside WhatsApp's 24-hour window: [Channels](docs/channels.md).

### WhatsApp AI policy

Before enabling WhatsApp, self-hosters must confirm that Meta’s [WhatsApp Business Solution Terms](https://www.whatsapp.com/legal/business-solution-terms) permit their AI assistant in each market they serve. By default, OpenWaka checks the sender’s country and allows AI chat in the EU, Iceland, Liechtenstein, Norway, Brazil and Türkiye. Setting `WHATSAPP_AI_REGION_RESTRICTION=false` (case-insensitive) disables that check. See the [market list and per-number exceptions](docs/channels.md#ai-region-allow-list).

## What Can OpenWaka Do For You?

Start in [web chat](docs/channels.md#web-chat) with a file or a question. In [Chat apps](docs/channels.md#chat-apps-page), members can link WhatsApp, Telegram or iMessage and admins can connect Slack for the team.

<table width="100%">
  <thead>
    <tr><th align="left" width="34%">Scenario and features</th><th align="left">Prompt to try</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>Catch up in Slack</strong><br><sub><a href="docs/channels.md">Chat</a> · <a href="docs/scheduled-tasks.md">Scheduled tasks</a></sub></td>
      <td>Summarize this thread. Who agreed to do what, and what’s still undecided? Remind me here tomorrow at 10 AM to check on the open items.</td>
    </tr>
    <tr>
      <td><strong>Monday sales report</strong><br><sub><a href="docs/scheduled-tasks.md">Scheduled tasks</a> · <a href="docs/integrations.md#setup">Integrations</a></sub></td>
      <td>Every Monday at 9 AM New York time, compare last week’s Stripe payments and Google Ads spend with the week before. Reply in this Slack thread with a spreadsheet.</td>
    </tr>
    <tr>
      <td><strong>Ad performance review</strong><br><sub><a href="docs/agent.md#files-and-sandbox">Files and sandbox</a> · <a href="#1700-app-integrations">Google Ads</a></sub></td>
      <td>Run a script in the sandbox to compare this Google Ads CSV with last week’s export in our team files. Flag campaigns with higher spend and fewer clicks. Send me the workbook.</td>
    </tr>
    <tr>
      <td><strong>Competitor research</strong><br><sub><a href="docs/architecture.md#published-docs">Docs</a> · <a href="#6000-external-data-apis">External data</a></sub></td>
      <td>Compare Nike and Adidas running shoes in the US. Update our team Doc with prices, ad offers and buyer complaints. Cite each source and send me the new version as a PDF.</td>
    </tr>
    <tr>
      <td><strong>Sales prospecting</strong><br><sub><a href="docs/agent.md#files-and-sandbox">Files and sandbox</a> · <a href="#6000-external-data-apis">Company data</a></sub></td>
      <td>Which companies in this CSV sell to independent retailers in Canada? Add a source for each match. Save the shortlist and three draft emails in my personal files.</td>
    </tr>
    <tr>
      <td><strong>Returns and refunds</strong><br><sub><a href="docs/integrations.md#setup">Integrations</a> · <a href="docs/security.md#actions-that-need-a-members-approval">Approvals</a></sub></td>
      <td>Match the weekend’s Zendesk tickets to Shopify orders. Draft replies using our return policy. Flag exceptions and wait for my approval before sending anything.</td>
    </tr>
    <tr>
      <td><strong>Repeatable client kickoffs</strong><br><sub><a href="docs/skills.md">Skills</a> · <a href="docs/architecture.md#published-docs">Docs</a></sub></td>
      <td>Turn the kickoff process we just used into a team skill. For each new client, read the signed proposal and publish a 30-day plan as a team Doc with owners and deadlines.</td>
    </tr>
  </tbody>
</table>

Admins can [create skills from chat](docs/skills.md#creating-and-changing-skills), upload a ZIP or install a skill from a public repository. Doc creators and admins can [restore earlier versions](docs/architecture.md#published-docs), keep a Doc private to the team or share it publicly.

### Team features

- **[Approvals](docs/security.md#actions-that-need-a-members-approval)** — Outgoing and destructive connector actions, MCP tools that are not read-only, paid lookups over the budget, most new scheduled tasks and session spending wait for a member. A scheduled run cannot approve anything, so those actions are refused there.
- **[Built-in skills](docs/skills.md#waka-provided-skills)** — Word, Excel, PowerPoint and PDF, plus research on ad libraries, Amazon categories, B2B leads, influencer outreach, competitor sites, keywords, social trends, demand signals, customer reviews, account tracking, Chinese social content and AI search visibility.
- **[Memory](docs/agent.md#conversation-memory)** — Team, personal and channel memory, so what one member teaches Waka helps the team without exposing private facts.
- **[Models](docs/deploy/env.md)** — Any model on Vercel AI Gateway, set with `WAKA_MODEL`. The default is Claude Sonnet 5.5. Optionally your own OpenAI-compatible endpoint, set with `WAKA_MODEL_BASE_URL`.
- **[Teams](docs/auth-and-teams.md)** — Admins can invite members, assign roles and connect internal tools via [custom MCP servers](docs/integrations.md#custom-mcp-servers). Choose [sign-in methods](docs/auth-and-teams.md#sign-in-methods) at deployment.
- **[Credits](docs/billing.md)** — When billing is enabled, check the shared prepaid balance and usage in **Billing**. Admins can manage top-ups when Stripe is configured.
- **[Localized console](knowledge/manual/console-overview.md)** — Choose English, Simplified Chinese, Brazilian Portuguese or German in **Profile**. Waka replies in the language of your latest message.

<details>
<summary><strong>See the web chat, scheduled tasks and an approval</strong></summary>

<p align="center">
  <img src="docs/images/web-chat.png" width="860" alt="Web chat with Waka: an answer about an order, then a scheduled task's result delivered into the conversation" />
</p>

<table>
  <tr>
    <td width="55%"><img src="docs/images/scheduled-tasks.png" alt="The Scheduled tasks page with three tasks" /></td>
    <td width="45%"><img src="docs/images/approval.png" alt="Sample approval: Waka exports 30 delisted products to a sheet and waits for Mia to confirm the deletion" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Scheduled tasks</sub></td>
    <td align="center"><sub>An approval before a destructive action (sample)</sub></td>
  </tr>
</table>

</details>

## Apps & Data Ecosystem

### 1,700+ app integrations

Connect the accounts your team uses across 14 categories. Waka can pull orders from Shopify, match payments in Stripe and bring a weekly report back to Slack. Each account can be private or shared with the team.

[![A weekly Slack report connects Waka to 56 example apps across commerce, finance, marketing, analytics and 10 other categories.](docs/media/app-integrations.svg)](docs/media/app-integrations.svg)

App integrations are powered by [OpenConnector](https://github.com/oomol-lab/open-connector), the open source connector gateway from [OOMOL](https://oomol.com). OpenWaka uses OOMOL's hosted service, so self-hosted deployments need an OOMOL API key ([connector setup guide](docs/integrations.md#setup)). Available actions depend on account permissions. The count comes from [OOMOL's app catalog](https://oomol.com/apps).

### 6,000+ external data APIs

Bring market research into the same conversation. Compare prices on Amazon, check offers in the Meta Ad Library, and see what buyers say on Reddit. Ask Waka for links so you can check the evidence.

[![Waka compares two brands using 48 example sources across 12 categories, including search, ads, reviews, company profiles and public records.](docs/media/data-sources.svg)](docs/media/data-sources.svg)

For self-hosted deployments, set `AISA_API_KEY` ([environment variables](docs/deploy/env.md)) to enable external data tools. The count comes from the Data tab of the [AIsa catalog](https://aisa.one/catalog/connectors).

## How to hire an AI employee

| I want to… | Start here |
| --- | --- |
| Give Waka a task right away | [**Start free on OpenWaka.com →**](https://openwaka.com/login) Sign in and open web chat. We handle hosting and updates. |
| Run the open source version for my team | [**Deploy on Vercel**](#deploy-on-vercel) for a production URL and control over your code, storage and settings. |
| Try the full stack on my own machine | [**Run with Docker Compose**](#run-with-docker-compose) to start the app, the database, storage and the sandbox with one command. |

### Deploy on Vercel

Vercel is the only supported production host for the open source version. You can deploy directly from GitHub without running OpenWaka locally first.

[![Deploy with Vercel](https://vercel.com/button)](https://openwaka.com/deploy?utm_source=github&utm_medium=readme&utm_campaign=launch)

1. **Create the project.** Choose your Vercel team and Git account. Vercel copies the repository. Keep **Root Directory** set to `apps/web` and enable **Include files outside the root directory in the Build Step**.
2. **Connect storage.** Add Neon Postgres and Amazon S3 from the Vercel Marketplace when prompted. They supply the environment variables for the build.
3. **Create the admin account.** The build applies database migrations. When it finishes, open the production URL and sign up with a password. The first account becomes the team admin.
4. **Enable AI replies.** Make sure your Vercel team has AI Gateway credits. On a new account, add a payment card in **AI Gateway**. The project authenticates via OIDC, so you can leave `AI_GATEWAY_API_KEY` unset.
5. **Send your first message** at `/chat`. You can also connect Slack, Telegram, iMessage or [WhatsApp](#whatsapp-ai-policy) and [set up email](docs/deploy/self-host-on-vercel.md#set-up-email) for sign-in codes and invitations.

[Full deployment guide](docs/deploy/self-host-on-vercel.md) · [Deploy on Wasmer](https://openwaka.com/deploy/wasmer?utm_source=github&utm_medium=readme&utm_campaign=launch) · [Environment variables](docs/deploy/env.md)

### Run with Docker Compose

The easiest way to try OpenWaka on your own machine is [Docker Compose](docker/docker-compose.yaml). It starts the app, PostgreSQL, S3-compatible storage and the agent’s sandbox together, with nothing else to install.

> Before you start, make sure your machine has:
>
> - [Docker](https://docs.docker.com/get-docker/) with a running daemon and [Docker Compose](https://docs.docker.com/compose/install/) 2.24 or later
> - About 10 GB of free disk space
> - A [Vercel AI Gateway API key](https://vercel.com/docs/ai-gateway) for AI replies

```bash
git clone https://github.com/openwaka/openwaka.git
cd openwaka/docker
cp .env.example .env          # set AI_GATEWAY_API_KEY
docker compose up -d
docker compose logs -f web    # wait for "start OpenWaka"
```

The first start builds the image and the agent’s sandbox, which takes several minutes. Once the services are running, open [http://localhost:3000/login](http://localhost:3000/login) and sign up with a password. The first account becomes the team admin. The stack generates its own secrets, so no other configuration is required.

For settings, services and limits, see the [Docker Compose guide](docker/README.md). If you run into problems, ask in [GitHub Discussions](https://github.com/openwaka/openwaka/discussions) or on [Discord](https://discord.gg/2gqB7tdAzh).

> This stack is for trial and evaluation. For production, [deploy on Vercel](#deploy-on-vercel). If you’d like to contribute to OpenWaka or work on the code, see [how to run it from source](CONTRIBUTING.md#set-up).

## Documentation

| I want to… | Guides |
| --- | --- |
| Get my team started | [Product docs](https://openwaka.com/docs) · [First steps](knowledge/manual/getting-started.md) · [Chat channels](docs/channels.md) · [Accounts and roles](docs/auth-and-teams.md) |
| Automate work | [Integrations and MCP](docs/integrations.md) · [Skills](docs/skills.md) · [Scheduled tasks](docs/scheduled-tasks.md) |
| Manage a deployment | [Vercel](docs/deploy/self-host-on-vercel.md) · [Docker Compose](docker/README.md) · [Environment variables](docs/deploy/env.md) · [Billing](docs/billing.md) |
| Review data access | [Security and approvals](docs/security.md) · [Privacy and telemetry](docs/privacy.md) · [Observability](docs/observability.md) |
| Work on the code | [CONTRIBUTING.md](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Agent and sandbox](docs/agent.md) · [Testing](docs/testing.md) · [AGENTS.md](AGENTS.md) |

## FAQ

### Why Vercel only? Can I run it with Docker or on a VPS?

Docker works for [local development](CONTRIBUTING.md#set-up), and [Docker Compose](#run-with-docker-compose) runs the full stack on one machine for a trial. Production depends on Vercel services. [Eve](https://www.npmjs.com/package/eve) runs each turn as a durable session on Vercel Workflow and uses Vercel Schedules for recurring work. Other hosts would need equivalents for both, plus [sandbox file mounts](apps/web/agent/sandbox.ts) and credentials for AI Gateway and S3. There are no current plans to support other production hosts. If you need one, open an issue or discussion.

<details>
<summary><strong>Compare Vercel and local development</strong></summary>

| Service | Production on Vercel | Local development |
| --- | --- | --- |
| Sandbox | Vercel Sandbox runs `bash` and file tools with team and member files mounted from S3. | Docker provides only `/workspace`, without those mounts. |
| AI Gateway | The project uses OIDC. `WAKA_MODEL` selects a gateway model. | Set `AI_GATEWAY_API_KEY`, or point `WAKA_MODEL_BASE_URL` at an OpenAI-compatible endpoint ([limits](docs/deploy/env.md)). Other direct provider access is unsupported. |
| OIDC | Grants AI Gateway access, assumes the AWS role for S3 and identifies the plan for scheduling. | Unavailable. |
| Storage | Amazon S3 stores team and member files, skills and published Docs. | Use a local directory or a development S3 bucket with AWS credentials. |
| Scheduled tasks | Vercel Schedules checks for tasks even when your computer is off. | Tasks run while the dev server is up. |
| Sign-in protection | BotID checks and WAF [rate limits by IP](docs/auth-and-teams.md#rate-limiting-and-bot-protection). | Vercel protections are unavailable. |

</details>

### How do I fix a missing S3 connection?

If the first build reports missing `WAKA_S3_*` variables, the one-click setup may have omitted the `WAKA` prefix. Neon also sets `AWS_REGION`, which can leave the S3 bucket disconnected. Open **Vercel Dashboard → Storage → `aws-s3-*` → Connect Project**, set **Connection Name** to **`WAKA`** and click **Redeploy**. [Check the connection](docs/deploy/self-host-on-vercel.md#recover-an-existing-s3-connection).

### Why can I open the console but get no reply?

**With Docker Compose**, check `AI_GATEWAY_API_KEY` in `docker/.env` and run `docker compose up -d` again. **From source**, check it in the repository-root `.env` and restart `pnpm dev:all`. **On Vercel**, if you see “Waka’s AI needs a payment method before it can reply,” ask your admin to add a card in **AI Gateway** and check the team’s credits.

## Community and contributing

- **Questions and ideas:** [GitHub Discussions](https://github.com/openwaka/openwaka/discussions)
- **Chat with the team and other users:** [Discord](https://discord.gg/2gqB7tdAzh)
- **Bugs:** [GitHub Issues](https://github.com/openwaka/openwaka/issues)
- **News:** [X](https://x.com/openwaka) and [LinkedIn](https://www.linkedin.com/company/openwaka/)

Contributions of all kinds are welcome:

- **Code:** read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, commands and the project layout, then pick a [good first issue](https://github.com/openwaka/openwaka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22).
- **Skills:** add a built-in skill under [`skills/`](skills) ([format](docs/skills.md#format)).
- **Translations:** console strings live in [`apps/web/messages/`](apps/web/messages) and product docs in [`knowledge/locales/`](knowledge/README.md#translations).

<a href="https://github.com/openwaka/openwaka/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=openwaka/openwaka" alt="OpenWaka contributors" />
</a>

## Acknowledgements

Thanks to [OOMOL](https://oomol.com) for [OpenConnector](https://github.com/oomol-lab/open-connector), which powers Waka's [app integrations](#1700-app-integrations).

## Security

Report vulnerabilities privately through GitHub's private vulnerability reporting, as described in [SECURITY.md](SECURITY.md). Do not report them in public issues, discussions or pull requests. How the agent is contained: [Security overview](docs/security.md).

## License

OpenWaka uses the [OpenWaka License](LICENSE): the Apache License 2.0 with additional conditions. In short:

| You want to | Allowed? |
| --- | --- |
| Run OpenWaka for your own business or team, including commercially | Yes |
| Run a separate deployment for each client, with one team in each | Yes |
| Host more than one team in one deployment, for example as a multi-team service | Needs a commercial license from AIsa |
| Remove or change the Waka logo or copyright information in the console or web chat | Needs a commercial license from AIsa (applies when you use the web frontend) |

For commercial licensing inquiries, email [developer@aisa.one](mailto:developer@aisa.one).

By contributing, you agree that AIsa may change the license and may use your contributions commercially, including in its hosted service. The [LICENSE](LICENSE) file is the binding text. Third-party code and assets keep their own licenses; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

<div align="center">
<sub>Built by <a href="https://aisa.one">AIsa</a>.</sub>
</div>
