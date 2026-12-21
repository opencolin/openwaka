---
id: data-and-privacy
title: Data and privacy
summary: What teammates and admins can see in Waka, how teams and personal spaces stay apart, self-hosted telemetry defaults, and how to delete your account or a team.
category: team-and-security
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/auth-and-teams.md
---

## What it does

Each team has shared space and each member has private space.

Private to you (teammates and admins cannot open it):

- Slack posts and approval cards are visible in their channel. For other channels or threads, Waka adds your name if available. Only you can approve your requests. Muting keeps history. DM relays need approval.
- Files, accounts, tasks and personal memory. Only one-to-one chats use personal memory.

Shared with the whole team:

- Team files, skills, accounts, tasks and memory.
- Every Doc starts team-only, including during Slack review. Anyone with the link can read it after the creator or an admin makes it public, including via the approval button in Slack.
- Members lists names, emails, roles, join dates and link status for WhatsApp, Telegram and iMessage, never numbers or usernames.
- In verified internal chats and tasks, the [directory](team-members-and-roles.md) shows names, emails and Slack IDs, even for full Slack members who haven’t joined Waka.

## Availability and prerequisites

Applies across chats. Files and memory require storage.

See openwaka.com’s Privacy Policy. Self-hosting admins manage data under their own notice. Analytics and telemetry exports default to off.

Product analytics tracks feature use, approvals, delivery and billing steps by team, independently of agent tracing. Events include categories, counts and durations but exclude chat text, filenames and credentials. Batch approval counts reflect your choices even if delivery fails. When saving sensitive notes, Waka can confirm where and with whom they are shared without quoting them.

Ad measurement is optional. With consent, Waka can link sign-up, new subscriptions and manual top-ups to a Google or Meta ad click for up to 90 days.

## How to use it

- For privacy, use private files, personal memory or a private account on Integrations.
- To share, use team files or memory, publish a Doc or ask an admin to add a team account.
- Forget a memory: "Forget my report format." Removing it in one chat removes it everywhere that memory applies.
- Remove other things: cancel scheduled tasks, delete Docs you created (admins can delete any Doc), disconnect private accounts on Integrations or from chat (with your confirmation), and unlink WhatsApp, Telegram or iMessage on Chat apps.
- Leave a team on Profile. An admin can also remove you from Members. Either way, your WhatsApp, Telegram and iMessage links for that team are removed.
- Delete a team (admins only): on the Team page, choose Delete team, type the team's name, and complete secondary verification. This uninstalls any connected Slack app and cleans up Slack-only members exclusive to that team.
- Delete your account: on Profile, choose Delete account, review the impact summary, and complete secondary verification. Kept teams delete your private chats, files, memory, tasks, connections, pending Slack reviews and unchanged draft Docs. Other shared Docs, skills, and group chats remain with your authorship anonymized. Teams where you are the only console member (solo teams, or sole admin with only Slack-only members) are deleted with your account.
- Deletion is immediate and permanent. Secondary verification uses a 6-digit email code when email is set up (except WhatsApp-only accounts), your password when email is not set up and you have one, or signing in within the last 15 minutes otherwise (for account deletion, this third mode also requires typing DELETE).

## Limits and boundaries

- After removal, exit, or account deletion, teams keep your lowercase email to block Slack auto-join until readmission or team deletion.
- If your account received starter credits, Waka keeps an irreversible marker of your verified email or sign-in after account deletion, only to stop repeat starter-credit claims, not the email or sign-in ID itself.
- Admins cannot open your private files, accounts, memory or chats.
- Slack channel history can appear in another internal chat or scheduled report. History never grants approval.
- The AI sees Slack sender names. It sees profile emails only in one-to-one DMs and verified internal chats.
- Slack channels never use personal memory. Enabled [Slack Connect channels](channel-slack.md) can use team resources, including reading and updating team memory.
- Scheduled team tasks run as the team and never access personal files or accounts.
- Team memory is readable in every internal team chat, so keep private details out of it.
- Unlinking or moving a WhatsApp account or iMessage number deletes its stored chat history. Disconnecting Slack deletes stored Slack workspace access.
- Sole admins of teams with other console members cannot delete their account until they promote another admin on Members or delete the team on Team.
- Deleting a team (or an account that deletes a solo team) is blocked while a pending or active Stripe subscription (including cancel-at-period-end) or unpaid Pix upgrade invoice exists; cancel on Billing first. If Stripe is unreachable, try again later. Confirmed deletion expires open Checkout sessions and voids unpaid top-up invoices before rechecking subscriptions.
- Messages already sent to Slack, WhatsApp, Telegram, or iMessage, and telemetry forwarded to operator-configured external services, cannot be deleted retroactively by Waka.
- Do not send passwords in chat. Connect accounts on Integrations or via private chat links; Waka never saves passwords to memory.

## Common misconceptions

- "An admin can see everything." No. Admin rights cover team settings and shared resources only.
- "My web chat is visible to my team." No. Each member's conversation is private; only what is saved to the team space, team memory or a Doc is shared.
- "Leaving a team deletes what I put in the team files." No. Shared files and Docs stay with the team.
- "Data from one team can show up in another." No. Each team has its own files, memory, skills, connections and conversations, even if you belong to several teams.
