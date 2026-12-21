<!-- Follow the semantic-change guidance in AGENTS.md ("Documentation and reviews"). -->
<!-- When changing the database schema (schema.ts or a new migration), follow AGENTS.md: prefix the title with [Schema change], begin with a bold database-change summary, and add an IMPORTANT alert listing every table added, altered, or dropped, the migration name, and the review questions. -->

Agreed issue: <!-- Link the issue where a maintainer agreed to this change. Required for new channels, external services, permissions, privacy, billing, new features and schema changes; write "Not needed" for bug fixes, docs and small changes. See CONTRIBUTING.md ("Agree on larger changes first"). -->

## Semantic changes

<!-- For each affected area: describe the trigger and before/after behavior, and link its page under docs/. For a pure refactor, state that behavior is unchanged. -->
<!-- Product manual impact (required): if what users can do changes—including tools, skills, channels, web console UI, account/team settings, permissions, approvals, privacy or billing—check `ownerDoc:` links and the four hub/boundary pages (`unsupported-and-boundaries.md`, `approvals.md`, `data-and-privacy.md`, `console-overview.md`), search every manual article and translation for keywords of the changed behavior, update `knowledge/manual/` and `knowledge/locales/{zh,pt-BR,de}/`, and list the updated articles here; otherwise explicitly state why no manual update is needed. -->

## Validation

<!-- Follow docs/testing.md#verification-levels: give the command and result for each level the change requires, explain any required level not run, and write "Not required" with the reason for the others. -->

- Deterministic tests (`pnpm test`, `pnpm e2e <spec>`):
- Real service tests (need development credentials; give what you sent, what came back, and screenshots or message links. If you have none, write "Not run": a maintainer runs them, and the pull request stays open until they have):
- Feature flag (new channels and large features; see CONTRIBUTING.md ("What a pull request needs before merge")): <!-- Name the flag and confirm it defaults to off, or write "Not applicable". -->

## Change demo

<!--
Required for frontend behavior changes (pages, copy, interactions, or layout):
pnpm e2e <spec> --report                                          # Builds .e2e/<run>/report.standalone.html locally.
Attach screenshots from the report, describe the covered scenarios and any changes not demonstrated, with reasons.
Maintainers only (needs the report's Vercel project):
node scripts/e2e/publish-report.mjs .e2e/<run> --pr <PR number>   # Publishes the URL as a PR comment.
Write "Not applicable" if there are no frontend changes.
-->
