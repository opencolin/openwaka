# Observability

OpenWaka writes agent lifecycle events to its server logs by default. The web app can also export traces and key event logs over OpenTelemetry, send product analytics to PostHog, report real-user performance to Vercel Speed Insights, and publish a Google Search Console verification tag. All four are off until their variables are set. Variable details are in [Environment variables](deploy/env.md#observability-and-analytics). [Privacy and telemetry](privacy.md) lists everything a deployment sends and to whom.

| Signal | Source | Off by default |
| --- | --- | --- |
| Agent lifecycle logs | [Eve instrumentation](../apps/web/agent/instrumentation/telemetry.ts) | No |
| Agent traces and web searches | [OpenTelemetry agent traces](../apps/web/agent/instrumentation/traces.ts) | Yes |
| Request traces | [instrumentation.ts](../apps/web/instrumentation.ts), [telemetry.ts](../apps/web/lib/telemetry.ts) | Yes |
| Event logs for alerts | [event-log.ts](../apps/web/lib/event-log.ts) | Yes |
| Alert metrics | [event-metrics.ts](../apps/web/lib/event-metrics.ts) | Yes |
| Product analytics | [lib/analytics](../apps/web/lib/analytics/) | Yes |
| Advertising attribution (Meta Pixel) | [meta-pixel.ts](../apps/web/lib/analytics/meta-pixel.ts), [html-document.tsx](../apps/web/components/html-document.tsx) | Yes |
| Real-user performance | [root-document.tsx](../apps/web/components/root-document.tsx) | Yes |
| Search metadata | [root-document.tsx](../apps/web/components/root-document.tsx), [robots.ts](../apps/web/app/robots.ts), [sitemap.ts](../apps/web/app/sitemap.ts) | Verification tag only |

When billing is on, model cost per turn is recorded for credits by [credits.ts](../apps/web/agent/hooks/credits.ts) (see [Billing](billing.md)).

## Feature flags

[Server-side flags](../apps/web/lib/feature-flags.ts) use their code defaults without configuration. To enable Vercel Flags, set the server-only `FLAGS` SDK key or connection string in the environment running Eve. The client evaluates rules locally with evaluation metrics disabled. An error or a wait over 500 ms returns the flag's default.

For a self-hosted deployment or local override, set `WAKA_FLAG_<NAME>` using the uppercase flag key with punctuation replaced by underscores. A nonempty override takes precedence over Vercel. Use `1`, `true`, `on` or `*` to enable, `0`, `false` or `off` to disable, or a comma-separated list of exact team IDs, user IDs or case-insensitive email addresses. Only matching entities supplied by the caller qualify.

The [Slack Connect permissions](channels.md#slack-connect-permissions) flag `slack-external-permissions` defaults to off. It uses only `team.id`. Set `WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS` to a team ID for local testing.

The [Slack external UX](channels.md#identity) flag `slack-external-ux` defaults to off. To try it for one team, target its OpenWaka `team.id` in Vercel Flags or set `WAKA_FLAG_SLACK_EXTERNAL_UX=org_beta_1` with your team ID. Refusals supply only `team.id`. Review cards also supply the requester's OpenWaka `user.id`. Neither passes email.

## Agent lifecycle logs

Eve writes one JSON line to the server console when an operation settles. Search for its `event` name and filter by `sessionId` or `turnId` to follow a turn across calls. The logger runs in every environment with no collector, credentials, database writes or network requests. Set `WAKA_AGENT_TELEMETRY=0` or `false` to disable it. The switch ignores case and surrounding whitespace.

Every record includes `event`, `sessionId` and Eve’s `outcome`. It also includes `turnId` when Eve associates the operation with a turn and `durationMs` when the matching start was observed. Duration measures elapsed wall-clock time, including any approval wait.

| Event | Operation | Additional fields |
| --- | --- | --- |
| `waka.agent.turn` | One agent turn | None |
| `waka.agent.tool` | One tool, skill, agent or control call | `tool` and `kind` from the request. A failure can include a recognized `errorType` code. |
| `waka.agent.model` | One provider call | On completion, a recognized `finishReason` and finite numeric `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens` (prompt-cache reads and writes), `costUsd`, when supplied. Zero values are preserved. |

Eve supplies the capability name and kind only at the start of a call. If that state is missing, the tool record still reports the outcome. Eve can copy a tool argument into the capability name, so the logger keeps known OpenWaka and Eve names and uses the capability kind for other names, including custom skills and MCP tools.

The [instrumentation](../apps/web/agent/instrumentation/telemetry.ts) declines inputs and outputs for every audience. The [log formatter](../apps/web/agent/lib/agent-telemetry.ts) selects fields individually. These logs never include conversation text, prompts, tool arguments, results, labels, error messages or provider metadata. This logger requests no AI SDK content capture and sets no Workflow retention policy. Opt-in [agent tracing](#agent-traces) has its own content policy and can run alongside it.

## OpenTelemetry traces

`register()` in [instrumentation.ts](../apps/web/instrumentation.ts) runs once per Next.js runtime (Node and Edge). It first validates the billing settings, then registers `@vercel/otel` only when an export destination exists.

Export turns on when any of these is set, unless it is switched off:

| Condition | Effect |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Export on. |
| `VERCEL_OTEL_ENDPOINTS` (set by a Vercel observability integration) | Export on. |
| `OTEL_SDK_DISABLED=true` or `OTEL_TRACES_EXPORTER=none` | Export off, overriding the above. |

With none of them set nothing is registered. The destination, headers and protocol come from the standard `OTEL_EXPORTER_OTLP_*` variables, or from the Vercel integration. Only traces are exported: the spans Next.js and `@vercel/otel` create for requests.

| Setting | Value |
| --- | --- |
| Service name | `OTEL_SERVICE_NAME`, default `waka-web` |
| `deployment.environment.name` | `VERCEL_ENV`, else `NODE_ENV`, else `development` |

### URL redaction before export

When a web span ends, [`stripQuerySpanProcessor`](../apps/web/lib/telemetry.ts) removes query strings and fragments from `http.target`, `http.url`, `url.full`, `url.path`, `next.rsc.url` and URLs in span and event names, `next.span_name` and `resource.name`. It deletes `url.query` from span and event attributes. In other text attributes and status messages it removes queries from credential-bearing links.

Join tokens, invitation IDs, sealed connect tokens, shared document IDs and Telegram bot tokens in API and file download paths are replaced with placeholders. The rest of the path stays visible, including the action or Telegram API method.

[telemetry.test.ts](../apps/web/lib/telemetry.test.ts) covers exporter activation and URL redaction. The e2e stack points the exporter at a local collector ([fake-otlp.mjs](../scripts/e2e/fake-otlp.mjs)).

## Event logs

[`logEvent`](../apps/web/lib/event-log.ts) exports a few key events as OpenTelemetry log records over OTLP/HTTP (protobuf), so a collector such as Grafana Loki can alert on failure counts and ratios.

| Condition | Effect |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` (records go to `<url>/v1/logs`) or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | Event logs on. |
| `OTEL_SDK_DISABLED=true` or `OTEL_LOGS_EXPORTER=none` | Event logs off, overriding the above. |

`VERCEL_OTEL_ENDPOINTS` and the traces endpoint carry traces only and don't turn event logs on. The [Eve alert hook](../apps/web/agent/hooks/event-log.ts) subscribes to turn outcomes for logs, model usage for metrics, and failed model attempts for either signal. It registers no handlers when both signals are off. Eve discovers hook subscriptions at build time. Configure the destinations for both build and runtime, then redeploy after changing them. Headers come from `OTEL_EXPORTER_OTLP_HEADERS`. The resource carries the same `service.name` and `deployment.environment.name` as traces; set `OTEL_SERVICE_NAME` to tell deployments apart.

Both the Next.js web app and the separately built Eve service emit events. The logger provider is created on the first event in each Node process and never on Edge. On Vercel each event flushes its batch right away, and `waitUntil` keeps the function alive until the export settles. A long-lived server exports on the batch timer (one second). Export failures are swallowed and never affect a turn, a reply or a webhook.

Each record's body and `eventName` are the event name. Attributes are an allowlist; strings are trimmed and cut to 64 characters (`detail` 100, `route_path` 128), booleans are kept, and anything else is dropped. Records never include message content, user text, tokens, emails or secrets.

| Event | Severity | Emitted by | Attributes besides `event` |
| --- | --- | --- | --- |
| `turn.completed` | INFO | A turn settles `completed` ([turn-events.ts](../apps/web/agent/lib/turn-events.ts)) | `org_id`, `platform`, `trigger`, `duration_ms` (only when the turn started on the same instance), `reason` when the turn has no reply text: `no_reply` when the model called `no_reply`, else `empty_reply` (the person saw nothing) |
| `turn.failed` | ERROR | A turn settles `failed` (`reason` is Eve's error code, or `unknown`), or the [credits hook](../apps/web/agent/hooks/credits.ts) cancels it (`reason: credits_exhausted`) | `org_id`, `platform`, `trigger`, `reason` |
| `agent.report` | WARN | A scheduled run reports a partial or blocked result via `report_problem` ([report_problem.ts](../apps/web/agent/tools/report_problem.ts)) | `org_id`, `platform`, `trigger`, `reason` (`missing_tool`, `account_expired`, `source_unavailable`, `instruction_unclear` or `other`) |
| `channel.send_failed` | ERROR | A final WhatsApp, Telegram or Slack reply fails after its retry, an iMessage reply fails (it is not retried) ([final-reply.ts](../apps/web/agent/lib/final-reply.ts)), a Meta WhatsApp status webhook reports `failed` ([whatsapp-delivery-diagnostics.ts](../apps/web/agent/lib/whatsapp-delivery-diagnostics.ts)), or the iMessage provider reports a message as failed (`message.failed`) | `platform`, `reason` (HTTP status, `network` or `send_error`; `meta_<code>` or `meta_unknown` for async WhatsApp webhook failures with PII-free `detail` carrying the sanitized error summary and recipient `country`/`len`/`has9` traits; `linq_<code>` or `photon_<code>` for iMessage) |
| `webhook.failed` | ERROR | A WhatsApp, Telegram, iMessage or Slack webhook answers 5xx or throws ([`withWebhookEvent`](../apps/web/lib/event-log.ts)) | `platform`, `reason` (`http_<status>` or `exception`) |
| `channel.health` | INFO when `ok`, else ERROR | The [channel health schedule](../apps/web/agent/schedules/channel-health.ts) probes each configured chat channel ([channel-health.ts](../apps/web/agent/lib/channel-health.ts)) | `platform`, `ok` (boolean), `reason` when not ok; WhatsApp adds Meta's `status` and `quality`; iMessage reports `token_invalid`, `line_missing`, `unexpected_response`, `provider_conflict` or `http_<status>`; Telegram `webhook_error` adds `detail`; Slack adds `org_id` and `channel_id` (the internal connection ID) |
| `http.failed` | ERROR | A Next.js render, route handler, server action or proxy throws (`onRequestError` in [instrumentation.ts](../apps/web/instrumentation.ts)) | `route_type`, `route_path` (the route file pattern, such as `/api/teams/[id]/route`), `method` |
| `billing.failed` | ERROR | Stripe webhook rejects the request or processing fails (`webhook_error`), a failed subscription renewal is still open (`stripe_invoice_failed`), an automatic purchase fails or its card needs action (`auto_top_up_failed`), or a turn charge cannot be recorded (`credit_charge_failed`) | `reason`, internal `org_id` when known |
| `email.send_failed` | ERROR | [Resend delivery](../apps/web/lib/email.ts) receives an unsuccessful response or the send request throws | `reason` (`http_<status>`, `network`, `timeout`) |
| `sandbox.failed` | ERROR | Workspace image preparation, session open or workspace mounting fails | `reason` (`prepare_failed`, `open_failed`, `mount_failed`), internal `org_id` when known |
| `storage.failed` | ERROR | An [S3 workspace store operation](../apps/web/lib/api/blob-runtime.ts) fails, including memory reads and writes | `reason` (`read_failed`, `write_failed`), internal `org_id` when supplied by the caller |
| `upstream.failed` | ERROR | OOMOL action or catalog calls, AIsa HTTP requests, or individual items in an AIsa batch report provider failures | `provider` (`oomol`, `aisa`), `reason` (`auth`, `quota`, `rate_limit`, `timeout`, `network`, `server_error`), internal `org_id` when known |
| `model.failed` | ERROR | Eve retries a failed attempt or settles a model run as failed | `reason` (`rate_limit`, `timeout`, `server_error`, `error`), `org_id`, `platform`, `trigger` when available |

These six events accept only their listed dimensions and reason codes. Missing objects, expected storage version conflicts, missing user connections and ordinary input validation errors do not generate provider alerts. A credit-balance cancellation emits only the existing turn failure.

`platform` is `web`, `whatsapp`, `telegram`, `imessage` or `slack`; `trigger` is `message` or `scheduled`. Other cancelled turns log nothing. Web chat replies stream in the HTTP response and have no separate send to fail. Failure ratio: `turn.failed / (turn.failed + turn.completed)`.

For [Brazilian mobile numbers](channels.md#replies-files-and-approvals), `channel.send_failed` with `meta_131026` still records the failed attempt even if a retry succeeds. The console logs `WhatsApp Brazil ninth-digit fallback accepted` when Meta accepts the retry and warns on rejection or transport failure. These diagnostics omit phone numbers and message content. Only a subsequent status confirms the route.

### Channel health

The schedule runs on the [reminder cadence](scheduled-tasks.md) (every minute outside Vercel and on Vercel Pro or Enterprise, every 15 minutes otherwise) and logs one `channel.health` and records the [alert metrics](#alert-metrics) per configured channel; unconfigured channels record nothing. Each request times out after 10 seconds; a timeout or network error is `reason: exception` and never fails the schedule.

| Channel | Probe | `reason` when not ok |
| --- | --- | --- |
| WhatsApp (deployment number) | Graph API `GET /{phone-number-id}?fields=status,quality_rating,…` with the adapter's API version | `token_invalid` (HTTP 401 or Graph error 190), `number_status_<STATUS>` (status other than `CONNECTED`), `quality_RED`, `http_<status>` |
| Telegram (deployment bot) | `getMe`, then `getWebhookInfo` | `token_invalid`, `webhook_missing` (no URL, or not this deployment's `/eve/v1/telegram`), `webhook_error` (Telegram's last delivery error is under 5 minutes old; `detail` is its message, cut to 100 characters with tokens removed), `webhook_backlog` (over 20 pending updates), `http_<status>` |
| iMessage (Linq line) | Linq `GET /v3/phone_numbers` with `LINQ_API_KEY` | `token_invalid` (HTTP 401 or 403), `line_missing` (`LINQ_PHONE_NUMBER` is not one of the account's lines), `http_<status>` |
| iMessage (Photon project) | `GET /v1/projects/{id}` with `PHOTON_API_KEY` | `token_invalid` (HTTP 401), `unexpected_response` (a reply of another shape), `http_<status>` |
| iMessage (contradicting variables) | None: Linq and Photon variables are both set, so the channel is off | `provider_conflict` |
| Slack (each team's connection) | `auth.test` | `token_invalid` (`invalid_auth`, `token_revoked` and similar), `api_<error>`, `http_<status>` |

`http.failed` reports thrown errors only: a handler that returns a 5xx response itself is not logged, and Eve routes (chat webhooks) use `webhook.failed` instead. Request paths, query strings, headers, bodies and error text are never logged.

[event-log.test.ts](../apps/web/lib/event-log.test.ts) covers the on/off rule, attribute sanitizing and the webhook wrapper; [channel-health.test.ts](../apps/web/agent/lib/channel-health.test.ts) covers the probes and the metrics; [turn-events.test.ts](../apps/web/agent/lib/turn-events.test.ts) covers the turn events.

## Alert metrics

[event-metrics.ts](../apps/web/lib/event-metrics.ts) exports alert metrics over OTLP/HTTP (protobuf) to the same collector as the event logs. Alert on these; the event logs are for finding out why.

| Condition | Effect |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` (points go to `<url>/v1/metrics`) or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | Metrics on. |
| `OTEL_SDK_DISABLED=true` or `OTEL_METRICS_EXPORTER=none` | Metrics off, overriding the above. |

| Metric (Prometheus name) | Type | Labels | Recorded by |
| --- | --- | --- | --- |
| `openwaka.channel.up` (`openwaka_channel_up`) | Gauge, 1 or 0 | `platform`, `channel_id` (Slack only) | Each [channel health](#channel-health) check |
| `openwaka.channel.health_checks` (`openwaka_channel_health_checks_total`) | Counter | `platform`, `ok`, `reason` (when not ok) | Each channel health check |
| `openwaka.http.failed` (`openwaka_http_failed_total`) | Counter | `route_type`, `method` | `onRequestError` in [instrumentation.ts](../apps/web/instrumentation.ts) |
| `openwaka.reminder.overdue` (`openwaka_reminder_overdue`) | Gauge | None | After successful dispatch, count active turn-mode reminders whose next slot is over five minutes late. The scheduler advances the slot before execution. A failed count omits the sample. |
| `openwaka.reminder.cron_up` (`openwaka_reminder_cron_up`) | Gauge, 1 or 0 | None | Each [reminder tick](../apps/web/agent/schedules/reminders.ts) records 1 on success or 0 when the tick throws. The overdue query runs only with metrics enabled. |
| `openwaka.model.cost_usd` (`openwaka_model_cost_usd_total`) | Counter | None | Each Eve model `usage.recorded` event adds its positive finite USD cost before billing markup. |
| `openwaka.model.failed` (`openwaka_model_failed_total`) | Counter | `reason` | One per failed model attempt, with the same reason codes as `model.failed`. |

The meter provider is created on the first point in each Node process and never on Edge. Counters are cumulative (the exporter's default, `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` overrides it), which Prometheus ingests without a delta-to-cumulative step. Each gauge is exported only in the collection after an observation ([`freshGauges`](../apps/web/lib/event-metrics.ts)): a cumulative gauge would repeat its last value from a warm instance after the schedule stopped, hiding a missing heartbeat. Every process gets its own `service.instance.id`, so counters from concurrent serverless instances stay separate series (Prometheus `instance` label) instead of looking like resets; aggregate over `instance` in queries. Points export every 60 seconds in a long-lived server. Both schedules flush at the end of a tick. On Vercel, `onRequestError` flushes before returning and model observations use `waitUntil` for the flush. For a missing reminder heartbeat, use a window longer than the deployment's [schedule cadence and jitter](scheduled-tasks.md#how-runs-are-triggered). Export failures are swallowed.

## Partner attribution (Dub)

[Setup, failure recovery and staging checks](deploy/dub.md) cover the Better Auth signup hook and the Stripe connection. In Dub, follow the original click to the referred user's customer, its one `Sign Up` lead after their first eligible team, and then to Stripe sales. The public application goes to Dub Partners directly. Applying to the program, opening a calculator and signing in again produce no customer leads. PostHog payment events are independent.

## Product analytics (PostHog)

PostHog measures the public website, the sign-up funnel, and what teams do next: connect chat apps and connectors, schedule tasks and pay. It needs a project key and an ingestion host (`https://us.i.posthog.com` or `https://eu.i.posthog.com`) for each SDK; with either missing that SDK does nothing. Use ingestion project keys, never personal API keys.

| SDK | Variables | Code |
| --- | --- | --- |
| Browser | `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` (inlined at build time) | [client.ts](../apps/web/lib/analytics/client.ts), started from [instrumentation-client.ts](../apps/web/instrumentation-client.ts) |
| Server | `POSTHOG_KEY`, `POSTHOG_HOST` | [server.ts](../apps/web/lib/analytics/server.ts) |

Use the same project for both so a visit and its conversions join up. Without a browser key and host, the SDK is not downloaded and sets no cookies or requests.

### Events

| Event | Sent by | Trigger |
| --- | --- | --- |
| `$pageview`, `$pageleave` | Browser | Page load and client navigation. |
| `waka_entry_clicked` | Browser | A public landing-page entry button. Properties: `signed_in`, `placement` (`navigation`, `hero`, `use_cases`, `getting_started`, `bottom`, `pricing`), `destination` (the link’s first page, such as `/chat` or `/login`). Signed-out clicks include `post_login_destination` for the intended page after sign-in. Both use page categories without prompts, query strings or fragments. |
| `waka_signed_up` | Server | A web user is created. Sets the person property `email`. The event UUID is also `event_id`, `method` is `google`, `aisa`, `email_otp`, `password` or `other`, and the timestamp is the account creation time. See [Google Ads](#google-ads-attribution) and [Meta Ads](#meta-ads-attribution). |
| `waka_signed_in` | Server | A session is created, including OAuth. |
| `waka_team_created` | Server | A team is created, including the automatic first team. Properties: `org_id`. |
| `waka_member_invited` | Server | A team member sends an email invitation. Properties: `org_id`, `method` (`email`). |
| `waka_invite_accepted` | Server | A user joins a team via email invitation or shareable join link. Properties: `org_id`, `method` (`email` or `link`). |
| `waka_scheduled_task_created` | Server | A member creates a scheduled task on the web or in a chat. Properties: `org_id`, and `channel` (`web`, `slack`, `telegram`, `whatsapp` or `imessage`) when created in a chat. |
| `waka_channel_connected` | Server | An admin installs or reinstalls Slack for the team, or a member links their own Telegram, WhatsApp or iMessage account. Moving a linked account to another team counts as a new connection. Properties: `org_id`, `channel` (`slack`, `telegram`, `whatsapp` or `imessage`). |
| `waka_channel_disconnected` | Server | A working connection is removed: in the app, or for Slack also when the workspace uninstalls the app or revokes its token (attributed to the admin who installed it). Discarding an unused link code sends nothing. Properties: `org_id`, `channel`. |
| `waka_connector_connected` | Server | A connector account becomes usable: OAuth completes, or a key is accepted. Starting OAuth sends nothing. A custom MCP server counts when it is added, or when an admin authorizes it if it uses OAuth. Properties: `org_id`, `connector` (the catalog service ID, or `custom_mcp`), `auth` (`oauth`, `api_key`, `custom`, `headers` or `none`), `scope` (`team` or `personal`), `reconnect` (whether an existing account was signed in again). |
| `waka_connector_disconnected` | Server | A member disconnects a connector account on the web or in a chat, or an admin deletes a custom MCP server. Properties: `org_id`, `connector`. |
| `waka_payment_received` | Server | Stripe reports a paid invoice with an amount above zero ([payment-event.ts](../apps/web/lib/billing/payment-event.ts)). For new subscriptions and manual top-ups with attribution enabled, use the initiating team member from Stripe metadata. Otherwise use the earliest owner or, without one, the earliest admin. Properties: `org_id`, `kind` (`subscription_started`, `subscription_renewed`, `subscription_upgraded`, `top_up` or `auto_top_up`), `transaction_id` (Stripe invoice ID), `amount` and `value` (both in major units, such as 20 for $20), `currency` (Stripe spelling) and `currency_code` (uppercase). Later refunds are not subtracted. |
| `waka_deploy_clicked` | Server | A request to `/deploy`, the address behind the README's **Deploy with Vercel** button. See [Deploy clicks](#deploy-clicks). |

Every event carries `product: "waka"`. Server events also carry `source`: `web` for the web app, `agent` for something done in a chat, `slack` when Slack removed the connection, and `stripe` for payments. They run in Next.js `after` once the response is sent, or in the background in the Eve agent, with a 3-second request timeout and GeoIP disabled. New keyed events allow one SDK retry. Existing payment and sign-up delivery policies are unchanged. A delivery failure is logged and never fails the action it records.

Properties hold IDs, fixed names, amounts and the optional click data below. Account names, workspace names, phone numbers, custom MCP names and URLs, task text and credentials are never sent. The [payment handler](../apps/web/lib/billing/payment-event.ts) claims each invoice UUID atomically in `chat_state_cache` for 90 days before sending. Concurrent deliveries produce one request even when credits were already granted by the purchase API. The deterministic UUID and Stripe paid timestamp (invoice creation time if unavailable) stay the same across retries. A failed send is not replayed.

### Product event catalog

Product events use the existing PostHog settings, independently of agent tracing. [Client](../apps/web/lib/analytics/product-client.ts) and [server](../apps/web/lib/analytics/product-server.ts) use the same [property rules](../apps/web/lib/analytics/product-events.ts). Each event carrying a team ID includes `org_id` and the event-local PostHog group `$groups.team`. The SDK receives the current account ID or, for unattended events, a team identity with person processing disabled. Anonymous browser activity stays anonymous until identification. Account and team deletion submissions use a fresh random identity without a team or profile.

Use one event per observed action. The registry accepts only enumerated strings, flags, counts up to one million and durations up to seven days in milliseconds. In particular, a missing reason stays absent. Server clients are shared by configuration and retry policy. Where available, a business key generates a stable event UUID and the original event time is retained. Delivery remains best effort. Unkeyed retries and events with no stable timestamp cannot guarantee deduplication across workers.

For active user turns, filter `waka_turn_finished` to `trigger=message`. Report scheduled runs and introductions separately. A cancelled turn does not prove the user pressed Stop, and a finished turn cannot count submissions that never reached a turn. Count confirmed platform handoffs separately from human views. Do not add diagnostic traces to the product count. The existing `waka_scheduled_task_created` event also carries schedule, frequency, visibility, context, budget and entry categories.

| Event | Trigger and limits | Allowed fields |
| --- | --- | --- |
| `waka_sign_in_started` | Password submit (including registration), validated first code request, or OAuth initiation. Entry is login, email invitation, or reusable link. | `method`, `entry_point`, `intent` |
| `waka_sign_in_failed` | Browser observes a rejected auth response or same-tab social error callback. Closed reasons only. Network loss or abandonment is not a proven rejection. | `method`, `stage`, `reason` |
| `waka_code_requested` | Sign-in and account email-change forms receive an accepted or rejected code-request response. Resend is explicit for sign-in. Acceptance does not prove delivery. Deletion codes are excluded. | `purpose`, `outcome`, `resend`, `reason` |
| `waka_onboarding_team_submitted` | Valid onboarding submission while the most recent account context shows zero teams. Includes web-only. Additional teams and unavailable account context are excluded. | `selected_channel` |
| `waka_team_creation_failed` | Named-team or automatic deep-link creation fails after the built-in slug retry. Browser observes the terminal response. Setting an already-created team active is a separate action. | `entry_point`, `reason` |
| `waka_join_link_opened` | A resolved invitation or reusable-link preview is rendered once per opening. Auth transitions on that page do not repeat the opening. Missing and expired previews are indistinguishable. | `method`, `link_state`, `signed_in` |
| `waka_join_failed` | Reusable-link service rejects a join or email acceptance returns an error to the browser. Existing-member and concurrent duplicate link joins are successful no-ops. Successful email and link acceptances reuse waka_invite_accepted. | `method`, `reason` |
| `waka_setup_destination_reached` | One same-tab sign-in attempt marker is consumed on arrival at the authenticated workbench or a ready invitation page. Knows the surface and presence of a chat prefill, never its text. Missing storage, closed tabs, and arrivals after 30 minutes are unobservable. | `intended_surface`, `actual_surface`, `restored` |
| `waka_setup_step_clicked` | Explicit step action: start linking an app, browse tools, run the example, open routines, or invite. Includes the number of visible completed steps. | `step`, `completed_count`, `channel` |
| `waka_setup_try_started` | Committed one-off task marked by the setup trial. Records saved channel and whether the default instruction was edited. Acceptance is independent of later execution. | `channel`, `edited` |
| `waka_setup_finished` | Finish action once per mounted team setup instance. Four-bit mask in displayed step order and count reflect the last loaded progress. Before progress loads both are unknown. | `completed_mask`, `completed_count` |
| `waka_starter_impression` | Chat recommendation button at least half in viewport for one continuous second while the document is visible. Count once per recommendation set and position per conversation mount. Only compiled managed template codes are eligible. | `surface`, `slot`, `template_code`, `source_kind`, `category` |
| `waka_starter_selected` | Chat starter populates the draft on explicit selection. Emits slot and allowlisted template code. A later send or task conversion is a separate observation. | `surface`, `slot`, `template_code`, `source_kind`, `category` |
| `waka_intro_rendered` | A successful live introduction request finishes and its assistant reply appears in the rendered conversation. Excludes initial history and unsuccessful streams. Tool counts are unavailable at render. | `surface` |
| `waka_playbook_started` | Public playbook launch to chat or login and enabled in-workbench playbook launch into chat. Counts the launch action, not the first user turn. | `category`, `signed_in`, `destination` |
| `waka_turn_finished` | One terminal Eve turn fact across all five channels. Includes the reply category, explicit silence, outcome, scheduled trigger and kind, and duration from retained timestamps. Delivery is measured separately. | `channel`, `chat_type`, `trigger`, `outcome`, `reply_kind`, `cancel_reason`, `has_attachment`, `duration_ms`, `tool_count`, `has_problem`, `schedule_trigger`, `schedule_kind` |
| `waka_reply_first_visible` | Foreground viewport intersection of the first readable bubble tied to a send in this mounted chat. Latency starts on submit. History from earlier visits and automatic introduction are excluded. | `elapsed_ms`, `streaming`, `reply_kind` |
| `waka_reply_delivery_finished` | Final adapter send settles after retries, including explicit Slack channel posts and approved teammate DMs. The event omits the destination and groups channel posts, DMs and replies together. Tracks partial sends when acknowledged chunks are observable. Slack records unconfirmed when the SDK returns without an observed post. This measures provider acceptance. | `channel`, `outcome`, `retry_count`, `part_count` |
| `waka_action_resumed` | Eve starts the call cleared by an interaction, or the connector action dispatches with its completed sign-in. Topping up credits alone does not resume a cancelled turn. | `channel`, `chat_type`, `trigger`, `resume_reason` |
| `waka_message_send_failed` | Web chat rolls back a user send without confirmed admission. On other channels Eve refuses or fails a channel message before it acquires a turn. Web admission status can be unknown. | `channel`, `chat_type`, `trigger`, `reason` |
| `waka_turn_steered` | A further authenticated human delivery containing input is consumed by the same turn. Consumption is stronger evidence than merely setting steer policy. | `channel`, `chat_type`, `trigger`, `merge_count` |
| `waka_follow_up_received` | Eve accepts an answer to an explicit question interaction. Ordinary consecutive messages are not labeled follow-ups. | `channel`, `chat_type`, `trigger`, `kind` |
| `waka_conversation_reset` | A successful Eve context clear actually selects an empty conversation. Only emitted where a channel supports the operation. | `channel`, `chat_type`, `trigger` |
| `waka_reply_stream_recovered` | Polling finds visible persisted reply content with the exact interrupted send ID prefix in the current web chat. Silent handling and unrelated replies do not count. | `recovery_method`, `delay_ms` |
| `waka_approval_requested` | An Eve approval or budget interaction opens, or Waka issues a private Slack external-post review. Reports batch size where the prompt is a structured batch. | `channel`, `chat_type`, `trigger`, `approval_kind`, `batch_size` |
| `waka_approval_resolved` | A persisted approval ends with an Eve outcome, or a private Slack review reaches a terminal decision. Wait time requires the opening on the same worker. For an accepted batch, the pinned selection supplies only its count at decision time, independently of subsequent delivery. Declining a batch records zero. Withdrawal has no selected count. Item indices and contents stay out of the event. | `channel`, `chat_type`, `trigger`, `wait_ms`, `selected_count`, `replaced`, `decision` |
| `waka_approval_presented` | Open approval controls intersect the foreground web viewport or a channel acknowledges posting its controls. No claim of external read receipts. | `channel`, `delivery_evidence` |
| `waka_approval_action_failed` | Waka rejects an incorrect responder, stale web or AIsa budget card, or an invalid connector batch selection. Attempts discarded upstream are unobservable. | `channel`, `chat_type`, `trigger`, `reason` |
| `waka_approval_policy_changed` | A conversation budget is committed through a confirmed card or explicit budget tool, granting future automatic spending. Slack preview/direct changes use waka_channel_policy_changed. | `channel`, `chat_type`, `trigger`, `scope`, `mode` |
| `waka_paid_call_quoted` | A fully priced AIsa quote and its approval or block decision are ready. Amounts use bands. Scheduling can prohibit a quote even when interactive approval is unavailable. | `cost_band`, `ceiling_known`, `requires_approval`, `blocked`, `budget_mode` |
| `waka_paid_call_finished` | A dispatched AIsa batch reaches settlement. The outcome reflects provider execution, including successful calls that returned no usable data. Unknown execution and unknown charge have separate signals. Confirmed zero cost is distinct from missing prices. | `cost_band`, `charge_known`, `approved`, `outcome` |
| `waka_policy_blocked` | Eve explicitly rejects a tool call by policy, or Slack denies admission under the external-workspace or membership rule. | `channel`, `chat_type`, `trigger`, `rule_class` |
| `waka_connection_started` | Issued member link codes, Slack/custom MCP/catalog OAuth starts and authorized credential submissions, with method and scope. Catalog OAuth and Telegram/Slack identify chat starts. WhatsApp chat handoffs use the console code issuer. | `kind`, `provider_class`, `method`, `scope`, `entry_point` |
| `waka_connection_failed` | Authorized setup failures and terminal OAuth or credential failures grouped by phase and reason. Pending polls, unauthorized requests and unattributable inbound codes are excluded. | `kind`, `provider_class`, `phase`, `reason` |
| `waka_connector_action_finished` | Each actual catalog provider action, including each dispatched approved batch item, records scope, operation class, duration and outcome. Uncertain writes are unknown. Excludes metadata, MCP probes, undispatched items and custom MCP protocol calls. | `provider_class`, `operation_class`, `scope`, `outcome`, `duration_ms` |
| `waka_connection_prompt_presented` | Web open sign-in card enters viewport, deduplicated by message in current browser document, or confirmed Telegram connector/Slack sign-in card post. Web card type is unspecified because its text contains only the service display name. | `kind`, `provider_class`, `source_surface` |
| `waka_connection_test_finished` | Explicit test or retest of a custom MCP endpoint after local access and URL checks, including OAuth refresh and retry as one outcome. Automatic detail-page probes are excluded. | `kind`, `auth_method`, `outcome`, `reason` |
| `waka_connection_reauth_required` | Catalog action transitions active account to expired, or token refresh drops an existing MCP grant under lock. Subsequent failures of an already-expired grant do not count. | `provider_class`, `reason`, `scope` |
| `waka_connection_scope_changed` | Catalog ownership changes after compare-and-set, and successful saves of external-channel eligibility on team connector accounts and custom MCP servers. | `kind`, `scope`, `external_access` |
| `waka_channel_policy_changed` | Committed Slack workspace external access, team-account setting saves and normalized per-channel policy changes. Includes console and assistant policy edits. | `channel`, `policy_kind`, `enabled`, `thread_reply`, `new_posts`, `external_prompt` |
| `waka_channel_access_refused` | Real non-edit Slack DM or mention refused by workspace policy or identity. PostHog UUID and timestamp group a team's refusals by reason, audience and UTC hour. Unknown/unlinked senders elsewhere are not assigned an organization. | `channel`, `reason`, `audience_class` |
| `waka_slack_thread_control` | Which controls do verified members use successfully? Count each saved mute or explicit reactivation once per Slack message, and each confirmed cancellation once per session and turn. The actor is the member who made the change in the connected team. Denials, idle stops, retries and expired mutes add no event. | `action` (mute, unmute, stop_text, stop_button) |
| `waka_channel_member_joined` | Slack auto-join after the placeholder's new membership transaction commits. Existing and concurrently-created memberships do not emit. | `channel`, `account_kind` |
| `waka_channel_welcome_sent` | Send success/failure for the actual post-link WhatsApp, Telegram, iMessage welcome or Slack bot-joined greeting. Suppressed sends and link confirmations with no welcome content are excluded. | `channel`, `trigger`, `outcome` |
| `waka_catalog_search_finished` | After 400 ms of stable nonempty query or category filter in the connector catalog, MCP list, skills gallery or skill tree. Only coarse result count and allowlisted category leave the browser. | `catalog`, `category`, `filter_kind`, `result_band` |
| `waka_catalog_item_opened` | In-app result navigation to a connector, MCP or skill detail or opening a different skill in the sidebar. Rank is a bucket, and service, skill and file names are excluded. | `catalog`, `entry_point`, `rank_band` |
| `waka_skill_selected` | A member accepts a slash suggestion or selects a skill starter, skill card or playbook prompt to use. Brand kit setup counts each click from Team settings (`team_settings`) for the current team. This measures intent, not completion. No skill names or prompt text. | `origin`, `source_kind` |
| `waka_skill_used` | First completed Eve load per skill per turn. The command-instruction dimension matches the generated instruction in current deliveries; managed names may be shadowed by a team package. | `invocation_mode`, `source_kind` |
| `waka_skill_import_finished` | Validated preview or confirmed ZIP, folder or GitHub package import. Includes handled input, source, size, storage and conflict failures. Intermediate GitHub directory listings are excluded. | `source_kind`, `stage`, `outcome`, `reason`, `action`, `file_count` |
| `waka_skill_state_changed` | Committed console toggles, saves, deletes and copies. Successful confirmed imports carry create/replace on their own event. Direct filesystem edits in agent chat are outside this signal. | `action`, `source_kind` |
| `waka_skill_exported` | Team or managed skill ZIP prepared for a successful export response; local save is unobserved. | `source_kind`, `format` |
| `waka_docs_search_finished` | Nonempty search settles in the open product Docs dialog or stays settled for 350 ms in the help center. Reports result-count band, surface and locale. | `result_band`, `locale`, `surface` |
| `waka_help_opened` | Explicit help-center article click or Slack DM help reply accepted by Slack. | `surface`, `channel` |
| `waka_upload_started` | Once for each file transfer attempt in web chat, including manual retry. Skipped or locally oversized files do not start a transfer. | `input_method`, `file_class`, `size_band` |
| `waka_upload_finished` | Browser observes final upload response, rejection or cancellation for each composer file attempt. Local size refusals are included. Multipart retries do not add outcomes. | `input_method`, `file_class`, `size_band`, `outcome`, `reason` |
| `waka_artifact_created` | First committed non-staged Doc snapshot; excludes subsequent versions and unapproved Slack drafts. Private web file writes do not distinguish initial creation from a repeat share. | `kind`, `visibility` |
| `waka_result_action` | Clipboard result for reply or Doc link, chat file download request, fetched Doc/attachment download or PDF export handed to browser, and scheduled CSV export. Local save is unobserved. | `action`, `object_kind`, `surface`, `evidence`, `outcome`, `row_count` |
| `waka_doc_opened` | Rendered snapshot sends readiness to its mounted reader, once per Doc opening. Skips isolated public-docs host to preserve cookie isolation. | `visibility`, `viewer_relation` |
| `waka_doc_visibility_changed` | Committed transition from the row-locked previous visibility; rename-only and repeated same-value writes excluded. | `from_scope`, `to_scope`, `actor_role` |
| `waka_doc_version_restored` | Confirmed restore committed a new immutable version through the Doc management API. | `source_surface` |
| `waka_file_preview_failed` | Inline chat image or video raises a load error, once per mounted media item and URL. Download link remains available. | `file_class`, `reason`, `fallback` |
| `waka_doc_access_failed` | Primary-host reader's active detail fetch failed, once per document/version navigation. Access-denied and missing share one category; background metadata refresh and isolated public host excluded. | `reason_class`, `surface` |
| `waka_schedule_form_opened` | List or detail create/edit/duplicate opener. Counts explicit opens only. | `entry_point`, `mode`, `prefilled` |
| `waka_schedule_save_failed` | Form submit validation or write rejection. Reports the first failing field or a fixed fallback. | `phase`, `reason`, `mode`, `schedule_kind` |
| `waka_scheduled_task_changed` | Post-commit web or chat edits including scheduled self-management. Compares locked state to written settings and excludes no-ops and repeated cancellations. | `action`, `change_group`, `frequency_band`, `channel` |
| `waka_scheduled_run_requested` | Accepted Run now that inserted a new manual occurrence. Reused or rejected requests are excluded. | `trigger`, `channel`, `context_mode` |
| `waka_scheduled_problem_reported` | Partial or blocked scheduled report. A completed recovery emits no problem event. Category and occurrence form the deduplication key. Description is excluded. | `problem_class`, `channel`, `trigger` |
| `waka_scheduled_delivery_changed` | WhatsApp closed-window rejection, reengagement, resend, notice failure and expiry. Repeated webhooks or sweeps without a state change are excluded. Provider acceptance does not confirm receipt. | `from_state`, `to_state`, `reason`, `channel`, `failure_notice` |
| `waka_scheduled_result_opened` | Explicitly open a nonempty Runs tab (selected or latest run) or click its delivered web-chat link. Automatic Run now navigation and polling excluded. | `entry_point`, `trigger`, `age_band` |
| `waka_invite_link_copied` | Clipboard write succeeds in Members for an individual invitation or reusable team link. No link or identifier is captured. | `link_kind` |
| `waka_invite_failed` | Batch request rejected or grouped failed rows per reason after the batch result. Resend errors observed at the Members form. Email delivery is best effort and creating an invitation is not proof of delivery. Existing successful invitations reuse waka_member_invited. | `method`, `reason`, `count` |
| `waka_membership_changed` | Committed remove, leave or role change, attributed to the affected member. Admin handoff comprises the actual promotion and demotion. A partial handoff reports only committed changes. | `action`, `account_kind`, `prior_role`, `next_role` |
| `waka_team_switched` | Explicit team switch succeeds in the switcher, account panel or picker. Automatic team activation after login, creation and joining are excluded. Document return does not expose the previous team. | `entry_point`, `team_count` |
| `waka_model_command` | Did a member choose a Web suggestion and did a command affect routing? The browser emits selected per insertion. The agent emits applied or ignored per command-bearing turn, keyed by session and turn. Actor and team follow the request. Conflicting commands have no selection outcome. Delivery uses `waka_reply_delivery_finished`. No message or model IDs. | `command`, `stage` |
| `waka_preference_changed` | Explicit account language/time-zone or team reply-language/time-zone save succeeds. Which team preferences do admins save? Each successful Team settings or approved chat save counts once per supplied field (`personality` or `workspaceInstructions`) for that admin and team, including repeats. Denied and failed attempts do not count. Model settings count each field saved by a member or team admin after commit, including repeated explicit saves. Slack channel settings count changed rows after commit. Only the scope and field category are sent. Initial default synchronization is excluded. No preference values are sent. | `scope`, `setting_class` |
| `waka_deletion_flow_started` | Aggregate-only confirmed account or team deletion submission, after identity or admin checks, with its returned coarse blocker. Excludes pre-submit blockers, preview reads, lock contention at initial acquisition and code requests. Counts separate submissions, not unique people or dialog openings. | `target_kind`, `blocker_class` |
| `waka_usage_read` | Does a member get a usable breakdown from Billing or chat? One event per authorized database read by that member and team (web or agent), including repeat requests and refreshes. Records requested range, team or self scope and loaded, empty or failed outcome. Does not measure whether the member saw a reply. | `scope`, `range`, `outcome` |
| `waka_starter_stage_unlocked` | A successful starter insert returns a row after commit, including concurrent Billing and agent checks. Stage and USD value band are recorded. Team stage can qualify through either membership or a paid plan. | `stage`, `amount_band` |
| `waka_credit_blocked` | The credit hook cancels a turn or AIsa rejects spend because the lease or balance cannot cover it. Keyed to the turn for retries. No event on low balance alone. | `channel`, `chat_type`, `trigger`, `reason` |
| `waka_credit_request_sent` | Each authenticated credit request records its settled mail or cooldown outcome. Sent means at least one admin delivery succeeded. | `outcome` |
| `waka_plan_selected` | Confirmation of a selected subscription, plan change, or credit pack in the billing dialog. Includes a price band in the quoted currency. | `kind`, `currency`, `amount_band` |
| `waka_checkout_started` | New usable Stripe subscription checkout, accepted card upgrade or newly created Pix upgrade invoice, or accepted manual top-up. Reusing an existing Pix invoice does not start another checkout. | `kind`, `currency` |
| `waka_checkout_failed` | The billing dialog reports a rejected or unavailable checkout/top-up response or a missing subscription checkout URL. Hosted cancellation is indistinguishable from other returns and is omitted. | `kind`, `phase`, `reason` |
| `waka_trial_state_changed` | Platform API committed a new trial or revoked its remaining grant. Natural expiry is time-based. A paid subscription preserves the trial credits and creates no trial transition. | `to_state` |
| `waka_subscription_changed` | Verified Stripe subscription creation, end, cancellation scheduling, restoration, price change, or status change. Updates require changed attributes. Prices are compared only when currency and comparable unit amounts are present. | `action`, `status` |
| `waka_payment_failed` | Verified Stripe invoice.payment_failed for a recognized invoice kind and a locally mapped Stripe customer. Records attempt band and uses Stripe event identity for redelivery. | `kind`, `attempt_band` |
| `waka_auto_top_up_changed` | A committed, changed admin settings save includes enabled status and the configured amount and threshold bands. Identical saves and repeated disable requests produce no event. | `enabled`, `threshold_band`, `amount_band`, `mode` |
| `waka_entitlement_applied` | The winner of a committed paid invoice grant or paid grace promotion reports entitlement kind. Includes a latency band when Stripe supplied a usable payment time. Includes direct and webhook fulfillment. | `kind`, `latency_band` |
| `waka_feature_exposed` | Emits after Slack confirms the interactive review update with the enabled permissions or UX variant. Flag lookups, legacy reviews and private replies without a review are excluded. | `experiment_code`, `variant`, `surface` |
| `waka_recovery_action_taken` | Explicit retry of a failed upload, document load, attachment listing or document download. Automatic transport retries are excluded. | `action`, `surface`, `failure_class` |

#### Derived and unavailable signals

Use a link's change or reconnect property for relinking. Derive setup milestones from successful actions and the finish mask. A Doc opened by another team member is evidence of shared use. A CSV export is a result action with `action=export_csv`. Scheduled outcomes are turns with `trigger=scheduled`. Use explicit cancellation causes for observed stops. No event is emitted for a nonexistent in-product rating or cross-platform migration. File sharing does not imply a newly created file. An invoice failure requires a confirmed provider event. Hosted checkout abandonment and natural trial expiry have no reliable action signal.

### Google Ads attribution

Set `WAKA_GOOGLE_ADS_ATTRIBUTION=1` and server PostHog credentials at build time and runtime. No Google Ads script runs. The [public site](../apps/web/components/landing/ad-consent.tsx) asks signed-out visitors arriving with a valid click whether to allow attribution. Only **Allow** writes a host-only, SameSite=Lax cookie scoped to `/api/auth` (Secure on HTTPS), so a Google or AIsa redirect can return to the same host. Declining clears that platform's pending click only. Do Not Track and Global Privacy Control suppress the prompt and attribution at sign-up. The browser SDK masks personal campaign parameters on Google and Meta click URLs and removes click fields from browser events. The landing request time in the browser is the best available approximation of the ad click time.

The [sign-up hook](../apps/web/lib/auth/auth.ts) sends one of `gclid`, `gbraid` or `wbraid` (in that order) and `click_time` (UTC ISO 8601) directly on the event. It saves the [attribution](../apps/web/lib/analytics/attribution.ts) against the new user ID in `chat_state_cache` until 90 days after landing. Expired entries are ignored and pruned on subsequent attributed sign-ups and payments. Account deletion removes the association. Signing in clears the pending cookie without changing an existing account's attribution.

For a [PostHog Google Ads destination](https://posthog.com/docs/data-pipelines/destinations/google-ads), use separate offline actions and filter on `product = waka` and a supported click ID **on the event**. Set the three click inputs to `{event.properties.gclid}`, `{event.properties.gbraid}` and `{event.properties.wbraid}`. Remove the destination's person-property defaults, including the email input, and keep the phone input empty. Map the event timestamp to conversion time. For registration use `waka_signed_up` and `event_id`. For purchases use `waka_payment_received` with `kind` in `subscription_started`, `top_up`, mapping `transaction_id`, `value` and `currency_code`. Only the buyer's own click qualifies. Organic events, payments without a known buyer, renewals, upgrades and automatic top-ups have no click properties. Do not enable forwarding for test projects.

### Meta Ads attribution

The [Meta Ads source](https://posthog.com/docs/data-pipelines/sources/meta-ads) imports spend and performance into PostHog. Select the ad account ID there, leave the platform attribution settings at their defaults and verify the account, currency, time zone and first `campaign_stats` sync. Use consistent UTM campaign tags on landing links for reporting. Connecting the source does not forward events to Meta.

Set `WAKA_META_ADS_ATTRIBUTION=1` with server PostHog credentials at build time and runtime. A single valid `fbclid` uses the same consent, privacy and 90-day retention rules as Google, with its own cookie and cache entry. Waka sends `fbc` (`fb.1.<landing milliseconds>.<original click ID>`) and `click_time` on the existing sign-up and eligible buyer payment events. This retention limit does not change Meta's attribution window. A `fbclid` by itself does not prove paid traffic.

Google click parameters take precedence on mixed links. Partner links do not trigger a Meta prompt. If both platforms have separate approved visits, the most recent valid landing wins at sign-up (Google on a tie). Signing in consumes both pending cookies. An event never carries both platforms' IDs. Disabling a channel stops attaching its click to payments without reassigning them.

For optional [Meta Ads Conversions](https://posthog.com/docs/data-pipelines/destinations/meta-ads), configure the Pixel/Dataset ID and access token in PostHog. Filter on `product = waka` and **event** `fbc` present. Set action source to `website` and map `{event.properties.fbc}` to user data `fbc` without hashing. Remove person-property defaults and never forward the whole payload. Use the event timestamp in Unix seconds and map:

| Waka event | Meta event | Event ID | Additional fields |
| --- | --- | --- | --- |
| `waka_signed_up` | `CompleteRegistration` | `event_id` | Use the same Pixel ID and event name as the browser for deduplication. |
| `waka_payment_received` with `kind` of `subscription_started` or `top_up` | `Purchase` | `transaction_id` | `value` and `currency_code` → `value` and `currency`. |

Use Meta Test Events to validate the destination before live delivery. The app does not send conversions directly to the Conversions API or confirm acceptance by Meta.

### Deploy clicks

`/deploy` ([route.ts](../apps/web/app/deploy/route.ts), [deploy-link.ts](../apps/web/lib/deploy-link.ts)) answers every request with a 302 to the Vercel clone URL in `VERCEL_DEPLOY_URL` and `Cache-Control: no-store`. After the response is sent it records `waka_deploy_clicked` with the server SDK. The redirect never waits for the event: without `POSTHOG_KEY` and `POSTHOG_HOST` (the usual self-hosted case) nothing is sent, and a failed or slow delivery (2-second timeout, no retry) is logged and dropped.

The event is personless (`process_person_profile: false`, a new distinct ID per click) and carries only these properties, each trimmed and cut to 64 characters, plus `product` and `source`:

| Property | Value |
| --- | --- |
| `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` | The query parameters of the same name, when present. |
| `referrer_host` | The host of the `Referer` header, without path or query. |

The route reads no cookies, IP address or user agent, and GeoIP is disabled. Links to `/deploy` use these `utm_source` values:

| `utm_source` | Where the link is posted |
| --- | --- |
| `github` | The repository README (`utm_medium=readme`; the Simplified Chinese, Brazilian Portuguese and German READMEs add `utm_content=zh-CN`, `utm_content=pt-BR` and `utm_content=de`) |
| `hn` | Hacker News |
| `x` | X |
| `reddit` | Reddit |
| `linkedin` | LinkedIn |
| `ph` | Product Hunt |
| `tabnews` | TabNews |
| `whatsapp` | WhatsApp |
| `youtube` | YouTube |

[deploy-link.test.ts](../apps/web/lib/deploy-link.test.ts) covers the redirect target, the captured properties, and the redirect when the key is missing or the capture throws or hangs.

### Identity

Before PostHog's first pageview the browser reads the current session ([browser-session.ts](../apps/web/lib/auth/browser-session.ts)). A signed-in visitor is identified by the internal user ID with their `email`; a signed-out session resets any identity left from a previous account. Anonymous visitors keep their anonymous ID, which links the visit to the server conversions. Names and session tokens are never sent. [analytics-identity.tsx](../apps/web/components/analytics-identity.tsx) keeps the identity current inside the signed-in app.

### Privacy rules

[privacy.ts](../apps/web/lib/analytics/privacy.ts) rewrites every outgoing browser event, including `$set` and `$set_once`:

- Autocapture, session recording, heatmaps, dead-click capture, performance capture, exception capture, surveys and feature-flag requests are disabled. Only the events above are sent. Profiles exist only for identified users.
- URLs lose query strings and fragments. Chat and setup retain the fixed categories `/chat` and `/setup`. Public landing pages keep their path (each language has its own); invitation, document, skill, conversation, bot, reminder and connector pages become `/<section>/[id]`; other unknown paths become `/other`.
- External referrers keep only their origin.
- Properties named like `title` or `search_keyword` are dropped. UTM properties are kept.

## Meta Pixel

`NEXT_PUBLIC_META_PIXEL_ID` is the numeric Pixel/Dataset ID, inlined at build time. Standalone, it mounts the base snippet in `<head>`, tracks App Router `PageView` transitions and fires `CompleteRegistration` once after public sign-up. With [Meta Ads attribution](#meta-ads-attribution) enabled, there is no automatic snippet or `<noscript>` beacon. Pixel starts only on **Allow** for Meta or on the return from a Meta-attributed sign-up. The client consumes the short-lived `waka_meta_reg` cookie once, passing the same `eventID` as the PostHog sign-up instead of a standalone flag.

No valid Pixel ID means no Pixel script, registration cookie or beacon. Published and private Docs (`/p/*`), 404 pages, and token-bearing routes (`/invite/*`, `/join/*`, `/connect/*`, `/connector/callback`, plus `/login?next=` targets pointing to them) never load the pixel or emit registration events. Redeploy after changing the variable.

## Real-user performance

`WAKA_SPEED_INSIGHTS=1` mounts `@vercel/speed-insights` on every page, so FCP, LCP, INP, CLS and TTFB appear in the Vercel dashboard by route and country. Any other value leaves it off and the script is never requested. Static pages read the variable at build time: redeploy after changing it. Billing follows your Vercel plan.

## Search metadata

- `GOOGLE_SITE_VERIFICATION` renders `<meta name="google-site-verification">` on every page. For a domain property in Search Console, verify with a DNS TXT record instead.
- [site.ts](../apps/web/lib/site.ts) uses the [configured public origin](deploy/env.md#auth-and-email) for canonical, Open Graph and `hreflang` URLs, structured data, the sitemap and `robots.txt`.
- [Public page metadata](../apps/web/i18n/metadata.ts) points Open Graph and X large cards to the same localized 1200 × 630 JPEG. Docs articles use the guide cover with the article’s own title and summary. A playbook’s optional `ogImage` takes precedence on both networks. A new playbook without artwork uses the playbook library cover. The former `/waka-og.png` URL redirects to the English homepage card. See [rendering share cards](../DESIGN.md#share-cards).
- [The sitemap](../apps/web/app/sitemap.ts) lists each published language version of every public marketing page, the Docs index and published articles, with `hreflang` alternates and `x-default`.
- On the app host, `/robots.txt` allows `/`, disallows `/api/`, and names the sitemap. On the [public Doc host](deploy/env.md#auth-and-email), the proxy disallows all crawling and omits the sitemap. The public reader on this host skips browser analytics, Speed Insights and the language cookie.
- The signed-in app, Docs pages and the 404 page send `noindex, nofollow`.

## Verification

`pnpm e2e web-analytics-seo --report` drives the real browser and Node SDKs against local collectors and checks identity linking, entry clicks, server conversions, sensitive-URL removal, metadata and the sitemap. See [Testing](testing.md).

## Agent traces

Set [`WAKA_AGENT_TRACES_ENDPOINT`](deploy/env.md#agent-traces) to an OTLP/HTTP traces endpoint to enable traces. The exporter sends standard OTLP JSON with OpenTelemetry GenAI attributes (`gen_ai.*`); the only vendor-named field is `posthog.distinct_id` (below), so any backend that accepts OTLP traces works. The hosted service sends them to PostHog AI observability, which reads `gen_ai.conversation.id` as the session. Each span also carries `session.id`, `user.id` (the internal user ID), `posthog.distinct_id` (the same ID, so PostHog links AI events to the person in product analytics; other backends keep it as a plain attribute) and plain `waka.*` attributes: `waka.channel`, `waka.trigger`, `waka.chat_type`, `waka.org_id`, `waka.member_id` and `waka.turn_id`. The agent trace endpoint is separate from `OTEL_EXPORTER_OTLP_*`, which carries the Next.js request traces, and only `WAKA_AGENT_TRACES_HEADERS` is sent with it. The default export records web searches for Web Chat, WhatsApp, Telegram and Slack, including private and group conversations. It includes operational fields such as IDs, channel, model, token usage, timings and status codes. It omits prompts, messages, replies, other tool payloads and error messages. A search query or source excerpt can itself contain personal information.

Set `WAKA_TRACE_CONTENT=full` to also export conversation content and tool inputs and outputs. Every other value, including an unset variable, selects search-only export. The exporter redacts Telegram bot tokens, bearer credentials, invitation and connect links, URL userinfo and credential-bearing queries and fragments in span attributes. Full-content export also scrubs span and event names, event attributes and status messages. Ordinary document and search links retain their parameters.

The [Eve capture policy](../apps/web/agent/instrumentation/otel.ts) records inputs and outputs locally within the runtime so the [agent trace exporter](../apps/web/agent/instrumentation/traces.ts) can extract search summaries. Both export modes use this capture policy. Agent Runs can show captured content, and the Vercel plan's Workflow retention applies. Each deployment uses its own environment and Git release. An Eve flush checkpoint waits at most 300 ms for this exporter. Spans are exported in batches of at most 64 with a two-second transport timeout, and a request body over 3.5 MB is split so it stays under receiver limits such as PostHog's 4 MB. The Next.js request exporter is configured independently.

Eve's built-in `web_search` runs at the provider: with a Gateway model and no `agent/tools/web_search.ts`, AI Gateway runs Parallel search inside the model call. The [span processor](../apps/web/agent/lib/agent-trace.ts) (`webSearchSummary`) replaces the raw search payload with a summary in the default export. The `execute_tool web_search` span's `gen_ai.tool.call.arguments` holds the `query` (Parallel's objective) and `queries`. Its `gen_ai.tool.call.result` holds up to 10 `sources`, each with a title, a redacted URL and an excerpt cut to 200 characters. The `chat` span that ran the search repeats these summaries as a list in `waka.web_search`. Use that list when the tool span is empty.

For score attribution, locate the `invoke_agent` root span by `gen_ai.conversation.id` and `waka.turn_id`, then use its recorded trace ID. Eve 1.6 can inherit a trace seed or a local parent on the first turn (for example, Web Chat's welcome turn). For an unseeded first turn with no local parent, its trace ID is the first 32 hexadecimal characters of SHA-256 of `session:<sessionId>`. Subsequent independent turns derive theirs from `turn:<idempotencyKey>`.

A generation containing provider-executed `web_search` calls can include several model passes and their combined input usage. With full-content tracing, to diagnose a jump after `aisa_run`, compare its serialized tool output with the [8,000-character projection threshold](agent.md#tools), then inspect the search calls inside the following generation. The Eve session checkpoint records each call's raw output and the owning model run. A model run owned by a compaction change accounts for the summary request. Gateway's generation ID joins the model run to the AI Gateway request log.

Product manual lookups emit `waka.manual.lookup` when agent telemetry is enabled. The event includes the action, validated shipped topic IDs, channel, audience and account status. It omits account names, capability results and user text.
