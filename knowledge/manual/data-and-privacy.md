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

Waka keeps a personal space for each member and a shared space for the team, and keeps each team apart from every other team.

Private to you (teammates and admins cannot open it):

- Your conversations and pending approvals in every app. Anyone in a Slack channel can see posted replies. In shared channels, check whether replies post automatically or go to your DM for review first.
- Your private files.
- Your private connected accounts.
- Your personal memory, which Waka uses only in your one-to-one chats.
- Your personal scheduled tasks.

Shared with the whole team:

- Team files, team skills and team connected accounts.
- Team memory, which Waka can read in every internal team chat.
- Team scheduled tasks.
- Every Doc starts team-only, including during Slack review. Anyone with the link can read it after the creator or an admin makes it public, including via the approval button in Slack.
- The Members page: each member's name, email, role, join date and whether they linked WhatsApp, Telegram or iMessage (yes or no only, never the number or username).

## Availability and prerequisites

These rules apply in web chat, WhatsApp, Telegram, iMessage and Slack. Keeping files and memory between sessions needs storage set up on your installation.

The hosted service at openwaka.com is covered by its Privacy Policy, linked from the site. If your organization runs its own installation, external analytics and telemetry exports are off by default until that installation's administrator configures them, and the administrator is responsible for your data under their own privacy notice.

## How to use it

- Keep something private: ask Waka to save it in your private files or personal memory, or connect a private account on the Integrations page.
- Share something: ask Waka to save it in the team files or team memory, publish it as a Doc, or have an admin add a team account.
- Forget a memory: "Forget my report format." Removing it in one chat removes it everywhere that memory applies.
- Remove other things: cancel scheduled tasks, delete Docs you created (admins can delete any Doc), disconnect private accounts on Integrations or from chat (with your confirmation), and unlink WhatsApp, Telegram or iMessage on Chat apps.
- Leave a team on Profile. An admin can also remove you from Members. Either way, your WhatsApp, Telegram and iMessage links for that team are removed.
- Delete a team (admins only): on the Team page, choose Delete team, type the team's name, and complete secondary verification. This uninstalls any connected Slack app and cleans up Slack-only members exclusive to that team.
- Delete your account: on Profile, choose Delete account, review the impact summary, and complete secondary verification. Teams that stay delete your private chats, files, memory, tasks, connections, pending Slack reviews and unapproved Docs. Other shared Docs, skills, and group chats remain with your authorship anonymized. Teams where you are the only console member (solo teams, or sole admin with only Slack-only members) are deleted with your account.
- Deletion is immediate and permanent. Secondary verification uses a 6-digit email code when email is set up (except WhatsApp-only accounts), your password when email is not set up and you have one, or signing in within the last 15 minutes otherwise (for account deletion, this third mode also requires typing DELETE).

## Limits and boundaries

- After removal, exit, or account deletion, teams keep your lowercase email to block Slack auto-join until readmission or team deletion.
- If your account received starter credits, Waka retains keyed cryptographic digests (from your verified email or OAuth sign-in) after account deletion to detect repeat claims, without storing plaintext emails or provider IDs.
- Team admins manage the team, not your private space; they cannot open your private files, accounts, personal memory, or conversations.
- Everyone in a Slack channel sees your posts there. Waka can read earlier messages and threads in that channel for context. History never grants approval. Use a DM for private requests.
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
