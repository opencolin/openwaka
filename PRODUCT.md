# Product Truth · OpenWaka

## Platform

Web (modern desktop and mobile browsers) for the console and the public pages. The agent itself is also reachable in WhatsApp, Telegram, iMessage and Slack. In the UI the product and the agent are called "Waka".

## Users

Teams that want an AI coworker. An admin sets up the team, connects integrations and invites people; members chat with Waka, link their own chat-app accounts and read what it produces. Visitors to the public pages are people evaluating the product.

## Product Purpose

OpenWaka is a team AI coworker. People ask it for work in web chat or in a chat app. It pulls data from connected tools, writes reports, runs scheduled tasks, and asks before anything hard to undo. The console is where a team sets that up and inspects the results: chat, chat-app links, scheduled tasks, integrations, published Docs, skills, members and billing.

## Positioning

OpenWaka is a coworker, not a tool.
- **Chat first**: the main surface is conversation. Web chat is built into the console; WhatsApp, Telegram, iMessage and Slack are chat apps an admin connects once and members then link to their own accounts.
- **Team-scoped**: everything the console shows belongs to the current team. A person can belong to several teams and switch between them.
- **Honest about state**: a chat app is "connected" only when a real link exists; the console does not present unconfigured or unavailable things as working.

## Navigation Modules

The console opens on Chat (`/chat`). The sidebar has the main modules; Settings swaps the sidebar for the settings list, with "Back to Waka" on top.

Main modules:

1. **Chat** (`/chat`): web chat for the current team, with `!fast` and `!deep` for one reply.
2. **Chat apps** (`/channels`): WhatsApp, Telegram and iMessage as this deployment has configured them, with each member's own link; the team's own Slack app, which an admin connects and disconnects here. Admins can set models for joined Slack channels. Unconfigured apps show an admin setup hint.
3. **Scheduled tasks** (`/reminders`, `/reminders/[reminderId]`): one-off and recurring tasks, as a list or a calendar. Create, edit, pause, resume, cancel (final), run now, and see run history.
4. **Integrations** (`/connector`, `/connector/[service]`): catalog of connectors with team or personal accounts, plus custom MCP servers (`/connector/mcp/[id]`).
5. **Docs** (`/docs`): the team's published documents, with search, filters and sharing. `/docs/[docId]` is the reader, which has no sidebar.
6. **Skills** (`/skills`, `/skills/[name]`): the team's skills. Everyone reads the files; admins upload, edit text files and download.

Settings:

- **Team** (`/team`): all members can set their personal model and start brand kit setup in chat. Admins manage the name, avatar, agent display name, communication style, workspace instructions, workspace and command models, and team deletion.
- **Members** (`/members`): members and pending invitations. Admins invite by email or share an invitation link, change roles and remove members; anyone can leave. Roles are admin and member.
- **Billing** (`/billing`): credits, personal or team usage, plan, top-ups. Exists only when billing is enabled on the deployment; otherwise the page is a 404 and the link is hidden.
- **Profile** (`/account`): name, email, language, time zone, teams, sign out.

Standalone pages (no sidebar): sign-in, create team, pick team, accept invitation or join link, and the 404 page.

## Localization

- **Locales**: English (`en`), Simplified Chinese (`zh`), Brazilian Portuguese (`pt-BR`) and German (`de`).
- **Console and Docs reader**: the first paint is rendered in the right language on the server: cookie `waka_locale`, then the browser's `Accept-Language`, then English. A signed-in account's saved language is adopted once the session loads.
- **Switching**: the account menu, the Profile page and the sign-in pages switch without a reload. The choice is stored in the `waka_locale` cookie and in `localStorage` (`waka_locale_preference`), and, when signed in, on the account, which also picks the language of emails. `<html lang>` and the page title follow.
- **Public pages** (`/`, `/product…`, `/solutions…`, `/playbooks`; the old `/integrations/<channel>` pages redirect to the homepage): the address picks the language (English unprefixed, `/zh`, `/pt-br`). There is no redirect by cookie or browser language; a suggestion bar offers the browser's language instead. Visiting a page does not change the stored preference.
- **Strings**: console text lives in `lib/i18n.tsx` (English, Chinese) and `lib/locales/pt-BR.json`; public page copy lives in `messages/<locale>.json`.
- **User content stays as written**: names, task titles and skill files are never translated or truncated.

## Operating Context & State

- Data is stored per team in Postgres; the console reads and writes it through team-scoped APIs. Files and published Docs live in S3-compatible storage.
- Signed-out visitors to a console page are sent to `/login?next=<path>`. Signed-in users without a team are sent to `/onboarding/org`; after sign-in a user with no team gets one created automatically, unless they are following an invitation or join link.
- After sign-in with no `next`, a user with one team goes to `/chat`; a user with several teams goes to `/orgs` to pick one.
- Public pages are server-rendered per locale and indexable; console pages are not indexed.
- The language preference and the reminders list/calendar choice live in the browser, apart from team data.
