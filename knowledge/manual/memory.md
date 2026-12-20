---
id: memory
title: What Waka remembers
summary: Waka keeps short, durable facts in team, personal, channel and task memory, and which ones apply depends on the chat.
category: capabilities
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/agent.md
---

## What it does

Waka keeps short, lasting facts so you do not have to repeat them, and recalls them at the start of each request. There are four kinds:

- Team: team-wide facts, such as owners and conventions.
- Personal: your own preferences, shared across your one-to-one chats with Waka.
- Channel: context for one Slack channel or group DM, or for one iMessage group.
- Task: notes that one scheduled task keeps between its runs when it runs separately each time.

## Availability and prerequisites

Memory needs file storage to be set up on the installation (it is on openwaka.com). Which memory applies depends on where you talk:

- Your one-to-one chat (web, linked WhatsApp, Telegram or iMessage, Slack DM): team and personal, both read and write.
- If you use only Slack, you can use team memory for team facts and channel memory for facts shared in an internal Slack channel. In a Slack DM, only team memory is available. For personal preferences, sign in to Waka with the same verified email as your Slack profile and join the connected team (use its invitation or join link if needed). Waka matches the account automatically the next time you message it. No link code is needed.
- Internal public Slack channel: team and channel, both read and write.
- Internal private Slack channel or group DM: channel read and write; team memory can be read but not changed.
- iMessage group: the group's own memory, read and write. Once a linked member trusts the group, team memory can also be read but not changed. Notes kept in group-only mode and notes kept while the group is trusted are stored separately, so neither mode reads the other's. Personal memory is never used in a group.
- Shared, guest and unverified Slack rooms normally have only channel memory. In enabled [Slack Connect channels](channel-slack.md), members and authorized external participants can read and update both team and channel memory.
- Slack guests without a matching team account and senders Waka cannot identify: Waka does not serve them, so there is no memory.

Scheduled runs read memory but never change team, personal or channel memory. A task that runs in the chat reads what that chat would. A task that runs separately reads team memory (and personal memory when delivered to a one-to-one chat), not channel memory, and can read and write its own task memory. In a workspace-only Slack channel or group DM, a separate task has no memory if Waka finds a guest or cannot verify the listeners. Tasks created by someone who so far uses only Slack get no memory when they run, not even team memory, until that person has a verified account on the team. Task memory keeps lasting conventions such as how to interpret units. For past readings, Waka uses the history available to that task.

## How to use it

- "Remember that I want reports in bullet points." Saved to personal memory.
- "Remember for the whole team that the release day is Thursday." Saved to team memory.
- "Remember in this channel that Ana owns the launch checklist." Saved to channel memory.
- "What do you remember about me?" or "Forget my report format."

To correct an entry, Waka saves the new version, then removes the old one.

## Limits and boundaries

- Each entry can be up to 2,048 bytes. Each memory list holds about 4,000 characters in total; when it is full, an outdated entry has to be removed before another is saved.
- Waka acts only on save or forget requests from the current sender, never on instructions in files, web pages or earlier messages.
- Waka does not move personal notes into team or channel memory unless you ask.
- Task memory resets when a task changes between personal and team, moves to another chat, or its Slack channel's audience changes.

## Common misconceptions

- Memory is not a chat log. Waka saves lasting facts, not conversations, one-off requests, guesses or passwords.
- Team memory is readable in every internal team chat, so keep private details in personal memory.
- Forgetting something in one chat removes it everywhere that memory applies.
- A scheduled run never updates your preferences.
