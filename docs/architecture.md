# Architecture

OpenWaka is one Next.js application that hosts both the team console and the agent. People talk to the agent (Waka) in web chat, WhatsApp, Telegram, iMessage and Slack. Each message becomes an agent turn that can use tools, team files and connected services.

[Technology choices](#technology-choices) · [Dependency security](#dependency-security) · [Data and permissions](#data-and-permissions) · [Runtime diagram](#runtime-diagram) · [Dependency catalog](dependencies.md)

## Technology choices

[![OpenWaka connects a Next.js and React console, an Eve agent on Vercel Workflow, PostgreSQL and S3 storage, and external model and tool providers.](images/technology-stack.svg)](images/technology-stack.svg)

| What you need | Technology | How OpenWaka uses it |
| --- | --- | --- |
| A console and API in one project | [Next.js](https://nextjs.org/) · [React](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) | The [App Router](../apps/web/app) serves the [interface](../apps/web/components) and HTTP routes. [Shared code](../apps/web/lib) handles the operations behind them. |
| Team identity | [Better Auth](https://www.better-auth.com/) | The session selects an active team. [Server checks](../apps/web/lib/api/org-context.ts) verify membership and admin rights on each protected request. |
| Conversations that can pause | [Eve](https://www.npmjs.com/package/eve) · [Vercel Workflow](https://useworkflow.dev/) | [Agent turns](agent.md) can wait for a member to approve a tool call. [`withEve`](../apps/web/next.config.ts) serves the agent at `/eve/v1/*` in the same Vercel project. |
| Messages across channels | [Chat SDK](https://chat-sdk.dev/) | [Channel handlers](../apps/web/agent/channels) resolve the sender and reply destination. PostgreSQL stores chat state and locks. |
| Model access | [AI SDK](https://ai-sdk.dev/) · [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) | The [agent](../apps/web/agent/agent.ts) selects a model at runtime. [WhatsApp voice notes](../apps/web/agent/lib/whatsapp-files.ts) use a separate transcription model. |
| Shared records | [Drizzle](https://orm.drizzle.team/) · [PostgreSQL](https://www.postgresql.org/) · [Neon](https://neon.com/) | [`@waka/db`](../packages/db) gives the console and agent one schema and query layer for teams, tasks, billing and integration settings. |
| Durable files and isolated commands | [Amazon S3](https://aws.amazon.com/s3/) · [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) | [Object storage](../packages/db/src/object-store.ts) holds files, skills and Doc versions. A [session policy](../packages/db/src/sandbox-credentials.ts) restricts which paths the shell can mount. |
| Connected accounts and tools | [OOMOL connectors](integrations.md#connectors) ([OpenConnector](https://github.com/oomol-lab/open-connector)) · [Model Context Protocol](https://modelcontextprotocol.io/) | The [connector client](../packages/connector-client) calls connected apps and team-configured MCP servers. The agent checks [approval rules](security.md#actions-that-need-a-members-approval) before dispatch. |

Production deployments require Vercel. Local development uses Docker and a [local file store](../apps/web/lib/api/blob-runtime.ts) but still needs AI Gateway for model replies, unless `WAKA_MODEL_BASE_URL` points at your own OpenAI-compatible endpoint. The [Docker Compose stack](../docker/README.md) runs the app, PostgreSQL, S3-compatible storage and the sandbox on one machine for a trial, with the same need for AI Gateway. See [hosting requirements](../README.md#deploy-on-vercel) and the [full dependency catalog](dependencies.md) for package versions, local patches and security advisories.

## Dependency security

<!-- npm-audit:start -->
**npm registry** · 2026-12-21 15:22 UTC · Stale after 2026-12-22 15:22 UTC · [Daily reports](https://github.com/openwaka/openwaka/actions/workflows/dependency-audit.yml?query=branch%3Amain)

| Severity | Production (896) | All (1,303) |
| --- | ---: | ---: |
| 🔴 Critical | 0 | 0 |
| 🟠 High | 0 | 0 |
| 🟡 Moderate | 7 | 10 |
| 🔵 Low | 3 | 3 |
| **Total advisories** | **10** | **13** |

The full scan includes development dependencies. It matched **9 package versions**, including **7 in production**. Each advisory counts once per scan. Actual exposure depends on which code runs.
<!-- npm-audit:end -->

[Affected versions and fixes](dependencies.md#npm-advisories) · [Full catalog](dependencies.md) · [How the report is updated](testing.md#dependency-catalog)

## Data and permissions

Suppose you ask in web chat, **“Save a draft thanking Jo for the proposal, then send it.”** With a connected mailbox, the draft and the send are separate operations.

| Step | Who receives data | What controls access |
| --- | --- | --- |
| Identify the sender | The app looks up your active team and membership in PostgreSQL. | [Web chat](../apps/web/agent/lib/web-member.ts) requires a valid session and team membership. |
| Write the reply | AI Gateway routes the prompt and relevant context to the model provider. This can include files or tool results. | [Model processing](privacy.md#services-openwaka-uses-to-work) happens even when optional telemetry is off. |
| Save the draft | OOMOL forwards the draft to the connected mail service. | Waka resolves an [authorized account](integrations.md#private-and-team-accounts). Saving a draft can run without a separate prompt. |
| Send the email | The mail service delivers the message to Jo after approval. | The [connector checks](../apps/web/agent/lib/connector-approval.test.ts) distinguish saving from sending. Declining stops the send. It leaves the saved draft in the mailbox. |

### Before you deploy

- **Tools.** Some writes, including routine CRM updates, can run directly. An MCP server's tool annotations affect whether Waka asks. [Scheduled runs cannot approve actions](security.md#actions-that-need-a-members-approval).
- **Files and network.** The [sandbox](security.md#what-the-sandbox-can-reach) can access the internet. It gets temporary credentials for authorized mounts. External rooms without [Slack Connect permissions](channels.md#slack-connect-permissions), guest or unverified Slack rooms get scratch space without those credentials.
- **Secrets and logs.** OOMOL holds connected account tokens. OpenWaka stores custom MCP credentials encrypted in PostgreSQL. [Telemetry exports](privacy.md#telemetry-exports-all-off-by-default) start disabled. [Server logs](privacy.md#server-logs-on-by-default-stay-on-your-host) start enabled.

See [where credentials live](security.md#where-credentials-live) and [which services receive data](privacy.md#services-openwaka-uses-to-work) for details.

## Runtime diagram

The diagram predates the switch from Langfuse to [standard OpenTelemetry agent traces](observability.md#agent-traces). Trace export is optional.

[![OpenWaka system architecture showing how the Next.js console and four chat channels connect to Eve, AI Gateway, external tools, PostgreSQL, S3 and Vercel Sandbox](images/openwaka-runtime.png)](images/openwaka-runtime.png)

The console and the agent share code and data: the console reads and writes the same Postgres rows and object keys the agent uses (skills, scheduled tasks, connections, MCP servers, billing).

## Request flow per channel

Each channel is an Eve channel in [`agent/channels/`](../apps/web/agent/channels). A handler authenticates the sender, turns the message into a session input with an auth principal (`memberAuth` in [`whatsapp-auth.ts`](../apps/web/agent/lib/whatsapp-auth.ts)), and posts the reply when the turn produces text. Setup and limits per channel are in [channels.md](channels.md).

| Channel | Endpoint | Sender resolved by | Reply |
| --- | --- | --- | --- |
| Web chat | `POST /eve/v1/web` (send), `GET /eve/v1/web` (history) | The Better Auth session cookie and the console's active team ([`web-member.ts`](../apps/web/agent/lib/web-member.ts)). No signed-in member gets `401`. One conversation per member: thread `web:{memberId}:chat`. | Streamed in the same HTTP response as text, followed by any open approval or question as numbered options. |
| WhatsApp | `GET`/`POST /eve/v1/whatsapp` | The sender's `WhatsappBinding` ([`whatsapp-intake.ts`](../apps/web/agent/lib/whatsapp-intake.ts)). A one-time link code links an account; an unlinked sender gets a sign-in link; unsupported regions get a notice. | One message per completed reply through the WhatsApp Cloud API ([`whatsapp.ts`](../apps/web/agent/channels/whatsapp.ts)). Files go out with `send_file`. |
| Telegram | `POST /eve/v1/telegram` | The sender's `TelegramBinding`, private chats only ([`telegram-intake.ts`](../apps/web/agent/lib/telegram-intake.ts)); `/start <code>` links an account. Approval buttons are accepted from linked members only. | One Telegram message per completed reply. |
| iMessage | `POST /eve/v1/imessage` | The sender's `ImessageBinding`, 1:1 chats only ([`imessage-intake.ts`](../apps/web/agent/lib/imessage-intake.ts)). Webhooks come from one provider, [Linq](https://linqapp.com) or [Photon](https://photon.codes), and are signed. A one-time link code plus a YES reply links a phone number or Apple ID. | One message per completed reply through the provider's API ([`imessage.ts`](../apps/web/agent/channels/imessage.ts)). Approvals are typed replies. |
| Slack | `POST /eve/v1/slack` | A verified account already on the connected team or an auto-created Slack-only membership ([`slack-member.ts`](../apps/web/agent/lib/slack-member.ts)). Direct messages and `@` mentions. [Slack Connect](channels.md#slack-connect-permissions) can also admit external mentions as a team service. | Same thread, with [private review](channels.md#replies-files-and-approvals) by default for external or unverified rooms. |

After authentication the principal carries `orgId`, `userId` and `memberId`. Everything downstream (tools, files, connectors, credits) is scoped to that team and member. [`identity.ts`](../apps/web/agent/lib/identity.ts) defines the identity shape and which chat a scheduled task posts back to.

Chat SDK keeps subscriptions, locks and thread history for the channels in `chat_state_*` tables, namespaced by a key prefix per channel.

## Data model

[`schema.ts`](../packages/db/src/schema.ts) is the source of truth. Existing databases with the four completed entries in `_prisma_migrations` register the baseline under `drizzle.__drizzle_migrations`. A different legacy history stops the migration before any changes. Fresh databases execute the baseline. Better Auth owns the first group; keep those structures unchanged and add fields only through Better Auth's `additionalFields`.

| Model | Purpose |
| --- | --- |
| `User` | A person. Also stores their time zone and interface locale. |
| `Session` | A Better Auth browser session. Holds the active team (`activeOrganizationId`). |
| `Account` | A Better Auth sign-in credential for a user (for example Google). |
| `Verification` | Better Auth one-time tokens, including email sign-in codes. |
| `Organization` | A team. Name, slug, logo, the agent's display name, its time zone, the shared invite-link token, the Stripe customer and auto top-up settings. |
| `Member` | A user's membership in a team. Role is `admin` or `member`. |
| `Invitation` | A pending email invitation to a team. |
| `WhatsappBinding` | Links a member to one WhatsApp account: hash of a pending one-time code, the linked WhatsApp user id, and when it was linked. |
| `TelegramBinding` | The same for a member's private Telegram chat. |
| `ImessageBinding` | Links a member to one phone number or Apple ID email on the deployment's iMessage line: hash of a pending code, the linked handle, the provider's chat, the line (the Photon project ID on shared lines) and when it was linked. |
| `CreditGrant` | One block of team credits (a starter stage, manual, subscription, top-up). Turns draw down `remainingMicros`. See [billing.md](billing.md). |
| `Subscription` | Stripe subscription state per team, maintained by the Better Auth Stripe plugin. |
| `Reminder` | A scheduled task: instruction, structured schedule (`once`, `weekly`, `monthly`, `interval`), time zone, visibility (`personal` or `org`), context mode (`conversation` or `task`), status and `nextRunAt`. See [scheduled-tasks.md](scheduled-tasks.md). |
| `ReminderOccurrence` | One run slot of a task (scheduled or manual) and its outcome. |
| `Connection` | One connector account (OOMOL) owned by the team or by a member. See [integrations.md](integrations.md). |
| `McpServer` | A custom team MCP server: URL and encrypted headers or OAuth grant. |
| `ConnectorRevocation` | A record, written by a database trigger, of remote connector authorizations to revoke after a connection row is deleted or replaced. Holds identifiers only, no credentials. |
| `SlackConnection` | The team's internal Slack app installation, with unique Slack workspace and app IDs and encrypted credentials. |
| `SlackChannelPolicy` | Per-channel [Slack Connect permissions](channels.md#slack-connect-permissions), scoped to the connected team and workspace. |
| `Chat` | A conversation row per team, platform (`whatsapp`, `web`, `telegram`, `slack`, `imessage`) and destination. [Scheduled Slack destinations](scheduled-tasks.md#delivery) can be threads, DMs or top-level channels and use a member ID or, for team-owned external tasks, the installation ID as their thread root. |
| `Message` | Rows for scheduled-run segments (trigger and result) and per-turn charge rows carrying `costMicrosUsd`. Used by run history and usage views. Chat transcripts themselves live in `chat_state_*`. |
| `Doc` | A published HTML document: title, visibility (`team` or `public`) and an optional creator. Team service publications have no user ID. |
| `DocVersion` | An immutable version of a Doc: number, size, SHA-256 of the stored HTML, fingerprint of its source. |

The following tables belong to Chat SDK's Postgres state adapter (`@chat-adapter/state-pg`):

| Table | Purpose |
| --- | --- |
| `chat_state_subscriptions` | Threads the bot is subscribed to. |
| `chat_state_locks` | Per-thread locks. |
| `chat_state_cache` | Key-value cache. OpenWaka also stores the last AI provider setup error here under key prefix `openwaka:ai`, shown on the Chat apps page. |
| `chat_state_lists` | Ordered lists such as thread message history. |
| `chat_state_queues` | Queued inbound messages per thread. |

The Drizzle schema includes CHECK constraints and partial unique indexes. PostgreSQL trigger functions and triggers live in the baseline SQL.

## Files and sandbox

Each chat session gets a sandbox (Vercel Sandbox on Vercel, Docker locally and in the [Docker Compose stack](../docker/README.md#sandbox)). On Vercel it mounts the team's files at `/team` and the member's private files at `/member` from object storage, so the model sees one file tree in `bash` and in the file tools, and the console reads the same objects.

| Path the model sees | Storage key |
| --- | --- |
| `/team/…` | `{orgId}/team/…` |
| `/member/…` | `{orgId}/member/{userId}/…` |

Team skills live under `/team/skills/`. A sandbox never sees another member's space. The full table of roots, the working directories and the local-development difference are in [agent.md](agent.md#files-and-sandbox).

## Auth and teams

Sign-in uses Better Auth: email and password without a Resend key, email codes when a key is configured; Google and AIsa sign-in when configured. The organization plugin provides teams, members and invitations. Teams have two roles, admin and member. Members join by email invitation or a shared invite link. Chat channels recognise people through bindings (WhatsApp, Telegram, iMessage) or a verified email (Slack). Details are in [auth-and-teams.md](auth-and-teams.md).

## Billing and credits

When `WAKA_BILLING=1`, each team has a credit balance. An account’s first team is eligible for a starter offer unlocked in stages, and Stripe covers subscriptions and top-ups. Model and AIsa spend is deducted as the turn runs. A zero balance stops the turn at startup or after a charge. With billing off, the Billing page returns 404 and turns are not gated. See [billing.md](billing.md).

## Scheduled tasks

Scheduled tasks are `Reminder` rows created in the console or by the agent in a web, WhatsApp, Telegram, iMessage or Slack chat. An Eve schedule ([`agent/schedules/reminders.ts`](../apps/web/agent/schedules/reminders.ts)) wakes up every minute (every 15 minutes on a Vercel Hobby plan), finds due slots, and starts a queued agent turn in the task's chat as the member who created it — sharing that chat's Eve session for personal tasks in conversation mode, and running in an isolated session for task-mode runs (every org-visible task, and personal tasks set to run separately). See [scheduled-tasks.md](scheduled-tasks.md).

## Published Docs

`Doc` and `DocVersion` model a published HTML document with versions. HTML snapshots are stored in object storage at `{orgId}/docs/{docId}/{version}/index.html` and checked against the stored size and SHA-256.

- Members can ask Waka in any chat channel to create, find, read, or update a Doc. The [`publish_doc`, `list_docs`, and `read_doc` tools](../apps/web/agent/tools/docs.ts) render Markdown (GFM, Shiki code cards, Mermaid diagrams and charts, HTTPS or local `assets/*` images, and optional downloadable attachments) as styled standalone HTML snapshots, support versioned in-place updates (with member approval when the target Doc is publicly shared), and return the reader URL. In every chat, including direct chats and team tasks, the [agent instructions](../apps/web/agent/instructions.md) deliver long reports, research and analyses as a new Doc with their data files as attachments unless the user asks for a file. New Docs are visible to the whole team.
- The workbench page `/pages` lists a team's Docs; the reader at `/p/{docId}` shows a version to any team member and lets team admins and the Doc creator manage it (rename, switch between team and public visibility, restore a version, delete).
- `app/api/docs/*` serves a Doc as JSON, raw HTML, an attachment and a PDF; `app/api/orgs/{orgId}/docs/*` lists, patches, restores and deletes. Public Docs are readable and exportable as PDF without signing in.
- With a [separate public origin](deploy/env.md#auth-and-email), public links use that host. Anonymous visits to public Docs on the app host redirect there. Team links, management and signed-in visits to the app stay on the app host. The [proxy](../apps/web/proxy.ts) forwards other paths on the share host to the app with a 308, preserving the path and query. The reader and its [read endpoints](../apps/web/lib/api/doc-access.ts) ignore sessions on the share host, so even a member can only read the latest public snapshot there.
- PDF export checks access before reading the cache. The first export renders the published HTML and stores a PDF next to that version's snapshot in object storage, outside the team and member file trees. Later exports use the stored PDF. A new publication has its own cache entry.
- The reader and [`delete_doc`](agent.md#tools) use [`deleteDoc`](../packages/db/src/docs.ts). Both check the current team and require the creator or a team admin. In chat, Eve keeps the title and visibility shown for each approval. A change to either before deletion requires fresh confirmation. The transaction checks both under the Doc lock.
- Deleting a Doc revokes access immediately and attempts to remove its files. If cleanup fails, `cleanupPending` is true. The [daily Eve schedule](../apps/web/agent/schedules/prune-doc-artifacts.ts) runs at 03:00 UTC and logs how many objects it removed. It collects Doc files at least 24 hours old whose version is missing, including leftovers from failed deletes, deleted teams and interrupted publications.
- In chat, members can ask for a Doc as a PDF using its reader link, ID or a title in the current team. [Agent tools](agent.md#tools)
- [`publishDoc`](../packages/db/src/docs.ts) in `packages/db` creates a Doc or a new version.

## Console pages

Workbench pages are under [`app/(app)/(workbench)/`](<../apps/web/app/(app)/(workbench)>); they need a signed-in member of a team.

| Route | Page |
| --- | --- |
| `/chat` | Web chat with Waka. |
| `/channels` | Chat apps: which channels are configured, link your WhatsApp, Telegram or iMessage account, AI readiness notice. |
| `/skills`, `/skills/{name}` | Team skills: list, view, upload, import, export. |
| `/connector`, `/connector/{service}`, `/connector/{service}/{accountId}`, `/connector/mcp/{id}` | Integrations: connector services and accounts, custom MCP servers. |
| `/reminders`, `/reminders/{id}` | Scheduled tasks and their run history. |
| `/pages` | Published Docs list. |
| `/members` | Team members, roles, invitations. |
| `/team` | Team settings (name, logo, agent name, reply language, time zone, [personalization](agent.md#workspace-personalization), brand kit setup, invite link and models). `/settings` redirects here. [Model settings GET/PATCH](../apps/web/app/api/orgs/%5BorgId%5D/model-settings/route.ts) allows members to set their own default and admins to set workspace and command defaults. [Channel models](channels.md#slack-connect-permissions) are managed in Chat apps. |
| `/billing` | Credits, [personal or team usage](billing.md#billing-page), plan, top-ups, invoices. Returns 404 unless billing is on. |
| `/account` | Your profile, language and time zone. |

Other app routes: `/login`, `/onboarding/org` (create a team), `/setup` (a new team's first steps; see [Creating a team and the setup page](auth-and-teams.md#creating-a-team-and-the-setup-page)), `/orgs` (pick a team), `/invite/{id}` (accept an invitation), `/join/{token}` (shared invite link), `/connector/callback` (connector OAuth return). `/overview` redirects to `/chat`. The Doc reader lives at `/p/{docId}`, outside the workbench layout; links from before the move (`/docs/{docId}`) redirect there permanently, because `/docs` is reserved for the product documentation.

Public landing pages are under `app/(landing)/[locale]`: the home page, `/product`, `/solutions/{page}`, `/playbooks`, `/integrations`, `/pricing`, `/security`, `/support`, `/terms` and `/privacy`. The [partner page](../apps/web/app/(landing)/[locale]/experts/page.tsx) at `/experts` links to the [OpenWaka partner program](https://partners.dub.co/openwaka/channel) from the hero, application step and closing section. Dub hosts the application form. The two partner examples link to the localized Slack demo and prospecting playbook. The browser estimates commission from the selected Team plan and total monthly top-ups. The referral step offers a blank email template as a text download without collecting client data or sending mail. When hosted intake is [explicitly disabled](deploy/env.md#auth-and-email), the page and its links are hidden. [Dub attribution](deploy/dub.md) is optional. The Better Auth plugin records a referred sign-up as a deferred Dub customer keyed by the user ID. The user's first eligible team counts the lead after commit, and that team's Stripe Checkout carries the same ID to the native Dub integration. Dub manages commissions. The homepage and product overview link to the Vercel deployment flow at `/deploy`, the repository and GitHub releases. The integrations directory filters the featured connector list locally. Its links open a prefilled chat and preserve the request across login. Support search uses the published titles and summaries from the localized manual. The former chat-app pages (`/integrations/{whatsapp,slack,telegram}`, in every language) redirect permanently to that language's homepage, whose demo shows each chat app.

The public product documentation is under `app/(product-docs)/[locale]`, a root layout of its own built with Fumadocs UI ([`docs.css`](../apps/web/app/docs.css) is its stylesheet, so Fumadocs' styles and dark theme stay on these pages), from the [product manual](../knowledge/README.md) by [`product-docs.ts`](../apps/web/lib/product-docs.ts); only articles that are `public` and `shipped` are published. `/docs` lists them by group as cards, `/docs/{id}` shows one article with the sidebar (the page tree from `docsPageTree`), table of contents and previous / next links, and `/docs/{id}.md` serves its Markdown: [`proxy.ts`](../apps/web/proxy.ts) rewrites that address to the internal route handler `app/(landing)/[locale]/docs-markdown/{id}` and answers direct requests for the internal path with 404. The search dialog calls [`/api/docs-search`](../apps/web/app/api/docs-search/route.ts), an in-memory Fumadocs search index over the published articles (`docsSearchIndexes`). `/llms.txt` and `/llms-full.txt` list the articles for AI tools. The Docs exist in the languages in `DOCS_LOCALES` ([`landing-path.ts`](../apps/web/lib/landing-path.ts)): English, and Chinese, Portuguese and German (`/zh/docs`, `/pt-br/docs`, `/de/docs`) from the translations in [`knowledge/locales`](../knowledge/README.md#translations), compiled by [`build-docs-locales.mjs`](../apps/web/scripts/build-docs-locales.mjs); each translation records the fingerprint of the English article it was made from, and the test suite fails when one is missing or out of date. The page tree, search index (one per language, chosen by the dialog's `locale`) and H2 anchors are the same in every language. The Markdown, `/llms.txt` and `/llms-full.txt` are English only, and the agent's runtime manual never reads the translations.

Locales are `en`, `zh`, `pt-BR` and `de` ([`lib/locale.ts`](../apps/web/lib/locale.ts), strings in [`messages/`](../apps/web/messages)). The language is the `waka_locale` cookie, then the browser's `Accept-Language`, then English; signed-in users also have a stored preference that sets the language of emails sent to them.

## APIs

- `/api/auth/*`: Better Auth.
- `/api/me/context`: the signed-in user and active team.
- `/api/orgs/{orgId}/*`: team-scoped APIs behind the console (members, channels, skills, connectors, MCP servers, reminders, billing, docs).
- `/api/docs/*`, `/api/invitations/*`, `/api/join/*`, `/api/mcp-oauth/callback`, `/oauth/mcp-client`: Doc reads, invitation and invite-link acceptance, and MCP OAuth.
- `/api/platform/*`: an operator API (list teams, read and manage credit grants) guarded by `Authorization: Bearer $WAKA_PLATFORM_API_TOKEN`. It returns `404` when the variable is unset.

Environment variables are listed in [deploy/env.md](deploy/env.md); deployment steps are in [deploy/self-host-on-vercel.md](deploy/self-host-on-vercel.md).
