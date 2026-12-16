# Self-host on Vercel

OpenWaka runs in production on Vercel only. [Why Vercel only?](../../README.md#why-vercel-only-can-i-run-it-with-docker-or-on-a-vps) To try it on one machine without a Vercel account, [run it with Docker Compose](../../docker/README.md).

Enable Fluid Compute on the Vercel project. Eve's Workflow function requests the plan's maximum duration. Pro supports up to 800 seconds per step, about 13 minutes. [Vercel function duration limits](https://vercel.com/docs/functions/configuring-functions/duration)

## Deploy

1. Click **Deploy with Vercel** in the README. Choose your Vercel team and Git namespace. Provision Neon Postgres and Amazon S3 when prompted. Keep the Root Directory at `apps/web` and **Include files outside the root directory in the Build Step** enabled.
2. Wait for the build and open the project's production URL. Leave OIDC and system environment variables enabled. The integrations supply the database and storage environment variables. The build applies Drizzle migrations over Neon's direct URL and the app uses its pooled URL at runtime. Start with an empty database for a new installation.
3. Open **Sign in** and create your account. Password sign-up is available until you configure a Resend key. With a key, complete [email setup](#set-up-email) to receive codes. The first account becomes admin of the deployment's one team; people who sign up later without an invitation are asked for one ([one team per deployment](../auth-and-teams.md#one-team-per-deployment)). To bring someone into your team, use **Members → Invite people** or share the team join link. While email is unavailable, copy the invitation link and share it privately with the invitee. Team admins can upload a skill under **Skills**.
4. Give the Vercel team AI Gateway credits before you message the agent. Every model call goes through [Vercel AI Gateway](https://vercel.com/docs/ai-gateway); on Vercel the app authenticates with the project's OIDC token, so there is no API key to set. The model is `WAKA_MODEL`, an AI Gateway model ID (default `anthropic/claude-sonnet-5.5`). On a new Vercel account, open **AI Gateway** in the Vercel dashboard and add a payment card first: in our test on a new Hobby account, the agent could not reply until a card was added. Until then each chat reply is "Waka’s AI needs a payment method before it can reply. Ask your deployment admin to add one in Vercel AI Gateway." If the configured model is unavailable on your plan, the reply says so instead. In both cases **Chat apps** shows the same notice until a later turn succeeds ([turn-failure.ts](../../apps/web/agent/lib/turn-failure.ts), [ai-readiness.ts](../../apps/web/lib/ai-readiness.ts)).
5. Web chat at `/chat` works now. Follow [Connect WhatsApp](#connect-whatsapp), [Telegram](#telegram), [iMessage](#imessage) or [Slack](#slack) when you are ready.

On the Hobby plan, scheduled tasks are checked every 15 minutes instead of every minute (see [Environment variables](#environment-variables)).

### Recover an existing S3 connection

If Vercel created the bucket but reports “This project already has an existing environment variable with name AWS_REGION”, Neon has already supplied that name. Neon can also set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_ENDPOINT_URL_S3`.

In Vercel Storage, open the existing S3 bucket, connect it to the affected project and enter `WAKA` as the connection name. Confirm that the target environment has `WAKA_S3_BUCKET_NAME`, `WAKA_AWS_REGION` and `WAKA_AWS_ROLE_ARN`, then redeploy with the version that supports the prefix.

For a project running an older version, remove the Neon-supplied AWS variables listed above if nothing else uses them, reconnect the same S3 bucket without a prefix and redeploy. Keep Neon's database URLs in both cases.

## Set up email

Email is optional and needs a domain you own. Without it, people sign up and sign in with email and password, and admins share invite links themselves. To turn email on later, add **Resend** to your project from the [Vercel Marketplace](https://vercel.com/marketplace/resend) (it sets `RESEND_API_KEY`), then open Resend and verify a sending domain. For domains bought through Vercel, **Auto configure** adds the required DNS records. Configuring the key immediately enables email-code sign-in. Delivery starts once a verified domain is available. OpenWaka retries pending domain lookups after one minute. Existing password users can then sign in with a code sent to the same email address.

OpenWaka selects the first verified sending domain alphabetically. Set `RESEND_EMAIL_DOMAIN` to choose a specific verified domain or to use a sending-only key that cannot list domains. [Resend Marketplace setup](https://resend.com/docs/guides/vercel-marketplace-integration) · [API key permissions](https://resend.com/docs/api-reference/api-keys/create-api-key)

## Connect WhatsApp

1. Prepare a Meta app with WhatsApp Business Cloud API and a business phone number.
2. In the Vercel project's **Settings → Environment Variables**, add all five variables to the environment you are deploying.

   | Variable | Value |
   | --- | --- |
   | `WHATSAPP_PHONE_NUMBER_ID` | The Meta Cloud API phone number ID. |
   | `WHATSAPP_DISPLAY_NUMBER` | The business phone number with its country code. |
   | `WHATSAPP_ACCESS_TOKEN` | A Meta access token with `whatsapp_business_messaging` permission. |
   | `WHATSAPP_APP_SECRET` | The secret from Meta's **App settings → Basic**. |
   | `WHATSAPP_VERIFY_TOKEN` | A verification token you choose for the webhook. |

3. Redeploy. In Meta's **WhatsApp → Configuration**, append `/eve/v1/whatsapp` to your public app origin and enter the resulting URL. Use the value you chose for `WHATSAPP_VERIFY_TOKEN` and subscribe to the `messages` webhook field.
4. Each member can now select **Link WhatsApp** in **Chat apps** and send the provided code to the business number. The number serves all teams in the deployment.

### Scheduled task notices

In Meta's WhatsApp Manager, submit `scheduled_task_ready` under **Utility**. Use a body with one positional text variable and no header, footer, or buttons.

| Language code | Body |
| --- | --- |
| `en` | A new result is ready for your scheduled task "{{1}}". Reply to this message to see it. |
| `zh_CN` | 您的定时任务「{{1}}」有新结果。请回复此消息查看。 |
| `pt_BR` | Há um novo resultado para sua tarefa agendada "{{1}}". Responda a esta mensagem para vê-lo. |

Use `Daily inventory report` as the sample value for `{{1}}`. After Meta approves the template, set `WHATSAPP_SCHEDULED_TEMPLATE=scheduled_task_ready` and redeploy. Waka picks the member's account language and uses English when the language is unsupported or Meta reports that the localized template is missing. See [scheduled task delivery](../scheduled-tasks.md#delivery) for when Waka sends this notice.

### Where WhatsApp AI chat is available

By default, Waka answers only senders in the markets of Meta's WhatsApp AI provider terms: Brazil, Türkiye, and the EU and EEA countries (Austria, Belgium, Bulgaria, Croatia, Cyprus, Czechia, Denmark, Estonia, Finland, France, Germany, Greece, Hungary, Iceland, Ireland, Italy, Latvia, Liechtenstein, Lithuania, Luxembourg, Malta, the Netherlands, Norway, Poland, Portugal, Romania, Slovakia, Slovenia, Spain and Sweden). The country comes from the sender's phone number in Meta's signed webhook. A sender anywhere else gets a short notice that AI chat isn't available for their number, and no model turn runs. Any number can still be linked. The list is `AI_MARKETS` in [`packages/db/src/whatsapp.ts`](../../packages/db/src/whatsapp.ts).

| Variable | Effect |
| --- | --- |
| `WHATSAPP_AI_REGION_RESTRICTION` | Optional. `false` (any case) turns the restriction off: every linked number gets AI chat, and **Chat apps** stops showing the region note. Any other value, or leaving it unset, keeps the restriction on. |
| `WHATSAPP_AI_EXEMPT_ORGS` | Optional. Enter the organization IDs of teams whose linked members can use AI chat in any region, separated by commas. IDs must match exactly after trimming. Both phone numbers and Meta business-scoped usernames qualify. |

Check Meta's current terms before you widen access.

## Telegram

1. Open [BotFather](https://t.me/BotFather) in Telegram and send `/newbot`. Copy the bot token.
2. Set `TELEGRAM_BOT_TOKEN` for your deployment and redeploy. Use a separate bot for each environment because Telegram keeps one webhook per bot (see [development and production instances](env.md#development-and-production-instances)). The public deployment URL must be HTTPS and reachable by Telegram.
3. Open **Chat apps** as an admin. Waka gets the bot name with `getMe` and registers `/eve/v1/telegram` for messages and button presses. A member's first **Link Telegram** request also completes registration if needed. Waka caches successful registration and repeats the check on a new server instance. The webhook secret is derived from the bot token and the existing server secret. After rotating either, open **Chat apps** again.
4. Select **Link Telegram → Open Telegram**, then tap **Start** in the private chat before sending your first message.

Telegram supports private chats, inline approvals, and replies to scheduled tasks created in Telegram. Replies post after generation. `send_file` is available in WhatsApp.

## iMessage

Waka reaches iMessage through one hosted provider: [Linq](https://linqapp.com), an API for iMessage, RCS and SMS, or [Photon](https://photon.codes). Choose one; a deployment that has variables of both turns iMessage off. A deployment has one line or Photon project, and every team and member in the deployment texts Waka through it. Both providers deliver to the same webhook, `https://<your origin>/eve/v1/imessage`, which must be HTTPS.

### Linq

1. In Linq ([docs](https://docs.linqapp.com/channel/imessage)), get a line (a phone number) and an API token for your account.
2. Create a webhook subscription in Linq that sends `message.received` and `message.failed` to your public app origin followed by `/eve/v1/imessage`. With the [Linq CLI](https://www.npmjs.com/package/@linqapp/cli): `linq webhooks create --url https://<your origin>/eve/v1/imessage --events message.received,message.failed`. Keep the subscription's signing secret (`whsec_…`).
3. In the Vercel project's **Settings → Environment Variables**, add all three variables to the environment you are deploying, remove any `PHOTON_*` variables, then redeploy.

   | Variable | Value |
   | --- | --- |
   | `LINQ_PHONE_NUMBER` | The Linq line with its country code, such as `+14155550100`. |
   | `LINQ_API_KEY` | The Linq API token. |
   | `LINQ_WEBHOOK_SECRET` | The webhook subscription's signing secret. |

4. Open **Chat apps**. The iMessage card is listed under **Personal chat apps**. Select **Link iMessage**, text the code to the line, and reply YES when Waka asks which team to link. Then send a message.

### Photon

Waka works with Photon 2.0 projects (IDs start with `pho_prj_`), not with 1.0 (Spectrum) projects. Photon calls 2.0 a beta and recommends 1.0 for production, but has retired its Chat SDK adapter for 1.0.

On the Business plan the project has a dedicated line: set `PHOTON_PHONE_NUMBER`, and members text that number, as with Linq. On the Free and Pro plans it uses shared lines: leave `PHOTON_PHONE_NUMBER` unset. Photon then gives each person you add a number from its pool.

1. In the [Photon dashboard](https://app.beta.photon.codes), create a project and copy its ID. Under **API keys**, create a key with `project:read` and `project:write`.
2. Under **Webhooks**, add a destination for `https://<your origin>/eve/v1/imessage` with API version `2026-07-01` and the events `message.received` and `message.failed`. Copy its signing secret right away; Photon shows it once.
3. In the Vercel project's **Settings → Environment Variables**, add the variables to the environment you are deploying, remove any `LINQ_*` variables, then redeploy.

   | Variable | Value |
   | --- | --- |
   | `PHOTON_PROJECT_ID` | The project ID. |
   | `PHOTON_API_KEY` | The API key. |
   | `PHOTON_WEBHOOK_SECRET` | The webhook's signing secret. |
   | `PHOTON_PHONE_NUMBER` | Dedicated line only: the number with its country code, such as `+14155550100`. Leave it unset on shared lines. |

4. Shared lines only: add each member who will use Waka, with the phone number or Apple ID email their iMessage sends from, on the **iMessage** page. Give them the number Photon assigns them. Waka does not add anyone to Photon. Photon refuses to send to anyone else, so a sender you have not added gets no reply at all, not even the sign-in hint. If someone you added gets no reply, [debug.photon.codes](https://debug.photon.codes) shows which address their iMessage really sends from.
5. Open **Chat apps** and select **Link iMessage**. On a dedicated line the dialog works as with Linq. On shared lines it shows only the code: the member texts it from iMessage to the number Photon assigned them (step 4), then replies YES when Waka names the team.

### Check the setup

- `/eve/v1/imessage` answers 503 until one provider's variables are complete, and while variables of both Linq and Photon are set.
- A webhook that is not signed with the provider's secret gets 401. Linq and Photon both use [Standard Webhooks](https://www.standardwebhooks.com) headers.
- The [channel health](../observability.md#channel-health) check logs `channel.health` with `platform: imessage`: `token_invalid` when the provider rejects the credentials, `line_missing` when the Linq line is not one of the account's (Photon's number is not checked), `unexpected_response` when Photon answers in another shape, and `provider_conflict` when the variables contradict each other.
- A message that Linq or Photon could not deliver is logged as `channel.send_failed` with a `linq_<code>` or `photon_<code>` reason.

### What to know before you offer it

- **SMS senders can be forged.** Waka knows a member by the number a message comes from. iMessage authenticates that number and SMS does not. On Linq, Waka accepts SMS, so someone who knows a linked member's number can text Waka as that member, approve a pending action, or move the number to their own account. Replies still go to the real number. Offer a Linq line only where that risk is acceptable. On Photon, Waka ignores anything that did not come over iMessage.
- **One-to-one chats only.** Group chats are ignored.
- **Android phones** reach a Linq number over RCS or SMS. SMS loses formatting and is not end-to-end encrypted. On Photon, members need iMessage: a text that goes out as a green bubble gets no answer, and Waka logs that it ignored it.
- **Strangers.** A number that is not linked gets one short reply a day with a sign-in link, and no turn runs. On Photon shared lines, a number you have not added gets no reply.
- **Approvals are typed.** Members answer with a number or a word, as on WhatsApp.
- **Let members text first.** Providers can flag a line that mostly sends messages nobody answers ([Photon's guidance](https://photon.codes/docs/best-practices/imessage-deliverability)). Linq's free shared line allows only a few contacts, so give a team a dedicated line.
- **Photon's Free and Pro plans** cap the number of users at 25 and 100 as of December 2026 ([pricing](https://photon.codes/pricing)).
- **Changing the line or the provider** shows members as not connected until they text Waka through the new setup, which reconnects them without a new code. Tasks scheduled in the old chat stop and record `imessage_not_linked`; members ask for them again in the new chat.
- **iPhone photos.** A photo from the iPhone camera usually arrives as HEIC, which Waka cannot open yet. Screenshots, and photos sent as JPEG, work.
- **Checked live: Photon on shared lines.** A dedicated Photon line has run only against local stand-ins.

[iMessage](../channels.md#imessage) covers the identity checks, the limits and how the providers differ.

## Slack

1. In [Slack app settings](https://api.slack.com/apps), create one app for this deployment from the [Waka manifest](slack-app-manifest.yaml). Replace its OAuth redirect URL and both webhook URLs with your public HTTPS addresses.
2. Copy the **Client ID**, **Client Secret** and **Signing Secret** from **Basic Information** into the [Slack environment variables](env.md#slack) and redeploy. In Slack, verify the Events API request URL after the deployment has the signing secret.
3. In **Manage Distribution**, activate **Public Distribution** to let other workspaces install the app.
4. Team admins open **Chat apps**, choose **Add to Slack**, and approve the install for their workspace.

An app created from an older manifest also needs the `member_joined_channel` bot event under **Event Subscriptions** for the channel greeting. To enable Slack's Agent messaging experience (`AGENT` badge, starter prompts, and native stop button), add `features.agent_view`, set `features.app_home.agent_tasks_enabled: false`, and subscribe to `agent_session_stopped` from the [Waka manifest](slack-app-manifest.yaml). All of these use the existing scopes (`channels:read`, `groups:read`, `assistant:write`, and `chat:write`).

See [Slack](../channels.md#slack) for identity and delivery behavior.

## Environment variables

[Environment variables](env.md) lists every variable the code reads, with what it does and whether Vercel or local development needs it. The Neon and AWS integrations supply the database and storage variables; the channel sections above name the variables each one needs.

For additional Preview deployments, use a separate Neon branch and set `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, and `WAKA_PRODUCTION_DB_ENDPOINT` (the production endpoint ID) in the Preview environment. The build refuses to migrate a Preview database if the guard is missing or either connection points to the production endpoint. Use Preview-specific provider credentials.

Eve deploys a private Vercel Schedule that checks for due scheduled tasks every minute on Pro and Enterprise and every 15 minutes on Hobby (the plan is read from the Vercel OIDC token). It runs whether or not a chat app is configured, since web chat needs none. WhatsApp results outside Meta's 24-hour conversation window need the [scheduled task notice template](#scheduled-task-notices). See [Integrations](../integrations.md) for the optional OOMOL and AIsa keys.

## Run locally

Follow [Set up](../../CONTRIBUTING.md#set-up) in the contributing guide for prerequisites and `pnpm dev:all`. To run the steps by hand instead:

```bash
cp .env.example .env
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

In `.env`, set `BETTER_AUTH_SECRET` (the example `waka:waka` password is too short to derive one) and `WAKA_LOCAL_BLOB_DIR` to an absolute directory. To use a separate development bucket instead, set `S3_BUCKET_NAME`, `AWS_REGION` and AWS credentials.

Open <http://localhost:3000/login>. For testing with a development Meta app, set `BETTER_AUTH_URL` to a public HTTPS origin that forwards to the local app. Use development instances of every external service and never copy a production value into `.env` ([details](env.md#development-and-production-instances)). Use local mock services for automated verification.
