---
id: connected-accounts
title: Private and team accounts
summary: Connected accounts are private to one member or shared with the team; a service can have several named accounts, and you can connect or disconnect them in chat.
category: integrations
visibility: public
status: shipped
coversTools: [connector_execute_action, connector_execute_batch]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/integrations.md
---

## What it does

Every connected account belongs to your team and is either private or shared:

- Private accounts. Any member can add one. Only that member can use it, and only that member can reconnect, rename or disconnect it. Nobody else on the team can see it, admins included.
- Team accounts. Only admins can add them. Every member can use them, and so can scheduled team tasks. Only admins reconnect, rename or disconnect them.

A service can have several accounts, for example two shops. Each has a name of 1 to 40 characters that is unique for that service in the team, across private and team accounts. Waka uses the name to pick the right one.

## Availability and prerequisites

Accounts are managed on the Integrations page of the web console, under each service's Accounts list. The list shows each account's scope, who added it and its status: Active, Reconnecting, or Sign-in expired.

Admins can also switch an account they can see between private and team: an admin can turn their own private account into a team account, or turn a team account into their own private account. An admin cannot convert another member's private account, because admins cannot see it; to share the same service with the team, an admin adds a separate team account.

## How to use it

- Name the account when it matters: "post this on the EU shop account".
- Waka uses your private accounts for your own work and team accounts for shared work. If more than one account matches and the choice matters, Waka asks which one to use.
- Direct chats can use personal and team accounts. Verified internal Slack rooms and enabled [Slack Connect channels](channel-slack.md) can use team accounts only. Guest and unverified rooms have no connected accounts.
- To rename, reconnect or disconnect, open the account on the Integrations page. Renaming keeps the account working under its new name. You can also ask Waka in chat to disconnect a third-party account (Waka asks you to confirm first; members disconnect their own private accounts and admins disconnect team accounts). Disconnecting revokes access and removes the account; to use it again, add it again.

If an account's sign-in has expired, Waka sends you a link in the chat to reconnect it, or you reconnect it on the Integrations page. You reconnect your own private accounts; an admin reconnects team accounts. The account keeps its name and who can use it. If a sign-in is already in progress, finish it rather than starting a new one; an unfinished sign-in is abandoned after an hour.

## Limits and boundaries

- Scheduled team tasks only use team accounts, never anyone's private account. Your personal scheduled tasks can use your private accounts.
- Waka never switches to another kind of account on its own. If no account of the kind you asked for is available, it asks before using a different one.
- Outgoing actions (such as sending email or inviting someone) and actions the service marks as destructive wait for your approval, whichever account runs them.
- Removing a member from the team removes their private accounts. Deleting the team removes all of its accounts.

## Common misconceptions

- "An admin can use my private account." Private accounts are visible and usable only by the member who added them.
- "If my private account expired, Waka will use the team account instead." Waka does not switch to a different account type on its own; it asks first.
- "An admin can turn my private account into a team account." Admins cannot see other members' private accounts, so they cannot convert them; an admin adds a separate team account instead.
- "A member can fix an expired team account." Only admins can reconnect team accounts. Members see "Only an admin can manage team connections."
