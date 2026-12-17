# Testing

Check every change at the cheapest level that can catch its failures. Fakes answer most questions deterministically and for free; real services and real models answer only what a fake cannot. See [GitHub workflow](#github-workflow) for CI coverage and manual e2e runs.

## Quick reference

| Command | What it does |
| --- | --- |
| `pnpm lint` | ESLint in `apps/web`, `tsc --noEmit` in `packages/db` and `packages/connector-client` |
| `pnpm typecheck` | `tsc --noEmit` in every package |
| `pnpm knip` | Finds unused files, package exports and dependencies across the workspaces and root scripts |
| `pnpm docs:dependencies --check` | Checks both generated Markdown pages against the saved audit snapshot and current dependency files, offline |
| `pnpm docs:security` | Queries the npm registry for production and all dependencies, then regenerates the snapshot and both pages |
| `pnpm test` | Every package's tests on a disposable database, then the `node --test` suites for `scripts/` |
| `pnpm e2e [spec…]` | A disposable local stack, a browser and fake external services ([End-to-end tests](#end-to-end-tests)) |
| `pnpm build` | Production build of `apps/web` |
| `node scripts/e2e/whatsapp-eve.mjs` | WhatsApp webhook to the Eve agent with a real model ([WhatsApp and Eve check](#whatsapp-and-eve-check)) |

Needs: Node 26, pnpm, and a Postgres on this machine (any setup). Point `DATABASE_URL` in the root `.env` at it, for example `postgresql://waka:waka@localhost:5432/waka`; the scripts use only its user, password and port. `pnpm dev:all` creates `.env` from `.env.example` ([self-hosting](deploy/self-host-on-vercel.md#run-locally)).

For changes to the public site, run `pnpm e2e web-landing web-product-pages web-playbooks web-analytics-seo`. Check the meeting crop, localized navigation and video dialog at mobile and desktop widths. Exercise the Team picker with a pointer and the keyboard, compare the credit label, price and billing destination, and verify the integration filters and prefilled chat link. Run `pnpm e2e web-stripe-pix --grep "the pricing selection"` to verify preselection and fallback in the fake local billing catalog.

## Dependency catalog

The local install hook and `pnpm docs:dependencies` regenerate the [catalog](dependencies.md) and [architecture summary](architecture.md#dependency-security) offline. Use the command after changing sandbox installs, workflows or [package descriptions](../scripts/dependency-roles.json). A new lockfile invalidates the saved results. CI checks both pages on builds that install dependencies.

Run `pnpm docs:security` to refresh [the snapshot](dependency-audit.json) and commit it with both Markdown files. The [scanner](../scripts/dependency-audit.mjs) sends package names and versions to the npm registry through `pnpm audit --json --audit-level info`, with and without `--prod`. It reports matching advisories at every severity. The existing production CI check still fails on High or Critical findings.

The [read-only workflow](../.github/workflows/dependency-audit.yml) runs daily at 03:17 UTC, on dependency changes in PRs and on main, and on manual dispatch. Each successful scan puts the summary and findings in the Actions run and saves a `dependency-report` artifact for 14 days. A failed scan reports **Unavailable** and fails the reporting job. It never pushes commits or opens PRs.

Repository pages show the last committed snapshot. Treat results older than 24 hours as stale and check the [latest main run](https://github.com/openwaka/openwaka/actions/workflows/dependency-audit.yml?query=branch%3Amain) for current results. Offline checks warn about expiry and keep the original timestamp.

## Unit and integration tests

Tests import connector fakes from `@waka/connector-client/testing` and in-memory stores and database fixtures from `@waka/db/testing`.

`pnpm test` runs `pnpm -r --if-present test` through [`scripts/test-db.mjs`](../scripts/test-db.mjs), then `pnpm run test:scripts` checks migration SQL and runs the Python and Node script suites. Most tests under `apps/web`, `packages/db` and `packages/connector-client` use `node:test` with `tsx`; SQL behavior (locks, constraints, scheduling) is tested on a real Postgres.

`test-db.mjs` wraps one command:

1. Loads the root `.env`. Its `DATABASE_URL` supplies the user, password and port; with no `.env` the fallback is `postgresql://waka:waka@localhost:5432/waka`. A host that is not loopback is refused.
2. Creates `waka_test_<time>_<random>` on that server and runs `pnpm db:migrate` on it.
3. Runs the command with `DATABASE_URL` and `DATABASE_URL_UNPOOLED` both set to that database.
4. Drops the database (`DROP DATABASE … WITH (FORCE)`) when the command succeeds, fails or is interrupted. After a `kill -9`, drop a leftover `waka_test_*` database by hand.

Database creation is shared with `pnpm e2e` in [`scripts/local-db.mjs`](../scripts/local-db.mjs). The random name lets several worktrees test at once.

Guard: [`packages/db/src/client.ts`](../packages/db/src/client.ts) throws when a test process loads with a `DATABASE_URL` that is not a loopback `waka_test_*` database, so a test never touches the development database that `pnpm dev:all` uses. Tests that set no `DATABASE_URL` are unaffected.

Run one package or one file:

```bash
pnpm --filter @waka/db test
pnpm --filter @waka/web with-test-db tsx --test lib/credits.test.ts
pnpm --filter @waka/db with-test-db tsx --test src/docs.test.ts
```

`apps/web`, `packages/db` and `packages/connector-client` list their test files explicitly in the `test` script of their `package.json`; add a new `*.test.ts` file there or `pnpm test` does not run it.

### Real-service tests

Tests that call a real service skip themselves unless a flag is set, so `pnpm test` runs none of them. Credentials come from the shell or the root `.env` (`test-db.mjs` and `with-root-env.mjs` load it; variables already in the shell win). Use development accounts only, never production values.

| Test file | Flag | Also needs | Checks |
| --- | --- | --- | --- |
| [`skills-api.test.ts`](../apps/web/lib/api/skills-api.test.ts) | `WAKA_REAL_GITHUB_SKILL=1` | Public GitHub access | Previews a repository directory, imports its pinned commit into temporary team storage, and reads the installed skill |
| [`stripe.real.test.ts`](../apps/web/lib/billing/stripe.real.test.ts) | `WAKA_REAL_STRIPE=1` | Test-mode `STRIPE_SECRET_KEY` (a live key throws); test-mode USD and BRL plan and pack prices with the `waka_plan_*` / `waka_topup_*` lookup keys | Subscription and top-up credits are granted once, Checkout sessions and the Pix invoice are created, an unpaid top-up returns a hosted invoice |
| [`catalog-connection.real.test.ts`](../apps/web/lib/api/catalog-connection.real.test.ts) | `WAKA_REAL_CONNECTOR=1` | `OOMOL_PERSONAL_API_KEY`, `OOMOL_PROJECT_API_KEY`, `OOMOL_PROJECT_ID` | Starts a GitHub OAuth connection through the web API, confirms it, then disconnects it (see below) |
| [`real.test.ts`](../packages/connector-client/src/real.test.ts) | `WAKA_REAL_CONNECTOR=1`, `WAKA_REAL_CONNECTOR_LOCALE=1` or `WAKA_REAL_OAUTH_CONFIG=1` (one per group) | `OOMOL_PERSONAL_API_KEY`; the OAuth-config group also the project keys and refuses any OOMOL project not named `waka-dev` | Service catalog and action metadata, localized permission metadata, creating and removing a custom OAuth application |
| [`s3-blob-store.test.ts`](../packages/db/src/s3-blob-store.test.ts), [`object-store.test.ts`](../packages/db/src/object-store.test.ts) | `WAKA_REAL_S3=1` | A development bucket and its [storage credentials](deploy/env.md#storage). A local S3-compatible server works with `WAKA_S3_ENDPOINT` and `WAKA_S3_FORCE_PATH_STYLE=1`. | Blob and path-addressed object store behavior on a real bucket, under `waka-test/` keys that are deleted afterwards |
| [`workspace.real.test.ts`](../apps/web/agent/lib/workspace.real.test.ts) | `WAKA_SANDBOX_REAL=1` | An isolated development bucket and OIDC role (`WAKA_S3_BUCKET_NAME`, `WAKA_AWS_REGION`, `WAKA_AWS_ROLE_ARN`), Vercel Sandbox credentials | Eve's Vercel sandbox image installs s3fs and mounts the workspace spaces |

```bash
WAKA_REAL_STRIPE=1 pnpm --filter @waka/web with-test-db tsx --test lib/billing/stripe.real.test.ts
WAKA_REAL_S3=1 pnpm --filter @waka/db with-test-db tsx --test src/object-store.test.ts
WAKA_REAL_CONNECTOR=1 node scripts/with-root-env.mjs pnpm --filter @waka/connector-client exec tsx --test src/real.test.ts
```

The catalog connection test spans three runs and needs the same database for all of them, so create a `waka_test_` database yourself, export it, and run the file three times:

```bash
createdb --host=localhost --port=5432 --username=waka waka_test_oauth
DATABASE_URL=postgresql://waka:waka@localhost:5432/waka_test_oauth pnpm --filter @waka/db migrate:deploy
export DATABASE_URL=postgresql://waka:waka@localhost:5432/waka_test_oauth
T="node scripts/with-root-env.mjs pnpm --filter @waka/web exec tsx --test --test-concurrency=1 --test-timeout=120000 lib/api/catalog-connection.real.test.ts"
WAKA_REAL_CONNECTOR=1 $T                                   # 1. prints an authorization URL and stops
# Open the URL, authorize GitHub, copy connectionRequestId from the log.
WAKA_REAL_CONNECTOR=1 OOMOL_E2E_CONNECTION_REQUEST_ID=<id> $T                          # 2. confirms the account
WAKA_REAL_CONNECTOR=1 OOMOL_E2E_DISCONNECT=1 OOMOL_E2E_CONNECTION_REQUEST_ID=<id> $T   # 3. disconnects it
dropdb --host=localhost --port=5432 --username=waka waka_test_oauth
```

## Agent evals

Eve runs five language regression cases against the agent in `apps/web/agent/`. They cover English, Brazilian Portuguese and Simplified Chinese replies, a Portuguese business conversation with a weekly follow-up, and a switch from Chinese to Portuguese in the same session. Each turn must succeed and produce a non-empty reply. Deterministic checks look for language markers and reject even one Han character in any English or Portuguese reply.

```bash
pnpm --filter @waka/web evals:list   # discover cases without credentials
pnpm evals                           # run all cases
pnpm evals --strict                  # fail soft threshold misses too
pnpm evals language/portuguese-no-cjk # run one case
```

Set a development `AI_GATEWAY_API_KEY` in your shell or the root `.env` for live runs. Use `pnpm evals --strict` with this repository's pnpm version. In `pnpm evals -- --strict`, Eve receives the separator and treats `--strict` as a case ID. Eve starts its own local agent server on a free port. These cases use plain chat and need only the Gateway key. Results are in `apps/web/.eve/evals/`.

CI runs `evals:list` on code PRs and pushes to `main` to verify case discovery without credentials. Live evals are run locally on demand with `pnpm evals --strict` rather than in CI.

The two-turn [workspace email recall case](../apps/web/evals/workspace/conversation-email.eval.ts) gives Waka a generated address, then checks the second reply and its tool calls. Run it with `pnpm evals workspace/conversation-email --strict`. The independent storage [regression](../apps/web/agent/lib/workspace-search.test.ts) searches 500 files with 100 ms of latency per GET. Set `WAKA_SEARCH_BENCHMARK=1` to time a serial baseline alongside the cold and warm searches.

Run `pnpm evals proactivity --strict` with a development `AI_GATEWAY_API_KEY` to check research depth and the next step after an SEO audit. These two prompt-level cases use the local Waka instructions and configured model (`WAKA_MODEL` can override the default). They give the model in-memory web pages, search results, an audit and a GitHub write tool, and check its first reply and tool calls. No website or GitHub account is contacted.

To add a case, create a `*.eval.ts` file under [apps/web/evals/](../apps/web/evals/) and default-export `defineEval({ async test(t) { … } })` from `eve/evals`, or an array of cases. Use `t.send()` for the first turn and `first.session.send()` for a follow-up. Assert on each turn and call `t.succeeded()`. Run `evals:list` to see its path-derived ID, then pass the ID to `pnpm evals`.

### Member and connector evals

Run the two member cases with a local PostgreSQL instance and development model credentials in the shell. The verbose log shows the fake's account, action arguments, HTTP result and the assistant's reply.

```bash
WAKA_MEMBER_EVALS=1 pnpm --filter @waka/web evals member --strict --verbose
```

Eve's setup hook creates a disposable local database, blob directory and loopback OOMOL server. Each call to `t.context.member({ gmail: null })` creates a separate team, member and private Gmail account. Pass the returned `headers` to `t.send`, or to both `t.session` and each `session.send`. Check `member.calls()` alongside Eve's tool and reply assertions. For a fixed tool result, pass Eve's `stubs` to `t.session({ headers, stubs })`. Only the local eval runner with its per-run credential receives the stub grant. Member cases skip when the flag is absent or the target is remote.

Seed any combination of `gmail`, `attio` and `posthog`. A value of `null` selects successful data. Set `provider_error` for HTTP 502, `timeout` for HTTP 504, `expired` for rejected credentials, or `posthog: "empty_stale"` for an empty result with a nine-day-old timestamp. Gmail send records each attachment's name and the SHA-256 of its decoded bytes. The two live examples cover [email recall](../apps/web/evals/member/a03.eval.ts) and [a failed CRM lookup](../apps/web/evals/member/c01.eval.ts).

## End-to-end tests

`pnpm e2e` ([`scripts/e2e/run.mjs`](../scripts/e2e/run.mjs)) starts a disposable local stack, runs the specs in [`scripts/e2e/specs/`](../scripts/e2e/specs/) one after another in a real Chrome (Playwright), and tears the stack down. It needs no phone and no production resource, and the shared stack never calls a real model, so it can run repeatedly.

```bash
pnpm e2e                         # every spec
pnpm e2e web-chat web-slack      # specs whose file name contains the text
pnpm e2e --grep "schedule"       # tests whose name contains the text
pnpm e2e web-smoke --list        # list tests without starting the stack
```

| Flag | Effect |
| --- | --- |
| `--grep <text>` | Only tests whose name contains the text |
| `--keep` | Keep the `waka_e2e_<run>` database for `psql` |
| `--video` | Record a webm for every page a test opens with `t.page()` |
| `--report` | Build the HTML report after the run; implies `--video` ([Reports](#reports)) |
| `--story <file>` | Organize the report by change from an author-written story file; implies `--report` ([Reports](#reports)) |
| `--headed` | Show the browser (system Chrome preferred) |
| `--bail` | Stop at the first failure |
| `--list` | List the tests and exit |

Chrome is found in this order: `CHROME_PATH`, Playwright's cached `chrome-headless-shell`, then system Chrome ([`browser.mjs`](../scripts/e2e/browser.mjs)). Install the headless shell with `pnpm exec playwright-core install chromium-headless-shell`. The exit code is 1 when any test fails.

### The stack

[`stack.mjs`](../scripts/e2e/stack.mjs) builds it:

- A `waka_e2e_<run>` database on the local Postgres, migrated with `pnpm db:migrate`. `WAKA_E2E_DATABASE_URL` overrides the root `.env`'s `DATABASE_URL` as the server to use (CI sets it); both must be loopback.
- One `next dev` process for `apps/web` on a free port, with its output in `apps/web/.next-e2e`. It also hosts the Eve agent at `/eve/v1/*`.
- The fake services below, as servers in the runner process.
- An environment derived from the root `.env` and then overridden: only `PATH`, `HOME` and similar shell variables are inherited; keys and URLs of external services (AI Gateway, OOMOL, Stripe, Resend, PostHog, S3, Slack, Telegram, Google) are blanked or pointed at a fake; WhatsApp is configured with dummy values; `WAKA_LOCAL_BLOB_DIR` points into the run directory in place of S3. The stack refuses to start if any URL-like value is not loopback.
- `NODE_OPTIONS=--import=scripts/e2e/fetch-redirect.mjs` in the web process. It sends `fetch` calls for `api.resend.com`, `codeload.github.com`, `api.telegram.org`, `slack.com/api` and `ai-gateway.vercel.sh` to the fakes named by `WAKA_E2E_*_ORIGIN` variables, so product code keeps its real URLs. It refuses to run with `NODE_ENV=production` or a non-local target.

The Slack and Telegram transport specs use the base Docker sandbox. Slack uploads a cached PDF. Both channels write and send a workspace file and exercise reminder approval and delivery. The [Office skill checks](#office-skill-checks) run in the prepared Office environment.

Output goes to `.e2e/<run>/` (git-ignored): `logs/<process>.log`, `summary.json`, `blobs/`, and one numbered directory per test with screenshots, `shots.json` and videos. A failing test gets a screenshot of each page it opened.

`pnpm e2e web-manual` exercises the interactive manual through the Web composer and signed Slack events. It uses two organizations, distinct personal/team resources and an isolated connection-table failure. `web-follow-up` checks the manual is absent during a scheduled run.

### Fakes

| Fake | File | Stands in for | How a spec uses it |
| --- | --- | --- | --- |
| Email inbox | [`fake-email.mjs`](../scripts/e2e/fake-email.mjs) | Resend | `t.mail.messages`; `t.signIn()` and `t.latestSignInCode()` read sign-in codes from it |
| Connector | [`fake-connector.mjs`](../scripts/e2e/fake-connector.mjs) | OOMOL catalog and project API | `t.connector`; one `e2e_shop` service with a read and a destructive action, every execution recorded |
| MCP server | [`fake-mcp.mjs`](../scripts/e2e/fake-mcp.mjs) | A custom team MCP server | `t.mcp`; bearer-token and OAuth endpoints, tools `lookup_order`, `cancel_order`, `order_photo`, every call recorded |
| GitHub archives | [`fake-github.mjs`](../scripts/e2e/fake-github.mjs) | `codeload.github.com` | `t.github.repo(owner, repo, ref, files)` registers a public repo for skill imports |
| OTLP collector | [`fake-otlp.mjs`](../scripts/e2e/fake-otlp.mjs) | The OpenTelemetry backend | `t.otel` returns the spans, metrics and logs the web process exported |
| PostHog | [`fake-posthog.mjs`](../scripts/e2e/fake-posthog.mjs) | PostHog ingestion | `t.posthog` returns captured events and requests |
| Stripe | [`fake-stripe.mjs`](../scripts/e2e/fake-stripe.mjs) | Stripe API and Checkout, with signed webhooks | Started only when a test is registered with `{ stripe: true }`; `t.stack.stripe` |

Fakes that need a model reply or a channel API live inside the spec that uses them: a small HTTP server standing in for the AI Gateway (`/language-model` and the model catalog), the Slack Web API, the Telegram Bot API or the WhatsApp Graph API. The spec starts its own web (and Eve) pointed at it with `t.stack.startWeb(name, env, { cleanEnv: true })` or an Eve alone with `t.stack.startEve(name, env)`, setting `WAKA_E2E_GATEWAY_ORIGIN`, `WAKA_E2E_SLACK_ORIGIN`, `WAKA_E2E_TELEGRAM_ORIGIN` or `WHATSAPP_API_URL`. See [`web-chat.spec.mjs`](../scripts/e2e/specs/web-chat.spec.mjs), [`web-slack.spec.mjs`](../scripts/e2e/specs/web-slack.spec.mjs), [`web-telegram.spec.mjs`](../scripts/e2e/specs/web-telegram.spec.mjs) and [`web-whatsapp.spec.mjs`](../scripts/e2e/specs/web-whatsapp.spec.mjs). The first start of a web with a new name adds its `.next-e2e-<name>` type paths to [`apps/web/tsconfig.json`](../apps/web/tsconfig.json); commit them with the spec. Otherwise the change lands mid-run on a fresh checkout and a running Eve rebuilds, losing in-memory caches such as the Slack sender lookup.

### Forcing tool paths with the fake model

A fake model is a function from the prompt to a streamed response, so a test can make the agent call exactly the tool it wants to cover. Convention: put a marker such as `#e2e schedule` in the message the test sends, and have the fake return a `tool-call` part when it sees the marker and the call is not yet in the prompt, then plain text once the tool result is in. `web-slack.spec.mjs` does this to force `schedule_task`; `web-chat.spec.mjs` keys off phrases such as `Cancel order stock-17` to drive the MCP search and call tools; `whatsapp-eve.mjs --fake-model` uses `#e2e send-file` to force `write_file` then `send_file` ([`count-model-calls.mjs`](../scripts/e2e/count-model-calls.mjs)).

### Writing a spec

A spec is `scripts/e2e/specs/<name>.spec.mjs`; the runner imports every `*.spec.mjs` and runs tests in registration order. Tests share one stack, so each creates its own data and does not depend on order.

```js
import { test } from "../harness.mjs";

test("web: a member sees the team name", async (t) => {
  const admin = await t.user("Ada");
  const team = await t.team(admin, "Acme");
  const member = await t.member(admin, team, "Bo");
  const page = await t.page(member);
  await page.goto("/chat");
  await t.screenshot(page, "chat", { caption: "A member opens chat in the Acme team" });
  t.assert.deepEqual(page.errors, []);
}, { timeout: 120_000 });
```

[`harness.mjs`](../scripts/e2e/harness.mjs) gives the test context `t`:

| Helper | Purpose |
| --- | --- |
| `t.user(name)`, `t.team(user, name)`, `t.member(admin, team, name, { role })` | Sign in through the email-code API, create an explicit fixture team, and invite and accept a member. For browser sign-up, `t.signInInBrowser(page)` follows the regular post-sign-in flow and creates a separate team for a self-registered account. |
| `t.page(user, { locale, viewport, userAgent, headers })` | A browser page already signed in (`null` for a visitor); closed after the test. `page.errors` collects page errors, `console.error` and 5xx responses |
| `t.signInInBrowser(page)` | Sign in through the `/login` form |
| `t.screenshot(page, name, { caption, locator })` | Numbered screenshot with a caption for the report |
| `t.api(user, path, opts)`, `t.request(path, opts)` | HTTP calls with or without a user's cookie; `api` throws on non-2xx |
| `t.query(sql, params)` | SQL against the run's database |
| `t.storedFiles(orgId)` | Workspace files stored for an organization |
| `t.waitFor(fn, { timeout, message })` | Poll until `fn` returns a truthy value |
| `t.stack` | `startWeb`, `startEve`, `env`, `webUrl`, `db` |

`test(name, fn, opts)` takes `timeout` (default 90 s) and the stack switches `billing`, `stripe` and `oneTimeTopUps`. Write assertions on database rows and fake-service records as well as on the page.

### GitHub workflow

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs production dependency audit, lint, typecheck, Knip and eval discovery alongside four test shards on code PRs and pushes to `main`. Each shard uses a local Postgres 16 service and disposable test databases. Run one locally with `node scripts/run-tests-shard.mjs 1/4`. PRs changing only root Markdown files, `docs/` or `LICENSE` run the fast guard tests and Gitleaks. Branch protection can require `ci-pass`.

After green push CI on `main`, [the release workflow](../.github/workflows/release.yml) publishes an annotated UTC date tag (`vYYYY.MM.DD-N`) and a GitHub Release with generated notes for the tested commit. Rerunning the workflow can finish an interrupted publication. Manual dispatch releases the selected `main` revision.

[`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml) runs `pnpm e2e` on manual dispatch (`workflow_dispatch`) with no secrets and no root `.env`: a Postgres 16 service, `WAKA_E2E_DATABASE_URL` pointing at it, Playwright's headless shell and a cached Next dev build. `.e2e/` is uploaded as an artifact (7 days) when the run fails or is cancelled.

[`.github/workflows/docker.yml`](../.github/workflows/docker.yml) runs on PRs that change the `Dockerfile`, `docker/`, the lockfile or [`sandbox.ts`](../apps/web/agent/sandbox.ts), and on manual dispatch. It builds the image, starts the [Docker Compose stack](../docker/README.md) with no secrets and runs [`docker/smoke.mjs --account`](../docker/smoke.mjs): the app and the agent answer, an account signs up, an uploaded file comes back from storage, and the sandbox template built from Eve's real image has its packages. No model is called.

## Reports

`pnpm e2e <specs> --report` (which implies `--video`) writes two files in `.e2e/<run>/` with [`report.mjs`](../scripts/e2e/report.mjs):

- `report.html` references the screenshots and videos next to it.
- `report.standalone.html` embeds them as base64, so it is one file that opens offline. Above about 50 MB the videos are linked instead of embedded, and above that the screenshots too; a note at the top of the report says so.

The report starts with the branch, commit, time, specs and pass and fail counts, then one section per test: status, duration, screenshots with their captions in the order taken, a recording of each page, and the failure message with page errors. Captions come from `t.screenshot(page, name, { caption })`.

With `--story <file>` (which implies `--report`), the report tells the changes instead of listing tests. The file is a small Markdown subset written for a non-engineer reader:

```md
# PR #13 控制台修复
一两句总述：这次解决了什么。

## 网页聊天发送失败，打的字会丢
**原来**：用户碰到了什么。
**改了什么**：一两句，不写代码细节。
**现在**：看截图要注意什么。
用例：web chat streams replies
截图：send-
```

The title and summary go at the top; each `##` section becomes a block with its paragraphs (blank lines separate them; `**bold**` is kept), then the screenshots of the tests whose name contains a `用例：` line (case-insensitive; repeat the line for several tests), with their recordings collapsed. `截图：` (optional, comma-separated) keeps only screenshots whose name starts with one of the prefixes, for a test that covers several changes. A `用例：` line that matches no test is flagged in the block and printed as a warning. Tests no section uses are listed in a collapsed "其他用例" section at the end. Without `--story` the report is as described above.

Build a report for an existing run directory, including one from another worktree:

```bash
node scripts/e2e/report.mjs .e2e/<run> [--story demo.md]
```

Maintainers publish a report as a Vercel preview with [`publish-report.mjs`](../scripts/e2e/publish-report.mjs). Contributors without access to the preview project attach screenshots from the report to the PR instead.

```bash
node scripts/e2e/publish-report.mjs .e2e/<run> --pr <number>
```

Set `VERCEL_REPORT_ORG_ID` and `VERCEL_REPORT_PROJECT_ID` for the preview project. Set `VERCEL_REPORT_SCOPE` to pass an explicit scope to the Vercel CLI. The script deploys `report.standalone.html` and prints its URL as JSON. With `--pr`, it uses `gh` to comment on the PR with the link, branch, commit and counts. Sign in to the Vercel CLI with access to the preview project before running the command. Preview access follows the project's deployment protection settings.

A change to frontend behavior gets a report from the specs that cover it, published and linked on its PR; republish after a rebase or a later fix.

## Office skill checks

In a prepared Docker or Vercel workspace with the repository's `skills/` and `scripts/e2e/` directories, run `python3 scripts/e2e/office-skills.py`. The test creates temporary documents, edits and reopens them, checks calculated spreadsheet values, Word revisions and comments, native slide charts and themes, PDF form values, and English and Chinese OCR. It runs offline. Chat delivery uses the channel checks below.

## WhatsApp and Eve check

[`scripts/e2e/whatsapp-eve.mjs`](../scripts/e2e/whatsapp-eve.mjs) checks the WhatsApp channel and the Eve agent together, with a real model and everything else local:

```bash
node scripts/e2e/whatsapp-eve.mjs               # real model through the AI Gateway
node scripts/e2e/whatsapp-eve.mjs --fake-model  # local fake model, file delivery and agent trace search export
```

It creates a `waka_e2e_eve_*` database, starts a mock Meta Graph API and `next dev` in `apps/web`, seeds a team with a member linked to a Brazilian number, and signs Cloud API webhooks as Meta would. The real-model run needs `AI_GATEWAY_API_KEY` in the environment or `apps/web/.env.local`; `WAKA_E2E_MODEL` overrides the model (default `anthropic/claude-haiku-5.5`). Checks:

| Check | Expected |
| --- | --- |
| Verification handshake | `hub.challenge` is echoed; a wrong verify token gets 403; a bad signature gets 401 |
| Linked member's text | Exactly one Eve turn and one reply on the Graph API, produced by the model |
| Unlinked sender | One sign-in and link reply, no model call |
| Same webhook delivered twice | One turn, one reply, one turn's worth of model calls |
| Two texts that arrive together | Each text is answered, in one reply or two; no more than one reply per text |
| With `--fake-model` | `#e2e send-file` makes the agent write `outputs/report.txt` and send it as a document. The local OTLP collector receives the hosted search query and sources and excludes chat and file content. |
| Spend | Total reported model cost under $1 |

It prints `PASS` or `FAIL` and exits 1 on failure (2 when the key is missing). On failure it keeps the temporary directory with `web.log` and `model-calls.jsonl`. Model calls are counted by [`count-model-calls.mjs`](../scripts/e2e/count-model-calls.mjs), a `node --import` preload for the web process.

Real-model output varies, so the assertions are loose. Turn anything the check finds into a deterministic test.

## iMessage checks

`pnpm e2e web-imessage` runs the channel against a fake Linq API and AI Gateway: linking with a code and YES, two messages at once, a photo, a sent file, a typed approval, a scheduled delivery and unlinking. It also links a member and answers on Photon shared lines, against a fake Photon API. There is no real-model script like the WhatsApp one. `pnpm test` covers the channel with these files:

| File | Covers |
| --- | --- |
| [`imessage.test.ts`](../packages/db/src/imessage.test.ts), [`imessage-binding.test.ts`](../packages/db/src/imessage-binding.test.ts) | Code format and parsing, handle normalization, linking after the sender confirms, moves, expiry, two senders using one code at once, the history purge on unlink and move |
| [`imessage-intake.test.ts`](../apps/web/agent/lib/imessage-intake.test.ts) | Group chats, the once-a-day reply to strangers, YES and NO, the wrong-code limit, several messages at once, a tool call after the number was unlinked |
| [`imessage-channel.test.ts`](../apps/web/agent/lib/imessage-channel.test.ts) | Signed webhooks against a local stand-in for the Linq API: 503 when unconfigured, 401 for a bad signature, a link and then a turn as the member, two messages at once, a received file |
| [`imessage-photon-channel.test.ts`](../apps/web/agent/lib/imessage-photon-channel.test.ts) | Photon webhooks against a local stand-in for its API: 503 and `provider_conflict` with both providers set, 401 for unsigned, forged, stale and mismatched webhooks, messages in groups, over SMS or RCS, on other platforms and of another project ignored, a link and turns, two messages at once, files in both directions, sends to a stored thread, a failed delivery logged, and the health probe |
| [`imessage-scheduled.test.ts`](../apps/web/agent/lib/imessage-scheduled.test.ts) | Scheduling from an iMessage chat, and delivery only to a chat that is still linked |
| [`imessage-binding.test.ts`](../apps/web/lib/api/imessage-binding.test.ts) | The Chat apps API for the caller's own link |

A live check needs a development Linq line and its `LINQ_*` variables in the root `.env`. Create a webhook subscription that reaches the local app over HTTPS, such as through a tunnel, and use its secret. `linq webhooks listen --forward-to` does not work on its own: it signs each event again with a secret it does not show, so the app answers 401.

A live Photon check needs a development Photon project, its `PHOTON_*` variables in the root `.env` and a webhook that reaches the local app over HTTPS, such as a tunnel. A development server never starts scheduled tasks by itself; start the due ones with `curl -X POST http://localhost:3000/eve/v1/dev/schedules/reminders`. Photon on shared lines has been checked live. A dedicated Photon line has run only against the stand-ins above.

## Verification levels

| Level | Answers | How |
| --- | --- | --- |
| 1. Unit and integration | Logic, SQL, locks, constraints, types | `pnpm lint`, `pnpm typecheck`, `pnpm test` |
| 2. End-to-end, fakes | Web, auth, channels and the agent working together, with tool paths forced by `#e2e` scripts | `pnpm e2e <spec>` |
| 3. Real service | Whether our client matches what the provider really returns | [Real-service tests](#real-service-tests) |
| 4. WhatsApp and Eve, real model | A webhook to a model-written reply on the real agent | `node scripts/e2e/whatsapp-eve.mjs` |
| 5. Real account or phone | What no fake knows: a real WhatsApp number, how messages render, provider quotas | The owner, from a checklist you write |

What a change needs before review:

| Change | Required | Also |
| --- | --- | --- |
| Web pages, database, permissions, deployment | 1, 2 | A change demo from the covering specs for frontend behavior ([Reports](#reports)) |
| Channels, turns, locks, scheduled tasks, file delivery | 1, 2 with the tool path forced by an `#e2e` script | 4 for WhatsApp; 5 for real-number behavior |
| Prompt, tool descriptions or result shapes, turn context, history replay, attachments sent to the model, model or route | 1, 2 | 4 to see the model use the change |
| Calls to or parsing of an external API (OOMOL, S3, Stripe, MCP and its OAuth, the AI Gateway) | 1, 2 with the fake returning the real response shape, and 3 for that service | |
| Dependency upgrades, especially the AI SDK, Eve or a model provider package | 1, 2 | 4 |

Rules:

- Every behavior change lands with a deterministic test: a unit or integration test, or an e2e spec with the fake model that uses an `#e2e` script to force the tool path.
- A real-model or real-service run never replaces a deterministic test. Real output varies and a failure does not say whether the code or the service is at fault.
- Give real checks product-shaped input: the languages, sizes and defaults real users produce, not a short English sample.
- Turn each finding from levels 3 to 5 into a level 1 or 2 test before merging.
- Real-phone checks are done by the owner. Give them a short checklist of what to send and what should happen.
- Run `pnpm typecheck` and `pnpm test` on the final code before opening a PR and again after each push that changes code. List each level you ran, with its command and result, in the PR's Validation section, and explain any required level you skipped.

The Web Chat streaming and approvals spec uses a local OTLP agent trace endpoint to verify the agent/model/tool hierarchy, opt-in full content capture and workspace dimensions.
