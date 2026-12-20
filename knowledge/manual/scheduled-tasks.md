---
id: scheduled-tasks
title: Scheduled tasks and follow-ups
summary: Ask Waka to do something later or on a repeating schedule; results come back to the chat where you asked.
category: automations
visibility: public
status: shipped
coversTools: [schedule_task, list_scheduled_tasks, update_scheduled_task, cancel_scheduled_task, no_reply, report_problem]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/scheduled-tasks.md
---

## What it does

A scheduled task tells Waka to carry out a saved instruction later, such as a reminder, a weekly report or a periodic check. The result goes to the chat where the task was created: your web, WhatsApp, Telegram or iMessage chat, or the Slack thread or DM.

Schedules are one-off, weekly (chosen days, or every day), monthly (day 1 to 31; shorter months use their last day) or every N minutes. Times use your time zone at creation (account, else team, else UTC).

A personal task (the default in direct chats) is visible only to you and runs as you, with your private files and connections. A team task (the default in shared Slack rooms and iMessage groups) is visible to every member and runs as the team, without anyone's private files or connections.

A personal task runs either in this chat, continuing the conversation, or separately each time. A separate run starts fresh and sees only its instruction, its own task memory and its last three outcomes. Team tasks always run separately. Tasks created on the Scheduled tasks page of the web app are always personal and run separately each time, delivering to your web chat, or to your linked WhatsApp, Telegram or iMessage chat if you choose it there.

When your request depends on something not ready yet, such as a report that is still being prepared or a reply from someone, Waka schedules its own follow-up and tells you when.

## Availability and prerequisites

Available in signed-in web chat, linked WhatsApp, Telegram and iMessage chats, Slack, and the Scheduled tasks page of the web app. Each run counts as a normal request. On WhatsApp, a result sent more than 24 hours after your last message may wait until you write again.

## How to use it

- Create: "Every weekday at 9, summarize yesterday's open issues." Waka shows the details and saves after you approve.
- List: "What tasks do I have?"
- Change: ask to edit, pause or resume it.
- Cancel: permanent, after approval. To stop for now, pause; missed slots are skipped.
- Email: when email is set up, a task that delivers to web chat also emails you the start of each new result and a notice when a run fails. See [Emails from Waka](email-notifications.md).
- Use Run now again within a minute and Waka may show the same run and its result. Wait a minute before trying again. The Runs tab refreshes an unfinished selection for up to two minutes. Only active tasks you can still manage can run.
- If a Telegram run fails, open Chat apps from its history. Relink your account if disconnected. If the bot is missing, ask an admin to configure it.
- Export CSV downloads the latest 50 runs plus the selected run if it is older. For web chat, run history shows the filenames of delivered files and PDF exports. For Slack and private messaging chats it shows status and reason only, with messages and filenames hidden.
- Editing another field keeps the exact budget. You can enter up to six decimal places in USD. A copy of a future one-off keeps its original instant. If a clock change makes that time ambiguous, check the zone shown in the form.

## Limits and boundaries

- Personal Slack tasks require a verified DM. Members can schedule team tasks in verified internal channels, group DMs and enabled [Slack Connect channels](channel-slack.md). Posts default to DM review by the member who created the task. With external requests and automatic posts enabled, external participants can schedule team tasks in the workspace time zone and manage them in that channel. Switching to preview blocks these posts until a member creates a task or automatic posting resumes. Paused or unverified external destinations block delivery.
- In a trusted iMessage group, linked members can schedule team tasks delivered to the group. Personal tasks need a 1:1 chat.
- Up to 30 active or paused tasks per member in a team when creating from chat.
- Repeating every N minutes: at least 10 minutes (30 minutes on some self-hosted installations), at most 31 days.
- Titles up to 60 characters, instructions up to 2,000.
- A follow-up saves without approval only if it is personal, one-off, for this chat, due within 7 days, has no custom AIsa data budget, and you have fewer than 5 active one-off personal tasks.
- A task can carry a pre-approved per-run AIsa data budget, set with your approval in chat or on the Scheduled tasks page. Paid AIsa lookups within that budget run automatically on each scheduled run; raising or enabling the budget, or changing a task's instruction, schedule, visibility, or resuming it in chat, requires your approval. Switching a team task back to personal also requires supplying the full instruction so you can review what will run as you.
- A run cannot create tasks or take other actions that need approval. It can cancel its own personal task, or move a one-off later (up to 3 times within 7 days after creation, when the task does not carry an explicit positive AIsa data budget).
- Only the creator manages a personal task. Any member can pause a team task; other changes need its creator or an admin.
- For a task created in WhatsApp, Telegram, iMessage or Slack, only the creator can change its instruction (in chat or on the Scheduled tasks page). You cannot change where it delivers or run it now from the web app; to move it to another chat, cancel it and create a new one. You can still rename it, change its schedule or AIsa data budget, and pause or resume it. The same applies to a task you send to Telegram or iMessage from the Scheduled tasks page.

## Common misconceptions

- A run with nothing to report may send no message. Silence is not a failure.
- A run that could not check something (a source failed, an account expired) says which checks it could not do; it never reports that as nothing changed.
- Waka does not "remember to check later" unless it scheduled a follow-up.
- Replying to a separately-run result continues your normal chat, which did not see that run.
- Changing your time zone does not move existing tasks.
