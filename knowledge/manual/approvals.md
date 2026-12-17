---
id: approvals
title: Approvals
summary: Some actions wait for your approval before Waka runs them; you approve or deny from the chat, and scheduled runs never approve on their own.
category: capabilities
visibility: public
status: shipped
coversTools: [ask_question]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/channels.md
---

## What it does

Before certain actions, Waka pauses and asks you to approve. The action does not start until you answer, and it never runs if you deny it. Waka decides when to ask from fixed rules, so it cannot be talked out of asking.

These actions wait for approval:

- Connected apps ask before sending, forwarding, posting, broadcasting, inviting people, sharing access, requesting payment, issuing fiscal documents such as Brazilian NF-e or NFS-e invoices, or running destructive actions. Calendar changes with participants or notifications enabled also ask.
- Disconnecting a connected third-party account from chat. The approval names the service, account name, and whether it is personal or team.
- On a custom MCP server, any tool the server does not mark as read-only.
- Creating a scheduled task. The exception is a short follow-up for this chat: a personal one-off task due within 7 days with no custom AIsa data budget, while you have fewer than 5 active one-off tasks.
- Updating a scheduled task in chat to change its instruction, schedule, visibility, resume it, or raise/enable its AIsa budget (pausing, renaming, or lowering budget skips approval).
- Cancelling a scheduled task for good. The approval names the task and its next run.
- Updating a publicly shared online Doc (shows the Doc and version; the public link updates immediately).
- Paid data over US$0.30 per request by default, or above an approved chat or task budget. Approve one batch, set a seven-day conversation budget, or deny. Budget changes in chat always require approval.

A long conversation can also pause to ask whether to continue once its usage reaches a limit set by your installation (US$5 unless it was changed). Each time you continue, the next pause comes at double the amount.

When Waka needs you to pick between concrete options in chat (for example, personal vs. team account), it can show a choice prompt with clickable options or a numbered list and wait for your pick.

## Availability and prerequisites

Approvals work in every chat app. Only the person who made the request can approve or deny it. Buttons and status labels follow your chat language. When you have a single open approval, you can also reply with a standalone confirmation or cancellation word in your language (such as yes, ok, cancel, 同意, 取消, sim, or não); when more than one approval is open at the same time, tap the button on the card you want to answer.

- Web chat: the request appears at the end of Waka's reply with localized buttons, such as Approve and Deny. You can also type the option's number, label, or a short confirmation or cancellation word. The buttons lock once you choose or the conversation moves on. If you lose the connection, the buttons come back the next time the chat checks for the pending request.
- WhatsApp: the request arrives with localized reply buttons or a numbered list; tap a button, reply with the number, or reply with a short confirmation or cancellation word.
- iMessage: like WhatsApp, always a numbered list, no buttons.
- Telegram: the request has localized buttons under the message. Only your linked account in your private chat with Waka can press them or reply with a short confirmation or cancellation word, and a button on an old request cannot answer a new one.
- Slack: only the requester can approve their actions (including external participants where enabled). When replies need review, use the DM buttons to resume the thread; only the member who gets the preview can post or reject it. In [Slack Connect](channel-slack.md), replies and scheduled posts default to DM review unless set to automatic. Approving sends the draft and files to the thread and makes new Docs public to anyone with the link; **Reject** discards both. Buttons expire after 24 hours.

## How to use it

Read what the request says it will do, then approve or deny. If you deny, Waka is told the action was refused and carries on without it.

If you send Waka a new message instead of answering, the open request is withdrawn and the action does not run; Waka reads your new message instead. In a Slack thread, only a reply that @mentions Waka counts as a new message; a reply without an @mention in a thread Waka follows leaves the request open. The card stays and its buttons still work.

A request does not expire on a timer. It stays open until you answer it or move the conversation on.

## Limits and boundaries

- Scheduled tasks run unattended, so actions needing approval are refused (except paid AIsa lookups within the task's pre-approved budget) and ask you to run them in chat. Runs needing input stop the same way.
- A scheduled run can still cancel its own personal task, or move a one-off task later (up to 3 times within 7 days, without an explicit AIsa budget), without approval.
- Waka refuses raw encoded messages, headers or credentials in approval previews. Provide explicit recipients and content.
- For 2–20 outgoing actions on one connected account, one approval lists each item on its own line. For email, you can review the recipients, subjects and short message previews before sending. Tick the items to send on web or Slack, or tap the numbered buttons on Telegram. On WhatsApp and iMessage, reply with the numbers, ALL or NONE. Only selected items are sent. Waka reports skipped items and failures. Changing the list requires a new approval.
- Approval is consent, not permission. An approved action still runs only with accounts and access you already have.

## Common misconceptions

- "Waka asks before every change." Only the actions listed above ask. Other actions, such as writing files or saving a draft in a connected service, run without a prompt.
- "A teammate can approve my request." Only the person who asked can answer it.
- "I can tell Waka to skip the approval." The rules are fixed; asking in chat does not turn them off.
- "My scheduled task will wait for me to approve." It is refused instead. Ask for the action in chat.
