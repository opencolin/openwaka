---
id: channel-slack
title: Waka in Slack
summary: Connecting Slack (team admins, Add to Slack) and using Waka there: DMs and @mentions, threads it follows for 7 days, its intro message in channels, and who can use it.
category: chat-apps
visibility: public
status: shipped
coversTools: [no_reply, connect_chat_app, read_slack_channel_history]
coversSkills: []
coversChannels: [slack]
ownerDoc: docs/channels.md
---

## What it does

Full members can DM Waka, @mention it in channels it has joined or reply in threads it follows. Waka reads the thread and keeps a separate session for each person.

A new top-level @mention can include up to 20 messages from the past 24 hours. Even inside a thread, you can ask Waka to check earlier messages or threads in that same channel if Slack allows access.

Waka greets new channels in the team language (English by default) for free and follows the thread.

## Availability and prerequisites

- Slack must be set up for your installation (it is on openwaka.com); otherwise Chat apps lists it as not set up.
- Only team admins can connect or disconnect Slack, and they need permission in Slack to install apps. Members see the connection status.
- One Slack workspace connects to one team, and one team to one workspace.
- There is no link code. Waka checks your Slack profile: if its verified email matches an account already on the team, Waka uses that account. Otherwise, for a full member of the workspace, the first DM or @mention creates a Slack-only membership on the team.
- The greeting requires the member_joined_channel event. Waka’s setup enables it. Older apps can enable it without reinstalling.
- Slack Agent features (the Agent badge, starter prompts in DMs, live working/waiting status, and the native Stop button during a reply) require the Slack app to have Slack's Agent messaging experience (`agent_view`) and the `agent_session_stopped` event enabled. Older Slack apps without those settings continue to work with DMs, @mentions and followed threads.

## How to use it

1. Connect (admins): ask Waka in web chat to connect Slack (Waka shows a connect button directly in chat), or open Chat apps in the web console, choose Add to Slack under Team chat apps, and approve Waka in Slack within 10 minutes in the same browser. The Slack card then shows the connected workspace. Non-admins can ask Waka who the team admins are.
2. Invite Waka into each channel where people should @mention it, for example with /invite @Waka. DMs work without this.
3. DM Waka, or @mention it in a channel or thread. Open chat on the Slack card jumps to Waka in the workspace. When the Slack app has Agent mode enabled, you can also start from the starter prompts in DMs and use Slack's Stop button to cancel your active reply in a thread.
4. Waka follows a thread for 7 days after its latest reply, file, greeting or scheduled result. You can reply there without an @mention. Waka answers messages meant for it and stays silent when people talk to each other.
5. In rooms with reply review, check your DMs for approval and sign-in buttons. Scheduled tasks deliver to the original thread or DM.

To disconnect, an admin chooses Disconnect on the Slack card. Waka leaves the workspace and stops replying; removing the app from inside Slack does the same. Adding it again to the same workspace refreshes the connection.

## Limits and boundaries

- In a verified DM, Waka can use your personal and team resources. Verified internal channels and group DMs can use team files, connections, tasks, Docs, MCP servers and team skills.
- By default, Slack Connect, guest and unverified rooms use temporary files. Review drafts, files and new Docs in your DM within 24 hours. Posting makes new Docs public to anyone with the link. **Reject** discards the draft and new Docs.
- A workspace already connected to another Waka team must be disconnected there first. If you cancel in Slack or the 10 minutes pass, nothing is connected; choose Add to Slack again.
- Replies without an @mention reach Waka only from full workspace members already on the team (a matching account or an earlier DM or @mention). Bots, new senders and top-level messages without a mention are ignored, with no notice.
- If you already have a reply running, or an approval or question open, in that thread, a reply without a mention is ignored so it does not cancel that request. An @mention still reaches Waka.
- Slack-only members cannot sign in to the web console and have no admin role. They have no personal memory but can use team and channel memory. Once a verified web account with the same email is on the team, Waka uses that account, including its personal memory.
- Guests need a verified Slack email matching a team account. Other guests get no membership.
- Where Slack Connect permissions are available, admins can pause external channels or let them use team resources. Thread replies and scheduled posts each default to DM review and can be automatic.
- Enabling **+ External** sends replies directly in the thread. External participants can use team tools, connectors and credits, approve their own actions, publish Docs, update team and channel memory, and manage team tasks. Personal connectors, files and memory stay in DMs. They get no team seat or console login.
- Waka explains access restrictions privately by default. If public notices are enabled, the first refused @mention gets a public reply in the thread. For the next 10 minutes, only the sender sees each further notice in that thread. Notices never start or extend thread following.
- The intro message is posted once, only when Waka itself is added. Other people joining, DMs and group DMs produce nothing, and a failed post is not retried.

## Common misconceptions

- "Each member has to add Waka to Slack." No. One admin connects the workspace for the whole team, and there is no link code.
- "Waka responds to every message in the channel." No. It sees only channels it is in, and answers only DMs, @mentions and replies in threads it follows.
- "Anyone in the thread shares my session." No. History and pending approvals stay with each person.
- "Disconnecting Slack removes Slack-only members." No. They stay on the team.
- "No intro message means Waka is broken." Not necessarily. The Slack app may not be set up to be told when it joins a channel; DMs and @mentions still work.
