---
id: team-members-and-roles
title: Team members and roles
summary: How to find colleagues and their email or Slack ID, join a team, invite or remove people, manage roles and switch teams.
category: team-and-security
visibility: public
status: shipped
coversTools: [list_team_members]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/auth-and-teams.md
---

## What it does

A team is the group of people who share one Waka: its skills, team files, team connections and team memory. Everyone on a team has one of two roles:

- Admin: manages the team. Admins invite and remove people, change roles, edit team settings, connect Slack, manage team skills, team connected accounts and custom MCP servers, and, when billing is on, change the plan and buy credits.
- Member: uses Waka in web chat and in the chat apps they link, sees the member list and the team settings, adds their own private connected accounts, and manages their own scheduled tasks.
- Everyone can check the team balance and their own usage. Only admins see the team breakdown. See [Credits and billing](credits-and-billing.md).
- Everyone can read the [communication style and workspace instructions](personalization-and-brand-kit.md) and help set up the brand kit. Only admins can change the style or instructions.

The creator is an admin. Every team needs at least one. In verified internal chats, ask Waka for your role, the admins’ names and emails, or a colleague’s email or Slack ID. Scheduled tasks in those chats can look up colleagues too.

Search by name, email or Slack handle. Waka can also find full members of the connected Slack workspace who have never used Waka. Results may be incomplete in large workspaces. A match tells you nothing about channel membership. Lookup is unavailable in Slack Connect, guest and unverified chats.

## Availability and prerequisites

Manage your team in Settings (the gear beside your name). Use Members for people and roles, Team for settings and admin transfers, and Profile for your teams.

If email is set up, Waka sends each invitation by email. Otherwise, the admin copies the link and sends it privately.

## How to use it

- Invite by email (admins): on Members, choose Invite people. On the Email tab, paste up to 20 addresses at once, separated by commas, spaces or new lines, and pick Admin or Member. Use each person's own email address. Each address can have one pending invitation at a time.
- On the Invite link tab, admins can create a link that lets anyone with a Waka account join as a member. Reset or disable a leaked link. The old link stops working immediately and existing members stay. When someone leaves or is removed, the link turns off automatically.
- The Invites tab shows roles, senders and expiration dates. Admins can copy links, revoke invitations or resend by email if configured. Pending invitations lapse when the sender loses admin rights or leaves, or when the recipient leaves or is removed.
- Accepting: open the link. If you are signed out, sign in or create an account on that page and you are added when you return. An email invitation works only for the invited address; signed in with another account, you are asked to switch. You can also decline an invitation.
- Change a role (admins): pick Admin or Member in the person's row on Members.
- Remove someone (admins): use the row's menu and confirm. They lose access to the team, and the WhatsApp, Telegram or iMessage accounts they linked for this team are unlinked. You can invite them again later.
- Step down as admin: on the Team page, use Transfer admin to make another member an admin; you become a member.
- Leave a team: on Profile, choose Leave team. You need a new invitation to come back, and your WhatsApp, Telegram or iMessage links for that team are removed.
- Switch teams in the sidebar menu or on Profile. Where multiple teams are enabled (including openwaka.com), use Create team in the menu to become its admin. This option disappears at your admin limit (three teams by default). Other memberships do not count. Each team has separate chats, files, memory and settings.

## Limits and boundaries

- A team can have up to 100 members. Slack-only members (below) do not count toward this limit.
- An installation your organization runs has one team unless its operator turns on several teams. There, Create team does not appear, and people join the one team by invitation or invite link.
- An invite link always adds people as members. Only an email invitation can make someone an admin directly.
- The last admin cannot leave, be removed or be made a member. Hand over admin first. Deleting your Waka account from Profile follows the same sole-admin rule when other console members remain; see [Data and privacy](data-and-privacy.md).
- You cannot change your own role or remove yourself on the Members page; use Transfer admin or Leave team.
- When email is set up, a team can send up to 50 invitation emails in any 24 hours, resends included. The invite link keeps working past that.
- Slack-only members: a full member of the team's connected Slack workspace who has no matching Waka account becomes a team member the first time they DM or @mention Waka. They are shown with a Slack label on Members, cannot sign in to the web console and cannot be made admins. Once they sign in with an account whose verified email matches their Slack profile and join the team, Waka uses that account in Slack.
- After removal or departure, Slack DMs and mentions cannot restore membership. Ask an admin for a new invitation and accept it with an account matching your Slack email.

## Common misconceptions

- "Admins can read my private files or use my private accounts." No. Admin rights cover team settings and shared resources, not your private files, private connected accounts or personal memory.
- “Only admins can use the Team page.” All members can view settings and choose their [personal model](model-selection.md).
- "Leaving a team deletes the team." No. The team and its shared files stay for everyone else; only an admin can delete a team, from the Team page.
- "Disconnecting Slack removes Slack-only members." No. They stay on the team until an admin removes them.
