---
id: scheduled-tasks
title: Scheduled tasks and follow-ups
summary: Schedule a reminder or recurring report. Results return to this chat by default. In Slack, you can choose a channel for new posts.
category: automations
visibility: public
status: shipped
coversTools: [schedule_task, list_scheduled_tasks, update_scheduled_task, cancel_scheduled_task, no_reply, report_problem]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/scheduled-tasks.md
---

## What it does

Results return to the chat, Slack thread or DM by default. In Slack, try “Post our weekly report in #sales every Monday at 9.” Check the channel before approving a team task.

Schedules are one-off, weekly (chosen days, or every day), monthly (day 1 to 31; shorter months use their last day) or every N minutes. Times use your time zone at creation (account, else team, else UTC).

Personal tasks are private and can use your files and accounts. Team tasks are visible to all members and use only team resources. In verified internal chats they can look up colleagues and [update team Docs](online-docs.md).

Direct chats default to personal tasks, shared Slack rooms to team tasks. Personal tasks can continue the chat or run separately. Team tasks always run separately. Separate runs start with the instruction, task memory and last three outcomes. Tasks created on the web page are personal and separate. Results go to web chat or your linked WhatsApp, Telegram or iMessage.

Internal Slack tasks can [summarize channel messages and files](channel-slack.md). If a result is pending, Waka can schedule a follow-up and tell you when.

## Availability and prerequisites

Available in signed-in web chat, linked WhatsApp, Telegram and iMessage chats, Slack, and the Scheduled tasks page of the web app. Each run counts as a normal request. On WhatsApp, a result sent more than 24 hours after your last message may wait until you write again.

## How to use it

- Create: "Every weekday at 9, summarize yesterday's open issues." Waka shows the details and saves after you approve.
- List: "What tasks do I have?"
- Change, pause or resume a task in chat. In Slack, try “Move my weekly report to #sales.” Approve the new channel to keep the task and run history. The new destination starts with separate task memory. Waka must belong to the channel. For private or shared channels, you must too.
- Cancel: permanent, after approval. To stop for now, pause; missed slots are skipped.
- Email: when email is set up, a task that delivers to web chat also emails you the start of each new result and a notice when a run fails. See [Emails from Waka](email-notifications.md).
- Use Run now again within a minute and Waka may show the same run and its result. Wait a minute before trying again. The Runs tab refreshes an unfinished selection for up to two minutes. Only active tasks you can still manage can run.
- If a run hits its usage limit, Waka stops and sends a notice. Split the task into smaller steps or ask an admin to raise the limit.
- If delivery to Telegram fails, open Chat apps from the run history. Relink your account or ask an admin to set up the bot.
- Runs shows one status per run. The message explains any missing checks.
- Export CSV downloads the latest 50 runs plus the selected run if it is older. For web chat, run history shows the filenames of delivered files and PDF exports. For Slack and private messaging chats it shows status and reason only, with messages and filenames hidden.
- Editing another field keeps the exact budget. You can enter up to six decimal places in USD. A copy of a future one-off keeps its original instant. If a clock change makes that time ambiguous, check the zone shown in the form.

## Limits and boundaries

- Personal Slack tasks require a verified DM. Members can schedule team tasks in verified internal channels, group DMs and enabled [Slack Connect channels](channel-slack.md). Slack Connect posts default to DM review by the creator. With external requests and automatic posts enabled, external participants can schedule and manage team tasks only in that channel, in the workspace time zone. Switching to preview blocks these posts until a member creates a task or automatic posting resumes. Paused or unverified external destinations block delivery.
- Up to 30 active or paused tasks per member in a team when creating from chat.
- Repeating every N minutes: at least 10 minutes (30 minutes on some self-hosted installations), at most 31 days.
- Titles up to 60 characters, instructions up to 2,000.
- A follow-up saves without approval only if it is personal, one-off, for this chat, due within 7 days, has no custom AIsa data budget, and you have fewer than 5 active one-off personal tasks.
- A task can carry a pre-approved per-run AIsa data budget, set with your approval in chat or on the Scheduled tasks page. Paid AIsa lookups within that budget run automatically on each scheduled run; raising or enabling the budget, or changing a task's instruction, schedule, visibility, or resuming it in chat, requires your approval. Switching a team task back to personal also requires supplying the full instruction so you can review what will run as you.
- A run cannot create tasks or take other actions that need approval. It can cancel its own personal task, or move a one-off later (up to 3 times within 7 days after creation, when the task does not carry an explicit positive AIsa data budget).
- Only the creator manages a personal task. Any member can pause a team task; other changes need its creator or an admin.
- Only the creator can change instructions for WhatsApp, Telegram, iMessage or Slack tasks. The web app cannot move them or run them on demand. In Slack, creators can move Slack team tasks to new posts in this or another joined channel. External participants can switch their tasks to new posts only in the same channel. For a DM or another app, create a new task there and cancel the old one separately.

## Common misconceptions

- A run with nothing to report may send no message. Silence is not a failure.
- A run that could not check something (a source failed, an account expired) says which checks it could not do; it never reports that as nothing changed.
- Waka does not "remember to check later" unless it scheduled a follow-up.
- Replying to a separately-run result continues your normal chat, which did not see that run.
- Changing your time zone does not move existing tasks.
