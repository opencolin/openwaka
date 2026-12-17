# Channels

People talk to Waka in five places: the console's web chat and, once an admin sets them up, WhatsApp, Telegram, iMessage and Slack. All five are [Eve](https://www.npmjs.com/package/eve) channels in [`apps/web/agent/channels/`](../apps/web/agent/channels/), served by the same Next.js app under `/eve/v1/*`. They share one agent, one set of tools and one credit balance; a channel only decides who the sender is, which team the turn runs in, and how the reply reaches the person.

| | Web chat | WhatsApp | Telegram | iMessage | Slack |
| --- | --- | --- | --- | --- | --- |
| Endpoint | `/eve/v1/web` | `/eve/v1/whatsapp` | `/eve/v1/telegram` | `/eve/v1/imessage` | `/eve/v1/slack` |
| Needs setup | No | Yes (Meta Cloud API) | Yes (bot token) | Yes (Linq or Photon) | Yes (Slack app) |
| Chats | Own conversation | Private only | Private only | 1:1 only | DMs and @mentions in channels |
| Identity | Console sign-in | One-time link code | `/start` link code | One-time link code, then YES | Verified email match |
| Team | Active console team | The linked member's team | The linked member's team | The linked member's team | Oldest membership of the matched account |
| Reply | Streamed | Posted when complete | Live draft, then final message | Posted when complete | Posted when complete |
| Files in | Yes (uploaded to the member's inbox, then sent as file parts) | Yes | Attachment-only messages accepted | To the model only, not saved to `inbox/` | Yes (Eve's Slack channel) |
| Files out (`send_file`) | Private download link | Attachment | Attachment | Attachment | Attachment |
| Outgoing connector batch approvals | Checkboxes and send count | Numbered text reply, ALL or NONE | Inline toggles, then send or deny | Numbered text reply, ALL or NONE | Block Kit checkboxes, then send or deny |
| Create scheduled tasks | Yes | Yes | Yes | Yes | Yes |

Behavior shared by every channel:

- **Nothing runs for an unidentified sender.** Identity is resolved on every message before any model call. Unlinked senders and signed-out browsers get a fixed reply (or a 401) and no turn starts.
- **Member turns.** The session carries the member's team, user and member ids under the authenticator `waka-web`, `waka-whatsapp`, `waka-telegram`, `waka-imessage` or `waka-slack` ([`whatsapp-auth.ts`](../apps/web/agent/lib/whatsapp-auth.ts)). Tools, skills, files, connectors and credits all read that identity. See [agent.md](agent.md) and [auth-and-teams.md](auth-and-teams.md).
- **Sessions are scoped to the person.** A WhatsApp thread, Telegram chat, iMessage chat or Slack thread keeps a separate Eve session per member, so each member keeps their own tool history and pending approvals.
- **Failed turns get a notice.** A model failure posts "I hit an error while handling your request" with an error id. If the AI Gateway needs a payment method or rejects the configured model, the notice tells the person to ask the deployment admin, and the [Chat apps](#chat-apps-page) page shows the same problem ([`turn-failure.ts`](../apps/web/agent/lib/turn-failure.ts), [`ai-readiness.ts`](../apps/web/lib/ai-readiness.ts)).
- **Out of credits.** When billing is on, a zero balance cancels the turn at startup or after a charge. Every channel posts a localized credit notice for a startup cancellation, with a Billing link for admins. Web chat can also show the notice mid-turn if no reply text has streamed. See [billing.md](billing.md).
- **Final reply delivery.** On WhatsApp, Telegram and verified Slack threads, Waka retries a failed send request once on HTTP 429, HTTP 5xx or a network error. The wait is 500 ms by default and respects the provider's retry delay up to three seconds. After a second transient failure in a conversation, Waka logs the failure and attempts one short notice in the member's account language. Other client errors are logged without a retry. On iMessage, Waka does not retry: the Linq and Photon clients already retry under one idempotency key. A failed iMessage reply is logged and gets no notice. Failed scheduled deliveries are recorded in the task's run history. [Final reply delivery](../apps/web/agent/lib/final-reply.ts)
- **Channel state** (subscriptions, locks, deduplication, thread history) is stored by the Chat SDK in the app's Postgres `chat_state_*` tables, under the key prefix `web`, `whatsapp:<phone number id>` or `imessage:<line>` (the number, or the Photon project ID on shared lines).
- **Unconfigured WhatsApp, Telegram and iMessage return 503.** Slack verifies the deployment signature on each request and checks the app and workspace for events and interactions.

## Chat SDK controls in the pinned adapters

OpenWaka pins `chat` and these four adapters to 4.45.0. N means native, F means a fallback with the behavior shown, and U means the adapter provides no working control. These are SDK capabilities. The channel table above describes the paths enabled in OpenWaka. iMessage uses its provider's own adapter, which is not in this table ([Providers](#providers)). With Linq's, cards arrive as plain text with their button labels and buttons cannot be pressed. With either, the channel posts approvals as numbered text and each reply once instead of streaming.

| Component or operation | Web | Slack | WhatsApp | Telegram |
| --- | --- | --- | --- | --- |
| Card, text, fields | F · supplied fallback text | N · Block Kit | F · body and labeled lines | F · formatted text |
| Actions and buttons | U | N | N · first 3 reply buttons | N · inline keyboard |
| LinkButton | F · include URL in fallback | N | N · one eligible CTA, otherwise F · URL | N · URL button |
| Select / RadioSelect | U | N · single choice | U | U |
| Multiple checkboxes | U | U in JSX · native Block Kit available | U | U |
| Modal and form inputs | U | N · modal on interaction | U | U |
| Table | F · supplied text | N · data table | U · card child omitted | F · ASCII table |
| Ephemeral post | U | N | F · opt-in DM | F · opt-in DM |
| Edit a posted card | U | N | U | N · edit message and keyboard |
| Reactions | U | N | N | N |
| Streaming | N · SSE | N with thread and recipient context, F · edits | F · one buffered send | N with private draft streaming enabled, F · throttled edits |

The web adapter accepts a caller-supplied text fallback and streams text to the app. The app owns interactive controls. Slack's JSX select and radio controls choose one value. Block Kit checkboxes support up to ten options per element. WhatsApp interactive bodies fit 1,024 characters and reply buttons have 20-character labels. Telegram's inline callback data fits 64 bytes. Ephemeral fallback requires an explicitly allowed DM and a reachable recipient.

Outgoing connector batch approvals use the existing Eve interaction. Web supplies labeled HTML checkboxes because its adapter streams text. Slack keeps Eve’s buttons and adds Block Kit checkboxes because JSX has no multi-select. Telegram uses Eve’s Telegram handle to edit its inline keyboard in place and route each callback to the original prompt. WhatsApp uses the SDK text message path for the numbered list and reply instructions, with a 4,096-character limit including both. Single approvals keep their usual buttons.

For [paid data lookups](agent.md#tools), one decision covers the entire batch. All four channels show the estimated total and a [brief description](../apps/web/agent/lib/aisa-approval-copy.ts) of up to five lookups, including their individual estimates for multi-call batches. The member can approve only the batch, approve a total [conversation budget](agent.md#tools), or deny. The [channel controls](../apps/web/agent/lib/batch-channel-controls.ts) and [web chat](../apps/web/agent/channels/web.ts) carry the budget choice on the existing approval. The server checks the responder, interaction and amount against the original offer pinned for two hours. Slack preserves the original thread route on approval buttons sent by DM.

Versioned sources: [Chat SDK cards](https://unpkg.com/chat@4.45.0/docs/cards.mdx), [modals](https://unpkg.com/chat@4.45.0/docs/modals.mdx), [ephemeral messages](https://unpkg.com/chat@4.45.0/docs/ephemeral-messages.mdx), [Web](https://unpkg.com/@chat-adapter/web@4.45.0/dist/index.js), [Slack](https://unpkg.com/@chat-adapter/slack@4.45.0/dist/index.js), [WhatsApp](https://unpkg.com/@chat-adapter/whatsapp@4.45.0/dist/index.js), [local WhatsApp patch](../patches/@chat-adapter__whatsapp@4.45.0.patch), [Telegram](https://unpkg.com/@chat-adapter/telegram@4.45.0/dist/index.js).

## Web chat

The console's **Chat** page (`/chat`) is a conversation between a signed-in member and their team's Waka. It needs no configuration. `/chat` is also the console's landing page after sign-in.

- **Endpoint.** `POST /eve/v1/web` accepts the AI SDK request and streams the reply. `GET /eve/v1/web` returns recent thread history. The visible page checks history on focus and every 30 seconds while idle, including for scheduled results. Each endpoint requires a signed-in team member. [Web channel](../apps/web/agent/channels/web.ts) · [Chat page](../apps/web/components/chat-view.tsx)
- **Env vars.** None. The conversation uses the console's session cookie.
- **Identity.** [`webMemberOf`](../apps/web/agent/lib/web-member.ts) reads the Better Auth session and the console's active team (the same rule as `/api/me/context`) and returns that team's member row. No session, or no team: 401.
- **Which team.** The active team. The conversation id is `web:<member id>:chat`, one per person per team; the id the browser sends is ignored. Switching team in the console opens the other team's conversation.
- **Chats.** One private conversation per member per team. No groups.
- **Concurrent sends.** Messages from multiple tabs on the same conversation queue in Eve while a turn runs. Each tab streams the reply to its own send.
- **Introduction.** An empty conversation makes the page send a hidden first message ([`lib/web-chat.ts`](../apps/web/lib/web-chat.ts)). The channel answers it once, in the member's language, with a short self-introduction, a few things Waka can do with the tools, skills and connections it actually has, and a pointer to the chat apps this deployment has configured. The page and the history never show the hidden message. It is a normal, billed turn.
- **Streaming and history.** Eve saves the final Markdown reply and outgoing file links to Chat SDK thread history when the turn settles. The browser streams text independently. If the stream cuts off before showing a reply, the page checks for an accepted Eve delivery. While that delivery is queued or running, the page shows **Still working…** and checks history every five seconds while visible for up to 30 minutes. Members can send another message during this wait. HTTP rejections and explicit stream errors immediately show the send error and allow a retry. An answer from another tab or a scheduled result cannot complete that wait. After the wait expires, the page resumes ordinary history checks. A rejected send returns to the composer.
- **Stop.** During streaming and the extra wait, Stop sends `DELETE /eve/v1/web?messageId=…`. Once Eve has consumed the message, the channel can cancel its exact session and turn. The server looks up the target under the signed-in membership. Eve applies cancellation cooperatively, so a turn can finish first. A queued message can be stopped once it starts.
- **Request duration on Vercel.** Eve serves channel HTTP requests from its own service. The [pinned Eve build patch](../patches/eve@1.16.0.patch) gives `/eve/v1/web` a dedicated function with `maxDuration: "max"`. Fluid compute defaults to 300 seconds. Hobby allows 300 seconds and the generally available Pro and Enterprise limit is 800 seconds. The workflow can finish and save the reply after the request expires. [Vercel function limits](https://vercel.com/docs/functions/limitations#max-duration)
- **Approvals and questions.** An open approval, usage-limit confirmation, or question is serialized by the web channel as numbered options at the end of the reply (because `@chat-adapter/web` has no interactive card protocol), and the chat page renders the latest awaiting assistant prompt's options as clickable buttons that send the chosen label (typing the number or label still works). After a disconnect, the next history check that finds the pending prompt ends the wait and displays its buttons. Buttons lock once clicked or once the conversation moves on. Connector sign-in requests appear as a link.
- **Files.** The composer accepts text and up to 10 attached files of at most 25 MB each, added with the attach button, by dragging them in or by pasting. Each file uploads as soon as it is added, through `POST /api/orgs/<org>/uploads` in parts of at most 3.5 MB (under Vercel's 4.5 MB request body limit), staging non-final parts under `{orgId}/uploads/{userId}/` outside sandbox mounts with unified member/team quota serialization and bounded retry on `503 upload_busy`. The last part assembles the file into the member's private workspace at `inbox/<sha256 prefix>/<filename>`, the layout WhatsApp attachments are saved with, and answers with its link (`/api/orgs/<org>/uploads/<hash>/<filename>`). The message then carries only those links as AI SDK `file` parts. The channel reads each one back from the sender's own inbox (another member's link finds nothing) with bounded size and SHA-256 prefix verification and sends the bytes to Eve as file parts with a note of where each file is kept, so images and PDFs reach the model as for a chat-app attachment ([lib/api/chat-upload.ts](../apps/web/lib/api/chat-upload.ts), [agent/lib/web-uploads.ts](../apps/web/agent/lib/web-uploads.ts)). The files a message carried are kept beside the thread in `chat_state_cache` so history shows them again after a reload. Voice files are not transcribed in web chat. For an outgoing workspace file, `send_file` returns a download link only the member can open. Each download checks current organization membership and streams the file (including byte-range media requests) directly from object storage without buffering the full object. All channels limit outgoing files to 25 MB.
- **Scheduled tasks.** Members can create and manage tasks in web chat. Background replies appear in the chat history. See [scheduled-tasks.md](scheduled-tasks.md).
- **Reply rendering.** Replies render as Markdown with Streamdown ([message.tsx](../apps/web/components/ai-elements/message.tsx)). Links to files Waka sent (other than images and videos, which show inline) and to Doc reader pages (`/p/<id>` on this origin or on `WAKA_DOCS_PUBLIC_ORIGIN`) render with a type icon wherever they appear, and a finished reply ends with one card per distinct file or Doc in order of first mention ([chat-file-links.ts](../apps/web/lib/chat-file-links.ts), [chat-reply-parts.tsx](../apps/web/components/chat-reply-parts.tsx)); links inside code are not counted. Above the composer, a pill lists every file and Doc the conversation's finished replies link, newest first, computed from the loaded messages without a server call. `mailto:` links, including bare addresses that GFM autolinks, render as buttons that copy the address. A finished reply without an approval or sign-in prompt has a Copy button for its Markdown.
- **Chat apps hint.** Above the composer, a dismissible note points to the chat apps that are set up but not yet linked by this member. It is stored in the browser (`localStorage`) and never shown when nothing is configured.
- **Credits.** Charges go to a `chat` row with platform `web` for the member.

## WhatsApp

WhatsApp uses the **WhatsApp Business Platform (Cloud API)**. A deployment has one business number; every team and member in the deployment chats with that number, and each member's WhatsApp account is linked to their own member.

- **Endpoint.** `GET` and `POST /eve/v1/whatsapp`: Meta's verification challenge and signed message webhooks ([`channels/whatsapp.ts`](../apps/web/agent/channels/whatsapp.ts)). Subscribe the `messages` webhook field.
- **Env vars.** `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_DISPLAY_NUMBER`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`. WhatsApp is enabled only when all five are set. Optional: `WHATSAPP_SCHEDULED_TEMPLATE`, `WHATSAPP_AI_REGION_RESTRICTION`, `WHATSAPP_AI_EXEMPT_ORGS` (below) and `WAKA_TRANSCRIBE_MODEL` (voice notes). Details in [deploy/env.md](deploy/env.md); setup steps in [Connect WhatsApp](deploy/self-host-on-vercel.md#connect-whatsapp).
- **Setup in one line.** Create a Meta app with the WhatsApp Business Cloud API, set the five variables, redeploy, then point Meta's webhook at `<your origin>/eve/v1/whatsapp`.

### Linking a member

1. The member signs in to the web console using email or a configured OAuth provider. In **Chat apps**, they select **Link WhatsApp**. The console issues a one-time code like `WAKA-7K2M-Q9XD-301A-4XAT` (valid 10 minutes, stored only as a hash) and shows a `wa.me` link and QR code that open a chat with the business number with the code prefilled.
2. The member sends the code. A message of at most 120 characters that contains a code is treated as a link attempt, not a normal message.
3. [`consumeWhatsappBindCode`](../packages/db/src/whatsapp-binding.ts) links the sender's WhatsApp account to the member that requested the code, in one transaction; the code works once. The sender gets a fixed confirmation (Portuguese for Brazilian numbers). A wrong or expired code gets a fixed reply with a sign-in link.

Members using a real email address must verify it before requesting or redeeming a WhatsApp or Telegram code. WhatsApp accepts the previous eight-character codes until they expire. A rolling 15-minute window allows five failed bind attempts per sender and 100 across the deployment.

One WhatsApp account belongs to one member at a time. To move it, review the current team, destination team and requesting email in WhatsApp and reply `CONFIRM MOVE` within five minutes. Reply `CANCEL MOVE` to cancel. After a confirmed move a database trigger deletes the account's stored thread history so the next team never sees it. Unlinking (in **Chat apps**, or by leaving the team) does the same. A link records the business number it was made through; if an admin changes `WHATSAPP_DISPLAY_NUMBER`, the console shows the member as not connected until they message the new number or link again.

### Which team a message runs in

The team of the member the sender's WhatsApp account is linked to. The member is looked up on every message ([`whatsapp-intake.ts`](../apps/web/agent/lib/whatsapp-intake.ts)):

| Sender | Result |
| --- | --- |
| Message with neither text nor attachment | Ignored |
| Short message containing a link code | Links the account (see above) |
| Outside the AI allow-list | Availability notice, no turn |
| Not linked | Reply with a sign-in link to link WhatsApp in Chat apps (no reply when the app origin is unknown) |
| Linked member | A turn runs as that member |

### Chats

Private 1:1 chats only. There are no WhatsApp groups.

### AI region allow-list

Meta's terms for AI providers limit which markets may use AI chat on WhatsApp. OpenWaka applies that rule to the sender's country, taken from the phone number or, for business-scoped usernames, from the ISO prefix Meta adds (such as `BR.123`) ([`packages/db/src/whatsapp.ts`](../packages/db/src/whatsapp.ts)). Any sender can link their account. By default, AI chat is available in these markets:

- the 27 EU countries (AT, BE, BG, HR, CY, CZ, DK, EE, FI, FR, DE, GR, HU, IE, IT, LV, LT, LU, MT, NL, PL, PT, RO, SK, SI, ES, SE);
- Iceland, Liechtenstein and Norway (IS, LI, NO);
- Brazil (BR) and Türkiye (TR).

Outside these markets, members linked to an exempt organization can chat and receive scheduled results. Other senders get "WhatsApp AI chat is unavailable for this number" with a link to Chat apps. A sender who sends a link code from such a number is linked but also receives that notice. Scheduled sends to such a number fail with `whatsapp_region_unavailable`.

| Variable | Effect |
| --- | --- |
| `WHATSAPP_AI_REGION_RESTRICTION` | Set to `false` (any letter case) to turn the check off. Any other value, or unset, keeps it on. The region help on Chat apps is hidden when it is off. |
| `WHATSAPP_AI_EXEMPT_ORGS` | Comma-separated organization IDs. Entries are trimmed, empty entries are ignored, and IDs must match exactly. The exemption applies to both phone numbers and business-scoped usernames linked to a member of a listed organization. |

### Replies, files and approvals

- **Delivery.** WhatsApp cannot edit a sent message, so each reply is posted when complete. Narration between tool calls is not sent. Replies use Markdown rendered for WhatsApp, and the agent writes for a phone. Messages that arrive close together are all answered: those that arrive while a turn runs wait for it to end, then share the next reply.
- **Files in.** Photos, documents and voice notes arrive as attachments in the session sandbox. The `save_attachment` tool copies one to the sender's private `inbox/` and, for audio, transcribes it with `WAKA_TRANSCRIBE_MODEL` (default `openai/gpt-4o-mini-transcribe`) ([`whatsapp-files.ts`](../apps/web/agent/lib/whatsapp-files.ts)).
- **Files out.** The `send_file` tool sends a file from the session's workspace to the current chat, up to 25 MB. Files are never sent automatically.
- **Approvals.** The channel has no custom approval UI; pending approvals go through Eve's Chat SDK handling for the linked member's thread.
- **24-hour window.** Meta only allows free-form messages within 24 hours of the person's last message. An approved utility template can notify members when a [scheduled task result](scheduled-tasks.md#delivery) is waiting for their reply.
- **Limits.** 25 MB per file sent; 120 characters for a link message.

## Telegram

A Telegram bot, created with BotFather. Private chats only.

- **Endpoint.** `POST /eve/v1/telegram`, for messages and inline-button presses ([`channels/telegram.ts`](../apps/web/agent/channels/telegram.ts), [`lib/telegram-bot.ts`](../apps/web/lib/telegram-bot.ts)). Requests must carry Telegram's secret-token header; others get 401.
- **Env vars.** `TELEGRAM_BOT_TOKEN`. The webhook secret is derived from the token and the server secret (`BETTER_AUTH_SECRET`, or a key derived from the database credentials); rotating either means an admin opens Chat apps again. Details in [deploy/env.md](deploy/env.md); steps in [Telegram](deploy/self-host-on-vercel.md#telegram).
- **Setup in one line.** Create a bot with `/newbot`, set `TELEGRAM_BOT_TOKEN`, redeploy, and open **Chat apps** as an admin: OpenWaka reads the bot name (`getMe`) and registers the webhook for `message` and `callback_query` updates. A member's first link request also registers it if needed. Use a separate bot per environment, because Telegram keeps one webhook per bot.

### Linking a member

1. In **Chat apps**, the member selects **Link Telegram**, then **Open Telegram**. The link is `https://t.me/<bot>?start=<code>`; the code is random, valid 10 minutes, and stored only as a hash.
2. Tapping **Start** sends `/start <code>`. [`consumeTelegramCode`](../packages/db/src/telegram-binding.ts) links that Telegram account to the member and clears the code, so it works once. The bot replies "Linked to Waka for <team>. You can chat here now."
3. A wrong or expired code gets "This link code is wrong or expired. Get a new one in Waka."

One Telegram account belongs to one member at a time. A code for another member prompts with both team names and the requesting email. Send `/confirm_move` in that private chat within five minutes to move the link, or `/cancel_move` to keep it. A connect request from web chat resumes only once the link is complete. Unlinking removes the binding and ends any session started under it.

### Which team a message runs in

The team of the member the Telegram account is linked to. Only private chats are admitted: group messages, bot senders and updates whose chat is not the sender's own are ignored. A message with no text, caption or attachment is ignored too. An unlinked sender gets "To chat with Waka, link your Telegram account from Chat apps first." with a sign-in link. Each chat's session is tied to the member and the link, so an old session cannot continue after unlinking or relinking ([`telegram-intake.ts`](../apps/web/agent/lib/telegram-intake.ts), [`telegram-auth.ts`](../apps/web/agent/lib/telegram-auth.ts)).

### Replies, files and approvals

- **Delivery.** During a conversation, a private draft shows the current step and then the reply as Waka writes it. Eve tool and text events refresh the preview. Telegram can hide it after 30 seconds without an update. The completed reply replaces the draft. If Telegram rejects the draft, Waka still posts the final reply. Scheduled runs send only their result. Messages that arrive during a turn are queued. [Telegram progress](../apps/web/agent/lib/telegram-progress.ts)
- **Approvals.** Approvals appear as inline buttons. A button press is accepted only from the linked member in their private chat, and only for the prompt message it was attached to, so a button from an old session cannot answer a new prompt.
- **Files.** A message that carries only an attachment is accepted, with the caption as its text. `send_file` uploads a workspace file to the linked private chat as a document.
- **Scheduled tasks.** Tasks created in Telegram deliver to the member's private chat after rechecking the link ([scheduled-tasks.md](scheduled-tasks.md#delivery)).
- **Limits.** None enforced by OpenWaka beyond Telegram's own.

## iMessage

iMessage goes through one hosted provider, chosen by which environment variables are set: [Linq](https://linqapp.com) or [Photon](https://photon.codes). A deployment has one provider and one way of reaching it. Every team and member in the deployment texts Waka through it, and each member's phone number or Apple ID email is linked to their own member. Linking, intake, identity checks, approvals, scheduled tasks and the console are shared. Only receiving, sending and the health probe differ, behind [`imessage-provider.ts`](../apps/web/agent/lib/imessage-provider.ts) ([`imessage-linq.ts`](../apps/web/agent/lib/imessage-linq.ts), [`imessage-photon.ts`](../apps/web/agent/lib/imessage-photon.ts)).

- **Endpoint.** `POST /eve/v1/imessage` for either provider's signed webhooks ([`channels/imessage.ts`](../apps/web/agent/channels/imessage.ts)). The provider's adapter checks the signature and timestamp before it reads the event (see [Providers](#providers)).
- **Env vars.** Read by [`readImessageSettings`](../packages/db/src/imessage-settings.ts). Linq needs `LINQ_PHONE_NUMBER`, `LINQ_API_KEY` and `LINQ_WEBHOOK_SECRET`. Photon needs `PHOTON_PROJECT_ID`, `PHOTON_API_KEY` and `PHOTON_WEBHOOK_SECRET`; `PHOTON_PHONE_NUMBER` is optional. Until one provider's required variables are set, the endpoint answers 503. While variables of both Linq and Photon are set, the channel stays off (503) and [channel health](observability.md#channel-health) reports `provider_conflict`. `LINQ_API_BASE_URL` and `PHOTON_API_BASE_URL` point at other endpoints for local tests. Details in [deploy/env.md](deploy/env.md#imessage); steps in [iMessage](deploy/self-host-on-vercel.md#imessage).
- **Setup in one line.** Linq: get a line and API token, create a webhook subscription for `<your origin>/eve/v1/imessage`, set the three variables and redeploy. Photon: create a project, register a webhook for `<your origin>/eve/v1/imessage`, set the project's variables and redeploy.
- **Protocols and forged senders.** Waka trusts the sender's number. iMessage authenticates it; an SMS sender can be forged. On Photon, Waka answers only what came over iMessage, which Photon reports in `metadata.transport`; a text that fell back to SMS or RCS is ignored. Linq sends iMessage when the member's phone has it and falls back to RCS or SMS otherwise, and Waka answers all three; Linq's webhook reports the protocol in `service`, which the channel does not read. So on Linq, a forged SMS from a linked member's number starts a turn as that member and can answer a pending approval. With a link code of their own and a forged YES, the forger can also move the number to their own account, and the member's later messages then go there. [The setup guide](deploy/self-host-on-vercel.md#imessage) tells admins about the risk.

### Providers

Waka works with Photon 2.0 projects (IDs start with `pho_prj_`), not with 1.0 (Spectrum) projects. Photon calls 2.0 a beta and recommends 1.0 for production, but has retired its Chat SDK adapter for 1.0.

| | Linq | Photon |
| --- | --- | --- |
| Webhook signature | [Standard Webhooks](https://www.standardwebhooks.com); a failed check gets 401 | Standard Webhooks; a failed check gets 401 |
| Webhook events | `message.received`, and `message.failed` (logged as `channel.send_failed` with a `linq_<code>` reason) | `message.received`, and `message.failed` (logged with a `photon_<code>` reason) |
| Accepted messages | One-to-one chats on the configured number, over iMessage, RCS or SMS | One-to-one chats over iMessage. SMS, RCS and messages from the project's other platforms are ignored, even from a linked number |
| Received files | Downloaded from the URL in the webhook | Downloaded from Photon's API |
| Sending | HTTPS, with one idempotency key per call | HTTPS, with one idempotency key per call, set by Photon's client |
| Outgoing formatting | Bold and italics as iMessage text styles | Sent as Markdown, which Photon turns into iMessage text: bold, italics and strikethrough as text styles, inline code as plain text, a link as its text followed by the address |
| Marked as read | Yes, best effort | Yes, best effort |
| [Health probe](observability.md#channel-health) | The account's numbers | The project. The number is not checked |
| Adapter, pinned exactly | [`@linqapp/chat-sdk-adapter`](https://www.npmjs.com/package/@linqapp/chat-sdk-adapter) 0.6.0 | [`@photon-ai/chat-adapter`](https://www.npmjs.com/package/@photon-ai/chat-adapter) 0.5.1 |

On Photon, the plan decides whether the deployment has a number of its own. With a **dedicated line** (Business plan, `PHOTON_PHONE_NUMBER` set) it does, as with Linq. With **shared lines** (Free and Pro plans, `PHOTON_PHONE_NUMBER` unset) Photon assigns each person a number from its pool, which can differ from person to person.

| | A number of your own (Linq, or a Photon dedicated line) | Photon shared lines |
| --- | --- | --- |
| What members text | The deployment's number | The number Photon assigned them, which the admin hands out |
| Who can reach Waka | Anyone who texts the number | Only people the admin added to the Photon project. Photon refuses replies to anyone else |
| Messages to another number of the account or project | Ignored | The numbers are Photon's, so Waka checks the project instead |
| Link dialog | `sms:` button, QR code, and the code with the number | The code only, with a line telling the member to text it to the number their admin gave them |
| Open chat link once linked | `sms:<number>` | None |
| A link is stored against (`line`) | The number | The Photon project ID |

Each adapter is loaded only when its provider is configured. Chat SDK keeps a failed initialization for the life of the process, so the channel builds the bridge again after one.

### Linking a member

1. In **Chat apps**, the member selects **Link iMessage**. The console issues a one-time code like `IMSG-7K2M-Q9XD-4T6W-8HPN` (80 random bits, valid 10 minutes, stored only as a hash). With a number (Linq or a Photon dedicated line) the dialog shows an `sms:` link and a QR code that open Messages with the code prefilled, plus the code and line number to type by hand. On Photon shared lines it shows the code only, to be texted to the number the admin gave out.
2. The member sends the code. A message of at most 120 characters that contains a code is a link attempt, not a normal message. Nothing is linked yet: Waka asks "Link this number to Waka for <team>? Reply YES to link it, or NO to cancel." If the number is linked to another team, Waka asks whether to move it instead.
3. The member replies YES before the code expires. [`consumeImessageBindCode`](../packages/db/src/imessage-binding.ts) links the sender's handle to the member that requested the code, in one transaction, and Waka confirms with the team name. NO cancels. A wrong or expired code gets a fixed reply.

Members using a real email address must verify it before requesting or redeeming an iMessage code, as for WhatsApp and Telegram; until then the console refuses a code and Waka answers a code with a request to verify. First-time email verification removes the member's iMessage link and pending code ([auth-and-teams.md](auth-and-teams.md)).

The pending confirmation is kept in Chat SDK state under the handle, not in the database. Replies are in English, Chinese for `+86` numbers, Portuguese for `+55` numbers and German for `+49`, `+43` and `+41` numbers, since the sender has no account language yet. After five wrong codes from one handle within an hour, Waka says so once and ignores further codes from it for an hour.

One handle belongs to one member at a time. A member links one handle; linking another replaces it. Moving a handle to another team takes the same YES. A link records the provider's chat and the line it was made through (the Photon project ID on shared lines). When the admin changes the line, the Photon project, the line model or the provider, the console shows the member as not connected until they text Waka through the new setup; that first message moves the link there without a new code ([`confirmImessageChat`](../packages/db/src/imessage-binding.ts)) and deletes the history kept under the old chat. Scheduled tasks made in the old chat stop delivering and record `imessage_not_linked` ([scheduled-tasks.md](scheduled-tasks.md#delivery)).

### Which team a message runs in

The team of the member the sender's handle is linked to. The member is looked up on every message, before any model call ([`imessage-intake.ts`](../apps/web/agent/lib/imessage-intake.ts)):

| Message | Result |
| --- | --- |
| From a group chat, or from a sender that is not a phone number or an email | Ignored |
| On Photon, anything that did not come over iMessage | Ignored |
| To another number of the same Linq account or Photon project (on Photon shared lines, to another project) | Ignored |
| Neither text nor attachment | Ignored |
| Short message containing a link code | Asks the sender to confirm the team (see above) |
| YES or NO after that question | Links the handle, or cancels |
| Not linked | One reply with a sign-in link to link iMessage in Chat apps, at most once per handle per 24 hours (no reply when the app origin is unknown). On Photon shared lines, Photon refuses the reply when the sender is not registered in the project, so that sender hears nothing |
| Linked member | A turn runs as that member |

### Identity checks

The session carries the member, the handle and the provider's chat ([`imessage-auth.ts`](../apps/web/agent/lib/imessage-auth.ts)). Each linked member gets their own Eve session for the chat, so a handle that moves to another team starts a new one. Because a turn can outlive its link, Waka checks again that the handle still belongs to this member, in this team and through this chat:

- before a tool acts for the member (`requireMember` in [`tool-support.ts`](../apps/web/agent/lib/tool-support.ts)) and before memory is read or written ([`memory-scope.ts`](../apps/web/agent/lib/memory-scope.ts));
- before posting a reply or a failure notice, and before `send_file` or a Doc PDF goes out;
- before a scheduled result is posted: the task must have been made in this chat, and its creator must still be linked through it ([scheduled-tasks.md](scheduled-tasks.md#delivery)).

A failed check stops the action, and nothing is sent to the chat.

### Replies, files and approvals

- **Delivery.** A sent iMessage cannot grow, so each reply is posted once when the turn completes, with a typing indicator while it runs. Messages that arrive while a turn is running are queued, then answered together in the next reply. Headings, tables and code blocks do not render as such, and the agent writes short replies for a phone. How bold and italics are sent depends on the provider ([Providers](#providers)).
- **Approvals.** There are no buttons, and tapbacks do not answer them. Approvals and questions are posted as numbered options and answered by typing a number or a word; batch approvals take a selection such as `1,3`, ALL or NONE ([`typed-approvals.ts`](../apps/web/agent/lib/typed-approvals.ts), shared with WhatsApp).
- **Files in.** Attachments reach the model with the message ([Providers](#providers) says how each is downloaded). The model sees PNG, JPEG, GIF and WebP images up to 3 MiB, and PDFs; of any other file it gets only the sandbox path. That includes HEIC, the format of most iPhone camera photos, which no sandbox tool can decode yet. `save_attachment` is WhatsApp-only, so an iMessage attachment cannot be saved to `inbox/` and voice notes are not transcribed.
- **Files out.** `send_file` and `export_doc_pdf` send the file to the member's chat as an attachment, up to 25 MB.
- **Scheduled tasks.** Tasks created in an iMessage chat deliver to that chat. The console's task form does not offer iMessage as a destination.
- **Connectors.** Waka cannot start a connector sign-in from the iMessage chat. When an account is missing, Waka tells the member to connect it on the **Integrations** page.

### Cleanup

Chat SDK state is stored under the key prefix `imessage:<line>`, where the line is the number, or the Photon project ID on shared lines. Unlinking (in **Chat apps**) deletes the link and the chat's state, including its thread history. A database trigger in the [`imessage_binding` migration](../packages/db/drizzle/20261215204303_imessage_binding/) deletes the thread history whenever a link is deleted, moves to another member or changes chat, so removing the member (which deletes the link) clears it too. Deleting the account or the team also clears the remaining `chat_state_*` rows of the member's iMessage chat ([`deletion.ts`](../packages/db/src/deletion.ts)).

### Limits

- 1:1 chats only; group chats are ignored.
- 120 characters for a link message; 25 MB per file sent.
- No web sign-in with iMessage.
- One provider per deployment.
- Linq's guidance is that a line is meant for conversations; a line that mostly sends messages nobody replied to can be flagged. Linq's free shared line is meant for receiving messages and allows only a few contacts. Photon's [deliverability guidance](https://photon.codes/docs/best-practices/imessage-deliverability) is the same: let people text first, avoid bursts and do not message people cold.
- On Photon shared lines, the admin adds each member to the Photon project; Waka does not do it. Photon's plans cap the number of people (25 on Free and 100 on Pro as of December 2026, per [Photon's pricing](https://photon.codes/pricing)).
- Not supported on Photon: group chats, SMS and RCS, polls and message effects, the project's other platforms (WhatsApp, Telegram, email, voice), and adding members to Photon automatically.

## Slack

The deployment hosts one shared Slack app. Team admins connect their workspace with **Add to Slack** on **Chat apps**. Each Slack workspace can connect to one OpenWaka team. Each installation's bot token is encrypted in Postgres. [Slack setup](deploy/self-host-on-vercel.md#slack)

- **Webhook.** `POST /eve/v1/slack` requires a valid Slack v0 signature from the deployment app, with a five-minute timestamp window. This includes the URL verification challenge. Events and button interactions are routed to the matching workspace. Signed requests without a matching installation are acknowledged and dropped. [Webhook verification](../apps/web/agent/lib/slack-webhook.ts)
- **Install.** An admin opens `GET /api/orgs/{orgId}/channels/slack/install` in their browser. Slack redirects to `/api/slack/oauth/callback`, which verifies the initiating admin and returns to `/channels?slack=<result>`. Reinstalling into the same workspace refreshes the saved token. [OAuth flow](../apps/web/lib/api/slack-oauth.ts)
- **Disconnect.** An admin can disconnect and Waka attempts to uninstall the app from that workspace. A signed uninstall or bot-token revocation event, or a Slack API response that reports revoked credentials, also clears the connection. Slack auto-members stay on the OpenWaka team.

### Identity

[Sender resolution](../apps/web/agent/lib/slack-member.ts) uses Slack's `users.info` API (`users:read` and `users:read.email`) and caches sender profiles for five minutes. A unique case-insensitive match on a verified email uses the existing account if it belongs to the connected team. Otherwise, for a full workspace member, the first DM or @mention creates a regular team membership for that Slack identity, including when the email is absent, ambiguous, or belongs to an account outside the team. Slack guests (`is_restricted` or `is_ultra_restricted`) without such a match get no membership, and one created for a guest earlier is no longer used. Removal or departure blocks future automatic joins for that team until explicit readmission. The auto-member has a reserved email address and can use Slack immediately. [Team membership](auth-and-teams.md#teams)

Slack bot accounts, deleted users and strangers cannot start a turn. By default people from other workspaces cannot start one either. Waka replies to a refused DM directly. By default, a refused @mention gets an ephemeral reply in the team's reply language. With [`slack-external-ux`](observability.md#feature-flags) enabled for the team, Waka explains the restriction publicly in the thread. [The first refusal](../apps/web/agent/lib/slack-thread-cache.ts) atomically claims a ten-minute window per organization, channel and thread in `chat_state_cache`. During that window, further refusals are ephemeral to each sender. Replies without a mention and button presses from them are dropped silently.

### Chats

A verified one-to-one Slack DM can use the sender’s personal and team resources. A public or private channel or group DM with verified internal listeners can use team files, connections, scheduled tasks, Docs, MCP servers and skills. Personal resources, including checking or linking the sender’s Telegram account, require a direct chat. By default Slack Connect rooms, rooms containing guests and rooms whose audience cannot be verified cannot read existing team or personal resources. Verified members can create new Docs for review in these rooms. Scheduled tasks recheck the room before dispatch and delivery. [Audience resolution](../apps/web/agent/lib/chat-audience.ts)

Waka responds to DMs, to @mentions in channels it has joined, and to replies without a mention in threads it follows.

#### Slack Connect permissions

With [`slack-external-permissions`](observability.md#feature-flags) enabled, admins use [GET and PATCH](../apps/web/app/api/orgs/%5BorgId%5D/channels/slack/channels/route.ts) at `/api/orgs/{orgId}/channels/slack/channels`. GET lists joined, active public and private channels, external first, across up to ten pages. PATCH saves the workspace switch and channel policies together. Disconnect or token revocation clears the policies. With the flag off, both methods return 404 to admins and stored settings have no effect.

- Verified Slack Connect channels can use team tools, connectors, files and skills. Interactive turns can read and write organization and channel memory. Personal resources require a verified DM. Turning off `allowExternalChannels` pauses Waka in external channels. Unverified rooms never gain team access.
- [Channel policies](../apps/web/lib/slack-channel-policy.ts) default to member requests only and DM preview for both thread replies and scheduled posts. Admins can choose automatic posting independently for each. Preview sends the requester a DM with the destination and thread link when available.
- Allowing external requests forces automatic thread replies. Verified humans from another workspace can @mention Waka. Each requester gets a separate thread session without a user, membership or console login. Requests use the host team’s credits. Paused mentions receive a private notice before dispatch.
- External requesters can answer questions and approve their own actions. Waka checks the installation, channel, policy and Slack identity again on submission. DM review cards remain limited to the internal requester. External users can publish team Docs and manage [team tasks in the channel](scheduled-tasks.md#how-a-run-executes). Only workspace members can trigger replies without a mention.

#### Thread behavior

- **Channel context.** After authorization, a new top-level @mention can include up to 20 channel messages from the preceding 24 hours (8,000 characters). This also applies to authorized Slack Connect participants. Replies, edits and DMs skip this lookup. If Slack denies the request, times out or rate-limits it, the turn continues without that context.
- **Earlier discussions.** Interactive channel turns can [read history](../apps/web/agent/lib/slack-channel-history.ts) in the channel bound to the signed Slack session. The tool reads up to 50 messages (20 by default, 12,000 characters total). It accepts an exclusive `beforeTs` for channel history or a root `threadTs` for a thread. Both paths label messages as untrusted background. Only the current verified sender can give instructions or approvals.

- **Following a thread.** Waka follows a thread while it has posted there within the last 7 days: a reply (posted or streamed), its channel greeting, a scheduled task's result or a file it shared. Each post extends the 7 days, and a later @mention that Waka answers starts following again. The time of Waka's latest post per installation, channel and thread root is kept in `chat_state_cache` apart from the thread cache's 50 messages, so a busy thread does not push it out; it is written when Slack accepts the post and from Slack's echo of it, only moves forward, expires 7 days after the post and is cleared with the thread cache on disconnect. A Waka post already in the thread cache from before also counts ([`followsSlackThread`](../apps/web/agent/lib/slack-follow.ts), [`recordWakaSlackPost`](../apps/web/agent/lib/slack-thread-cache.ts)). Edits of Waka's messages, other apps' bots and people's messages do not extend it. [Access notices](../apps/web/agent/lib/slack-refusal.ts) never start or extend following, even when Slack echoes them or returns them in thread history.
- **Replies without a mention.** In a followed thread, a reply from someone who resolves to a full workspace member of the team, without creating one, starts a turn as that member, in that member's own session for the thread and billed like any turn. The turn is quiet: no status until a tool runs, and with guidance that says only that the reply has no Slack @mention: answer when it is meant for Waka, whether it names Waka in plain text or asks without a name, and call `no_reply` when people are talking to each other, which posts nothing (the reply's model call is still billed). Guests, workspace members not yet on the team (no member is created), bots, top-level channel messages and replies in threads Waka does not follow are dropped silently, with no ephemeral notice. A reply from a member whose own session in that thread has a turn running or a request open (an approval, a question, a sign-in) is also dropped: a message from that person would steer the turn and withdraw the open request, so the card stays and still works; an @mention from them still reaches Waka. A failed or cancelled reply turn posts no notice and clears any status it showed. Edits reach a thread only where the editing member already has a session, and pass the same checks. Mentions and DMs keep their handlers and notices ([`followThread`](../apps/web/agent/channels/slack.ts)).
- **Channel greeting.** When Waka itself is added to a public or private channel (`member_joined_channel`), it posts one fixed greeting: what it can do and how to reach it, in the team's reply language (English when none is set). It calls no model and charges nothing. Slack's redeliveries (`x-slack-retry-num`) are skipped; another member joining, a DM or a group DM posts nothing. The greeting's thread is followed like any thread Waka posted in ([`greetJoinedChannel`](../apps/web/agent/lib/slack-follow.ts)).

When a member asks a follow-up in a thread, [the Slack channel](../apps/web/agent/channels/slack.ts) loads earlier messages from that thread, including Waka’s replies and messages that did not mention it. To avoid Slack's `conversations.replies` rate limits during active thread conversations, [the thread cache](../apps/web/agent/lib/slack-thread-cache.ts) records inbound message events and Waka's own replies in `chat_state_cache` (up to 50 recent messages per thread, cleared immediately on disconnect or uninstall) and serves repeat thread-history reads locally, falling back to Slack's API only to hydrate threads that started before Waka joined. If Slack denies or rate-limits an uncached read, Waka still processes the incoming message with the context already in that member’s session.

### Replies, files and approvals

- **Delivery.** Verified internal conversations use Eve's thread renderer. Scheduled runs recheck the recipient before posting. Unless automatic posting is enabled for a verified Slack Connect channel, in shared rooms, rooms with guests or an unverified audience, interactive turns show only Slack’s native working status publicly. Tool prompts, credit notices and failures are requester-only. A failed DM triggers a private notice in the thread.
- **External review.** [The review handler](../apps/web/agent/lib/slack-external-review.ts) sends the full reply in Markdown chunks, links to new Docs and native file previews to the requester's DM using their Slack user ID. It keeps the draft, destination and preview IDs in `chat_state_cache`, with temporary file bytes outside the workspace mounts. The buttons expire after 24 hours. The next review or action in the workspace clears expired entries. [The webhook](../apps/web/agent/channels/slack.ts) verifies the signature and acknowledges before background work. Both buttons check the original installation, requester and live membership, then atomically consume the review. By default, the approval button says **Post here** and the card skips destination lookups. With [`slack-external-ux`](observability.md#feature-flags) enabled for the team or requester, the button names the channel when `conversations.info` returns a name, falling back to **Post to thread**. The notice links to the original thread when `chat.getPermalink` succeeds. Approval always posts to the stored thread. **Reject** discards the draft. Both clean up the DM and staged files. A failure before any delivery restores the review for manual retry until its original expiry. Partial delivery prompts a private warning and never replays the draft.
- **New Docs in preview mode.** [`publish_doc`](../apps/web/agent/tools/docs.ts) creates a team-only Doc. The DM warns that approval makes every new Doc public to anyone with the link. Waka adds any missing links to both the preview and the reply, including when the turn has no final text. Approval changes visibility before posting. With a [separate public Doc origin](architecture.md#published-docs), DM previews use the app host. Approval switches both inline and appended Doc links to the public host for the channel post. If a change or the first post fails, Waka tries to restore team access only. Rejection, cancellation, failed turns or previews, expiry and account or team deletion discard unapproved Docs and their files. Successful posts keep the public Docs.
- **Agent sessions and stop.** The [Slack app manifest](deploy/slack-app-manifest.yaml) configures Slack's Agent messaging experience (`features.agent_view` with `features.app_home.agent_tasks_enabled: false` and the `agent_session_stopped` event). For non-scheduled, non-follow turns, [the Slack channel](../apps/web/agent/channels/slack.ts) mirrors thread session status through [`agents.sessions.setStatus`](../apps/web/agent/lib/slack-agent-session.ts) (`processing` on turn start plus `agents.sessions.rename` for a short opening DM title, `suspended` while waiting for an approval, question or sign-in, `processing` when resumed, and `active` when the turn settles or ends). Status updates are best-effort: failures or unsupported apps/workspaces are logged without blocking replies. When Slack delivers a signed `agent_session_stopped` event (skipping `x-slack-retry-num` redeliveries), Waka resolves an existing team member without creating one, cancels only that member's session for the thread, and resets the thread's agent status to `active` when their turn was cancelled or in a DM.
- **Approvals and sign-in.** In rooms requiring reply review, [the Slack channel](../apps/web/agent/channels/slack.ts) sends approvals, questions and sign-in cards to the requester’s DM without a public waiting message. Buttons resume the requester’s original thread session. Approving a tool still leaves the final reply subject to review. If Eve’s `conversations.open` lacks `im:write`, Waka posts to the user ID with `chat:write` and uses the returned DM channel for updates and rollback. Other rooms keep approvals in the thread and sign-in cards private. [Sign-in delivery](integrations.md)
- **Files.** Waka uploads workspace files and exported Doc PDFs to verified Slack threads. External rooms without team access and unverified rooms can only stage files from the [temporary working directory](agent.md#files-and-sandbox) for private review. [`send_file`](../apps/web/agent/tools/send_file.ts) rechecks the audience after reading and stops if the directory no longer matches. A completed turn with files alone still gets a review. Failed and cancelled turns discard staged files. Reviews use the existing `chat:write` and `files:write` scopes.
- **Scheduled tasks.** Tasks created in Slack deliver to the same thread or DM ([scheduled-tasks.md](scheduled-tasks.md#delivery)).
- **Limits.** [External request limits](#slack-connect-permissions) apply only to opted-in Slack Connect channels.

## Chat apps page

**Chat apps** (`/channels`) is where members link their accounts and admins see what is configured. [Next.js redirects](../apps/web/next.config.ts) send old `/bots` links to `/channels` with HTTP 308 and all query parameters before the workbench renders. Source: [`channels/page.tsx`](../apps/web/app/%28app%29/%28workbench%29/channels/page.tsx), [`components/bots-view.tsx`](../apps/web/components/bots-view.tsx), [`components/channel-card.tsx`](../apps/web/components/channel-card.tsx).

- **Which apps are on offer.** WhatsApp, Telegram and iMessage are decided from the environment by [`configuredChatApps()`](../apps/web/lib/chat-apps.ts): WhatsApp when all five `WHATSAPP_*` variables are set, Telegram when `TELEGRAM_BOT_TOKEN` is set, iMessage when one provider's required variables are set and the other's are not ([iMessage](#imessage)). Slack is available when all three [Slack variables](deploy/env.md#slack) are set.
- **Groups.** **Personal chat apps** lists configured WhatsApp, Telegram and iMessage for members to link their accounts. **Team chat apps** lists Slack when configured. **Not set up** lists apps missing deployment configuration. Empty groups are hidden.
- **Not configured.** Admins see "Not set up" with one plain-language line on what the app gives the team (no variable names) and a **Setup guide** link to the matching section of [self-host-on-vercel.md](deploy/self-host-on-vercel.md), which has the technical steps; members see "Not available yet — ask your admin".
- **WhatsApp card**. Shows connected or not, with a **Link WhatsApp** dialog: the `wa.me` button, a QR code, a countdown for the code, and unlink. Once linked (and eligible for AI chat), the card shows a primary **Open chat** link (`https://wa.me/<number>`) alongside **Manage**. `/channels?connect=whatsapp` opens the dialog directly, which is where unlinked-sender replies and the Chat page hint send people. A collapsible note lists the AI regions unless the region restriction is off.
- **Telegram card.** **Link Telegram** issues the code, **Open Telegram** opens the bot, and the card polls until the link lands; once linked, the card shows a primary **Open chat** link (`https://t.me/<username>`) alongside **Unlink**. For admins, loading the status also registers the webhook.
- **iMessage card.** **Link iMessage** opens a dialog that issues one code like `IMSG-7K2M-Q9XD-4T6W-8HPN` (valid 10 minutes, stored only as a hash) and shows it three ways: an **Open Messages** button (`sms:<line>?&body=<code>`, which opens Messages on iPhone and Mac and the SMS app on Android), a QR code of the same link for a phone, and the code with a copy button and the line number for people who type it. On Photon shared lines, where the deployment has no number of its own, the dialog shows only the code with a copy button and asks the member to text it from iMessage to the number their admin gave them. Waka answers the code by asking the sender to confirm the team; the link lands when they reply YES. The dialog polls every 2.5 seconds and on window focus, counts down the code and offers a new one once it expires. Once linked, the card shows the linked number or Apple ID email, an **Open chat** link (`sms:<line>`, absent on Photon shared lines) and **Unlink**, which asks first because unlinking also deletes that chat's history with Waka. [`imessage-link-row.tsx`](../apps/web/components/imessage-link-row.tsx)
- **Slack card.** Each team can see its connected workspace, connection date and how members reach Waka. Once connected, every member gets a primary **Open chat** link (`https://slack.com/app_redirect?app=<appId>&team=<slackTeamId>`); admins can also choose **Add to Slack** to install the app or **Disconnect** to remove it. [Slack card](../apps/web/components/bots-view.tsx)
- **AI readiness banner.** When the last model failure was a missing payment method or an unavailable model, the page says so and names the configured model.
- **APIs.** `GET /api/orgs/{orgId}/channels` (the caller's WhatsApp view including `openUrl`, [`lib/api/channels-api.ts`](../apps/web/lib/api/channels-api.ts), parsed by [`lib/channel-view.ts`](../apps/web/lib/channel-view.ts)); `GET`, `POST`, `DELETE /api/orgs/{orgId}/channels/whatsapp`, `/channels/telegram` and `/channels/imessage` for the caller's own link and `openUrl` ([`lib/api/whatsapp-binding.ts`](../apps/web/lib/api/whatsapp-binding.ts), [`lib/telegram-bot.ts`](../apps/web/lib/telegram-bot.ts), [`lib/api/imessage-binding.ts`](../apps/web/lib/api/imessage-binding.ts)); the iMessage status also carries `available`, `phoneNumber` (null on Photon shared lines, whose link code also comes without `link`, `qrImage` and `phoneNumber`) and the linked `handle`, which only its own member sees. Everyone manages only their own link. Slack status uses `GET /api/orgs/{orgId}/channels/slack` and returns `{ configured, connected, workspaceName, connectedAt, canManage, installUrl, openUrl, allowExternalChannels, externalPermissionsEnabled }`. Only admins of a team with Slack configured on the deployment receive an install URL; every member receives `openUrl` when connected. Admins can `DELETE` the connection and receive the same status shape. [Connection route](../apps/web/app/api/orgs/%5BorgId%5D/channels/slack/route.ts)
- **Who has linked.** The Members page shows, for each member, whether they linked WhatsApp, Telegram and iMessage (yes or no only) via `GET /api/orgs/{orgId}/members/chat-apps` ([`lib/member-chat-apps.ts`](../apps/web/lib/member-chat-apps.ts)). Slack auto-members are labeled Slack below their name.
