---
id: console-overview
title: The Waka console
summary: A tour of the Waka web console: each sidebar and Settings page, which language Waka replies in, and which settings only team admins can change.
category: workspace
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web]
ownerDoc: docs/architecture.md
---

## What it does

The web console is where you chat with Waka in the browser and set up everything around it. The sidebar has the pages for daily work. The gear next to your name at the bottom opens Settings, with the pages for the team, its members, billing and your profile; Back to Waka returns to the main pages.

Main pages:

- Chat: your private web conversation with Waka for the current team.
- Chat apps: link your own WhatsApp, Telegram or iMessage account, and see the team's Slack connection.
- Scheduled tasks: your tasks and the team's tasks, in a list or a calendar. Create a task with New task, or edit, duplicate, pause, resume or cancel one.
- Integrations: connect outside services as private or team accounts, and see the team's custom MCP servers.
- Docs: the online Docs your team has published with Waka. Search, filter, open, download or share them.
- Skills: browse the built-in and team skills and download them.

Settings pages:

- Team: the team's name and avatar, the name Waka uses in chats, its reply language and the team time zone. Set the [communication style and workspace instructions or start a brand kit](personalization-and-brand-kit.md).
- Members: everyone on the team, with their role, join date and whether they linked WhatsApp, Telegram or iMessage.
- Billing: the team's credits and plan. It appears only when billing is turned on for your installation.
- Profile: your name, email, language (English, Simplified Chinese, Brazilian Portuguese or German) and time zone, the teams you belong to, Leave team, Delete account and Sign out.

A new team starts on Setup, a checklist of first steps: link a chat app, connect a tool and have Waka do one thing, make it a routine, and invite your teammates. Finish setup opens Chat. Until you link a chat app, a Set up Waka card at the bottom of the sidebar shows how many steps are done and opens Setup again; the × hides it for that team in your browser. See [Getting started](getting-started.md). The tool step needs an active private or team account you can use, or an enabled custom MCP server. Expired accounts and sign-ins in progress do not count. For a custom OAuth server, complete authorization in Integrations to finish the tool step.

## Availability and prerequisites

Everyone on a team can open every page; the difference is what they can change. Slack-only members cannot sign in to the console. Some pages depend on what your installation has set up: Chat apps shows WhatsApp, Telegram, iMessage or Slack as not set up until the installation configures them, Integrations needs the connection catalog for outside services, and Billing exists only when billing is on.

The team menu at the top of the sidebar shows the current team. Use it to switch team, create a new team where your installation allows several teams, or manage your account and teams. Your account menu at the bottom shows your team's credits (when billing is on), Profile, the console language and Sign out.

## How to use it

What members can do, and what is reserved for admins:

- Chat apps: everyone links and unlinks only their own accounts. Only admins connect or disconnect the team's Slack workspace.
- Scheduled tasks: everyone manages their own personal tasks and can pause a team task. Other changes to a team task need its creator or an admin.
- Integrations: everyone can add private accounts that only they can use. Only admins add or manage team accounts and custom MCP servers.
- Docs: the creator of a Doc or an admin can rename it, delete it or change who can see it.
- Skills: only admins add, import, edit, turn on or off, or delete team skills, and turn built-in skills on or off.
- Team lets everyone choose their [personal model](model-selection.md). Only admins change shared settings, transfer admin or delete the team.
- Members: everyone sees the list. Only admins invite people, manage invitations and the invite link, change roles and remove people.
- Billing: everyone sees the balance and the current plan, and members can ask an admin for more credits. Only admins change the plan, buy credits, set up automatic top-ups and see invoices. Billing also shows your own usage, or team usage by member, scheduled task and channel for admins.
- Profile: always your own; each person edits only their own profile.

## Limits and boundaries

- Web chat takes text and attached files up to 25 MB each. Voice recordings are transcribed only in WhatsApp.
- Everything you see is for the current team. Switching team switches the chat, tasks, Docs, skills, members and billing shown.
- The console cannot set up WhatsApp, Telegram, iMessage or the Slack app itself; that is done by whoever runs your installation. When an app is not set up, members see "Not available yet — ask your admin".
- Deleting a team from the Team page or deleting your account from Profile is immediate and permanent and requires secondary verification; see [Data and privacy](data-and-privacy.md) for verification methods, sole-admin rules and billing blocks.

## Common misconceptions

- "Admins see a different console." Admins see the same pages, with extra controls such as Invite people, team settings and plan changes.
- "The Docs page holds all my files." It lists published Docs. Files Waka keeps for you or the team are reached through Waka in chat.
- "Changing the console language changes Waka's replies." It changes the console's language. In chat, Waka replies in the language of your latest message. The team reply language (or your own language setting, if the team has none) is used for scheduled task results, Waka's fixed Slack messages, and messages with no clear language, such as only a link, file or emoji.
