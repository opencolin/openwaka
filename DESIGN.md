---
name: Waka
description: Console design system: rounded corners on a fixed radius scale, flat panels, #1029D6 as the only accent
theme: console
components_source:
  - https://github.com/shadcn-ui/ui
---

# Design Specification · Waka

The console (sign-in, team pages, every page in the sidebar) follows the rules below. For what each console page does, see [Console pages](docs/architecture.md#console-pages).

## Public Pages

The public site uses a warm paper background, dark ink, cobalt for actions and a little orange in the drawings. The full-width meeting scene introduces Waka as a member of the team. The night landscape closes the page. Use the matching spot illustrations for tasks, groups and examples. Keep the artwork out of the accessibility tree when the adjacent text covers the same information. Keep real app samples in the visual language of their own chat surface.

[Editorial CSS](apps/web/components/landing/editorial.css) scopes these styles to marketing. DM Sans is the reading face and Instrument Serif sets headings. The Chinese display stack uses system serif fonts. Font files and licenses ship locally. Keep the console on Inter. Marketing stays light, while the [documentation](apps/web/app/docs.css) retains light and dark themes.

The pages are Server Components rendered per locale. English, Chinese and Brazilian Portuguese copy lives in `messages/<locale>.json`, the product manual and the skill sources. Keep large data sets and long articles on the server. Interactive controls receive only the copy they need.

| [Homepage](docs/images/marketing-home.webp) | [Monthly allowance picker](docs/images/pricing-picker.webp) |
| --- | --- |
| ![Waka at the whiteboard with the team above the introduction and launch film](docs/images/marketing-home.webp) | ![All five monthly credit options visible on a 720px-tall screen](docs/images/pricing-picker.webp) |

### Share cards

[Card headlines](apps/web/i18n/share-cards.json) use the unprefixed public path as their key. Each translation has two lines separated by `\n`. The [template](scripts/share-cards/card.html) sets the second line in cobalt and pairs the text with the corresponding editorial illustration. The homepage, integrations and Docs have dedicated artwork alongside the template.

With Chrome and Noto Serif CJK SC installed, run `pnpm og:render / /pricing` to render specific paths or omit the paths to render every translation. Check the results at thumbnail size and commit the JPEGs under [public/og](apps/web/public/og) with their sources. Neither the application build nor a crawler request needs a browser or external fonts.

### Navigation

The [sticky header](apps/web/components/landing/landing-nav.tsx) has Product, Solutions and Resources disclosures, followed by Integrations and Pricing. When partner applications are enabled, show the localized Partner program link immediately after Pricing in both the header and the mobile drawer. The Product overview links to product sections and security. Solutions groups the audience pages and up to four playbooks per category. Resources links to documentation, help, homepage sections and the library. Disclosure panels support hover, click, Escape, focus exit and outside clicks. The mobile drawer loads on demand. Preserve language switching, social links and session-aware entry points. The [footer](apps/web/components/landing/channel-links.tsx) includes language links for crawlers.

### Homepage

1. The [panoramic hero](apps/web/components/landing/landing-view.tsx) includes a repository link, a two-line headline, an introduction with inline chat logos and a primary action. The launch video loads on demand in a native dialog.
2. The [interactive demo](apps/web/components/landing/home-demo.tsx) shows Slack, WhatsApp and Telegram. Each app has its own sample conversations. The demo pauses off screen and respects reduced motion. Preserve the chat app anchors.
3. The integration wall links to the searchable directory. Follow it with the rotating headline, collaboration sample, coworker capabilities, chat apps and setup steps.
4. [Team examples](apps/web/components/landing/team-examples.tsx) pair a real task prompt with an expandable spreadsheet sample. Users can open the relevant audience page or take that prompt to chat.
5. Task comparisons, an [open-source section](apps/web/components/landing/open-source.tsx) with deployment and release links, an approval example and the shared plan grid lead to the FAQ and closing call to action. Keep the answers visible to crawlers and consistent with structured data.

### Product and resources

- [Product](apps/web/components/landing/product-view.tsx) covers how to ask, tools, memory and skills, scheduled work, approvals, shared and private spaces, and the team profile. Link into relevant solutions and security. Old task pages under `/product` redirect to Solutions.
- Audience pages under `/solutions` pair a scene from each industry with a Slack handoff and expandable spreadsheet. Follow with relevant tasks, playbooks, reasons, setup, FAQ and related audiences.
- The [playbook library](apps/web/components/landing/playbook-library-view.tsx) filters by [category](apps/web/lib/skill-categories.ts). Its pictures match [skill pages](apps/web/components/landing/skill-solution-view.tsx). Supply a task drawing in `public/editorial/tasks` and register it in [illustration.tsx](apps/web/components/landing/illustration.tsx) or use category art. Console covers stay independent. Keep outcome summaries, report samples, steps, prompts and FAQs in `skills/<slug>/solution.md`. The playbook CTA opens chat with a prompt, preserving it through login.
- [Integrations](apps/web/app/(landing)/[locale]/integrations/page.tsx) combines text search with categories. Choosing a tool opens a chat prompt about connecting it. Include a link to the full catalog, setup guides and team examples.
- [Slack](apps/web/app/(landing)/[locale]/slack/page.tsx) pairs Add to Slack and localized help with the product page’s still Slack thread. Keep the three setup steps, AI accuracy warning and Slack plan requirements visible without expanding anything. Show the team card first during installation and four dismissible next steps after consent.
- [Partner program](apps/web/app/(landing)/[locale]/experts/page.tsx) uses the handshake illustration on the page and its share cards. The opening example matches the calculator defaults. Link the two audience examples to the Slack demo and prospecting playbook. Calculate commission using the public Team tiers and combined manual and automatic top-ups. Keep the blank email template inside the referral step, separate from the partner application. Show the time to reach the payout threshold separately from accrued commission, then show the referral process, partner kit, FAQ and night scene. All application links use the same destination.
- The support directory searches titles, summaries and groups from published documentation. Security explains permissions and approvals. Mobile and desktop readers can jump to document sections on security, support and legal pages. Documentation uses the Fumadocs notebook layout and keeps its own search, article navigation and Markdown links.

### Pricing

The [plan grid](apps/web/components/landing/pricing-view.tsx) compares Free, hosted Team and Self-Hosted. Reuse it on the homepage. The [tier picker](apps/web/components/landing/pricing-tier-picker.tsx) opens a radio group with five monthly credit amounts and prices. Use arrows, Home and End to change the selection. Enter commits the choice and Escape closes the menu. Reveal the entire menu when it opens near the bottom of the screen. The price and billing action reflect the selected allowance. The link preserves the tier through sign-in and preselects the matching allowance when available to a free team. Actual plan changes happen in Billing. The self-hosted option links to the repository.

Show how model work, paid lookups and scheduling affect usage, followed by top-ups, spend order, rollover, the shared balance, FAQs and a billing link. Do not present variable work as having a guaranteed credit price.

### Public content rules

- Copy states shipped behavior only. Samples are marked as samples and may use made-up names, files and numbers, but what Waka does in them is what it really does.
- Present Waka as a coworker in web chat, WhatsApp, Telegram and Slack. Show Slack channels for group conversations and identify sample reports as examples.
- WhatsApp copy says what ships: AI chat works for numbers from Brazil, the EU and EEA, and Türkiye; Waka reads photos and PDFs, transcribes voice notes and sends files back; scheduled results arrive only within 24 hours of the member's last message, and every page that offers a scheduled WhatsApp result says so.
- No customer quotes, ratings, outcome numbers or catalog counts.

## Design Principles

1. **Real component behavior**: interaction uses shadcn `base-nova` and the accessible primitives of `@base-ui/react` (Dialog, AlertDialog, Select, Tabs, Switch, Sidebar, Table), styled with Tailwind CSS v4. The primitives handle Escape, focus trapping and focus return.
2. **Rounded, flat, one accent**: corners follow the radius scale below; panels are white with a 1px border and no shadow; only overlays (dialogs, menus, dropdowns, toasts) have a shadow. The accent is used only for primary buttons, selected states, focus rings and the current value in charts.
3. **Show real state**: pages show the team's data and say what matters once, where it matters: a chat app that is not linked says so; a connection says whether it is personal or shared with the team. No "demo" or "local" badges.
4. **Three languages**: the whole console is available in English, Chinese and Brazilian Portuguese, and the first visit follows the browser language. The switch is in the account menu and on the Profile page and does not reload the page. Text people write stays as written.

## Tokens

Values live in the variables of [`globals.css`](apps/web/app/globals.css). Components use them through Tailwind class names; business components do not define their own colors.

| Purpose | Variable / class | Light |
| --- | --- | --- |
| Canvas | `bg-background` | `#FBFBFB` |
| Panel, input | `bg-card` | `#FFFFFF` |
| Sidebar / selected sidebar item | `bg-sidebar` / `bg-sidebar-accent` | `#F7F7F7` / `#EAEAEA` |
| Text: primary / secondary / weaker | `text-foreground` / `text-muted-foreground` / `text-subtle-foreground` | `#111111` / `#5E5E5E` / `#8A8A8A` |
| Border / input border / hover border | `border-border` / `border-input` / `border-input-hover` | `#E5E5E5` / `#D6D6D6` / `#BDBDBD` |
| Grey block / hover | `bg-muted` / `bg-accent` | `#F4F4F4` / `#EFEFEF` |
| List row hover / divider inside a panel | `bg-row-hover` / `divide-divider-subtle` | `#F7F7F7` / `#EDEDED` |
| Count pill | `bg-count` / `text-count-foreground` | `#E2E2E2` / `#3D3D3D` |
| Accent | `bg-primary`, `ring` | `#1029D6`, hover `#0C20B0` |
| Danger | `text-destructive` | `#B42318` |
| Healthy | `text-success` / `bg-success-dot` | `#127A3A` / `#1F9D55` |
| Needs attention | `text-warning` / `bg-warning-bg` / `bg-warning-dot` | `#8A5300` / `#FFF3DC` / `#E8A317` |

`text-subtle-foreground` is 3.4:1 on white: use it only for text that can be missed (counts, run numbers, a dash for an empty value); hints, labels and errors use `text-muted-foreground` (6.5:1). Status icons and dots use `success-dot` and `warning-dot`, not Tailwind palette colors.

Charts use `--chart-1` to `--chart-5`; the billing credit bar uses `--credit-1` to `--credit-4`. A dark set of every token is defined under `.dark`; nothing in the app sets that class.

## Components

- **Radius** (variables `--r-*`; radius grows with size, nested corners use outer radius − padding − border):

  | Class | Value | Used for |
  | --- | --- | --- |
  | `rounded-xs` | 4px | kbd, inline code, the tail corner of a chat bubble |
  | `rounded-sm` | 6px | menu and select items, tooltips, segmented items, `sm` / `xs` buttons, small team avatars |
  | `rounded-md` | 8px | buttons, inputs, selects, sidebar rows, icon tiles, team avatars |
  | `rounded-lg` | 10px | menus, dropdowns, popovers, the segmented track, notice boxes |
  | `rounded-xl` | 12px | panels, list panels, cards, settings panels, sample tables and cover frames |
  | `rounded-2xl` | 16px | dialogs, sheets (inner edge only), chat bubbles, the chat composer |
  | `rounded-3xl` | 20px | the public closing call to action |
  | `rounded-full` | — | badges, switches, count pills, person avatars, status dots, the send button |

  Lines have no corners: dividers, underlined tabs and the FAQ rules stay straight. A list panel that holds hover rows adds `overflow-hidden` so the rows follow its corners.
- **Button** ([`button.tsx`](apps/web/components/ui/button.tsx)): `default` solid blue, `outline` white with a grey border (most secondary actions), `secondary`, `ghost`, `destructive` white with red text and border, `link`. Heights: default 36px, sm 32px, lg 40px. Only color transitions; no shadow or movement.
- **Badge** ([`badge.tsx`](apps/web/components/ui/badge.tsx)): small pill label (`rounded-full`). `warning` (needs action), `success`, `info` (light blue), `secondary` (grey).
- **Segmented control**: `Tabs` default style: grey `rounded-lg` track, selected item white with a border at `rounded-sm`.
- **Billing usage** ([`billing-usage-view.tsx`](apps/web/components/billing-usage-view.tsx)) uses the same segmented tabs as channel filters. The daily bars use `chart-1` with date and cost on hover or focus. Arrow keys move between days. Member, task and channel tables share a row layout with a proportional bar, runs, share of period spend and credits. On narrow screens the tables stack.
- **Billing option grid** ([`billing-option-grid.tsx`](apps/web/components/billing-option-grid.tsx)): `rounded-lg` `@base-ui/react` `RadioGroup` / `Radio` grid for choosing plan tiers and credit top-up packs. Each cell leads with a `tabular-nums` primary figure (with an optional inline unit such as `/mo`), a supporting line below, and an optional quiet `secondary` badge (such as `Current`). Selected cells use `#1029D6` border, a 1px inset stroke and `bg-primary/5`; focus uses the standard `#1029D6` outline.
- **Focus**: controls (buttons, tabs, switches, links) show a 2px `ring` outline 2px outside; fields (input, textarea, select) turn their border `ring` with a 1px ring.
- **Connector credentials** use [`SecretField`](apps/web/components/connector-shared.tsx) for a label, optional help and a single-line or multiline control. Secret values always use a password input. Provider-specific application fields sit between Client Secret and permissions.
- **Avatars**: members use [`PersonAvatar`](apps/web/components/person-avatar.tsx) (solid colored circle, white initial, color chosen from the id); teams use `OrgAvatar` (`rounded-md` block, `rounded-sm` at 28px and below, inverted initial, or the uploaded image). The brand mark is [`WakaMark`](apps/web/components/waka-mark.tsx): a brand-blue circle with one open eye and one winking eye. `app/icon.svg`, `favicon.ico` and `apple-icon.png` use the same shape.
- **Icons**: [Lucide](https://lucide.dev); 18px with stroke 1.7 in the sidebar, 16px inline.

## Layout Patterns

- **Shell** ([`shell.tsx`](apps/web/components/shell.tsx)): a 248px sidebar on the left. At the top, the Waka mark, "Waka" and the current team (opens the team switcher); then the main navigation (Chat, Chat apps, Scheduled tasks, Integrations, Docs, Skills); at the bottom the account menu and the settings button, with a dismissible **Set up Waka** card above them (a `rounded-xl` white panel: title, `done/total` count, a 4px progress bar in the accent) while the member has not linked a chat app ([`setup-card.tsx`](apps/web/components/setup-card.tsx)). In settings the sidebar becomes the settings list (Team, Members, Billing when enabled, Profile) with "Back to Waka" on top. There is no top bar on desktop; on narrow screens a bar holding only the navigation toggle appears and the sidebar becomes a drawer.
- **Model picker** ([`ModelPicker`](apps/web/components/model-picker.tsx)) uses the shared Select in settings rows and Slack channel dialogs. Show the inherited choice first and tier labels only in the open list. Members see shared settings as text.
- **Slack card** (`/channels`): show the active account scope beside the workspace details. Admins change it with the shared `Switch` primitive. Members see the same status without a control.
- **Content area**: max width 1040px, 48px from the top. Docs list 976px; settings, Chat apps and integration pages 896px; Chat 768px.
- **Page header**: title 26px semibold, primary action at the top right.
- **Skills pages** (`/skills`, `/skills/[name]`; [`skills-sidebar.tsx`](apps/web/components/skills-sidebar.tsx), [`skill-file.tsx`](apps/web/components/skill-file.tsx)): the sidebar becomes a 272px skills navigation and the content area is a full-width white surface. Sidebar rows are 40px (skill rows 36px, file rows 34px, no icons); the selected row is grey with medium weight, not blue. The skills label is 13px grey with the count in a 20px-high grey block on the right. The reading page has one top bar of at least 60px (breadcrumb and actions). Markdown renders as body text in a column up to 760px; other text files go in a code viewer (a bordered panel up to 1040px wide whose header has the file name, language and line count, wrap and copy; the 52px line-number column cannot be selected). Code coloring has four classes, keyword, string, number and comment, set by `--code-keyword`, `--code-string`, `--code-number` and `--code-comment` in `globals.css` (a light and a dark value each, 4.5:1 or better on the card background). "About this skill" is a 380px popover under the info button. The skills home is one column up to 820px, with the steps stacked in a `bg-sidebar` panel.
- **Doc reader** (`/docs/<id>`, [`doc-reader.tsx`](apps/web/components/doc-reader.tsx)): no sidebar. A 56px white toolbar with a 1px bottom border sits over the published snapshot, which keeps its own reading theme in a frame filling the rest of the window. Left: ghost "Docs" back button, a 20px divider, then team › title (14px, title semibold) over a 12px grey line of visibility, version and time; visitors of a public link see the Waka mark and no team. Right: icon-only copy link, an outline "Download" menu (HTML, PDF, and attachments when there are any), the primary Share button for people who can manage the doc (outline with success text once public) and a ghost "⋯" menu. Notices (historical version, new version, errors) are bands under the toolbar. Below 768px only back, title, share and "⋯" stay; the rest moves into "⋯".
- **Tables in chat** (`[data-streamdown="table"]` in [`globals.css`](apps/web/app/globals.css)): one white bordered panel with a grey header row and no height limit; copy, download and full screen sit above its right edge. Each cell reserves up to 24 characters of width, so a wide table scrolls sideways, with a fade on the edge that hides more columns.
- **Replies in chat** (`.chat-reply` in [`globals.css`](apps/web/app/globals.css), [`chat-reply-parts.tsx`](apps/web/components/chat-reply-parts.tsx)): 15px body; headings 17px and 15px semibold with 20–24px above; lists hang their grey markers outside the text; quotes are upright grey text with a 2px left rule; links keep the body weight with a light underline; code blocks are one panel with a grey header like tables. Files and Docs that stand alone are 12px cards up to 384px wide: a 40px tinted type tile, the name, a 12px grey type line, and a download or open icon. Email addresses read as body text with a dotted underline and copy on click. A ghost Copy icon button sits under each finished reply.
- **Lists**: one white bordered panel, rows separated by 1px lines. Left: avatar or icon; title 14px medium, then a 13px grey meta line separated by `·`; right: grey time or status and actions. Above the panel: a segmented filter, a search box and dropdowns.
- The [integrations catalog](apps/web/components/connector-view.tsx) uses one **card grid** per tab with auto-fill columns at least 280px wide. **All** and **Connected** each show a service once. Keep the name above a one-line description that truncates before the status. Show active counts in **Team** then **Private** order, separated by a middle dot, and omit zero counts. On phones, the Custom MCP tab reads **MCP** to keep the tabs on one line.
- The [integration detail page](apps/web/components/connector-accounts.tsx) groups visible accounts into **Team** and **Private** panels in that order. Each nonempty panel has a heading and a [count pill](apps/web/components/connector-shared.tsx) covering all statuses. Leave 24px between panels and keep the scope in the heading. On narrow screens, place status badges and the reconnect action below the account details. With no accounts, show the zero count and a single dashed empty state.
- **Settings panel**: a section title above a white panel; each row has the label on the left (with an optional line of grey text) and a 300px control on the right. In [Team settings](apps/web/components/team-settings-view.tsx), use the shared Select for immediate tone changes. Pair the resizable Textarea with a character count and explicit Save button. Hide Save for members with read-only access. An outline link opens brand setup in chat.
- **Billing** (`/billing`; [`billing-view.tsx`](apps/web/components/billing-view.tsx), [`billing-plan.tsx`](apps/web/components/billing-plan.tsx), [`billing-top-ups.tsx`](apps/web/components/billing-top-ups.tsx)): two equal columns for `Credits` and `Plan`. On Free, `Credits` focuses on balance, breakdown and runway while `Plan` shows the free summary above a 1px rule and the Team `BillingOptionGrid` with a full-width primary upgrade CTA carrying the selected monthly price (plus an `Upgrade to Team` shortcut in the zero-balance paused banner). On Team, `Plan` shows the active monthly price, monthly credits and an outline `Change plan` button; opening the plan dialog embeds `BillingOptionGrid` (with a `Current` badge on the active tier) so admins can switch tiers in place with live-updated proration or next-renewal details. Top-up packs in the top-up dialog reuse the same `BillingOptionGrid`.
- **Standalone pages** (sign-in, create team, pick team, accept invitation, join link, 404; see [`auth-shell.tsx`](apps/web/components/auth-shell.tsx); the root 404's JS ships with every page, so it does not import `auth-shell` and [`not-found-view.tsx`](apps/web/components/not-found-view.tsx) draws the same layout on its own): one centered 400px column. Waka mark top left, the current account top right (not on the sign-in page), language picker in the footer.
- **Status pages** ([`status-page.tsx`](apps/web/components/status-page.tsx)): every full-page error shares one layout: the Waka mark top left (the current account top right on doc pages), then one centered column with an illustration, a 32px title (26px on a phone), one grey line on what happened, and 44px actions side by side (primary first; stacked full width on a phone), with an optional small line under them (support link, error code). Illustrations: the root 404 is "4, the Waka mark, 4" with the brand mark unchanged; doc states are a tilted doc card with a round badge, a blue lock for no access, a grey cloud-off (dashed card) for a load error and a grey trash can for a deleted doc. Access denied and not found share one message so a link does not reveal whether a doc exists; a load error (5xx or network) says so and offers Retry instead.

## Interaction Choices

- Keep a failed message together with its attachments. If the composer already contains a new draft, show the failed one separately above it and enable Restore when the composer is empty.
- A tooltip adds text to what the pointer is on; for anything with actions, use a popover opened by click.
- Reversible actions run immediately and offer "Undo". Irreversible actions confirm in place, for example disconnecting an integration. Consequential, bulk or must-stop actions use a dialog (AlertDialog), for example cancelling a scheduled task or deleting a team.
- A short form that needs no reference to the rest of the page: dialog. A long form that needs the page for reference: drawer (the integration details on a narrow screen are a bottom sheet). A form that is the main task: its own page.

## Copy and Naming

- UI copy says Team, not Organization.
- `/` is the public landing page. The console's first page is Chat (`/chat`). When a request says "home page", confirm which page is meant.
- Roles are admin and member. There is no Owner role.
- Third-party brand marks (sign-in buttons, chat-app logos, integration cards) come from the vendor's official brand assets with their original paths and colors. Cite the source in a code comment; do not redraw marks or take them from icon libraries.

## Motion

- Animate only transform and opacity; under reduced motion keep only necessary feedback.

## Typography

- Font: Inter (`next/font`, Latin subset) first, then the system stack and Chinese system fonts, with `sans-serif` as the last fallback. Body text is 14px.
- Headings use `text-wrap: balance`; body text uses `text-wrap: pretty`. Both apply globally to `h1`–`h4`, `p`, `li`, `dd` and the `*-title` / `*-description` slots.
- Chinese uses `line-break: strict` for strict punctuation rules. Spaces between Chinese and Latin text are written by hand in the copy; `text-autospace` is off because it splits file names and dates ("10 月 28 日 .xlsx").
- Bilingual and trilingual copy is chosen to fit the layout: in the same place no language should split a word across two lines or leave a large gap.
