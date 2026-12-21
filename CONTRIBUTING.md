# Contributing

Issues and pull requests are welcome. Contributors follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md), not in an issue.

By contributing, you accept the contribution terms in [LICENSE](LICENSE): the producer may change the license, and may use your contributions commercially, including in its hosted service.

## Set up

To try OpenWaka without a development setup, [run it with Docker Compose](README.md#run-with-docker-compose). To work on the code, run it from source. You need **Node.js 26**, **pnpm 12.25.1** and **Docker** for the agent’s sandbox.

**1. Start PostgreSQL.** If you already have PostgreSQL 16 or later on `localhost:5432`, use that instance. Otherwise, start one with Docker.

```bash
docker run -d --name waka-postgres -p 5432:5432 \
  -e POSTGRES_USER=waka -e POSTGRES_PASSWORD=waka -e POSTGRES_DB=waka postgres:16
```

**2. Install dependencies and start the app.**

```bash
git clone https://github.com/openwaka/openwaka.git
cd openwaka
pnpm install --frozen-lockfile
pnpm dev:all                  # http://localhost:3000
```

On first run, `pnpm dev:all` creates `.env` from `.env.example` with a random `BETTER_AUTH_SECRET`. It creates the database if needed, applies migrations and starts the dev server. Workspace files default to `.data/blobs` unless you configure another directory or S3.

**3. Open [the local console](http://localhost:3000/login)** and create an account with a password. You can explore the console without a model key. For AI replies, add `AI_GATEWAY_API_KEY=...` to the repository-root `.env` and restart `pnpm dev:all`.

[Get an AI Gateway key](https://vercel.com/docs/ai-gateway) · [Manual setup](docs/deploy/self-host-on-vercel.md#run-locally) · [Development credentials](docs/deploy/env.md#development-and-production-instances)

Tests use the same local Postgres; they create and drop their own `waka_test_*` databases ([Testing](docs/testing.md)).

## Development commands

```bash
pnpm lint        # ESLint for web, type checks for packages
pnpm typecheck   # TypeScript
pnpm test        # unit and integration tests on disposable databases
pnpm e2e         # end-to-end flows on a local stack with fake services
pnpm build       # production build
```

See [Testing](docs/testing.md).

## Project structure

```
apps/web/                   Next.js console, API, homepage and product docs site
apps/web/agent/             Eve agent: channels, tools, skills, schedules, sandbox
packages/db/                Drizzle schema, migrations, storage and data access
packages/connector-client/  OOMOL connector client and custom MCP transport
skills/                     Built-in Waka skills
knowledge/                  Product manual and its translations
docs/                       Engineering documentation
docker/                     Docker Compose stack for a local trial
scripts/                    Dev, test, e2e and build scripts
```

Good places to start are the [good first issues](https://github.com/openwaka/openwaka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22). Ask questions in [GitHub Discussions](https://github.com/openwaka/openwaka/discussions) or on [Discord](https://discord.gg/2gqB7tdAzh).

## Agree on larger changes first

Open an issue and wait for a maintainer to agree before you write code for:

- a new channel, messaging provider or external service integration;
- changes to permissions, approvals, privacy, billing or who can see team data;
- a new user-facing feature, tool or skill;
- a database schema change ([rules below](#database-schema-changes)).

Use the [feature request form](https://github.com/openwaka/openwaka/issues/new?template=feature_request.yml). Describe the problem, the proposed behavior, what is out of scope, and how you will test it against the real service. A maintainer replies with one of: go ahead, go ahead with a narrower scope, or not planned. Link the issue from the pull request.

Bug fixes, documentation, translations and small improvements to existing behavior need no prior issue.

A large pull request opened without an agreed issue may be closed, even if the code is good. Every merged feature is code the maintainers keep working as providers and the product change, so we merge what fits the roadmap and what we can test and support.

## Before you open a pull request

- Run `pnpm lint`, `pnpm typecheck` and `pnpm test`. CI runs the same checks on every pull request.
- Every behavior change lands with a deterministic test: a unit or integration test, or an end-to-end spec with the fake model (`pnpm e2e <spec>`). See [verification levels](docs/testing.md#verification-levels).
- When documented behavior changes, update the matching page under `docs/` in the same pull request.
- Add every user-facing string in English, Simplified Chinese, Brazilian Portuguese and German ([`apps/web/messages/`](apps/web/messages)).
- Keep changes small. Reuse existing code rather than adding layers.

## Commits and pull requests

- Write commit messages, pull request titles and descriptions, code comments and docs in English.
- One topic per branch and pull request.
- Fill in the pull request template: for each affected area, what triggers the change and the behavior before and after, with links to the docs page and the tests. For a refactor, say behavior is unchanged. List each check you ran, with its result, under **Validation**.
- Maintainers review and merge.

## What a pull request needs before merge

The checks above apply to every pull request. On top of them, what a change must show before it can merge depends on its risk. [Verification levels](docs/testing.md#verification-levels) lists the levels each kind of change requires.

| Change | Needs before merge |
| --- | --- |
| Bug fix, docs, translation, small change to existing behavior | Deterministic tests and a filled-in template |
| Calls to an external service, or a channel or messaging provider | An agreed issue, plus evidence of a real-service test under **Validation**: what you sent, what came back, and screenshots or message links. Without credentials, write "Not run". A maintainer then runs the test, and the pull request stays open until they have |
| Permissions, approvals, privacy, billing, team data | An agreed issue and a security review by a maintainer. Describe who can see or do what before and after, including people outside the team |
| New channel or large feature | All of the above, and the feature lands behind a [feature flag](docs/observability.md#feature-flags) that defaults to off. Maintainers turn it on after testing it in production |

Stacked pull requests that depend on an unmerged one are reviewed after the base merges.

## Database schema changes

A schema change is any edit to [`schema.ts`](packages/db/src/schema.ts) or a new migration. These are hard to reverse, so disclose them before writing them:

1. Open an issue naming each table, column, index or constraint you want to add, change or drop. For each new table or column, say what reads and writes it, why an existing one cannot hold the data, and when its data is cleaned up.
2. Wait for a maintainer to agree before adding a table or column. Dropping unused ones needs no prior approval.
3. In the pull request, prefix the title with `[Schema change]`, start the description with a bold summary of the tables changed, and add a GitHub `IMPORTANT` alert listing every table and the migration name.

The full rules are in [AGENTS.md](AGENTS.md#database-design), which also holds the repository's other conventions.
