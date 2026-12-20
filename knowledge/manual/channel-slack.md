---
id: channel-slack
title: Waka in Slack
summary: List Slack channels, read messages and files, post updates and approve direct messages to teammates.
category: chat-apps
visibility: public
status: shipped
coversTools: [no_reply, connect_chat_app, post_to_slack_channel, list_slack_channels, read_slack_channel_history, read_slack_channel_file, send_slack_dm, slack_channel_settings, update_slack_channel_settings]
coversSkills: []
coversChannels: [slack]
ownerDoc: docs/channels.md
---

## What it does

Full members can DM Waka, @mention it in channels it has joined or reply in threads it follows. Waka reads the thread and keeps a separate session for each person.

A new top-level @mention can include up to 20 messages from the past 24 hours (15 per minute on some installations). Ask about earlier messages, threads, images and files. Waka can tell you when Slack limits access.

Waka introduces itself in new channels and lists connected tools in verified internal channels with team accounts enabled. Auto uses the inviter’s language, then an admin’s, then English. Greetings, waves to new members, DM `help`, `!stop` and `!mute` are free. Channel `help` is a normal request.

## Availability and prerequisites

- Chat apps shows availability. Slack is available on openwaka.com.
- Only team admins with Slack installation rights can connect Slack. Admins can disconnect it. Members see the status.
- One Slack workspace connects to one team, and one team to one workspace.
- No link code is needed. Waka matches your verified Slack email to a team account. Otherwise your first DM or @mention as a full workspace member creates a Slack-only membership.
- Older apps may need an admin to reconnect for greetings, waves, the Agent badge, DM starters, live status and the Stop button.

## How to use it

1. Admins can ask in web chat or choose **Add to Slack** in Chat apps. Approve in the same browser within 10 minutes. Ask Waka who your admins are.
2. Use /invite @Waka in each channel. DMs need no invitation.
3. Full workspace members on the team can press **Stop** or send `!stop` to stop the latest reply in a thread. Only you can stop replies in your DM. Waka names who stopped it. Scheduled runs continue.
4. Waka follows threads for 7 days after each post, file or greeting. Full members can reply without a mention or send `!mute` in a channel thread to pause automatic replies for 7 days. A member can @mention Waka to resume sooner. Earlier messages still provide context.
5. For reviews and sign-in, check your DMs. Replies and [scheduled results](scheduled-tasks.md) stay in the thread or DM by default.
6. Ask “Post this summary in #sales.” Waka must belong, as must you for private or shared channels. External participants can only post here with automatic posting enabled.
7. Ask “Which channels have you joined?” or “Summarize #sales daily.” In verified internal Slack chats, tasks can read their channel’s messages and files. Listing or reading other channels requires a verified creator who belongs to any private or shared channel requested. Name a channel in DMs. Tasks never read DMs or group DMs.
8. Try “DM Alice the summary.” Check the recipient and preview before approval. Use a handle for matching names. Waka names you when messaging another full member. You can also message yourself. Ask Waka to relay an answer back with your approval. In Slack Connect, guest or unverified rooms, only interactive chats can read local history. You cannot search channels or send teammate DMs there. Other DMs stay private.

Disconnect in Chat apps or uninstall in Slack to stop replies and clear the thread cache. Waka caches DMs and relevant threads, up to 50 messages for 30 days (7 for a single message). Reinstalling refreshes access.

## Limits and boundaries

- DMs can use personal and team resources. Verified internal rooms can use team files, tasks, Docs, MCP servers and skills. Turning off **Team accounts in Slack channels** in Chat apps limits eligible internal rooms to the requester’s [personal accounts](connected-accounts.md) and disables external-enabled team accounts too. Replies can be public.
- By default, Slack Connect, guest and unverified rooms use temporary files. Review drafts, files and new Docs in your DM within 24 hours. Posting makes new Docs public to anyone with the link. A changed Doc needs a fresh review. **Reject** discards the draft and unchanged new Docs.
- Disconnect the workspace from its previous team before connecting. If approval expires or you cancel, start again.
- Only full workspace members on the team can reply without a mention. Waka ignores bots and unmentioned top-level posts.
- After you @mention Waka, you can add details in that thread before its first reply. While Waka waits for your approval, answer or sign-in, it ignores your replies without an @mention. A new @mention still reaches Waka.
- Slack-only members cannot sign in to the web console and have no admin role. They have no personal memory but can use team and channel memory. Once a verified web account with the same email is on the team, Waka uses that account, including its personal memory.
- Guests need a verified Slack email matching a team account. Other guests get no membership.
- With Slack Connect permissions, admins can pause external rooms or allow team resources (replies and new posts default to DM review). External rooms only use team accounts and [custom MCP servers](custom-mcp-servers.md) marked **External** (off by default), never personal accounts or chat connect/disconnect.
- Admins can end reviews by tapping **Post and stop asking here** or asking Waka in a DM. The change follows the original channel through renames. Other approvals still apply.
- **+ External** enables automatic replies; external users use permitted team tools/credits, approve actions, publish Docs, update team/channel memory and manage team tasks (no seat, console login or personal accounts).
- Access notices are private by default. With public notices, the first refusal in a thread is public, then private for 10 minutes. Notices never extend following.
- Waka waves only for people joining active channels. Failed greetings and waves are never retried.

## Common misconceptions

- One admin connects Slack for everyone.
- Each person keeps their own session and approvals.
- Disconnecting leaves Slack-only members on the team.
- A missing greeting can mean Slack did not report the join. DMs and mentions still work.
