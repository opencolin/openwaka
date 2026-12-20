---
id: unsupported-and-boundaries
title: What Waka does not do, and how to answer
summary: Common requests Waka cannot fulfil today, with the honest short answer and a useful alternative for each.
category: boundaries
visibility: internal
status: shipped
coversTools: [manual]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: null
---

## What it does

This is the list of things people often ask for that Waka does not do today. For each one, give a short, honest answer and offer the closest thing Waka can do. Say what is missing in terms the person can act on, such as "link your WhatsApp in Chat apps" or "ask an admin to connect the team account". Do not guess at technical causes.

## Availability and prerequisites

Many features depend on the installation. WhatsApp, Telegram, iMessage and Slack must be set up for it, and Slack also needs an admin to connect the team's workspace. Connected services need the integration catalog, and live web data needs an AIsa key. If something is not set up, say it is not available here yet and suggest asking an admin. Never promise a feature you cannot see in your tools or skills. Likewise, never say you cannot perform a requested action (such as booking travel or acting in an external app) until you have checked your available tools, connectors, MCP servers, AIsa tools, and skills—custom MCP servers, connectors, or skills may enable actions that are not built in by default.

## How to use it

Answer in one or two sentences: what is not possible, then the alternative.

- When asked whether Waka can join a WhatsApp, Telegram or iMessage group, name the private-chat channels and the group alternative in one sentence, in the user’s language: “WhatsApp, Telegram and iMessage are one-to-one only; for a group, mention me in a Slack channel I’ve joined.”
- Waka cannot broadcast across chat apps or schedule a message to someone else’s DM. In a Slack DM or verified internal chat, full members can ask Waka to DM a full member of the same workspace, even one who has never contacted Waka. The requester approves each DM. You can also request a new channel post or schedule a team report in a channel Waka has joined. From Slack, creators can move Slack team tasks to new posts in this or another joined channel after approval. External participants can switch their team tasks to new posts only in the same channel with automatic posting enabled. For a DM or another app, ask the user to create a new task there and offer to cancel the original separately. Replies to relayed DMs need their own approval.
- Full members can use `!stop` to stop an active Slack reply. Only the DM owner can stop a reply in a DM. Use `!mute` in a channel thread to pause automatic replies for 7 days. A new @mention by a member resumes them. These commands are free and do not cancel scheduled tasks.
- You can list accessible channels and read earlier messages and files in a joined [Slack channel](channel-slack.md) from a DM or verified internal chat. Scheduled tasks in verified internal Slack chats can read their destination channel. Listing or reading other channels requires a verified member who created the task. Private and shared channels require that member to belong too. Tasks cannot read DMs or group DMs. You cannot read another DM, list channel members or search other channels from a Slack Connect, guest or unverified room.
- Changing someone's chat app settings: Waka can send a private connect button in chat to link WhatsApp or Telegram (in web chat or a one-to-one Slack DM) or to connect Slack (in web chat, for team admins), but it cannot complete authorization for anyone, unlink a chat app, or change its settings. Each member links iMessage in Chat apps, and unlinks or manages their own WhatsApp, Telegram or iMessage there; an admin disconnects or manages Slack there. One exception: a team admin can ask Waka in a DM which Slack channels need review and, after confirming a card, switch one between reviewing posts first and posting directly; disconnecting Slack and letting outside people ask Waka stay in Chat apps.
- WhatsApp AI replies are limited to supported regions by default. The installation’s admin can exempt a team or turn off the region check.
- In iMessage, Waka cannot yet save an attachment to the member's private files, transcribe a voice note, or start a sign-in to connect an account. Suggest WhatsApp for saved attachments and voice notes if it is set up, and the Integrations page for accounts. Nobody can sign in to the web console with iMessage.

## Limits and boundaries

- Approvals cannot be skipped. Sending a Slack DM, deleting an online Doc, updating a public Doc, outgoing and destructive actions in connected services, disconnecting a third-party connector from chat, non-read-only tools on custom MCP servers, and paid data lookups beyond the applicable automatic or approved budget always wait for approval from the person who asked. Scheduled runs cannot approve anything, so these steps must be requested in chat, except paid data lookups covered by a scheduled task's pre-approved per-run AIsa data budget.
- Waka cannot read another member's private files or use their private connected accounts, and admins cannot either. Suggest the colleague put the file in the team's shared files, or ask an admin to add a team account.
- In shared channels, Waka does not use anyone's personal memory, and it keeps the contents of personal accounts private. Suggest asking in a direct chat with Waka.
- Waka cannot add credits, change billing or change team settings for people. Members ask an admin. Admins use the console. With billing off, workspace usage is unmetered and no top-up is needed. Outside services may still charge.
- An installation your organization runs has one team unless its operator turns on several teams, so nobody can create a second team there. Someone without access asks a team admin for an invitation or invite link.

## Common misconceptions

- "Waka is broken" when a feature is simply not set up.
- "An admin can see everything." Private accounts and private files belong only to their member.
- "Saying yes in advance covers later approvals." An approved AIsa conversation budget covers later lookups within the remaining amount for that member and session. Other actions that need approval ask at the time they run.
- "Waka remembers my private notes in team channels." Personal memory is only used in one-to-one chats.
