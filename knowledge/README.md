# Product manual

`knowledge/manual/` describes what Waka can do as its users see it: one short article per feature, with what it does, where it works, how to use it, its limits and common misconceptions. It is the single source for these facts. Developer documentation stays in [`docs/`](../docs/).

The repository is public, so every article is public too. `visibility: internal` only means an article is written for Waka to calibrate its answers and is not meant for a public docs site; never put anything confidential in it.

## Article format

Each `manual/<id>.md` starts with this frontmatter, one `key: value` per line (lists in `[a, b]` form):

| Field | Meaning |
| --- | --- |
| `id` | Kebab-case, equal to the file name. |
| `title` | Short title, used as the heading on the Docs site. |
| `summary` | One sentence of at most 200 characters. The manual tool's list returns only IDs and summaries for the agent to choose from, so say what a user would ask about (settings, limits, who can do what); the Docs site also shows it under the title. |
| `category` | `getting-started`, `chat-apps`, `capabilities`, `integrations`, `automations`, `workspace`, `team-and-security`, `billing` or `boundaries`. These are the groups of the public Docs site. |
| `visibility` | `public`, or `internal` for articles written only for Waka. |
| `status` | `shipped`, `beta` (code exists but is not enabled everywhere) or `deprecated`. |
| `coversTools` | Agent tools the article explains, by tool name. |
| `coversSkills` | Built-in and managed skills the article explains. |
| `coversChannels` | Any of `web`, `whatsapp`, `telegram`, `imessage`, `slack`. |
| `ownerDoc` | The developer page under `docs/` with the implementation details, or `null`. |

The body has no H1 and exactly these H2 sections, in order: `What it does`, `Availability and prerequisites`, `How to use it`, `Limits and boundaries`, `Common misconceptions`. Describe implemented behavior only, in plain English for end users, without tool names or source paths. Keep the body within 6,000 characters (the build enforces it) so the manual tool returns the whole article; split a longer one.

## Unreleased features

[`unreleased.json`](unreleased.json) lists features that must not appear as available: each entry has an `id` (a `beta` article's id when there is one), a `reason`, and `terms` that public shipped articles must not contain. Every `beta` article needs an entry. To release a feature, set its article to `shipped` and remove its entry.

## Build and checks

[`build-product-manual.mjs`](../apps/web/scripts/build-product-manual.mjs) validates the articles and writes `apps/web/lib/generated/product-manual.json` (not committed) on install, `dev` and `build`; an invalid article fails the build. `pnpm test` runs the checks in [`apps/web/lib/knowledge/`](../apps/web/lib/knowledge/):

- every agent tool and built-in or managed skill is covered by a shipped article, and no article names one that no longer exists;
- public shipped articles contain no unreleased terms.

The public Docs site (`/docs`, `/docs/<id>`, `/docs/<id>.md`, `/llms.txt`, `/llms-full.txt`) publishes the articles that are `public` and `shipped`, grouped by `category`, from the same JSON; see [`product-docs.ts`](../apps/web/lib/product-docs.ts). Within a group, articles are in `id` order. A link to another article is written as `[Title](<id>.md)`: it works in the Markdown version and opens the article page on the site.

When a change adds, removes or changes what users can do, update the matching article in the same PR.

## Translations

The website's Docs also appear in Simplified Chinese (`/zh/docs`) and Brazilian Portuguese (`/pt-br/docs`). [`locales/zh/`](locales/zh/) and [`locales/pt-BR/`](locales/pt-BR/) hold one translation per published article, under the same file name, with this frontmatter:

| Field | Meaning |
| --- | --- |
| `id` | The English article's id. |
| `title`, `summary` | Translated. |
| `source` | The fingerprint of the English article the translation was made from. |

The body keeps the five H2 sections, translated as `功能说明` / `适用范围和前提条件` / `使用方法` / `限制和边界` / `常见误解` and `O que faz` / `Disponibilidade e pré-requisitos` / `Como usar` / `Limites` / `Equívocos comuns`; on the site each keeps its English anchor (`#how-to-use-it`). Links to other articles stay `[text](<id>.md)`.

[`build-docs-locales.mjs`](../apps/web/scripts/build-docs-locales.mjs) compiles them to `apps/web/lib/generated/docs-locales.json` (not committed). When an English article changes, `pnpm test` ([`locales.test.ts`](../apps/web/lib/knowledge/locales.test.ts)) fails and names each translation to update and the `source` to set once it is updated; a new article needs both translations. Only the website reads the translations: the Markdown, `llms.txt` and Waka's own manual lookups stay in English.
