---
id: model-selection
title: Choosing a reply model
summary: Choose your own model, set team and Slack channel defaults, or use !fast and !deep for one reply.
category: getting-started
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/agent.md
---

## What it does

You can choose a model for everyday conversations and switch for one request. A team admin picks the workspace model and the models behind `!fast` and `!deep`.

## Availability and prerequisites

The commands work in web chat, WhatsApp, Telegram, iMessage and Slack. If your installation uses a single model, the Model section is read-only and commands leave it unchanged.

## How to use it

- Open **Settings → Team → Model**. Choose **Your personal default** or select **Workspace default** to follow your team. This choice applies only to you in this team.
- Try “!fast Summarize this email” or “!deep Compare these two proposals.” Use a separate word anywhere in the message. In web chat, type `!` to see the models.
- Admins can set either command to **Use default model** to keep the usual choice. In **Chat apps → Slack → Manage channels**, admins can choose a model for any channel Waka has joined, including Slack Connect. They can also ask in web chat or a Slack DM and approve the change.

In a verified internal Slack conversation, a temporary ⚡ or 🧠 reaction marks the request while Waka works. The final reply names the model when the command changes the selection. These indicators stay hidden in shared or unverified rooms.

## Limits and boundaries

An active command comes first, then the Slack channel model, your personal model and the workspace model. Scheduled tasks use the channel or workspace model. In Slack Connect, guest or unverified rooms, personal defaults and `!deep` do not apply. You can still use `!fast`.

Waka ignores commands in code or quoted lines. If you include both commands, Waka keeps the usual model.

## Common misconceptions

Your next request returns to the usual model. A reply command never changes saved settings.
