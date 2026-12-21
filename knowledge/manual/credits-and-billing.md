---
id: credits-and-billing
title: Credits and billing
summary: How Waka's prepaid team credits work: what uses them, where to see the balance, the Free and Team plans, who can use the Billing page, and what happens at zero.
category: billing
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/billing.md
---

## What it does

With billing on, everyone on a team spends from one prepaid balance across all chat apps.

Credits are used by:

- The AI model's work on each request: every reply, including the steps Waka takes with its tools along the way.
- Paid AIsa calls (data, images, video), at actual cost.
- Scheduled task runs, personal and team, the same way as a request in chat.

A request costs more when it involves more work, such as long conversations, big files or many steps. Only the first team you create is eligible for starter credits. They never expire and unlock in four steps, by default up to US$25 in total:

- US$2.50 when you start.
- US$10 more once the team connects Slack.
- US$2.50 more once a member links a chat app (WhatsApp, Telegram or iMessage).
- US$10 more once a second member joins the team, or the team upgrades to a paid plan.

Unlock steps in any order. Earned credits stay if you disconnect an app or a member leaves. Billing lists unfinished steps. Your installation can change or disable rewards. Later teams start at zero, even after team or account deletion.

## Availability and prerequisites

Billing is on at openwaka.com. With billing off, workspace usage is unmetered, no top-up is needed and the Billing page and credits are hidden. Other services may still charge. Plans, top-ups and invoices require online payments (Stripe). Without Stripe, Billing shows the balance and the operator adds credits.

Where to see your credits:

- The account menu at the bottom of the sidebar shows the team's current balance.
- The Billing page in Settings shows the balance split into rolled-over, this month's plan, top-up and free credits, with when each part expires or resets. Based on the last 7 days of use, it estimates when the credits will run out.

Everyone on the team can open the Billing page. Members see the balance, the current plan with its monthly credits and renewal or end date, and an Ask an admin for more button. Admins also choose and change the plan, buy credits, set up automatic top-ups and see invoices.

## How to use it

- Plans: a team starts on Free. An admin can upgrade to Team, which adds credits every month; the Billing page lists the plan sizes with their prices and monthly credits. Prices are in US dollars, or in Brazilian reais for teams in Brazil.
- On Free, selecting credits on the homepage or Pricing page only preselects an available size in Billing. An admin reviews the local price and confirms the upgrade.
- When starting a Team subscription, an admin can enter a promotion code at Stripe Checkout. Codes do not apply to top-ups or plan changes.
- A Team trial shares the smallest Team allowance without a card or automatic renewal. Billing shows the balance and end date. Unused trial credits expire on that date even if you upgrade earlier.
- Rollover: unused Team plan credits roll over for one month, then expire.
- Credits expiring soonest are used first, followed by top-ups and then free credits.
- Changing size: a larger plan starts at once, prorated for the days left in the cycle. A smaller size starts at the next renewal.
- Cancelling: the Team plan continues to the end of the period. Plan and rolled-over credits stop then; top-up credits stay. Changing the card or payment method and cancelling go through Stripe's billing portal.
- Members who run low choose Ask an admin for more. Waka emails the team's admins who have a verified email address. Each member can send one request every 10 minutes.
- To add credits between renewals, see Top-ups and auto top-up.

## Limits and boundaries

- At zero credits, Waka pauses for the whole team. New requests get a short notice instead of an answer: admins get a link to Billing, members are asked to ask an admin. A request that is already running stops at its next step.
- When a team's balance is at or below US$0.50 and automatic card top-up is off, only one request runs at a time for that team. A second request started at the same time asks you to retry once the running request finishes or add credits.
- Scheduled tasks that come due while the team has no credits are skipped, not run later. The task's creator gets a message that it could not run.
- Waka starts working again as soon as credits are added.
- While a Team renewal invoice is unpaid, Waka grants only a limited temporary grace (10% of the plan's monthly credits, capped at US$25) for up to 7 days and shows a banner with the deadline on Billing. Paying the invoice adds the rest of the plan credits and restores the full validity period; if it goes unpaid, the unused grace expires. A partial refund or payment dispute limits the remaining credits from that invoice to its unrefunded, undisputed share. A full refund, full dispute, void or uncollectible invoice removes the remaining credits.
- Asking an admin for credits needs email to be set up on the installation and at least one admin with a verified email.
- A team with a pending or active Stripe subscription or an unpaid Pix upgrade invoice cannot be deleted (including via solo-admin account deletion) until the subscription is cancelled on Billing; see [Data and privacy](data-and-privacy.md).
- Waka normally pauses after 15 minutes of work on a request. Choose **Approve** to continue or **Stop** to end the request. Model spending limits per request and per conversation are off by default. Your installation can change these settings. Approving does not add credits or authorize paid lookups. See [Approvals](approvals.md).

## Common misconceptions

- "Each member has their own credits." No. The balance belongs to the team, and everyone's requests draw from it.
- "Only chat messages cost credits." Scheduled task runs and paid AIsa calls use credits too.
- "Members can buy credits." Only admins change the plan or buy credits. Members can ask an admin from the Billing page.
- "Waka can add credits for me." Ask an admin to add credits in Billing.
