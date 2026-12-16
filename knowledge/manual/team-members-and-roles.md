---
id: team-members-and-roles
title: Team members and roles
summary: How people join a Waka team by email invitation or invite link, what admins and members can each do, and how to change roles, remove people and switch teams.
category: team-and-security
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/auth-and-teams.md
---

## What it does

A team is the group of people who share one Waka: its skills, team files, team connections and team memory. Everyone on a team has one of two roles:

- Admin: manages the team. Admins invite and remove people, change roles, edit team settings, connect Slack, manage team skills, team connected accounts and custom MCP servers, and, when billing is on, change the plan and buy credits.
- Member: uses Waka in web chat and in the chat apps they link, sees the member list and the team settings, adds their own private connected accounts, and manages their own scheduled tasks.

Whoever creates a team is its admin. A team always keeps at least one admin. In verified team chats, Waka can tell you whether your account is an Admin or Member and list the current team admins (name and email).

## Availability and prerequisites

Everything here happens in the Settings area of the web console (the gear next to your name at the bottom of the sidebar): the Members page for people and roles, the Team page for team settings and handing over admin, and Profile for your own teams.

Whether invitations are emailed depends on the installation. If email is set up, each invited person gets an email with their link. If not, Waka still creates the invitation and the admin copies the link and sends it privately.

## How to use it

- Invite by email (admins): on Members, choose Invite people. On the Email tab, paste up to 20 addresses at once, separated by commas, spaces or new lines, and pick Admin or Member. Each address gets its own invitation.
- Invite link (admins): on the Invite link tab, create a link for the whole team. Anyone with a Waka account who opens it joins as a member. Reset it if it leaks (the old link stops working at once, people who already joined stay) or turn it off. Removing a member or someone leaving automatically turns off the invite link so they cannot rejoin with the old link.
- Pending invitations (admins): the Invites tab lists each invitation with its role, who sent it and when it expires. You can copy its link, revoke it, or resend it when email is set up. If an admin leaves, is removed, or steps down from admin, their pending invitations are cancelled automatically; removing a member or someone leaving also cancels pending invitations addressed to them.
- Accepting: open the link. If you are signed out, sign in or create an account on that page and you are added when you return. An email invitation works only for the invited address; signed in with another account, you are asked to switch. You can also decline an invitation.
- Change a role (admins): pick Admin or Member in the person's row on Members.
- Remove someone (admins): use the row's menu and confirm. They lose access to the team, and the WhatsApp, Telegram or iMessage accounts they linked for this team are unlinked. You can invite them again later.
- Step down as admin: on the Team page, use Transfer admin to make another member an admin; you become a member.
- Leave a team: on Profile, choose Leave team. You need a new invitation to come back, and your WhatsApp, Telegram or iMessage links for that team are removed.
- Several teams: you can belong to more than one team. Switch with the team menu at the top of the sidebar, or from the Teams list on Profile. Where the installation allows several teams (openwaka.com does), choose Create team in that menu to become the new team’s admin. Creation is available while you administer fewer than the configured limit (three by default). Teams you join as a regular member do not count. Each team has its own chat, files, memory and settings.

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
- "Members can't see the team settings." They can open the Team page; only admins can change it.
- "Leaving a team deletes the team." No. The team and its shared files stay for everyone else; only an admin can delete a team, from the Team page.
- "Disconnecting Slack removes Slack-only members." No. They stay on the team until an admin removes them.
