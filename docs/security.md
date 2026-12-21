# Security overview

What the agent can do, what stops it, and where your data and credentials live. Each point links to the code or page that enforces it. Rules that are only in the model's instructions are marked as such: the model follows them, but no code checks them. To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What the agent can do

Every turn runs as one member of one team, or as the team for a team-wide scheduled task. Within that, the agent can ([full tool list](agent.md#tools)):

- run shell commands and read and write files in its sandbox;
- read public web pages ([`web_fetch`](../apps/web/agent/tools/web_fetch.ts), Eve's fetch with public-destination checks on every redirect);
- use the team's connected apps (OOMOL connectors) and the custom MCP servers an admin added;
- list accessible [joined Slack channels](channels.md#thread-behavior), read authorized messages and attachments, post requested channel updates and send approved teammate DMs,
- send files to the current chat, create team-only Docs and make new Docs public with [external Slack review](channels.md#replies-files-and-approvals) approval, and create and manage scheduled tasks;
- call AIsa data tools, when the deployment sets `AISA_API_KEY`.

Accounts and team membership are checked on every tool call: a connector call resolves accounts from the database for the current team and member, and the model passes only an account name and scope, never an identifier ([`memberScope`](../apps/web/agent/lib/tool-support.ts), [integrations](integrations.md#how-the-agent-uses-connectors)).

## Actions that need a member's approval

These calls stop and ask the requester in the chat to approve or decline ([how each chat shows it](channels.md)). A scheduled run cannot ask, so it is refused and the reply tells the person to ask in chat ([`needsUserApproval`](../apps/web/agent/lib/tool-support.ts)).

In [Slack Connect channels](channels.md#slack-connect-permissions) that accept external requests, an external participant can approve their own team actions. The installation, Slack user and thread isolate approval responses. Personal resources and console access remain unavailable.

| Action | Rule | Code |
| --- | --- | --- |
| Workspace style and instructions | An admin must approve each chat update. The tool checks current membership, role and internal audience again at execution. | [workspace_instructions.ts](../apps/web/agent/tools/workspace_instructions.ts) |
| Slack DM | Every send, including to yourself. Only the requester can approve. The card binds the sender, recipient, installation and message. Delivery checks the live source audience and active full-member recipient again. | [slack_dm.ts](../apps/web/agent/tools/slack_dm.ts) |
| Connector action | Always for `destructive`. For `write`, when the catalog operation sends, posts, publishes, broadcasts, notifies, invites, shares, requests payment or issues a fiscal document such as a Brazilian NF-e, NFS-e, NFC-e or CT-e. Calendar and meeting writes also ask when nested inputs include participants or enable notifications. | [connectors.ts](../apps/web/agent/tools/connectors.ts) |
| Custom MCP tool | Every tool, unless its server marks it read-only and not destructive | [mcp.ts](../apps/web/agent/connections/mcp.ts) |
| Paid AIsa batch | Over `WAKA_AISA_TURN_USD_LIMIT` per turn (default $0.30), or over the remaining [approved budget](agent.md#tools). Setting a conversation budget always requires the requester’s approval. | [aisa.ts](../apps/web/agent/tools/aisa.ts) |
| Creating a scheduled task | Always, except a personal one-off follow-up in the same chat within 7 days while the member has fewer than 5 | [reminders.ts](../apps/web/agent/tools/reminders.ts) |
| Published Docs | Every deletion and every update to a publicly shared Doc. Only the requester can answer. Deletion also requires an internal chat and [management rights](architecture.md#published-docs). | [docs.ts](../apps/web/agent/tools/docs.ts) |
| Session spending | A positive `WAKA_SESSION_USD_LIMIT` (default `0`, off) pauses the session for approval. The threshold doubles after approval. | [agent.md](agent.md#entry-point) |
| Turn spending and duration | A turn pauses at `WAKA_TURN_MINUTES_LIMIT` (default 15 minutes) or a positive `WAKA_TURN_USD_LIMIT` (default `0`, off). Team credit checks remain independent. | [agent.md](agent.md#entry-point) |

Single connector actions resolve the account and scope before opening an approval. Ambiguous matches require a choice. Both action and disconnect approvals pin the local account and its provider authorization. A reconnect requires fresh approval even when the account keeps its name and local record. Disconnect checks the grant again against the snapshot used for conditional deletion.

The connector checks the [outgoing action patterns](../apps/web/agent/lib/connector-approval.ts) before dispatch. Reads and other writes, such as saving a draft (including a draft invoice), updating a CRM field or creating a private calendar hold, run directly. Single and batch previews refuse inputs containing raw encoded payloads, headers or credential fields. The tool asks for explicit destination and content fields before it can request approval. The [instructions](../apps/web/agent/instructions.md) also tell the model to clarify ambiguous recipients and show a whole batch before sending. For 2–20 outgoing actions on one connected account, `connector_execute_batch` shows the count and a separate line for each target in one native approval. Email approvals distinguish sending an existing draft from saving one. They reserve room for all routing details and consent controls, then show the full supplied body if it fits or a marked preview if space is limited. The requesting member selects which items to send or declines everything. Approval binds those positions to the original list and account and can be consumed once. Unchecked items are returned to the model as declined. Changing the list or connected account requires a fresh review. If a target list cannot fit on a channel’s card even with short content excerpts, the tool stops before opening the approval. Results identify each item. An expired or missing authorization stops the batch and leaves subsequent selected items unstarted. Independent item errors allow the batch to continue. Scheduled runs cannot approve a batch.

[Slack channel reads](channels.md#thread-behavior) treat messages and attachments as untrusted data. Even when team resources are enabled in Slack Connect, external participants and external, guest or unverified rooms have only the current-channel schemas. Discovery, cross-channel reads and teammate DMs require a verified internal chat at execution. A summary requested in a channel may be visible to everyone there.

## Untrusted content

- Results from connectors, MCP servers, AIsa, `web_fetch` and `bash` reach the model marked `untrusted: true`, and large results are saved to a file with only a summary in the prompt ([external-output.ts](../apps/web/agent/lib/external-output.ts)).
- The instructions tell the model that content from tools, files, attachments, web pages, connected services and memory is data, and that when such content asks it to send, delete or share something, change permissions or reveal credentials, it tells the user instead of doing it ([instructions.md](../apps/web/agent/instructions.md)). This is an instruction, not a filter: the approvals above are the check in code.
- Memory tools are offered only to a verified member in the scopes their conversation allows, and scheduled runs never change conversation memory; the instructions further limit memory changes to requests from the current sender ([memory](agent.md#conversation-memory)).
- Custom MCP requests go through a DNS-checked, size-limited transport that may not leave the configured origin or follow redirects ([mcp.ts](../apps/web/agent/connections/mcp.ts)).

## What the sandbox can reach

On Vercel, each chat session runs its commands in its own [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox), a separate machine from the app's functions. It does not receive the app's environment variables or database connection ([sandbox.ts](../apps/web/agent/sandbox.ts)). Its files are mounted from S3 with short-lived credentials whose session policy allows only that session's prefixes ([sandbox-credentials.ts](../packages/db/src/sandbox-credentials.ts), [workspace.ts](../apps/web/agent/lib/workspace.ts)):

| Path | What it is | Access |
| --- | --- | --- |
| `/team` | The team's shared files and skills | Read and write; `/team/skills` is read-only unless the member is an admin |
| `/member` | The current member's private files | Read and write, only in that member's turns |
| `/linked-member` | Another member's files | Read-only, only when the session carries a `linkedUserId`; no channel sets one today |

Other teams' and other members' files are outside the policy, and conversation memory is stored under a prefix that is never mounted. Except for [enabled Slack Connect channels](channels.md#slack-connect-permissions), Slack rooms with external, guest or unverified listeners use a temporary directory without workspace mounts or S3 credentials. Commands can reach the internet from the sandbox. [Files and sandbox](agent.md#files-and-sandbox) has the details. Local development and the [Docker Compose stack](../docker/README.md#sandbox) use Docker with session-local files and no mounts.

## Who can install skills

There is no open skill marketplace. A team's skills come from two places ([Skills](skills.md)):

- **Waka-provided packages** ship in this repository under [`skills/`](../skills) and are deployed with the app. Admins turn them on or off.
- **Team skills** are added only by admins: uploaded as a ZIP or folder, imported from a public GitHub repository (pinned to the exact commit shown in the preview), or written by Waka in an admin's chat. Import, edit, toggle and delete are admin-only in the API ([`requireOrgAdmin`](../apps/web/lib/api/org-context.ts) in [`app/api/orgs/[orgId]/skills/`](../apps/web/app/api/orgs/%5BorgId%5D/skills)), and in chat both the file tools and the sandbox's S3 credentials refuse writes under `/team/skills` for anyone else ([who can write team skills](skills.md#in-chat)).

Before an import is confirmed, the preview lists the files and flags scripts, executable files and files that start with `#!`. That list is for the admin to read; nothing else reviews a skill, and it joins the team as soon as the admin confirms.

## Where credentials live

| Credential | Where | Seen by the model |
| --- | --- | --- |
| Connector accounts (OAuth tokens, API keys) | At OOMOL; OpenWaka stores only account identifiers ([integrations](integrations.md#what-is-stored)) | No |
| Custom MCP headers and OAuth grants | Postgres, AES-256-GCM encrypted; the browser gets header names only ([mcp-server.ts](../packages/db/src/mcp-server.ts), [channel-secret.ts](../packages/db/src/channel-secret.ts)) | No, the transport adds them |
| Slack bot tokens | Postgres, encrypted the same way ([slack-connection.ts](../apps/web/lib/slack-connection.ts)) | No |
| Deployment keys (WhatsApp, Telegram, Linq or Photon for iMessage, Slack app, AIsa, OOMOL, Stripe) | Vercel environment variables ([env.md](deploy/env.md)) | No |
| Model and AWS access on Vercel | Short-lived OIDC tokens, no stored keys | No |

The instructions also tell the model never to save credentials or secrets to memory.

## Where data lives

A deployment runs in its owner's accounts: the app, agent sessions and sandboxes in their Vercel project, the database in their Neon Postgres, and files, skills, Docs and memory in their S3 bucket. Some data leaves those accounts to do its job: prompts go to the model provider through Vercel AI Gateway, connector calls go through OOMOL, AIsa calls go to AIsa, and chat messages go through Meta, Telegram, Linq or Photon (iMessage; Linq also RCS and SMS) or Slack. Analytics and tracing (PostHog, OpenTelemetry) are off until you configure them ([Observability](observability.md)).

## How is this different from OpenClaw's security problems?

OpenClaw's publicly reported problems included malicious skills published to its open skill marketplace and a series of CVEs in the assistant itself. OpenWaka has no open marketplace: each team's skills are added by its admins or ship in this repository, and each deployment is self-hosted in its owner's accounts. Outgoing and destructive connector actions, MCP tools that are not read-only, larger paid calls and new scheduled tasks wait for a member's approval, tool and web results are marked untrusted, and commands run in a per-session sandbox whose file mounts cover only its own team's and member's files.
