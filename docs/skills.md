# Skills

A skill is a short written procedure that teaches Waka how your team does one kind of work: when to use it, the steps, how numbers are defined, what the output looks like. Skills follow the [Agent Skills](https://agentskills.io) format, so a folder written for another tool usually works here too.

| Skill source | Where it lives | How the team manages it |
| --- | --- | --- |
| Team | `/team/skills/<name>/` in team storage | Admins manage these packages in chat or on the Skills page. |
| Built-in | [Agent code](../apps/web/agent/skills) | Changes ship with the application. |
| Waka-provided | [Repository packages](../skills) | Members can browse and export available packages on the Skills page. Admins can toggle them or copy them to a team skill. |

There are no per-member skills: a team skill is visible to every member of the team.

## Format

A skill is a folder with a `SKILL.md` at its root and any supporting files (`scripts/`, `references/`, `assets/`, other text or binary files).

```markdown
---
name: weekly-sales-report
description: Summarize last week's sales, refunds and best sellers. Use when someone asks for a sales report.
---

1. Pull the orders for the date range ...
```

`SKILL.md` starts with YAML frontmatter, then the instructions for the model. The checks live in [skill-file.ts](../packages/db/src/skill-file.ts):

| Field | Rule |
| --- | --- |
| `name` | Required. 1 to 64 lowercase letters, digits and single hyphens, not starting or ending with a hyphen. Must equal the folder name. |
| `description` | Required, at most 1024 characters. This is what the model reads to decide whether to load the skill, so say what it does and when to use it. |
| `license`, `compatibility` (at most 500 characters), `metadata` (string values), `allowed-tools` (space-separated string) | Optional |

Extra frontmatter fields and non-string metadata entries remain in the source file. The import preview and detail page list their names. A space-separated string in `metadata.waka-connectors` declares providers such as `gmail shopify`. Waka checks the current member’s visible personal and team accounts each turn. A missing provider prompts setup in Integrations. Expired or reconnecting accounts prompt reconnection unless another visible account is active. `SKILL.md` can be at most 64 KB; longer material belongs in `references/`. When `allowed-tools` is set, the loaded skill ends with "This skill requires: ...", so the model reports a gap if one of those tools is missing.

A folder that is not a valid skill (missing or invalid `SKILL.md`, bad name) is not offered to the agent and not shown on the Skills page.

### Off

A file named `.disabled` in a skill's folder (`/team/skills/<name>/.disabled`, any content) turns the skill off: the agent is not given it, and its files stay. The Skills page still lists it, marked Off. The marker is not one of the skill's files: the page does not show it, the ZIP download leaves it out, and an upload skips it like any dot-file. Removing the file turns the skill on again. See `SKILL_DISABLED_FILE` in [skill-folders.ts](../packages/db/src/skill-folders.ts).

### Reserved names

Built-in skills own their names, and a team folder with the same name is ignored:

| Name | Purpose |
| --- | --- |
| `skill-creator` | Adds, changes, removes, installs and exports team skills from chat |
| `aisa` | How to use the built-in AIsa data tools. The skill is always listed; the tools it points at need `AISA_API_KEY` (see [agent.md](agent.md)). |

The names and descriptions are in [builtin-skills.ts](../packages/db/src/builtin-skills.ts).

## Team skills at a turn

[team.ts](../apps/web/agent/skills/team.ts) resolves the current team skills when Eve builds a model call. It lists the folders under `/team/skills/` in the team's storage, validates each `SKILL.md` ([team-skills.ts](../apps/web/agent/lib/team-skills.ts), [skill-folders.ts](../packages/db/src/skill-folders.ts)), skips skills that are off, and hands Eve each other valid skill with its description, its instructions and every other file of the folder. Eve puts the names and descriptions in front of the model, and the model loads one with `eve__skill` when the request matches; the supporting files are then available in the sandbox next to it. Eve receives supporting files as bytes. Their contents stay out of the session memo, so even a package larger than Eve’s 1 MB memo limit can load. The turn memo keeps the enabled skill descriptions, instructions, connector guidance, and asset paths and etags. Steps on a warm worker reuse the matching file bytes from its bounded object cache. A cold worker fetches the listed version and skips a package if an asset has changed. An unusually large index (256 KiB or more) is re-listed to stay within the workflow limit. The next turn sees edits and account changes.

The same files are the ones the console shows: a skill has no table, version or owner record.

## Request a skill by name

Start a Web, WhatsApp, Telegram or iMessage message with `/skill-name`, followed by an optional request. For example, `/weekly-sales-report summarize last week` asks Waka to load the skill with `eve__skill` before answering. In Slack, start with a mention of the OpenWaka bot, as in `@OpenWaka /weekly-sales-report summarize last week`. The Web composer suggests available names as you type. Click one or use the arrow keys and Enter to insert it, then write the request and send.

Only a registered built-in, enabled team skill, or enabled managed skill available to this team is recognized. Unrecognized commands pass through as ordinary messages. Telegram handles its existing `/start` account-linking command first.

## Creating and changing skills

### In chat

An admin can ask Waka to make a skill from a conversation ("turn the way we just did this into a team skill"), change one, delete one, install one from a ZIP they sent or a public repository link, or send one back as a ZIP (WhatsApp only). The agent loads `skill-creator` and works on `/team/skills/<name>/` with its ordinary file tools. The rules it follows, from [skill-creator.ts](../apps/web/agent/skills/skill-creator.ts):

- Ask before overwriting a name during creation or installation. Put connector calls in the instructions via `connector_*` tools and declare their providers. To customize a managed skill, work on a newly named team copy.
- Draft in the session workspace, test scripts on sample input, then publish by writing the folder.
- For an archive or repository holding several skills, ask which one to install, and install only that one.
- Share a skill by zipping its folder and sending it with `send_file`, which works only in WhatsApp; elsewhere the console's download does the same.

Only an admin's chat can write `/team/skills`; reading it is open to every turn. For anyone else (a member, or a team-scoped run that acts for no member) a write is refused, and the model is told to tell the user to ask an admin or to offer to save the skill in their private files under `/member`. The check is `canChangeTeamSkills` in [workspace.ts](../apps/web/agent/lib/workspace.ts), which looks up the member's current role on each call, and it is enforced in two places:

- `write_file` and `edit_file` go through `withWorkspace`, which refuses a path at or under `/team/skills` with "Only an admin can change team skills. …" before the file is touched.
- On Vercel the sandbox's S3 credentials deny writing and deleting under `{orgId}/team/skills/` unless the member is an admin (`teamSkillsWritable` in [sandbox-credentials.ts](../packages/db/src/sandbox-credentials.ts)), so `bash` (`rm`, `mv`, redirects) fails there too. A role change remounts the spaces with new credentials on the next tool call.

### In the console

The Skills page (`/skills`, `apps/web/app/(app)/(workbench)/skills`) lists a team's skills in a tree with search over names and files, and opens one skill at a time. Its home explains skills; admins also get "Teach Waka a new skill" there (a message to copy into chat, and upload). The page's logic is in [skills-api.ts](../apps/web/lib/api/skills-api.ts) and [skill-upload.ts](../apps/web/lib/api/skill-upload.ts).

| Action | Who |
| --- | --- |
| Browse skills, read `SKILL.md` and other files, download a skill as `<name>.zip` | Any member |
| Import a skill from a ZIP, folder, or public GitHub repository | Admins |
| Edit a text file of a skill | Admins |
| Turn a skill off or on | Admins |
| Delete a skill | Admins |

Markdown files render as documents, other text files as code, and binary files are download-only. A skill that is off has an Off badge in the tree and a band on its page; members see the same, read-only.

**Off and on.** The "More actions" menu on a skill's page turns it off or on at once (`PATCH /api/orgs/{orgId}/skills/{name}` with `{ enabled }`), which writes or removes the [`.disabled` marker](#off). If creating the marker would exceed the workspace path limit, the API returns 413, keeps the skill enabled and emits no change event. On success the toast offers Undo, and the band on a skill that is off has a Turn on button. The change applies from the agent's next turn.

**Delete.** "Delete skill" in the same menu asks for confirmation, then removes the folder and every file in it (`DELETE /api/orgs/{orgId}/skills/{name}`) and returns to the Skills home. It cannot be undone.

**Import.** Pick a ZIP or folder, or enter a public HTTPS GitHub repository or directory URL. When a repository has multiple skills, choose one directory. Malformed URLs and invalid path encodings return `400 invalid_input` with the accepted URL format. The GitHub preview records the exact commit. Choosing a directory and confirming the import use that commit even if a branch moves or disappears. A nested skill is a separate choice. Files are fetched with their original Git names. The selected package uses the same Unicode-normalized paths and duplicate checks as an uploaded folder. See [skill-github.ts](../apps/web/lib/api/skill-github.ts).

Before confirmation the dialog shows the skill's name, description, files, ignored fields, declared connectors, and skipped files. It flags files under `scripts/`, files marked executable in the ZIP or Git tree, recognized script extensions, and files starting with a shebang (`#!`). This list helps admins inspect a package. Instructions in `SKILL.md` can also ask Waka to run commands.

| Limit | Value |
| --- | --- |
| ZIP size | 4 MB |
| Files per skill | 100 |
| One file | 1 MB |
| Whole skill | 5 MB |
| `SKILL.md` | 64 KB |

- The upload must hold exactly one skill: `SKILL.md` at the top level, or at the top level of the one folder that holds everything. Several skills in one archive are refused.
- The skill's name is the `name` in `SKILL.md`, and it becomes the folder name. A matching team skill requires explicit confirmation to replace all its files. Its on/off setting is preserved. A folder that is not a valid team skill, or a built-in name, cannot be replaced by an import.
- Dot-files and dot-folders, `__MACOSX`, `.git`, `node_modules`, `__pycache__`, `.pyc` files and symlinks are skipped and reported. Files under `scripts/` and files marked executable in the ZIP or Git tree are stored as executable.
- The server backs up an existing package in memory (up to 5 MB), writes the incoming files with `SKILL.md` last, and removes obsolete files and directories. If a path changes between file and directory, the old path must be cleared first. A failed write restores the original contents and modes. A successful replacement cannot be undone.
- A simultaneous console change to the same skill returns a conflict. Each storage write is separate, so a reader can see an overwrite in progress.
- A skill joins the team immediately, with no review.

**Edit.** An admin can edit any text file of a skill (up to 1 MB). The file is saved only if it has not changed since it was opened; otherwise the editor reports a conflict and offers to copy the edit and reload. Saving `SKILL.md` re-runs the format checks, including that `name` still matches the folder. The editor cannot add or remove files.

**Download.** `<name>.zip` holds the folder under `<name>/` with file modes preserved, up to 64 MB.

The page's data hooks are [use-skills.ts](../apps/web/lib/use-skills.ts) and [skill-upload-source.ts](../apps/web/lib/skill-upload-source.ts); the file viewers are in [skill-viewers.tsx](../apps/web/components/skill-viewers.tsx).


## Waka-provided skills

Repository packages under `skills/<name>/` are bundled into the Web and agent deployments. Members can browse and export the original package. Admins can copy it to a new team skill or toggle it for their organization. A valid, enabled team package with the same name takes precedence. Disabling or deleting it reveals the enabled managed version. The original remains available to browse and export.

The [brand-kit skill](../skills/brand-kit/SKILL.md) opens from Team settings as a prefilled chat request. Like the file-format utilities, it has no gallery card. It creates or refreshes `/team/brand/DESIGN.md` and `/team/brand/assets/` using ordinary shared team files. The managed skill and [automatic reminder](agent.md#workspace-personalization) are limited to verified internal chats and internal team tasks. This leaves existing [team file access](agent.md#files-and-sandbox) unchanged.

Add a package with `pnpm new:skill <slug>` ([`scripts/new-skill.mjs`](../scripts/new-skill.mjs)). The slug uses the same rule as [`name`](#format): 1 to 64 lowercase letters, digits and single hyphens, not starting or ending with a hyphen. The command writes `skills/<slug>/SKILL.md` with that name and a description. An existing `skills/<slug>/` directory is left unchanged and the command exits with an error. `--scripts` also creates an empty `skills/<slug>/scripts/` directory. Replace the generated description and steps with the real procedure.

In repository packages, write tool calls in inline code with parentheses, such as `aisa_search()`. The managed-skill test checks these references throughout the Markdown files and validates the tools declared in each manifest.

Waka-provided packages include `influencer-outreach`, `ad-library-spy`, `b2b-lead-finder`, `amazon-category-report`, `keyword-niche-research`, `competitor-site-intel`, `ai-visibility-check`, `social-trend-radar`, `demand-signal-finder`, `voice-of-customer-miner`, `account-tracker`, `cn-content-research`, `brand-kit`, `xlsx`, `docx`, `pptx`, and `pdf`, and start enabled for every organization. Organization-specific opt-outs are stored in `{orgId}/meta/managed-skills.json`.

When a Waka-provided or team skill pins verified AIsa MCP tool names and argument shapes (as `influencer-outreach`, `ad-library-spy`, `b2b-lead-finder`, `keyword-niche-research`, `competitor-site-intel`, `ai-visibility-check`, `social-trend-radar`, `demand-signal-finder`, `voice-of-customer-miner`, `account-tracker`, and `cn-content-research` do), the built-in `aisa` skill allows skipping `aisa_search` and calling `aisa_quote` then `aisa_run` directly, falling back to `aisa_get_schema` or `aisa_search` only on validation or tool-not-found errors.
