---
id: getting-started
title: Getting started
summary: From sign-up to your first result: sign in, create or join a team, chat in the console or a linked chat app, optionally connect a service, and ask Waka for something.
category: getting-started
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/auth-and-teams.md
---

## What it does

Waka is an AI teammate you reach in the web console and, once set up, in WhatsApp, Telegram, iMessage and Slack. This article takes you from your first sign-in to your first result.

## Availability and prerequisites

- You need an email address. On the hosted service, sign up at openwaka.com; if your organization runs its own Waka installation, use the address its admin gives you.
- On openwaka.com, Slack, connected services, live web data and billing are set up; the Chat apps page shows which other chat apps you can link. On your own installation, its admin decides which of these are available, and anything not set up shows as not set up in the console.
- Everything you do happens inside a team. Your chats, team files, connections and credits belong to the team you are working in.

## How to use it

If you start on the Slack page, choose Add to Slack and sign in. Pick a team you administer or name a new one. Chat apps opens directly. Select Add to Slack there and review the permissions in Slack. After approval, try sending Waka a direct message.

1. Sign in. On the sign-in page, either enter your email and a password (choose Create account the first time; passwords have at least 12 characters), or, where email sign-in is available, enter your email and type the 6-digit code it sends you. You may also see Continue with Google or Continue with AIsa.
2. Get a team. If someone sent you an invitation or a team join link, open it first: you sign in on that page and land directly in their team. Otherwise, name your team and choose where it will talk to Waka: Slack, your own WhatsApp, Telegram or iMessage, or web chat for now. Only the apps your installation has set up are listed. You become the team's admin. If you signed in from a link Waka sent you, such as the link in an unlinked Telegram chat, Waka creates a team named Default instead and opens that link. Where your installation allows several teams (openwaka.com does), you can create more later from the team menu at the top of the sidebar, with Create team. An installation your organization runs has one team by default: the first account creates it, and everyone else joins it with an invitation or join link.
3. Set up your team. A new team opens on a setup page with four steps: link the chat app you chose (Telegram and iMessage link right on the page), connect a tool and have Waka do one thing, make it a routine, and invite your teammates. A step shows Done once it is true for you. Let Waka do it sends what you typed as a one-off task: it starts in a minute or two, and the result arrives in your linked chat app, or in web chat. Every step is optional; Finish setup opens Chat. The tool step needs an active private or team account you can use, or an enabled custom MCP server. Expired accounts and sign-ins in progress do not count. An OAuth tool counts toward setup once enabled and authorized.
4. Invite your teammates (admins). On the Members page, choose Invite people to invite by email or share the team join link.
5. Start chatting. The Chat page opens after setup and every time you sign in. In a new conversation Waka opens with a short self-introduction and a few things it can do for your team.
6. Optionally, use a chat app. On Chat apps, link your own WhatsApp, Telegram or iMessage account, or, if you are an admin, connect your team's Slack workspace with Add to Slack.
7. Optionally, connect a service. On the Integrations page, connect an account at an outside service so Waka can read and act in it.
8. Ask for something. Write your request in plain words, for example "Summarize this page for me" with a link, or "Every Monday at 9, send me a list of open tasks". Before it does something that needs your OK, Waka asks you to approve.
9. Find your result. Waka answers in the chat where you asked. Files it sends arrive as a private download link in web chat and as attachments in chat apps. Scheduled results return there by default. In [Slack](channel-slack.md), you can approve a teammate DM or move your team report to a channel. Send `!stop` to stop a reply or `!mute` to pause automatic replies in a channel thread.

## Limits and boundaries

- WhatsApp, Telegram, iMessage and Slack appear only once they are set up for your installation.
- If email codes are enabled and mail is unavailable, retry when delivery resumes. Linking a sign-in provider or adding an email requires signing in within the last 15 minutes. The first time an existing account verifies its email, reconnect its WhatsApp, Telegram and iMessage accounts in Chat apps.
- With password sign-in there is no password reset, so keep your password safe.
- A team join link always makes you a member; only an invitation can make you an admin. An invitation works only for the email address it was sent to.
- An installation your organization runs has one team unless its operator turns on several teams. There, signing up without an invitation or join link shows Ask for an invitation instead of creating a team.
- A team can have up to 100 members, not counting people who use Waka only through Slack.
- Where billing is on (it is on openwaka.com), your first created team is eligible for starter credits: by default US$2.50 at the start, US$10 more after connecting Slack, US$2.50 more after linking a chat app, and US$10 more after a teammate joins or the team upgrades. See [Credits and billing](credits-and-billing.md). Later teams start with zero.

## Common misconceptions

- "I need a chat app to use Waka." No. Web chat works right after sign-in, with no setup.
- "Joining a colleague's team means I have to sign up first." No. Open their invitation or join link and sign in or create your account on that page.
- "Each chat app is a separate Waka." No. Web chat, WhatsApp, Telegram, iMessage and Slack all reach the same team's Waka; each app keeps its own conversation, while files and memory carry across.
