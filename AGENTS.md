<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Coding agent instructions

## Language

Use English for repository-facing content: agent instructions, documentation added or rewritten for a change, code comments, commit messages, PR titles and descriptions, and review summaries. Preserve product localization and exact identifiers. Respond to the user in their preferred language.

## Development workspaces: use Git worktrees

- **Use a separate worktree for all future development**, including code, tests, and documentation. Keep the primary checkout on `main` for syncing and inspecting the baseline; do not switch it to task branches or develop there.
- **One task, one branch, one worktree.** Reuse the same worktree when continuing a task. Parallel tasks or agents that write files must not share a worktree.
- Before starting, check `git status --short --branch` and `git worktree list` to confirm the directory, branch, and existing changes. Keep unfinished changes in their task's worktree; do not overwrite, clean, or reset them to switch branches.
- Create new tasks from an updated `origin/main`, for example with the commands below in the primary checkout. Then edit, install dependencies, test, and commit in the new directory. If a host such as T3 creates the worktree, use its assigned directory instead of creating another one.

  ```sh
  git fetch origin
  git worktree add -b feat/my-task ../waka-my-task origin/main
  cd ../waka-my-task
  ```

- Worktrees isolate files and branches, not ports, processes, or databases. Install dependencies and configure the local environment separately in each worktree. Use different ports for parallel runs and follow the [testing guide](docs/testing.md#unit-and-integration-tests) for test databases.
- After a task is merged, check that its worktree has no uncommitted or untracked task files before removing it. Do not force removal and discard unfinished work.

## Local development

- Local runs and tests never use production resources. Every external service has a separate development instance (see [development and production instances](docs/deploy/env.md#development-and-production-instances)); never copy a production value into a local `.env`.
- Do not point tests at the local development database while `pnpm dev` is running; tests use disposable `waka_test_*` databases.
- Real-phone WhatsApp checks (a real Meta number, real sends and receives) are done by the owner. Give them a checklist instead of driving their phone.

## Documentation map

Keep each fact in one place and link to it elsewhere. Docs describe implemented behavior only.

| Topic | Reference |
| --- | --- |
| Product overview, features, quick start | [`README.md`](README.md) |
| Components, request flow per channel, data model, console pages | [`docs/architecture.md`](docs/architecture.md) |
| The Eve agent: instructions, tools, skills at turn time, files and sandbox | [`docs/agent.md`](docs/agent.md) |
| Web chat, WhatsApp, Telegram, iMessage, Slack | [`docs/channels.md`](docs/channels.md) |
| Skills, integrations (connectors, custom MCP), scheduled tasks | [`docs/skills.md`](docs/skills.md), [`docs/integrations.md`](docs/integrations.md), [`docs/scheduled-tasks.md`](docs/scheduled-tasks.md) |
| Sign-in, teams, roles, invitations; credits and Stripe | [`docs/auth-and-teams.md`](docs/auth-and-teams.md), [`docs/billing.md`](docs/billing.md) |
| Telemetry and product analytics | [`docs/observability.md`](docs/observability.md) |
| Security overview: agent capabilities, approvals, untrusted content, sandbox, skills, credentials, data location | [`docs/security.md`](docs/security.md) |
| Deploying on Vercel, running the Docker Compose stack, environment variables | [`docs/deploy/self-host-on-vercel.md`](docs/deploy/self-host-on-vercel.md), [`docker/README.md`](docker/README.md), [`docs/deploy/env.md`](docs/deploy/env.md) |
| Tests (`pnpm test`, `pnpm e2e`), the WhatsApp and Eve check, which checks a change needs | [`docs/testing.md`](docs/testing.md) |
| What Waka can do, as users see it: the product manual | [`knowledge/README.md`](knowledge/README.md) |
| Product truth and visual design system for UI work | [`PRODUCT.md`](PRODUCT.md), [`DESIGN.md`](DESIGN.md) |

## Documentation and reviews

Before changing an area, read its page under `docs/` and check the linked source code.

- **Maintaining pages.** When a change alters documented responsibilities, interfaces, state transitions, run paths or failure behavior, update the page in the same PR. When a change affects any user-visible capability—including tools, skills, channel behavior, web console UI, account/team management, permissions, approvals, privacy or billing—update the affected articles in `knowledge/manual/` and their `knowledge/locales/{zh,pt-BR}/` translations in the same PR. Before opening a PR that modifies `docs/*.md` or user-visible behavior, reverse-look up `knowledge/manual/*.md` by `ownerDoc:` and also check the four cross-cutting hub/boundary pages (`unsupported-and-boundaries.md`, `approvals.md`, `data-and-privacy.md`, `console-overview.md`), especially when turning a previously unsupported action into a supported one. Internal refactors that keep these contracts need no doc change. Link to source files and symbols rather than copying implementation details that change easily; do write down field meanings and constraints a signature cannot express. Pages describe current behavior; keep proposals in issues or PR descriptions.
- **Describing semantic changes in a PR.** For each affected area, state what triggers the change and the behavior before and after, including changes to interfaces, state, compatibility and failure behavior. Link the affected page, the implementation and the verification evidence. Explicitly state the product manual impact—either list the updated `knowledge/manual/` articles (and `zh`/`pt-BR` locales) or state why no manual update is needed. For a pure refactor, say behavior is unchanged.
- **Reviewing.** Find the affected run paths. Verify the author's before/after claims against the base and head code, following callers and state transitions beyond the changed lines. Check that changed contracts are reflected in `docs/`, that user-visible changes (including console UI, permissions, approvals, privacy, billing and lifted boundaries) updated `knowledge/manual/` (including `ownerDoc`-linked articles and the four hub/boundary pages) plus `knowledge/locales/{zh,pt-BR}/`, and that source links still resolve. Check that cited tests or run evidence cover the claimed behavior, and name checks that were not run. Updated docs do not prove the implementation correct.

Keep duplicate prevention simple: an interrupted turn, send, or tool call is marked `unknown` and never replayed automatically. Do not add pre-write ledgers, idempotency keys, or per-call fencing unless a concrete incident requires it, and push back on review findings that only add such layers.

### Scoping a bug fix

Trace the unexpected behavior to the code that performs the action. Try removing or narrowing the rule that caused it. Before adding state or a protocol marker, identify a concrete case the simpler fix gets wrong. Reuse an existing regression test when it can cover the failure and the behavior that should still work.

## UI walkthroughs

- Before requesting review of a PR that changes frontend behavior, produce an HTML change demo with captioned screenshots and recordings from e2e tests covering the change (see [Reports](docs/testing.md#reports)). Publish it and comment its URL on the PR with `scripts/e2e/publish-report.mjs`; a local file alone is insufficient.
- A read-only walkthrough of the workbench pages, checking for errors, is a routine self-check after frontend changes.
- A rebase or a fix pushed after publishing makes the demo stale. Regenerate and republish it before review.
- End-to-end acceptance of a frontend change means both deliverables above. Either can be delegated to a subagent; review its report before relaying it. Hand-driven browser sessions and real-model or real-service spot checks ([WhatsApp and Eve check](docs/testing.md#whatsapp-and-eve-check), [real-service tests](docs/testing.md#real-service-tests)) are useful extras but do not replace them.

## One file view in every shell

What the model sees in `bash` and in the file tools (`read_file`, `write_file`, `edit_file`) is one file tree: the same paths with the same files. Nothing may exist in one and not in another.

- A path the model sees is the object's key in storage without the organization and the user: `/team/…` is `{orgId}/team/…`, and `/member/…` is `{orgId}/member/{userId}/…`. Do not add an alias, an overlay, a mount inside another space, a reserved name, or a path whose meaning depends on the chat.
- Something that is not stored (a built-in skill, a snapshot, a generated view) is not a file: give it to the model through a tool or the turn context.
- A new directory or mount goes into the file tools and the sandbox in the same change, with the same behavior when it is empty or not available, and a real sandbox test asserts it. The side-by-side table in [`docs/agent.md`](docs/agent.md#files-and-sandbox) lists every root; keep it complete.
- What a real machine has besides (`/opt/tools`, `/tmp`) is the sandbox's own, not a stored space.

## Verifying changes

Follow the [verification levels](docs/testing.md#verification-levels) and report each result in the PR. Cover behavior changes with unit, integration or fake-model e2e tests. Use an `#e2e` script to force tool paths. For prompt, tool, context, model or chat changes, run the real-model [WhatsApp and Eve check](docs/testing.md#whatsapp-and-eve-check) over the mock Graph API and turn findings into tests. For external API changes, run the service's [real test](docs/testing.md#real-service-tests) with product-shaped input.

## Pull requests and releases

- Open a verified PR with the affected docs and product manual links. Leave merging to the owner and keep auto-merge off. Merging to `main` runs production migrations and deploys the web app and Eve agent. `main` requires a PR and blocks force pushes. Run typecheck and tests on the final revision and after code-changing pushes. The full e2e workflow runs on manual dispatch.
- Findings from automated reviewers (for example Vercel Agent Review) on an open PR may be fixed and pushed without asking. Reply on each thread with the fixing commit.
- When `main` moves and the PR conflicts, rebase, rerun typecheck and every affected test suite, and push. Re-check the PR against the latest `AGENTS.md`: rules added on `main` apply to open PRs too.
- A question from the owner about why a change is made, or about its design, starts a discussion, not an instruction. Pause that item, give options with a recommendation, and continue after the owner decides. Unrelated work can continue.

## Release & Contract Guardrails

- External APIs (`/api/platform/*` and future public APIs) use date-based `Waka-Version` headers and shared Zod contracts in `apps/web/lib/contracts/`. `platform-contract-guard.test.ts` enforces this.
- Vercel deploys atomically. Keep both app versions working with expand/contract migrations. `scripts/check-migrations.mjs` checks destructive SQL.
- CI shards tests in parallel and skips database tests for docs-only PRs. Green CI on `main` triggers `.github/workflows/release.yml` to publish `vYYYY.MM.DD-N`.
- Prefer a code or test guard over another prose rule. Fail loudly and tell the contributor how to fix the failure.

## UI design principles

Avoid unnecessary secondary labels, descriptions, and redundant explanatory text. Let the layout communicate structure and meaning through visual hierarchy, grouping, spacing, alignment, typography, and clear control names.

Before adding any text, ask whether it provides essential information or merely repeats what the interface already communicates.

Prefer improving unclear layouts over adding explanatory paragraphs. Keep interfaces concise, purposeful, and visually balanced.

Preserve essential labels, accessibility, input constraints, error messages, and confirmation text for consequential actions. Never sacrifice usability for minimalism.

## Database design

Schema choices shape later technical and business decisions and are difficult to reverse. Do not add tables or fields casually. [`schema.ts`](packages/db/src/schema.ts) is the source of truth. Model CHECK constraints and partial indexes in the TypeScript schema. Keep trigger functions and triggers in the migration SQL. Review generated SQL against the deployed schema before committing it.

- **Add entities only when necessary.** Before adding a table or field, identify the code that reads it, the constraints or indexes that require it, and why existing tables cannot hold the data. If you cannot explain this, do not add it. Avoid abstractions introduced only for uniformity, such as a common parent table for all messaging platforms.
- **Store each fact once.** Do not persist values that can be derived. Event-time snapshots, such as the initiator or version at the time, are not duplicates. Explain intentional redundancy (tenant `organizationId`, scheduling caches, payload fields extracted for indexes, or idempotency keys) and its consistency guarantees in schema comments.
- **One value per field.** Do not concatenate our own keys, such as `platform:app:chat`, or put foreign keys or permission lists in JSON. Use multiple columns with a unique index for composite keys. Treat external SDK identifiers as opaque values; use the SDK's decoder when necessary. JSON is for content not used in queries, relations, or constraints, such as raw external events, configuration, and execution snapshots.
- **Enforce correctness with constraints.** Ownership fields such as `organizationId` and `userId` need foreign keys with explicit `onDelete` behavior. Tables without foreign keys, such as append-only audit logs, must document retention and deletion policies. Enforce uniqueness with indexes, not check-then-insert code.
- **Separate tables from files.** Data the system must query or enforce (tasks, reminders, members, connectors) belongs in tables. Documents the model reads or writes (memory, attachments, deliverables, drafts) belong in the workspace filesystem.
- **Remove unused fields.** Delete tables and columns without a business, constraint, recovery, or audit purpose. Test-only use does not justify keeping them.
- **Preserve framework-owned schemas.** Keep Better Auth's `user`, `session`, `account`, `verification`, `organization`, `member`, and `invitation` structures unchanged. Add fields only through `additionalFields` (see `apps/web/lib/auth/auth.ts`). Business tables may reference them but must not reuse their names.
- **OpenWaka migration history starts at v1.** Fresh databases apply the Drizzle baseline. Generate migrations with `pnpm db:generate` and keep applied migration files intact.

### Explicit disclosure and review of schema changes

A schema change is any change to `schema.ts` or any new migration: adding, altering, or dropping a table, column, index, or constraint. Reviewers must never discover one by reading the diff.

- **Before editing:** Tell the user explicitly, in a separate progress note, which tables you intend to add, alter, or drop. For each new table or column, explain its purpose, the code that reads/writes it, why an existing table or column cannot be reused, and when its data is cleaned up. If the need emerges during implementation, disclose it before proceeding. Code comments or a later PR description alone are insufficient.
- **Wait for approval:** Do not write a migration that adds a table or column until the owner agrees to the disclosure. Dropping unused tables or columns needs no approval. Put this constraint in every delegated task that might touch the schema.
- **At handoff:** Begin both the PR description and the final user reply with a bold database-change summary: how many tables are added, altered, and dropped, naming each table and the columns, indexes, or constraints that change. Explain the necessity, where migrations have already been applied, and whether existing data is deleted. Use English in the PR and the user's language in the reply. Repeat this even if an earlier progress note already mentioned it; do not bury it in feature or test lists.
- **For reviewers:** Prefix the PR title with `[Schema change]`. Put a GitHub `IMPORTANT` alert near the top of the description listing every table added, altered, or dropped and the migration name. Every human or agent review brief must list them and ask, for each new table or column: “Is this necessary?” and “Can an existing table or a simpler design serve the same purpose?” Reviewers must give a reasoned retain/reuse/remove recommendation for each new table or column and assess cleanup and migration impact. The author's justification does not substitute for the reviewer's conclusion.
