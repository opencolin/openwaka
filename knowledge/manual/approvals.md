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

Waka asks before acting. Declining cancels the action. These checks always apply.

These actions wait for approval:

- Every Slack DM you ask Waka to send, including replies to a teammate and messages to yourself. Check the recipient and preview.
- Connected apps ask before sending, forwarding, posting, broadcasting, inviting people, sharing access, requesting payment, issuing fiscal documents such as Brazilian NF-e or NFS-e invoices, or running destructive actions. Calendar changes with participants or notifications enabled also ask.
- Disconnecting a connected third-party account from chat. The approval names the service, account name, and whether it is personal or team.
- On a custom MCP server, any tool the server does not mark as read-only.
- Creating a scheduled task. The exception is a short follow-up for this chat: a personal one-off task due within 7 days with no custom AIsa data budget, while you have fewer than 5 active one-off tasks.
- In chat, changing a task’s instruction, schedule, visibility or Slack channel, resuming it or enabling or raising its AIsa budget. Pausing, renaming and lowering the budget skip approval.
- Cancelling a scheduled task for good. The approval names the task and its next run.
- Updating a public Doc. Waka shows the Doc and version. The link updates immediately.
- Deleting any [online Doc](online-docs.md). Waka names it and warns if its public link will stop working immediately.
- Paid data above US$0.30 per request by default or above your chat or task budget. Cards warn if costs can exceed the estimate. Approve once, set a seven-day chat budget or deny. Chat budget changes always need approval.

A request also asks before passing US$1 of AI model cost or 15 minutes since your last message. A conversation asks at US$5, then at double each time. Installations can change these limits. Scheduled runs cannot ask, so they stop.

Waka can offer buttons or numbered choices. If several accounts match, pick one before approval. Check the account name and whether it is personal or shared. Reconnecting or switching accounts requires fresh approval.

## Availability and prerequisites

Approvals work in every chat app. Only the person who made the request can approve or deny it. Buttons and status labels follow your chat language. When you have a single open approval, you can also reply with a standalone confirmation or cancellation word in your language (such as yes, ok, cancel, 同意, 取消, sim, or não); when more than one approval is open at the same time, tap the button on the card you want to answer.

- Web chat: the request appears at the end of Waka's reply with localized buttons, such as Approve and Deny. You can also type the option's number, label, or a short confirmation or cancellation word. The buttons lock once you choose or the conversation moves on. If you lose the connection, the buttons come back the next time the chat checks for the pending request.
- WhatsApp: the request arrives with localized reply buttons or a numbered list; tap a button, reply with the number, or reply with a short confirmation or cancellation word.
- iMessage: like WhatsApp, always a numbered list, no buttons.
- Telegram: the request has localized buttons under the message. Only your linked account in your private chat with Waka can press them or reply with a short confirmation or cancellation word, and a button on an old request cannot answer a new one.
- Slack: only the requester can approve, including authorized external participants. Address typed decisions only to Waka. If you mention a colleague in a yes or no reply, the approval stays open. Only the member who gets a DM preview can post or reject it. In [Slack Connect](channel-slack.md), replies and new posts default to DM review unless set to automatic. Approving sends the draft and files to the thread or channel shown and makes new Docs public to anyone with the link. A changed Doc needs fresh review. **Reject** discards the draft and unchanged new Docs. Buttons expire after 24 hours.

## How to use it

Read what the request says it will do, then approve or deny. If you deny, Waka is told the action was refused and carries on without it.

A new request withdraws an open approval. In a Slack thread Waka follows, “Make the email shorter” works without @Waka. To approve, use the button or type “@Waka yes”. A plain “yes”, a reply tagging someone else or a group, and `!mute` leave the card open. Neither `!stop` nor `!mute` approves anything.

A request does not expire on a timer. It stays open until you answer it or move the conversation on.

## Limits and boundaries

- Scheduled tasks run unattended, so actions needing approval are refused (except paid AIsa lookups within the task's pre-approved budget) and ask you to run them in chat. Runs needing input stop the same way.
- A scheduled run can still cancel its own personal task, or move a one-off task later (up to 3 times within 7 days, without an explicit AIsa budget), without approval.
- Waka refuses raw encoded messages, headers or credentials in approval previews. Provide explicit recipients and content.
- Check recipients and subjects. The full body appears when it fits. For a marked excerpt, ask for full text before approving. For 2–20 actions on one account, select on web or Slack, tap numbers on Telegram, or reply with numbers, ALL or NONE on WhatsApp or iMessage. Only selected items run. Waka reports skips and failures. Expired sign-in stops the rest. Changes need fresh approval.
- Approval only works with access you already have.

## Common misconceptions

- Saving a draft or writing a file needs no approval. Sending a saved draft does.
- "A teammate can approve my request." Only the person who asked can answer it.
- "I can tell Waka to skip the approval." The rules are fixed; asking in chat does not turn them off.
- "My scheduled task will wait for me to approve." It is refused instead. Ask for the action in chat.
