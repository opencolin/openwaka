# Environment variables

Every variable the code reads. The list is built from the source, not from [`.env.example`](../../.env.example).

- **Required** is one of: `Vercel` (the deployment fails or a feature is unusable without it; Vercel integrations supply most of these), `Local` (needed for local development), or `Optional`. The [Docker Compose stack](../../docker/README.md#configuration) reads the same variables from `docker/.env` and supplies the database, auth secret and storage values itself.
- Unless a row says otherwise, a value that is unset or whitespace-only counts as unset.
- Locally, `pnpm dev`, `pnpm build`, `pnpm start`, and `pnpm db:migrate` load the repository-root `.env` through [with-root-env.mjs](../../scripts/with-root-env.mjs). Variables already in the process environment win. `pnpm dev:all` creates `.env` from `.env.example` with a random `BETTER_AUTH_SECRET` when it is missing.
- `pnpm check:deploy-env` checks for `DATABASE_URL`. On Vercel it also checks for `DATABASE_URL_UNPOOLED` and the workspace bucket, region and role. The Vercel build runs this check automatically. The output lists key names only.

See [Self-host on Vercel](self-host-on-vercel.md) for the setup steps that use these variables.

## Development and production instances

- Every external service (Neon database, S3 bucket, Resend, Meta/WhatsApp app, Telegram bot, Linq line or Photon project, Slack app, Stripe, Dub, PostHog, OOMOL, OAuth apps) has a separate development instance. Local `.env` files use development instances only.
- Never copy a production value into a local `.env`. Automated tests and `pnpm e2e` refuse non-local databases and run against local fakes (see [Local development and tests](#local-development-and-tests)).
- Telegram keeps one webhook per bot, so each environment needs its own bot.
- Preview deployments use a separate Neon branch. The build ([vercel-build.mjs](../../scripts/vercel-build.mjs)) checks the environment and migrates only when `VERCEL_ENV` is `production` or `preview`, and for `preview` it requires `WAKA_PRODUCTION_DB_ENDPOINT` (the production Neon endpoint ID) and exits before migrating when it is missing or when `DATABASE_URL` or `DATABASE_URL_UNPOOLED` contains that endpoint ID. Give Preview its own provider credentials as well.

## Database

| Variable | Required | What it does |
| --- | --- | --- |
| `DATABASE_URL` | Vercel, Local | Application database URL. On Vercel, the Neon integration injects the pooled URL. Also the source of the derived secrets below (HKDF over the URL's username, password and database name) and the Postgres URL for the WhatsApp and web chat state. Locally, any PostgreSQL 16+ URL with a password, such as `postgresql://waka:waka@localhost:5432/waka`. |
| `DATABASE_URL_UNPOOLED` | Vercel | The Neon direct URL for the build's `pnpm db:migrate`. The migrator holds a session advisory lock on this connection. Local migrations fall back to `DATABASE_URL`. |
| `WAKA_PRODUCTION_DB_ENDPOINT` | Vercel (Preview only) | Production Neon endpoint ID. The Preview build refuses to run without it, or when either database URL contains it. Not read in Production or locally. |

## Auth and email

| Variable | Required | What it does |
| --- | --- | --- |
| `BETTER_AUTH_URL` | Optional | Public origin of the app. Used for OAuth callbacks, webhook and chat reply links, and [search metadata](../observability.md#search-metadata). When unset, Production uses `VERCEL_PROJECT_PRODUCTION_URL` and Preview uses `VERCEL_BRANCH_URL`, with `VERCEL_URL` as a fallback. Without a configured origin, auth defaults to `http://localhost:$PORT` (port 3000 by default) and search metadata defaults to `https://openwaka.com`. Set the origin at build time for prerendered pages. Set it locally to a public HTTPS origin when a development Meta, Slack or Telegram app must reach the local server. |
| `WAKA_PARTNER_APPLICATION_URL` | Optional | The [partner page](../../apps/web/app/(landing)/[locale]/experts/page.tsx) links to the [OpenWaka channel](https://partners.dub.co/openwaka/channel) by default. To override it, supply an HTTPS program URL on `partners.dub.co` at build time. An explicitly empty or invalid value hides the route, navigation and sitemap entries. |
| `DUB_API_KEY` | Optional | Server secret for [partner attribution](dub.md). Set at build and runtime. Use a staging key for testing. Without it the public application link still works, but the browser script, signup plugin and Stripe attribution are off. Connect the corresponding Stripe account in Dub before enabling. |
| `DUB_REFERRAL_DOMAIN` | Optional | Dub short domain such as `go.example.com` for direct `?via=key` links. Allowlist the landing hostname in Dub and rebuild. Standard Dub redirects with `dub_id` work without this setting. |
| `WAKA_DOCS_PUBLIC_ORIGIN` | Optional | Separate origin for anonymous [public Docs](../architecture.md#published-docs). Route both domains to this deployment and set the app origin explicitly. For hosted OpenWaka use `BETTER_AUTH_URL=https://openwaka.com` and `WAKA_DOCS_PUBLIC_ORIGIN=https://openwaka.ai`. Set these at build time and runtime, including the agent. Use a domain outside the app cookie scope and configure your reverse proxy to overwrite `X-Forwarded-Host` with the original host. |
| `NEXT_PUBLIC_WAKA_DOCS_PUBLIC_ORIGIN` | Optional | Public build-time value for the same origin. The server setting takes precedence and the app passes the resolved origin to the browser. Only the origin is used. Leave both settings empty for single-domain hosting. A matching app host (including port) also keeps single-domain behavior. |
| `BETTER_AUTH_SECRET` | Optional | Session and token signing secret. When unset it is derived from the `DATABASE_URL` password if that has at least 12 characters (a managed database such as Neon generates one); otherwise auth fails to start, so set it whenever the password is short or chosen by hand. Rotating the database password signs everyone out when the secret is derived. Also keys the Telegram webhook secret, and the fallback for `CHANNEL_SECRET_KEY`. |
| `CHANNEL_SECRET_KEY` | Optional | At least 16 characters. Encrypts stored Slack bot tokens, custom-MCP-server headers and Slack and MCP OAuth state (AES-256-GCM). Resolution order: `CHANNEL_SECRET_KEY`, then `BETTER_AUTH_SECRET`, then a key derived from the `DATABASE_URL` password (at least 12 characters). If you rely on the derived key, rotating the database password makes stored Slack and MCP credentials unreadable and teams must reauthorize or re-enter them. |
| `RESEND_API_KEY` | Optional | Resend key. Without a key, the console uses password sign-in, invitations are shared as links, and the sign-in code is written to the server log outside production. |
| `RESEND_EMAIL_DOMAIN` | Optional | Sending domain used for `noreply@<domain>`. When unset, OpenWaka asks Resend for verified domains (cached 5 minutes, or 1 minute while none is verified) and uses the first one alphabetically. Set it to pick a domain or to use a send-only key. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional | Both enable Google sign-in. Redirect URI: `{BETTER_AUTH_URL}/api/auth/callback/google`. |
| `AISA_OAUTH_CLIENT_ID`, `AISA_OAUTH_CLIENT_SECRET` | Optional | Both enable "Continue with AIsa account" sign-in. Redirect URI: `{BETTER_AUTH_URL}/api/auth/callback/aisa`. |
| `AISA_OAUTH_ISSUER` | Optional | OIDC issuer for the AIsa sign-in. Default `https://clerk.aisa.one`. |
| `WAKA_MULTI_TEAM` | Optional | Exactly `1` lets the deployment host more than one team, which [LICENSE](../../LICENSE) condition 1a allows only with a commercial license from AIPay, Inc. (dba AIsa). Anything else keeps one team: the first account creates it and later accounts join by invitation or join link. Read on each request ([team-limit.ts](../../apps/web/lib/auth/team-limit.ts)). |
| `WAKA_TERMS_URL`, `WAKA_PRIVACY_URL` | Optional | Your Terms of Service and Privacy Policy pages. The email sign-in form (code or password) on `/login`, `/invite/{id}` and `/join/{token}` ends with "By continuing, you agree to …", linking only the pages that are set (opened in a new tab). With neither set the sentence is not shown. Read on each request ([legal-links.ts](../../apps/web/lib/auth/legal-links.ts)). |

The first account creates the deployment's team. Later accounts join it through an invitation or join link; with `WAKA_MULTI_TEAM=1`, each self-registered account starts with its own team instead. [Auth and teams](../auth-and-teams.md#first-account-default-team-and-sign-ups)

## Model and agent

| Variable | Required | What it does |
| --- | --- | --- |
| `AI_GATEWAY_API_KEY` | Local | Vercel AI Gateway key for model calls. On Vercel the project's OIDC identity is used instead. Read by the AI SDK, not by repository code. |
| `WAKA_MODEL` | Optional | AI Gateway model ID, read at run time. Default `anthropic/claude-sonnet-5.5`; with `WAKA_MODEL_BASE_URL`, the model ID that endpoint serves. Also named in the readiness guidance shown in **Chat apps**. |
| `WAKA_MODEL_FAST` | Optional | AI Gateway ID for `!fast` when no workspace override is set. Defaults to `anthropic/claude-haiku-5.5`. |
| `WAKA_MODEL_DEEP` | Optional | AI Gateway ID for `!deep` when no workspace override is set. Defaults to `anthropic/claude-opus-5.5`. |
| `WAKA_MODEL_FAST_CONTEXT_TOKENS` | Optional | Positive integer context window for the deployment's fast model. Defaults to the Eve catalog. |
| `WAKA_MODEL_DEEP_CONTEXT_TOKENS` | Optional | Same for the deployment's deep model. If IDs coincide, the workspace window takes priority, then fast, then deep. |
| `WAKA_MODEL_BASE_URL` | Optional | Base URL of an OpenAI-compatible endpoint (`/chat/completions`, usage in streams) that serves `WAKA_MODEL` instead of the AI Gateway, for example `https://llm.example.com/v1`. An `http(s)` URL without credentials, query or fragment. Setting it disables [model selection](../agent.md#model-selection) and reply commands. It makes `WAKA_MODEL` and `WAKA_MODEL_CONTEXT_TOKENS` required and refuses `WAKA_BILLING=1`, because credits are charged from the cost only the AI Gateway reports. An invalid setting is reported with the variable's name, never its value ([model-endpoint.ts](../../apps/web/lib/model-endpoint.ts)): the app answers every request with HTTP 500, and the Docker Compose stack stops with exit code 78. Chat turns then need no `AI_GATEWAY_API_KEY`. Limits of your own endpoint: Eve's `web_search` is not offered (it needs an AI Gateway, OpenAI, Anthropic or Google model), `WAKA_SESSION_USD_LIMIT` and `WAKA_TURN_USD_LIMIT` never pause a turn because only the AI Gateway reports a cost (`WAKA_TURN_MINUTES_LIMIT` still applies), WhatsApp voice notes are still transcribed through the AI Gateway (`WAKA_TRANSCRIBE_MODEL`), and the model must support tool calls. |
| `WAKA_MODEL_API_KEY` | Optional | Bearer key sent to `WAKA_MODEL_BASE_URL`. Omit it for an endpoint without authentication. |
| `WAKA_MODEL_CONTEXT_TOKENS` | Optional | Context window of `WAKA_MODEL` in tokens, a positive decimal integer read at run time ([model-selection.ts](../../apps/web/agent/lib/model-selection.ts)). Eve reads the window from the AI Gateway model catalog recorded by `eve build` and fails every turn for a model that catalog does not list. Required with `WAKA_MODEL_BASE_URL`. Set this for a model published after the build, or when the build could not reach `ai-gateway.vercel.sh`. Unset or malformed keeps the catalog lookup. The build also reads it to convert `WAKA_COMPACTION_TOKENS`. |
| `WAKA_SESSION_USD_LIMIT` | Optional | First [session spend threshold](../../apps/web/agent/lib/session-usage.ts) in US dollars. Default `0` (off). A positive amount enables a continuation prompt based on cumulative model cost. After approval the threshold doubles past the approved total (for example, `20` asks at $20, $40, $80). Empty, negative or invalid values disable the check. Requires reported costs from AI Gateway. Redeploy after changing it. |
| `WAKA_TURN_USD_LIMIT` | Optional | [Per-turn model spend](../../apps/web/agent/lib/turn-limits.ts) in US dollars. Default `0` (off). A positive amount pauses the turn each time it spends that amount since starting or last approving continuation. Empty, negative or invalid values disable the check. Requires reported costs from AI Gateway. Redeploy after changing it. |
| `WAKA_TURN_MINUTES_LIMIT` | Optional | Minutes a turn can work since it started or a member last answered a prompt before Waka asks to continue. Default `15`, independent of both dollar checks. Set `0` to turn off the time check. Empty, negative or invalid values fall back to `15`. Redeploy after changing it. |
| `WAKA_AISA_TURN_USD_LIMIT` | Optional | AIsa data spend in US dollars that one chat turn or scheduled run may use without an approved budget ([aisa-limit.ts](../../apps/web/lib/aisa-limit.ts)). Default `0.30`. Above it, chat asks for approval and a scheduled run refuses the lookup. `0` does this for every paid lookup. An invalid value falls back to `0.30`. Redeploy after changing it. |
| `WAKA_COMPACTION_TOKENS` | Optional | Input target for [history compaction](../agent.md#history-compaction). The build uses `WAKA_MODEL_CONTEXT_TOKENS` or assumes a 1,000,000-token window. Unset, empty or invalid values default to 200,000 tokens on larger windows and Eve's 90% on windows of 200,000 or less. A positive decimal integer up to the window size overrides the target. Set `0` for Eve's 90% on any window. Rebuild after changing it. |
| `WAKA_TRANSCRIBE_MODEL` | Optional | AI Gateway model that transcribes WhatsApp voice notes. Default `openai/gpt-4o-mini-transcribe`. |

## Channels

### WhatsApp

WhatsApp is enabled only when all five Cloud API variables are set. See [Connect WhatsApp](self-host-on-vercel.md#connect-whatsapp).

| Variable | Required | What it does |
| --- | --- | --- |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional | Meta Cloud API phone number ID. |
| `WHATSAPP_DISPLAY_NUMBER` | Optional | The business number with its country code. Members link their own WhatsApp account to it. |
| `WHATSAPP_ACCESS_TOKEN` | Optional | Meta access token with `whatsapp_business_messaging` permission. |
| `WHATSAPP_APP_SECRET` | Optional | App secret from Meta's **App settings → Basic**; verifies webhook signatures. |
| `WHATSAPP_VERIFY_TOKEN` | Optional | Verification token you choose for the webhook. |
| `WHATSAPP_SCHEDULED_TEMPLATE` | Optional | Name of an approved Meta utility template for scheduled results outside the 24-hour window. See [template setup](self-host-on-vercel.md#scheduled-task-notices). |
| `WHATSAPP_AI_REGION_RESTRICTION` | Optional | Anything other than `false` (case-insensitive) restricts AI replies to senders from the countries listed in Meta's WhatsApp AI provider terms. `false` removes the restriction. |
| `WHATSAPP_AI_EXEMPT_ORGS` | Optional | Comma-separated organization IDs whose linked WhatsApp members can use AI chat in any region. IDs must match exactly after trimming. Empty entries are ignored. |

### iMessage

Messages go through one provider, [Linq](https://linqapp.com) or [Photon](https://photon.codes); the webhook is `POST /eve/v1/imessage` for either. The channel is off until one provider's required variables are set, and stays off while variables of both are set (channel health reports `provider_conflict`). See [iMessage](self-host-on-vercel.md#imessage).

For Linq, set `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET` and `LINQ_PHONE_NUMBER`. Subscribe the webhook to `message.received` and `message.failed`.

| Variable | Required | What it does |
| --- | --- | --- |
| `LINQ_API_KEY` | Optional | Linq partner API token; sends messages. |
| `LINQ_WEBHOOK_SECRET` | Optional | Signing secret of the Linq webhook subscription (`whsec_…`); verifies webhook signatures. |
| `LINQ_PHONE_NUMBER` | Optional | The Linq line with its country code. Members link their own number or Apple ID to it. Messages to other lines of the account are ignored. |
| `LINQ_API_BASE_URL` | Optional | Another Linq API endpoint. Local tests only. |

For Photon, set `PHOTON_PROJECT_ID`, `PHOTON_API_KEY` and `PHOTON_WEBHOOK_SECRET`. Add `PHOTON_PHONE_NUMBER` for a dedicated line.

| Variable | Required | What it does |
| --- | --- | --- |
| `PHOTON_PROJECT_ID` | Optional | Photon project ID. |
| `PHOTON_API_KEY` | Optional | Photon API key with `project:read` and `project:write`; sends messages. |
| `PHOTON_WEBHOOK_SECRET` | Optional | Signing secret of the Photon webhook; verifies webhook signatures. |
| `PHOTON_PHONE_NUMBER` | Optional | The project's dedicated line with its country code. Messages to other lines are ignored. Unset on shared lines: members get a link code without a number and text it to the number their admin gives them. |
| `PHOTON_API_BASE_URL` | Optional | Another Photon API endpoint. Local tests only. |

### Telegram

| Variable | Required | What it does |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | Optional | Bot token from BotFather. Enables Telegram. Opening **Chat apps** as an admin registers the `/eve/v1/telegram` webhook. The webhook secret is derived from the token and `BETTER_AUTH_SECRET` (or the database-derived secret); open **Chat apps** again after rotating either. |

### Slack

Set all three variables to enable installation of the deployment's shared app. See [Slack setup](self-host-on-vercel.md#slack).

| Variable | Required | What it does |
| --- | --- | --- |
| `SLACK_CLIENT_ID` | For Slack | Client ID from Basic Information. Identifies the app during installation. |
| `SLACK_CLIENT_SECRET` | For Slack | Client secret from Basic Information. Authenticates the OAuth code exchange and uninstall. |
| `SLACK_SIGNING_SECRET` | For Slack | Signing secret from Basic Information. Verifies all Slack webhook requests. |
| `SLACK_MARKETPLACE_APPROVED` | Optional | Set to `1` or `true` only after Slack Marketplace approval. Unlisted apps on `WAKA_MULTI_TEAM=1` deployments read channel history once per workspace per minute, up to 15 messages. Approved and single-team internal apps default to 20, maximum 50. |

### Reminder cadence

No variable controls it. The private reminder schedule runs every minute outside Vercel and on Vercel Pro or Enterprise, and every 15 minutes otherwise ([reminder-cron.ts](../../apps/web/agent/lib/reminder-cron.ts)). It runs whether or not a chat app is configured, since web chat needs none.

## Storage

Workspace files and skills use S3 on Vercel. The Deploy Button names the AWS connection `WAKA` because Neon can also supply AWS credentials, a region and an S3 endpoint. The app reads the three workspace variables together. When all three are unset, it accepts an existing connection using `S3_BUCKET_NAME`, `AWS_REGION` and `AWS_ROLE_ARN`. See [Recover an existing S3 connection](self-host-on-vercel.md#recover-an-existing-s3-connection).

| Variable | Required | What it does |
| --- | --- | --- |
| `WAKA_S3_BUCKET_NAME` | Vercel | Name of the workspace bucket. |
| `WAKA_AWS_REGION` | Vercel | Region of the workspace bucket and its s3fs mounts. For a local S3-compatible endpoint, the region defaults to `auto`. |
| `WAKA_AWS_ROLE_ARN` | Vercel | IAM role the app and sandbox assume with Vercel OIDC. Workspace requests use the role's temporary credentials and the bucket's regional endpoint. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_PROFILE` | Optional | The AWS SDK's default credential chain, for a local development bucket. |
| `WAKA_S3_ENDPOINT` | Optional | Endpoint of an S3-compatible service for local use. Rejected on Vercel. |
| `WAKA_S3_FORCE_PATH_STYLE` | Optional | `1` puts the bucket in the path instead of the host name (MinIO needs it). |
| `WAKA_LOCAL_BLOB_DIR` | Local | Absolute directory used for workspace storage when no bucket is configured. `pnpm dev:all` defaults it to `.data/blobs`. |
| `FILE_MAX_BYTES` | Optional | Largest single file, in bytes. Default 20 MiB. |
| `FILE_QUOTA_SCOPE` | Optional | Total bytes in one file scope (session, personal, or team shared). Default 5 GiB. |
| `FILE_MAX_PATHS` | Optional | Maximum files and folders in one scope. Default 10,000. |
| `FILE_QUOTA_ORG` | Optional | Parsed (default 10 GiB) but not enforced by any code path. Setting it has no effect. |

The four `FILE_*` variables are numbers; an invalid or negative value falls back to the default.

## Integrations

| Variable | Required | What it does |
| --- | --- | --- |
| `OOMOL_PERSONAL_API_KEY` | Optional | OOMOL team key. Enables the connector catalog tools. |
| `OOMOL_PROJECT_API_KEY`, `OOMOL_PROJECT_ID` | Optional | OOMOL project credentials. Connect, disconnect and execute need both, plus `OOMOL_PERSONAL_API_KEY`. |
| `OOMOL_ORGANIZATION_NAME` | Optional | OOMOL team to use. Unset uses the API key's default team. |
| `OOMOL_CONNECTOR_BASE_URL` | Optional | Connector API origin. Default `https://connector.oomol.com`. |
| `WAKA_CONNECTOR_OAUTH_APPS` | Optional | OAuth apps the deployment provides per connector service, as a JSON object keyed by service ID: `{"<service>": {"clientId": "…", "clientSecret": "…"}}`, with optional `scopes`, `extra` and `secretExtra`. Teams without their own app for that service connect through it. The build and the app start fail on a malformed value, naming the entry but no value. Unset keeps every service as before. See [Apps provided by the deployment](../integrations.md#apps-provided-by-the-deployment). |
| `AISA_API_KEY` | Optional | Enables the agent's AIsa data tools. |
| `AISA_MCP_URL` | Optional | AIsa tools endpoint. Default `https://tools.aisa.one/mcp`. |
| `WAKA_PLATFORM_API_TOKEN` | Optional | Bearer token for the operator API under `/api/platform/*` (organizations, credit grants). Unset makes those routes return 404. |

See [Integrations](../integrations.md) for how connectors and custom MCP servers are used.

## Billing

Billing is off unless `WAKA_BILLING=1`. See [Billing](../billing.md).

| Variable | Required | What it does |
| --- | --- | --- |
| `WAKA_BILLING` | Optional | Exactly `1` enables credits, the billing page and its API, and the per-turn credit hook. Anything else leaves billing off. |
| `WAKA_CREDIT_USD` | Optional | US dollars per credit. Default `0.0025`. Must be a positive decimal; the build and the app start fail otherwise, and an empty value is invalid rather than the default. |
| `WAKA_CREDIT_MARKUP` | Optional | Multiplier applied to model cost. Default `1`. Must be a decimal of at least 1; validated like `WAKA_CREDIT_USD`. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Optional | Both enable Stripe subscriptions and payments. Use a test-mode key in development. |
| `STRIPE_PIX_PORTAL_CONFIGURATION_ID` | Optional | Stripe billing-portal configuration used for Pix subscriptions in BRL. Without it, the Pix portal is unavailable. |
| `WAKA_ONE_TIME_TOP_UPS` | Optional | Exactly `1` shows one-time top-up packs. |
| `WAKA_STARTER_USD` | Optional | Starter credit in US dollars that an eligible team gets at once ([credits.ts](../../packages/db/src/credits.ts)). Default `2.5`. A non-negative decimal with at most six fractional digits; the app start fails otherwise. `0` grants nothing for this stage. The four starter amounts also set the free plan figures on the pricing page at build time. See [billing.md](../billing.md#balance-and-zero-balance). |
| `WAKA_STARTER_SLACK_USD` | Optional | Starter credit unlocked when the team connects a Slack workspace. Default `10`. Validated like `WAKA_STARTER_USD`. |
| `WAKA_STARTER_CHAT_APP_USD` | Optional | Starter credit unlocked when a member links WhatsApp, Telegram or iMessage. Default `2.5`. Validated like `WAKA_STARTER_USD`. |
| `WAKA_STARTER_TEAM_USD` | Optional | Starter credit unlocked when a second member joins or the team has a paid plan. Default `10`. Validated like `WAKA_STARTER_USD`. |
| `WAKA_STARTER_CLAIM_SECRET` | Optional | HMAC-SHA256 secret for `starter_credit_claim` identity digests. Resolution order: `WAKA_STARTER_CLAIM_SECRET`, then `BETTER_AUTH_SECRET`, then a key derived from the `DATABASE_URL` password (at least 12 characters). |
| `WAKA_STARTER_CLAIM_PREVIOUS_SECRET` | Optional | Comma-separated previous HMAC secrets checked on lookup during `WAKA_STARTER_CLAIM_SECRET` key rotation. |
| `WAKA_SALES_URL` | Optional | Contact link shown on the billing page. |

## Observability and analytics

See [Observability](../observability.md).

| Variable | Required | What it does |
| --- | --- | --- |
| `WAKA_AGENT_TELEMETRY` | Optional | [Agent lifecycle logs](../observability.md#agent-lifecycle-logs) are on by default. Set to `0` or `false` to turn them off (case-insensitive, whitespace trimmed). |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional | OTLP/HTTP base URL. Setting it (or the traces endpoint, or `VERCEL_OTEL_ENDPOINTS`) turns on web trace export. Setting it (or the logs endpoint) also turns on [event logs](../observability.md#event-logs), sent to `<url>/v1/logs`, and [alert metrics](../observability.md#alert-metrics), sent to `<url>/v1/metrics`. No trailing slash. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Optional | Full traces URL; also turns trace export on. |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | Optional | Full logs URL; turns event logs on. |
| `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | Optional | Full metrics URL; turns alert metrics on. |
| `OTEL_EXPORTER_OTLP_HEADERS` | Optional | Auth headers, for example `Authorization=Bearer%20<token>` (percent-encode spaces). |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | Optional | `http/protobuf` (default) or `http/json`, for traces. Event logs and alert metrics always use `http/protobuf`. |
| `OTEL_SERVICE_NAME` | Optional | Default `waka-web`. |
| `OTEL_SDK_DISABLED` | Optional | `true` turns trace, log and metric export off. |
| `OTEL_TRACES_EXPORTER` | Optional | `none` turns trace export off. |
| `OTEL_LOGS_EXPORTER` | Optional | `none` turns event logs off. |
| `OTEL_METRICS_EXPORTER` | Optional | `none` turns alert metrics off. |
| `OTEL_RESOURCE_ATTRIBUTES` | Optional | Extra resource attributes for traces, read by the OpenTelemetry SDK. |
| `POSTHOG_KEY`, `POSTHOG_HOST` | Optional | Server-side PostHog project key and ingestion host. Both are required; either missing disables server events. |
| `WAKA_GOOGLE_ADS_ATTRIBUTION` | Optional | Set to `1` with both server PostHog variables at build time and runtime to offer [Google Ads attribution](../observability.md#google-ads-attribution) on the public site. Redeploy after changing it. |
| `WAKA_META_ADS_ATTRIBUTION` | Optional | Set to `1` with both server PostHog variables at build time and runtime for [Meta Ads attribution](../observability.md#meta-ads-attribution). This also gates the optional Pixel on consent. Redeploy after changing it. |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | Optional | Browser PostHog key and host. Both are required. Inlined at build time: redeploy after changing them. |
| `NEXT_PUBLIC_META_PIXEL_ID` | Optional | Numeric Meta Pixel/Dataset ID for `PageView` and `CompleteRegistration`, distinct from the ad account ID. See [Pixel modes](../observability.md#meta-pixel). Inlined at build time: redeploy after changing it. |
| `GOOGLE_SITE_VERIFICATION` | Optional | Google Search Console HTML-tag verification token, rendered as `<meta name="google-site-verification">`. |
| `WAKA_SPEED_INSIGHTS` | Optional | Exactly `1` mounts Vercel Speed Insights on every page. Static pages read it at build time: redeploy after changing it. Billing follows your Vercel plan. |

### Agent traces

Set `WAKA_AGENT_TRACES_ENDPOINT` to the full URL of an OTLP/HTTP traces endpoint to enable [agent traces](../observability.md#agent-traces). Put credentials in `WAKA_AGENT_TRACES_HEADERS`, in the OpenTelemetry header format: comma-separated `key=value` pairs with percent-encoded values, for example `Authorization=Bearer%20<token>`. Only these headers are sent; the `OTEL_EXPORTER_OTLP_*` variables for request traces, logs and metrics do not apply. Any OTLP backend works. For PostHog AI observability, use PostHog's AI OTLP traces endpoint for your region and the project token as the bearer token. Web-search queries and sources are exported; chat content and other tool payloads are omitted by default. Set `WAKA_TRACE_CONTENT=full` to include them. Any other value uses the default. Use separate development and production projects. The production privacy policy must cover conversation processing before enabling it.

## Vercel-provided

Vercel sets these. Leave **OIDC** and **system environment variables** enabled on the project; the build exits when `VERCEL=1` but `VERCEL_ENV` is not `production` or `preview`.

| Variable | What it does |
| --- | --- |
| `VERCEL` | `1` on Vercel. Selects the Vercel sandbox and S3 role credentials, the serverless Chromium for PDF export, and the hosted storage checks. |
| `VERCEL_ENV` | `production` or `preview`. Selects the build behavior above, the origin fallback, the `deployment.environment.name` trace attribute, and the sign-in-code rate limit (Production only). |
| `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_BRANCH_URL`, `VERCEL_URL` | Host names used to derive the public origin when `BETTER_AUTH_URL` is unset. On Preview, the branch and deployment origins are both trusted for sign-in. |
| `VERCEL_OIDC_TOKEN` | Credentials for AI Gateway, the Vercel sandbox, and the AWS role. Its plan claim selects the reminder cadence. |
| `VERCEL_OTEL_ENDPOINTS` | Set by a Vercel observability integration; turns on web trace export. |

## Docker Compose

Read by [`docker/docker-compose.yaml`](../../docker/docker-compose.yaml) and [`docker/entrypoint.mjs`](../../docker/entrypoint.mjs), not by the app. See [Run with Docker Compose](../../docker/README.md#configuration).

| Variable | What it does |
| --- | --- |
| `WAKA_BIND`, `WAKA_PORT` | Host address and port the app is published on. Defaults `127.0.0.1` and `3000`. |
| `WAKA_IMAGE` | Name of the app image Compose builds and runs. Default `openwaka:local`. |
| `WAKA_SECRETS_DIR` | Directory of the stack's generated secrets. The Compose file sets it; the entrypoint fills `DATABASE_URL`, `BETTER_AUTH_SECRET` and the storage connection from it when they are unset. |

## Local development and tests

None of these belong on a deployment.

| Variable | Used for |
| --- | --- |
| `WAKA_DEV_HEADER_AUTH` | `1` or `true` lets requests authenticate with an `x-waka-user-id` header. Ignored when `NODE_ENV=production`. Insecure; local only. |
| `WAKA_DEV_DEMO_USER_ID`, `WAKA_DEV_DEMO_ORG_ID` | Default user and team for header auth. |
| `WAKA_MCP_ALLOW_PRIVATE` | `1` lets custom MCP servers use HTTP and private addresses. |
| `WHATSAPP_API_URL` | Overrides the WhatsApp Graph API origin. Read by the `@chat-adapter/whatsapp` package, not by repository code; the e2e stack points it at a local fake. |
| `CHROME_PATH` | Chrome executable for Docs PDF export (and for e2e browsers). Default: a system Chrome or Chromium. Vercel uses a bundled Chromium. |
| `PORT` | Dev server port; also the `BETTER_AUTH_URL` fallback. |
| `NODE_ENV` | Set by Next.js. `production` disables the dev-only helpers. |
| `WAKA_NEXT_DIST_DIR`, `WAKA_LOW_MEMORY_DEV` | Alternate Next.js output directory (used by e2e) and a lower-memory dev mode (`1`). |
| `STRIPE_API_URL` | Points the Stripe client at a local fake. Must be a local HTTP origin; anything else throws. |
| `OVERRIDE_BOTID_SERVER_URL` | Read by the `botid` package; tests point it at a local fake. |
| `WAKA_E2E_DATABASE_URL` | Local Postgres for `pnpm e2e` in CI. Local addresses only. |
| `WAKA_E2E_RESEND_ORIGIN`, `WAKA_E2E_GITHUB_ORIGIN`, `WAKA_E2E_TELEGRAM_ORIGIN`, `WAKA_E2E_SLACK_ORIGIN`, `WAKA_E2E_GATEWAY_ORIGIN` | Local fakes that [fetch-redirect.mjs](../../scripts/e2e/fetch-redirect.mjs) substitutes for Resend, GitHub archives, the Telegram and Slack APIs, and the Vercel AI Gateway. `WAKA_E2E_SLACK_ORIGIN` also supplies the browser’s Slack OAuth authorize origin in the local stack. It refuses non-local origins and refuses to run in production. |
| `WAKA_E2E_MODEL`, `WAKA_E2E_FAKE_MODEL`, `WAKA_E2E_MODEL_LOG` | Model selection and call counting for [whatsapp-eve.mjs](../../scripts/e2e/whatsapp-eve.mjs). |
| `NODE_TEST_CONTEXT` | Set by `node --test`; with `DATABASE_URL`, makes the database client refuse any database that is not a local `waka_test_*` one. |
| `WAKA_REAL_GITHUB_SKILL` | `1` runs the public GitHub skill import test against a real repository and checks that installation uses the previewed commit. |
| `WAKA_REAL_S3`, `WAKA_REAL_CONNECTOR`, `WAKA_REAL_CONNECTOR_LOCALE`, `WAKA_REAL_OAUTH_CONFIG`, `WAKA_REAL_STRIPE`, `WAKA_SANDBOX_REAL` | `1` enables the matching real-service tests, which need development credentials. See [Testing](../testing.md). |
| `OOMOL_E2E_CONNECTION_REQUEST_ID`, `OOMOL_E2E_DISCONNECT` | Inputs for the real OOMOL connection test. |
| `VERCEL_PROJECT_ID`, `VERCEL_TEAM_SLUG`, `VERCEL_TOKEN` | Used by `pnpm waf` ([vercel-waf.mjs](../../scripts/vercel-waf.mjs)), a maintainer script that is not needed to self-host: the target project, its team (optional) and the API token (the local Vercel CLI login also works). |
| `VERCEL_REPORT_ORG_ID`, `VERCEL_REPORT_PROJECT_ID`, `VERCEL_REPORT_SCOPE` | Preview project and optional scope for [publish-report.mjs](../../scripts/e2e/publish-report.mjs). See [Testing](../testing.md#reports). |
| `NEXT_TELEMETRY_DISABLED` | Next.js standard; the e2e stack sets it. |

### Conversation memory

Conversation memory is available automatically to existing and newly created organizations using the configured workspace store. Each turn derives the organization ID from the authenticated session and verifies membership before accessing memory. On Vercel, memory uses the existing workspace S3 bucket and IAM role. The server must be able to read and conditionally write `_eve-memory/v1/*`. Keep this prefix outside sandbox session policies. For local development the existing `WAKA_LOCAL_BLOB_DIR` is also supported.

For Slack, apply the [bot manifest](slack-app-manifest.yaml) and reinstall the app to grant `channels:read`, `groups:read`, `im:read` and `mpim:read`. These scopes identify the actual conversation audience. If Slack cannot establish it, organization and personal memories are unavailable.
