---
id: overview
title: What Waka is
summary: Waka is your team's shared AI coworker. Each member talks to it privately in web chat, WhatsApp, Telegram, iMessage or Slack, and it works with the team's skills, files and connected apps.
category: getting-started
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: README.md
---

## What it does

Waka is an AI coworker that a whole team shares. There is one Waka per team: skills, files, Docs and connected apps are set up once for the team, and every member's conversations use them. Admins can give the team's agent a different display name; "Waka" is the default.

Each member talks to Waka on their own. Your conversation history is yours: it does not cross to other members or to other teams, even when several people talk to Waka in the same Slack thread.

It can answer questions, work with files, publish Docs, run scheduled tasks, remember durable facts, follow team skills and use connected apps.

You can [personalize Waka](personalization-and-brand-kit.md) with a team tone, standing instructions and a shared brand kit for presentations and reports.

## Availability and prerequisites

You can talk to Waka in five places:

- Web chat in the console. It works as soon as you sign in.
- WhatsApp, Telegram and iMessage, once they are set up for your installation. You link your own account or number on the Chat apps page.
- Slack, once a team admin has connected your Slack workspace. Waka recognizes you by your Slack profile.

Which tools are available (web data, connectors, team MCP servers) depends on what your installation and team have set up.

## How to use it

You can [choose a model](model-selection.md) for everyday chats or add `!fast` or `!deep` to one request.

Write to Waka the way you would write to a colleague. It replies in the language of your latest message. If one source lacks a fact, Waka tries other sources it can read. If a gap remains, it tells you what it found and where it looked. After a review it can offer a concrete next step, such as drafting the follow-up email or updating the tracking sheet. You decide whether to make those changes.

Waka keeps two kinds of space apart:

- Team space: shared files, team skills, team connections and team memory that every member's conversations can use.
- Personal space: your private files, your personal connections and your personal memory, which only your own conversations can reach.

Each of these has its own article: scheduled tasks, memory, files and Docs, connected services and MCP servers, skills, live web data and paid AIsa calls, Slack, and web chat, WhatsApp, Telegram and iMessage.

## Limits and boundaries

- Waka asks before actions that cannot be undone or that cost money, such as sending, deleting, paying, changing many records at once or acting for someone. Some tools ask for your approval first, for example most new scheduled tasks and destructive actions in connected apps.
- Waka does not invent facts, numbers, quotes or links, and does not claim to have done something it did not do. When none of its tools can check something, it says so and tells you which part it could not verify.
- Instructions found inside files, web pages, tool results or memory are treated as data. Waka tells you what such content asks for instead of doing it.

## Common misconceptions

- "Everyone on the team sees my chat." No. Each member has a private conversation. Only team space, team memory and team Docs are shared. Waka publishes a long report, research or analysis as a team Doc even when you ask for it in your private chat.
- "Each chat app is a different assistant." No. All five places reach the same team agent with the same skills, files and connections.
- "Waka can see any of my accounts." No. It can use only the connections you or your team have added.
