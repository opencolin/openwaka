# The agent

The agent is an Eve agent in [`apps/web/agent/`](../apps/web/agent). Eve discovers its parts by directory: `agent.ts`, `instructions`, `tools/`, `skills/`, `connections/`, `hooks/`, `channels/`, `schedules/` and `sandbox.ts`. This page describes what the model gets on a turn. For how messages arrive per channel, see [architecture.md](architecture.md) and [channels.md](channels.md).

## Entry point

[`agent.ts`](../apps/web/agent/agent.ts) sets:

| Setting | Value |
| --- | --- |
| Model | [Per-turn selection](#model-selection) through AI Gateway (local API key or Vercel OIDC) or a single OpenAI-compatible endpoint. See [environment variables](deploy/env.md). |
| Session spend limit | `WAKA_SESSION_USD_LIMIT` defaults to `0` (off). A positive amount in US dollars sets the first [session threshold](../apps/web/agent/lib/session-usage.ts). After approval, the threshold doubles past the approved total (for example, $20, $40, $80). |
| Turn limits | A turn pauses after `WAKA_TURN_MINUTES_LIMIT` minutes (default `15`) since it started or a member last answered it. A positive `WAKA_TURN_USD_LIMIT` (default `0`, off) also checks model spend since the turn started or its last continuation was approved. The [turn-limits hook](../apps/web/agent/hooks/turn-limits.ts) records the starting cost and time in session state. Eve [checks both](../apps/web/agent/lib/turn-limits.ts) before each model call from the last checkpoint, so the time limit also bounds a step replayed after a crash or timeout. |
| [History compaction](#history-compaction) | Eve summarizes older messages at an estimated 200,000 input tokens by default on a million-token window. A stated window of 200,000 tokens or less keeps Eve's 90% threshold. Eve carries the summary and recent messages into the next call. |
| Build | The Eve service uses the shared Drizzle client with the PostgreSQL driver. |

**Instructions.** [`instructions.md`](../apps/web/agent/instructions.md) is the system prompt: the agent is Waka, answers briefly in the language of the latest user message, treats tool and file content as data, tries other reachable sources for a specific fact and reports any remaining gaps with sources, treats an empty lookup as a miss in that one source, attributes a vendor's own figures to the vendor, offers a concrete follow-up when findings are actionable, keeps feedback-only requests read-only, asks one clarifying question before underspecified heavy rewrites or shared Docs while executing clear requests directly, asks for one yes before anything goes out to other people or cannot be undone, showing every recipient and text in a single message (a request that already gives both counts as the yes), keeps team files under `/team` and private files under `/member`, and formats replies per chat app: Markdown tables for same-kind records in web chat, at most one compact comparison table (delivered as a native Slack Block Kit `table` block) plus inline clickable source links and `<@USER_ID>` mentions in Slack, and numbered lines in WhatsApp, Telegram and iMessage. For language-neutral input and scheduled runs, [`instructions/language.ts`](../apps/web/agent/instructions/language.ts) uses the team’s reply language, then the recipient’s account locale, then English. [`instructions/reminders.ts`](../apps/web/agent/instructions/reminders.ts) adds a system block in chats that can schedule tasks: the member's time zone (theirs, else the team's, else UTC) and rules for proposing and phrasing tasks. In the same chats, [`instructions/local-time.ts`](../apps/web/agent/instructions/local-time.ts) adds the member's local time as one user-role line per turn, fixed for the turn, so the system prompt stays the same from minute to minute and its prompt cache keeps working, and [`instructions/connected-context.ts`](../apps/web/agent/instructions/connected-context.ts) adds a single user-role line listing the active connected accounts and [ready MCP servers](integrations.md#oauth) visible in that chat (skipped in external or unverified Slack rooms, and respecting the team-accounts-in-channels setting) so Waka can use connected tools right away across every channel without disrupting the prompt cache. For conditional changes the agent checks the authoritative prerequisite and necessary linked records. It distinguishes older observations from fresh results, respects retry delays and asks for missing rates without estimating. It clarifies ambiguous Doc titles, delivers downloads in chat unless publication is requested and confirms the audience for private notes without repeating their contents. The system prompt's schedules section tells Waka when to schedule its own follow-up and how a scheduled run of one moves or cancels it.

**Hooks.** [`hooks/credits.ts`](../apps/web/agent/hooks/credits.ts) gates and charges turns (see [Credits](#credits)). [`hooks/scheduled.ts`](../apps/web/agent/hooks/scheduled.ts) cancels scheduled runs that pause for input and completes silent non-web runs. Channels record [failures and notices](scheduled-tasks.md#delivery). Web records completion after writing the result to chat history. [`hooks/turn-limits.ts`](../apps/web/agent/hooks/turn-limits.ts) marks where each turn starts for the turn limits.

## Workspace personalization

[Workspace personalization](../apps/web/agent/instructions/workspace-personalization.ts) reads the current team's preferences once per turn. Warm adds a tone directive in every chat. Standard adds none. Only verified internal member chats and internal team tasks receive standing instructions and the reminder to read the [brand kit](skills.md#waka-provided-skills) for styled work. Personal tasks, Slack Connect (even with team access), guest rooms and unverified rooms omit both. Team guidance cannot override safety, truthfulness, privacy or confirmation requirements.

## Model selection

The [dynamic model](../apps/web/agent/agent.ts) [resolves the choice](../apps/web/agent/lib/model-selection.ts) once per turn with Eve memoization. Turn-tagged state carries the chosen ID, name, command and whether it applied to the Slack renderer. A change during a tool call takes effect on the next turn.

1. A [reply command](channels.md#reply-model-commands) on the current user message selects its workspace override or the deployment's fast or deep model. The stored value `default` skips this step. Deep requires a verified member and a trusted audience.
2. A joined Slack channel's model applies to its threads and scheduled deliveries.
3. Interactive chats with a verified member in a trusted conversation use that member's model for this team.
4. The workspace default applies to other conversations and scheduled tasks. Scheduled runs ignore commands and personal preferences.
5. The deployment supplies the fallback. [Selectable IDs](../apps/web/lib/model-catalog.ts) are the curated catalog plus the deployment model. A saved ID that is no longer selectable falls back as if unset. A single custom endpoint bypasses all choices.

## Tools

Tools are defined in [`agent/tools/`](../apps/web/agent/tools). Dynamic tools check the session’s member or authorized team service (`memberScope` in [`tool-support.ts`](../apps/web/agent/lib/tool-support.ts)) and require the corresponding configuration.

The Slack audience limits in [Channels](channels.md#chats) apply to the tools below. Workspace search, connectors, scheduled tasks and access to existing Docs require a verified direct or internal chat or an [enabled Slack Connect channel](channels.md#slack-connect-permissions). Personal accounts and files require a direct chat.

| Tool | What it does | Available |
| --- | --- | --- |
| `manual` | Lists shipped manual topics or reads up to three by ID. Both actions report capabilities verified for the current audience. Account, server and skill names are hidden in externally shared rooms, rooms containing guests and rooms whose membership cannot be verified. Internal Slack rooms see team connections only. A failed lookup is marked unavailable. | Interactive chats. |
| [`usage_balance`](../apps/web/agent/tools/usage_balance.ts) | Reads [credits, plan and usage](billing.md#billing-page) from local records. No approval or Stripe request. | Verified internal interactive chats. Checks membership and audience again at execution. |
| [`list_team_members`](../apps/web/agent/tools/team_members.ts) | Searches names, real email addresses, Slack handles and IDs. [Directory results](../apps/web/agent/lib/team-directory.ts) distinguish team members from other full Slack workspace members. Team members come first (50 results by default, 100 maximum). | Verified internal chats and scheduled runs. Discovery and execution check the member or scheduled recipient and audience. |
| `search_files` | Recursively finds filenames or matching lines in one authorized team, member or read-only linked-member workspace. Answers already present in the conversation come directly from chat history. | Vercel sessions with workspace mounts. |
| `bash` | Runs a shell command in the session sandbox, starting in the working directory below. | Every chat and scheduled run. |
| `read_file`, `write_file`, `edit_file` | Read, write and edit files in the sandbox. Relative paths resolve from the working directory. `read_file` also opens images and PDFs. | Every chat and scheduled run. |
| `web_fetch` | Reads public HTTP and HTTPS URLs using Eve’s bounded fetch and public-destination checks on every redirect. An HTML page that returns under 200 characters of text (usually one that needs JavaScript to render) carries a note telling the model to treat it as not opened. | Every chat. |
| `send_file` | Sends a file from the sandbox to the current chat, up to 100 MiB per file in Slack or 25 MiB in other chats. | Every chat. Web chat gives the member a download link only they can open. WhatsApp, Telegram, iMessage and Slack receive an attachment. By default, external or unverified Slack rooms require [private review](channels.md#replies-files-and-approvals) first. |
| `save_attachment` | Saves a received WhatsApp attachment to the sender's private `inbox/` and transcribes voice notes. | WhatsApp chats only. |
| `schedule_task` | Creates a scheduled task (`once`, `weekly`, `monthly`, `interval`) with a context mode (`conversation` or `task`, see [scheduled-tasks.md](scheduled-tasks.md#how-a-run-executes)). In Slack, `slackChannel` selects fresh channel posts for a team task. Eve asks the user to approve first. A personal one-off follow-up due within 7 days saves without asking while the member has fewer than 5 active one-off tasks ([Follow-ups](scheduled-tasks.md#creating-a-task)). At most 30 active or paused tasks per member. | Interactive web, WhatsApp, Telegram, iMessage and Slack chats. |
| `list_scheduled_tasks` | Lists this chat's tasks and the member's own console tasks. External requesters see team-owned tasks in their current channel. | Same as `schedule_task`. |
| `update_scheduled_task` | Changes, pauses or resumes a task, including its context mode. In interactive Slack chats, `slackChannel` can [move a team task](scheduled-tasks.md#destination) to top-level posts with approval. Permissions follow task ownership. In a scheduled run of the recipient's own personal one-off task, only moves that task later, up to 7 days after it was created, without approval. | Same, and scheduled runs of a personal one-off task. |
| `cancel_scheduled_task` | Cancels a task for good. Checks the id first: an unknown or unmanageable task is refused without a prompt; otherwise the approval names the task and its next run. In a scheduled run of the recipient's own personal task, cancels only that task, without approval. | Same, and scheduled runs of a personal task. |
| `publish_doc` | Publishes inline Markdown or a workspace `.md` file as a new team-only Doc or a new version of an existing Doc (`docId` + `expectedVersion`), with GFM, Shiki code cards, Mermaid diagrams/charts, optional local static PNG/JPEG/WebP images (`assets/*`) and downloadable file attachments (max 16 files, 10 MiB total). Updating a publicly shared Doc waits for the requester’s approval. By default in external or unverified Slack rooms, only creating a new Doc is allowed and [DM approval](channels.md#replies-files-and-approvals) makes it public. | Member chats, authorized external requests and internal scheduled runs. Public updates require interactive approval. |
| `list_docs` | Lists and searches published Docs in the current team by title substring. | Chats and internal scheduled runs with team access. |
| `read_doc` | Retrieves a published Doc's exact Markdown source, local images and attachments into a unique workspace draft directory for editing. | Chats and internal scheduled runs with team access. |
| [`delete_doc`](../apps/web/agent/tools/docs.ts) | Permanently deletes a Doc by `docId` after the requester confirms. The prompt names the Doc and warns when the public link will stop working. Missing or unauthorized targets are refused before approval. | The creator or a team admin in a direct chat or verified internal Slack room. Never in Slack Connect, review turns, scheduled runs or subagents. |
| `export_doc_pdf` | Exports a published Doc from the current team by link, ID or matching title. Sends a PDF file in WhatsApp, Telegram, iMessage and Slack, or a download link in web chat. | Chats and internal scheduled runs with team access and direct delivery. |
| [`workspace_instructions`](../apps/web/agent/tools/workspace_instructions.ts) | Reads the team's communication style, standing instructions, character limit and caller's admin status. | Verified internal interactive member chats. |
| `update_workspace_instructions` | Changes one or both [preferences](auth-and-teams.md#roles) with a localized approval card. Rechecks audience and membership before saving. | Same chats, requesting admin only. |
| [`slack_channel_settings`](../apps/web/agent/tools/slack_channel_settings.ts) | Lists joined Slack channels, model choices and defaults. Includes external posting settings when [Slack Connect permissions](channels.md#slack-connect-permissions) are enabled. | Team admins in web chat or a Slack DM with Slack connected and either model selection or external controls available. |
| `update_slack_channel_settings` | Sets or clears a joined channel’s model after approval. Enabled external posting controls can change reply and new-post modes in external channels only. Approval binds the workspace, installation, channel ID and model, including across renames and restarts. A replacement channel needs fresh approval. Who may ask Waka stays a console setting. Admins can also use **Post and stop asking here** for both posting modes. | Same as `slack_channel_settings`. |
| [`post_to_slack_channel`](../apps/web/agent/tools/slack_post.ts) | Sends an explicitly requested [channel post or targeted reply](channels.md#thread-behavior). Omit `threadTs` for a new post or pass a root timestamp or Slack message permalink. For another channel or thread, Waka adds the member’s name when available. A conversational DM draft shows names. For intended mentions, Waka uses known `<@USER_ID>` tags in the tool input. Any required review then preserves the text and destination through approval. Ordinary replies stay in their thread. | Interactive Slack members with team access, or authorized outside participants in their current channel with automatic new posts. |
| [`list_slack_channels`](../apps/web/agent/tools/slack_channels.ts) | Finds [joined channels](channels.md#thread-behavior) by name, checking membership before showing private or shared channels. | Verified internal Slack chats and runs with a verified member creator. |
| [`read_slack_channel_history`](../apps/web/agent/tools/slack_channel_history.ts) | Reads earlier messages or a thread in the current or a [specified joined channel](channels.md#thread-behavior). | Interactive Slack channels and verified internal Slack runs. Naming a channel requires an internal chat and a verified member or task creator. DMs require a channel. |
| [`read_slack_channel_file`](../apps/web/agent/tools/slack_channel_history.ts) | Checks a file's share in the selected channel before downloading it to the sandbox for `read_file` or `bash`. | Same as channel history. |
| [`send_slack_dm`](../apps/web/agent/tools/slack_dm.ts) | Requests approval for a direct message to one full member of the same workspace, including the requester. | Interactive Slack members in verified internal chats, including DMs. |
| `no_reply` | Ends a turn without posting. Used when a conditional scheduled run finds nothing to report, or when a Slack reply that reached Waka without a mention is not meant for it. | Scheduled runs and unmentioned [Slack follow-ups](channels.md#thread-behavior), including those that steer a running turn. |
| `report_problem` | Records a missing tool, expired account, unreachable source or unclear instruction. Report the whole task as `partial` or `blocked`, then name the unchecked items in the reply. Report `completed` only after all gaps are resolved. This restores silent completion without emitting another problem event. | Scheduled runs only. |
| `aisa_search` | Finds AIsa data and media generation tools (web, finance, social, company, SEO, e-commerce, image/video generation). Free. | When `AISA_API_KEY` is set. |
| `aisa_get_schema` | Returns the argument schema of named AIsa tools. Free. | Same. |
| `aisa_quote` | Quotes exact calls, free. Running a call requires a successful quote for its exact inputs in this turn, including long inputs. A failed re-quote invalidates the prior price for each call in that batch. | Same. |
| `aisa_run` | Runs up to 20 quoted calls. Without an approved budget, a turn may spend up to [`WAKA_AISA_TURN_USD_LIMIT`](deploy/env.md#model-and-agent) (default $0.30) automatically; no single-call limit applies. An approved conversation budget replaces this limit. A model usage approval never covers a lookup. | Same. |
| `aisa_set_budget` | Requests approval for an explicit conversation budget up to US$100. Setting a new cap preserves prior spend. | Interactive chats with `AISA_API_KEY` set. |
| `connector_search_actions` | Finds connector actions by keyword and lists the personal and team accounts the member can use. | When the OOMOL connector is configured. |
| `connector_list_actions` | Lists a service's actions. | Same. |
| `connector_get_action` | Reads an action's schema and operation type (`read`, `write`, `destructive`). | Same. |
| `connector_execute_batch` | Reviews and executes 2–20 outgoing calls on one connected account with a single approval. | Same. |
| `connector_execute_action` | Runs an action with a chosen account and scope. Outgoing and destructive actions need [approval](security.md#actions-that-need-a-members-approval). | Same. |
| Team MCP tools | Tools of the team's enabled MCP servers. The model finds them with `eve__search` and calls them with `eve__tool`. | When the team has an enabled server. |
| `eve__skill` | Loads a skill's instructions and files. An Eve built-in. | When skills exist. |

Notes:

- `bash`, `read_file`, `write_file` and `edit_file` are Eve's built-in tools wrapped by `withWorkspace` ([`workspace.ts`](../apps/web/agent/lib/workspace.ts)), which selects the [working directory and permitted mounts](#files-and-sandbox) before each call. File tools reject parent traversal through unresolved `~/` and `$HOME/` paths before sandbox expansion. The wrapper also refuses a `write_file` or `edit_file` at or under `/team/skills` unless the session acts for an admin. See [who can write team skills](skills.md#in-chat).
- Scheduled runs deny any action that would need approval; the run's reply asks the person to request it in chat.
- [AIsa](../apps/web/agent/tools/aisa.ts) saves encoded PNG, JPEG, GIF and WebP results as binary files under the current workspace’s `outputs/` before projecting the batch. The model gets paths, MIME types and byte counts. A failed save leaves confirmed charges intact and reports the failure without repeating the call. Validation and rate-limit errors identify the input position and tool, with a safe field name when available. Approval cards flag estimates that may be exceeded.
- After dispatch, `aisa_run.report` gives the batch outcome and counts of successful items with data, confirmed empty result lists, failures and unknown results. Its `items` identify each original input by its one-based position and tool, including repeated tool names and missing replies. Only a fully completed batch has `ok: true`. Partial batches retain their successful data. Retry guidance is per item: correct invalid input, restore access or funding, or wait for a rate limit before a newly quoted retry. Never replay an unknown outcome. An empty page with a positive total does not establish that the lookup has no matches. A missing reply, duplicate result ID or missing execution status leaves execution unknown. These items count against the budget at the quoted price and use the existing duplicate-call guard. Only costs tied to unambiguous replies are billed.
- For rejected `aisa_quote` and `aisa_run` batch items, `itemFailure` can include a single line of up to 200 characters from the provider for `aisa_failed` and `not_found`. It masks credentials before truncation and falls back to generic guidance when no usable text remains. Authentication, permission, payment, rate limit and validation failures never include provider messages.
- AIsa, all four connector tools, team MCP tool calls, `web_fetch` and `bash` use a [shared result projection](../apps/web/agent/lib/external-output.ts). When a serialized result exceeds 8,000 characters, it saves the tool result as JSON under `drafts/<source>/<uuid>.json` in the [current working directory](#files-and-sandbox). The source is `aisa`, `connectors`, `mcp`, `web_fetch` or `bash`. Files have the same lifetime as other workspace drafts. AIsa quotes use their public price fields and MCP results have already passed through transport credential redaction.
- The model receives the absolute path, the identifiable list or line count, field names, and up to three bounded samples. AIsa batches summarize each call separately and retain per-call failures. Use Python or jq in `bash` to select records and openpyxl to create a spreadsheet. If saving fails, the model gets a marked preview of up to 2,000 characters.
- Eve caps `web_fetch` content at 50 KB or 2,000 lines before projection. For `bash`, Eve bounds each output stream and may include a job log path under `/tmp/.eve/jobs/`. The workspace file contains the returned stdout and stderr. The summary retains the source truncation flag and the command status, including a nonzero exit code.
- Eve reuses the model-facing result in later model calls. Its `call.settled` event keeps the complete tool output, including `spentMicros`, for billing and configured trace capture. Later steps can see only an `outputRef` for a large result. [AIsa](../apps/web/agent/tools/aisa.ts) keeps the turn's settled spend and unknown-outcome call refs in Eve session state and adds settled spend to the current step's synchronous in-flight reservations and the new quote when checking the approval or scheduled-task budget limit. A paid call with an unknown outcome counts at its quoted price; in a budgeted scheduled run, repeating an unknown call is blocked and two uncapped unknown batches halt further paid calls.
- [Conversation budgets](../apps/web/agent/lib/aisa-budget.ts) use the existing `chat_state_cache`, keyed by organization, member, user and Eve session. A grant lasts seven days. Spend includes earlier interactive batches and is retained for seven days after the last update. A row lock serializes reservations before dispatch. Settlement replaces the reservation with the reported charge or the quote for an unknown outcome. The quote exposes the cap, spent, reserved and remaining USD. The next batch over the remaining budget needs approval, even below the default limits. Unknown retries and further paid lookups after two uncapped unknown batches are blocked. [Scheduled tasks](scheduled-tasks.md) use their own independent per-run policy.
- For general web research, the AIsa skill uses the catalog operations `web.search` for search and `web.markdown` for reading a known public URL. The same schema, quote and run tools apply.

## Tool × Context Availability Matrix

This is the availability reference for [agent tools](../apps/web/agent/tools). The [matrix test](../apps/web/agent/lib/scheduled-tools.test.ts) evaluates every tool file in Web chat, a Slack DM, an internal channel, an enabled Slack Connect channel and both run types. It checks the exact tool names, MCP connections and memory grants. The table assumes configured services, current membership and verified audiences. A dash means unavailable. Scheduled columns describe internal destinations. No scheduled run can approve an action.

| Tool | Internal chat (Web, DM, channel) | External Slack Connect room | Personal scheduled run | Team scheduled run |
| --- | --- | --- | --- | --- |
| `bash`, `read_file`, `write_file`, `edit_file`, `web_fetch` | Yes | Yes | Yes | Yes |
| `send_file` | Current chat | Review or automatic | Web, Slack, Telegram | Web, Slack, Telegram |
| `save_attachment` | WhatsApp only | — | — | — |
| `search_files` | Mounted spaces | Enabled team space | Member and team | Team only |
| `manual`, `ask_question` | Yes | Yes | — | — |
| `connect_chat_app` | Web or Slack DM | — | — | — |
| `usage_balance` | Yes | — | — | — |
| `list_team_members` | Yes | — | Yes | Yes |
| `workspace_instructions`, `update_workspace_instructions` | Member read, admin update with approval | — | — | — |
| `list_docs`, `read_doc`, `publish_doc` | Yes | Team access | Member rights | Team rights and [creator checks](scheduled-tasks.md#how-a-run-executes) |
| `export_doc_pdf` | Yes | Automatic replies | Yes | Yes |
| `delete_doc` | Creator or admin, with approval | — | — | — |
| `schedule_task`, `list_scheduled_tasks` | Yes | Allowed tasks | — | — |
| `update_scheduled_task`, `cancel_scheduled_task` | Yes | Allowed tasks | Own task, move one-offs only | — |
| `read_slack_channel_history`, `read_slack_channel_file` | Joined channels | Current channel only | Named channel | Target channel, others with verified creator |
| `list_slack_channels` | Slack | — | Verified Slack member | Verified Slack creator |
| `post_to_slack_channel` | Slack | Members, or current channel with automatic posts | — | — |
| `send_slack_dm` | Slack with approval | — | — | — |
| `slack_channel_settings`, `update_slack_channel_settings` | Admin in Web or Slack DM, model selection or posting controls enabled | — | — | — |
| `no_reply` | Unmentioned Slack follow-up | Unmentioned Slack follow-up | Yes | Yes |
| `report_problem` | — | — | Yes | Yes |
| `aisa_search`, `aisa_get_schema`, `aisa_quote`, `aisa_run` | Yes | Yes | Within run budget | Within run budget |
| `aisa_set_budget` | With approval | Member approval | — | — |
| `connector_search_actions`, `connector_list_actions`, `connector_get_action`, `connector_execute_action` | Eligible accounts | External-enabled team accounts | Permitted actions | Team accounts only |
| `connector_execute_batch` | With approval | With approval | — | — |
| `connector_connect`, `connector_disconnect` | Supported chats | — | — | — |
| Custom MCP | Ready servers | External-enabled servers | Read-only | Read-only |
| [Memory](#conversation-memory) | By audience | Team and channel | Read team and personal, write task in task mode | Read team, write task only |

- The table describes usable actions. Eve also registers `save_attachment` outside WhatsApp, `send_file` on runs without file delivery, and `connector_connect` and `connector_execute_batch` on runs. Execution still checks the channel, sign-in and approval rules.
- [Slack reads](channels.md#thread-behavior) require a Slack session. DMs and group DMs are never history or file sources. Scheduled Slack Connect and unverified rooms have no channel reads, directory or Doc tools. Interactive Slack review can stage a new Doc even without access to existing Docs.
- [Sandbox mounts](#files-and-sandbox), [external access](channels.md#slack-connect-permissions) and [memory scopes](#conversation-memory) apply independently. Team runs never inherit personal files or accounts.

## Skills

Skills are procedures the model loads with `eve__skill` when a request matches. Eve lists each skill's name and description on every turn. The following skills are registered in [`agent/skills/`](../apps/web/agent/skills):

| Skill | Source |
| --- | --- |
| `skill-creator` | Built in ([`skill-creator.ts`](../apps/web/agent/skills/skill-creator.ts)). Teaches the model to create, change, remove, install and export team skills. |
| `aisa` | Built in ([`aisa.ts`](../apps/web/agent/skills/aisa.ts)). Guidance for outside data lookups and image/video generation with the AIsa tools. |
| Waka-provided packages | [`managed.ts`](../apps/web/agent/skills/managed.ts) loads enabled [repository packages](../skills). An enabled team skill with the same name takes precedence. |
| Team skills | One per valid folder in the team's `/team/skills/` ([`team.ts`](../apps/web/agent/skills/team.ts), [`team-skills.ts`](../apps/web/agent/lib/team-skills.ts)). Read from storage each turn, so edits made in the console or by the agent apply on the next turn. Invalid folders and skills that are off (a `.disabled` file in the folder) are skipped. |

`skill-creator` and `aisa` are reserved names. Managing skills (console, upload, ZIP and GitHub import, format) is in [skills.md](skills.md).

## Connectors and custom MCP servers

- **Connectors** are OOMOL-backed accounts, personal or team. The `connector_*` tools search, inspect and execute actions with the member's accounts and the team's. Missing accounts are added on the Integrations page.
- **Custom MCP servers** are configured by admins. [`connections/mcp.ts`](../apps/web/agent/connections/mcp.ts) builds one MCP connection per enabled server for each turn, with its stored headers or OAuth token. Requests go through a DNS-checked, size-limited transport and may not leave the configured origin or follow redirects. Read-only tools run without approval; every other tool call asks the chat user.

Setup and permissions are in [integrations.md](integrations.md).

## Scheduled tasks

A due task starts a turn in its chat with the task's saved instruction. [`schedules/reminders.ts`](../apps/web/agent/schedules/reminders.ts) polls for due slots; [`lib/scheduled-run.ts`](../apps/web/agent/lib/scheduled-run.ts) re-checks the recipient (the member is still linked, the channel is still configured) and starts the turn. A personal task in conversation mode shares that chat's Eve session (queued behind any active turn) so it keeps conversation context; a task-mode run (every org-visible task, and personal tasks set to run separately) gets an isolated session with its task memory and recent run outcomes. A run can deliver files and Doc PDFs. It posts its closing text unless it calls `no_reply`. A web chat result is added to the chat history; a WhatsApp result that Meta rejects because the 24-hour window is closed is held and sent after a notice template (see [Delivery](scheduled-tasks.md#delivery)). A personal task runs in the creator's member space; an org-visible task runs as the team. See [scheduled-tasks.md](scheduled-tasks.md).

## Files and sandbox

[`sandbox.ts`](../apps/web/agent/sandbox.ts) selects the sandbox: Vercel Sandbox on Vercel and Docker elsewhere. `bash` and the read, write and edit tools run in this one sandbox, so they see the same files.

Both providers run the same template preparation before a session starts. The template includes s3fs, LibreOffice Writer, Calc and Impress (headless), pandoc, Poppler, Ghostscript, ffmpeg, ImageMagick, Liberation and Noto CJK fonts. The managed [Word](../skills/docx/SKILL.md), [Excel](../skills/xlsx/SKILL.md), [PowerPoint](../skills/pptx/SKILL.md) and [PDF](../skills/pdf/SKILL.md) packages include their editing, validation and reference files. Run their examples with `python3` or `node` in the workspace. The template includes document creation libraries, PDF form and OCR tooling, and English and Simplified Chinese OCR data. Return checked files through `send_file` after generation finishes. If a foreground shell or file writer is already running in the same turn, delivery waits for it before reading the file. A missing path fails before posting. Within one turn, repeated sends of the same resolved path and bytes to the same destination share one attachment or private link. A changed file version can be sent from the same path.

**On Vercel**, each sandbox file or shell call verifies the current member or scheduled recipient before checking the `s3fs` mounts, using 15-minute (900-second) AWS STS credentials scoped by a session policy that grants only the prefixes of that session (never `{orgId}/uploads/*`), with `/team/skills/` read-only unless the session acts for an admin ([`sandbox-credentials.ts`](../packages/db/src/sandbox-credentials.ts), [`workspace.ts`](../apps/web/agent/lib/workspace.ts)). When a resume, credential refresh window, or role change requires a remount, Waka stops the old s3fs daemon for each mountpoint before replacing it. Vercel sandbox commands start Bash with system tool directories on the default PATH and skip shell startup files. A path the model sees is the storage key without the organization and user:

| Path in the sandbox and file tools | Storage key | Who can read | Who can write | Mounted when |
| --- | --- | --- | --- | --- |
| `/team/…` | `{orgId}/team/…` | Authorized team turns and the console | Authorized team turns (team skills require an admin) | Direct chats, verified internal Slack rooms and enabled Slack Connect channels |
| `/member/…` | `{orgId}/member/{userId}/…` | Only that member's turns | Only that member's turns | A direct chat acting for the member |
| `/linked-member/…` | `{orgId}/member/{linkedUserId}/…` | The member's turns (read-only) | Nobody | A direct chat acting for a member carries a `linkedUserId`. No channel handler sets this attribute |
| `/workspace/.eve/attachments/…` | Not stored | The session | The channel (incoming attachments) | WhatsApp and similar channel attachments |
| `/tmp/waka-scratch/…` | Not stored | The session | The session | Never mounted. Working directory for Slack rooms with external, guest or unverified listeners |
| `/tmp`, `/opt/tools`, other system paths | Not stored | The session | The session | Always; they belong to the machine, not the team |

The working directory is `/member/workspace` for a direct member chat and `/team/workspace` for an internal Slack room or team task. Skill packages live in `/team/skills/<name>/`; `save_attachment` writes to `/member/workspace/inbox/`; drafts and outputs go in `drafts/` and `outputs/` under the working directory, as the instructions say. The console lists skills from the same keys. Both tree views are the same objects: nothing exists in `bash` that is missing in the file tools.

[`search_files`](../apps/web/agent/tools/search_files.ts) runs in the agent process. It lists the selected mount's `workspace/` prefix in S3, up to 1,000 keys per page and 10,000 keys per call. A subdirectory, filename glob and extensions narrow the listing. Name-only results include binary files and return path, size and last-modified time without downloading objects. Content searches return one excerpt per matching line of supported UTF-8 text files up to 256 KiB, using a literal or an RE2 expression. Reads reuse the file cache when the listed ETag matches. Cold reads run 32 at a time and skip versions replaced or deleted since listing. The default limits are 500 candidate files, 8 MiB and 30 matches. A truncated result includes a hint to narrow the search. Bash points recursive workspace searches and timed-out commands to this tool.

**Enabled Slack Connect channels** use the team workspace. [Channel policies](channels.md#slack-connect-permissions) control external access and delivery. External participants can read and export team Docs and publish new Docs or revisions to Docs without a member creator. The service cannot change sharing settings.

**Other Slack rooms with external, guest or unverified listeners** use `/tmp/waka-scratch` on both providers after a live membership check. On Vercel, Waka stops the previous s3fs processes and removes all three workspace mounts under the mount lock without requesting AWS credentials. A failed teardown blocks the call. Members can read built-in skill references, run scripts and [send generated files](channels.md#replies-files-and-approvals). Large tool results stay in the sandbox. Waka omits stored file search, existing Doc exports and scheduling guidance. [External Slack instructions](../apps/web/agent/instructions/external-slack.ts) request a single final reply and suggest a new Doc or a generated PDF for long reports. The [Doc tool](../apps/web/agent/tools/docs.ts) stages new reader links for private review, even when a subsequent audience check succeeds.

**Locally and in the [Docker Compose stack](../docker/README.md#sandbox)** the Docker sandbox uses session-local files without mounts. Verified internal Slack rooms start in `/team/workspace`. Direct chats start in `/workspace`. Files written locally are not shared across sessions.

The object keys in storage come from [`fs/scope.ts`](../packages/db/src/fs/scope.ts) and [`object-fs.ts`](../packages/db/src/fs/object-fs.ts). Storage is S3 on Vercel and `WAKA_LOCAL_BLOB_DIR` for the console in local development.

## Credits

[`hooks/credits.ts`](../apps/web/agent/hooks/credits.ts) runs on every turn for a member or scheduled team identity:

1. `turn.started` first re-verifies live membership or scheduled-run authorization (`requireMember`) regardless of whether billing is enabled and cancels the turn if revoked. When `WAKA_BILLING=1`, it then issues every starter stage the team has unlocked and not yet received ([billing.md](billing.md#balance-and-zero-balance)) and reads the balance.
2. `usage.recorded` charges each model call's cost and uses the balance returned by the deduction.
3. `call.settled` charges the reported spend of a completed `aisa_run` and uses the balance returned by the deduction.

At zero, any of these hooks cancels the turn with "The team has run out of credits." Scheduled runs are recorded as failed with `credits_exhausted`.

[`turn-credits.ts`](../apps/web/agent/lib/turn-credits.ts) records each charge once, as a `Message` row with `costMicrosUsd`, and deducts from the team's grants with the configured markup. With billing off, nothing is gated or charged. See [billing.md](billing.md).

## Failures

When a turn fails, [`turn-failure.ts`](../apps/web/agent/lib/turn-failure.ts) returns the notice each channel posts:

| Failure | User sees |
| --- | --- |
| The AI Gateway needs a payment method | "Waka’s AI needs a payment method before it can reply. Ask your deployment admin to add one in Vercel AI Gateway." |
| The model is not available to the Gateway plan | "Waka’s current AI model is unavailable on this plan. Ask your deployment admin to choose an available model." |
| The model is not available at your own `WAKA_MODEL_BASE_URL` endpoint | "Waka’s current AI model is unavailable at the configured model endpoint. Ask your deployment admin to choose an available model." A payment error of such an endpoint is a generic failure, because it is not the AI Gateway's. |
| Any other failed turn | "I hit an error while handling your request. Please try again." plus an error id when Eve gives one. |
| The session cannot recover | "This session could not recover from an error. Send a new message to continue." |

The two provider errors are also recorded per model by [`ai-readiness.ts`](../apps/web/lib/ai-readiness.ts) so the Chat apps page can show a setup notice; a completed WhatsApp, Telegram, iMessage or Slack turn clears it. Scheduled runs do not post failure notices; the failure is stored on the run (see the Scheduled tasks page).

## Conversation memory

With workspace storage configured, members of every organization can keep durable facts across conversations. Eve recalls the eligible slots as user-role context before the first model call. The model can save or forget indexed entries during a turn. A correction saves the replacement before removing the old index. The [instructions](../apps/web/agent/instructions.md) limit those changes to requests from the current sender.

| Conversation | Organization | Personal | Channel | Task |
| --- | --- | --- | --- | --- |
| Bound member in a Web, WhatsApp, Telegram, iMessage or internal Slack direct chat | Read/write | Read/write | — | — |
| Slack direct chat with an internal member who has only used Slack | Read/write | — | — | — |
| Internal public Slack channel | Read/write | — | Read/write | — |
| Internal private Slack channel or group DM | Read | — | Read/write | — |
| Enabled Slack Connect channel, internal member or authorized external participant | Read/write | — | Read/write | — |
| Other external or unclassified Slack room with a verified workspace and room ID | — | — | Read/write | — |
| Unverified identity or direct-chat audience | — | — | — | — |
| Personal task, conversation mode | Read in an internal destination | Read in a direct chat | Read in a Slack room | — |
| Personal task, task mode | Read in an internal destination | Read in a direct chat | — | Read/write |
| Team task (always task mode) | Read in an authorized destination | — | — | Read/write |

A public channel, private channel or group DM qualifies as internal only after Waka verifies its listeners. A guest, external listener or failed membership lookup makes the room unclassified for memory access.

Scheduled runs never change conversation memory. Task memory keeps durable conventions, including how to interpret units. Prior readings come from authorized history and differences are calculated with `bash`. Task memory belongs to one task: it is partitioned by organization, task, visibility, platform, audience type (`direct`, or the Slack room's `public`, `private`, `group` or `external`) and destination chat, so a new visibility, destination or Slack audience starts an empty partition and the old entries stay out of reach. Recall and every write check that the run is still the task's claimed occurrence with the same visibility, mode and destination. A paused task's claimed run keeps writing; once the task is cancelled the run can still read but no longer write. Unverified rooms and external rooms without team access get no task memory. Personal tasks can run only in direct chats. The task slot's recall also adds the run's recent outcomes for the same audience ([scheduled-tasks.md](scheduled-tasks.md#how-a-run-executes)). In interactive Slack turns, internal workspace members can use organization and room memory before registering on the web. Guests receive no memory. A Slack-only member gains personal memory after matching a verified Web account in the same organization. Shared memories keep their organization and room keys. Scheduled turns for a Slack-only recipient have no verified Slack sender and receive no slots. [Scope and authorization](../apps/web/agent/lib/memory-scope.ts) check the current member and binding before exposing tools and again during mutation.

Eve partitions entries by organization, organization/member, organization/Slack workspace/channel, or the task key above. Its namespace separates slots, Vercel projects and Preview branches. Local builds and self-hosted replicas use the stable OpenWaka application name so a changed build directory can still read earlier entries. The [backend](../apps/web/agent/lib/memory-store.ts) stores versioned files under a server-only prefix outside sandbox mounts. Conflicting updates are retried by Eve up to eight times. A storage read failure fails the turn before model execution. Entries are capped at 2,048 UTF-8 bytes, with a 4,000-character formatted recall budget per slot.

## History compaction

Eve checks the budget before each model call using the last reported input usage, an estimate of new content and room for the checkpoint prompt. A generation that executes `web_search` at the provider can report input usage across multiple model passes. After such a generation Eve keeps the previous prompt measurement and counts the messages added since then, including the returned search results. The budget covers instructions, tools, skills and conversation history. In a fresh local web chat with the default skills, AIsa and connectors enabled, Eve estimated about 10,600 fixed tokens from the first Gateway request after excluding the member's message.

For [Anthropic on-demand compaction](https://platform.claude.com/docs/en/build-with-claude/compaction-on-demand#continue-from-the-summary), the [Eve patch](../patches/eve@1.18.0.patch) starts each request with the latest signed summary in place of the messages it covers. Recalled memory and client context follow the summary, even when the original turn is gone.

OpenWaka targets 200,000 tokens to reduce the cost of rereading long conversations after the prompt cache expires. Eve takes a fraction of the active model window. At build time, [`compaction.ts`](../apps/web/agent/lib/compaction.ts) divides the target by `WAKA_MODEL_CONTEXT_TOKENS`, assuming 1,000,000 when unspecified (a fraction of 0.2). Set the window explicitly for other models. If the stated window is 200,000 tokens or smaller, OpenWaka keeps Eve's 90% default (180,000 tokens on a 200,000-token window).

Set `WAKA_COMPACTION_TOKENS` to a positive decimal integer up to the window size to override the target, or to `0` to restore Eve's 90% threshold on any window. Empty, malformed or out-of-range values use the OpenWaka default. Rebuild after changing either setting. If the fixed input alone reaches the threshold, Eve falls back to the model's full window.
