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

When billing is on, each team spends from one shared balance of prepaid credits. The work Waka does for anyone on the team is paid from that balance, whichever chat app they use.

Credits are used by:

- The AI model's work on each request: every reply, including the steps Waka takes with its tools along the way.
- Paid web data lookups, by what each lookup actually cost.
- Scheduled task runs, personal and team, the same way as a request in chat.

A request costs more when it involves more work, such as long conversations, big files or many steps. Only the first team you create is eligible for starter credits. The default grant is US$25 and never expires. Your installation can change the amount or turn it off. Later teams start with zero, even if you delete the first team or delete and recreate your account.

## Availability and prerequisites

Billing exists only when the installation turns it on. It is on for the hosted service at openwaka.com. When it is off, nothing is metered, there is no Billing page and no credits are shown. Plans, top-ups and invoices also need online payments (Stripe) set up; without them, the Billing page shows only the balance and credits are added by whoever runs the installation.

Where to see your credits:

- The account menu at the bottom of the sidebar shows the team's current balance.
- The Billing page in Settings shows the balance split into rolled-over, this month's plan, top-up and free credits, with when each part expires or resets. Based on the last 7 days of use, it estimates when the credits will run out.

Everyone on the team can open the Billing page. Members see the balance, the current plan with its monthly credits and renewal or end date, and an Ask an admin for more button. Admins also choose and change the plan, buy credits, set up automatic top-ups and see invoices.

## How to use it

- Plans: a team starts on Free. An admin can upgrade to Team, which adds credits every month; the Billing page lists the plan sizes with their prices and monthly credits. Prices are in US dollars, or in Brazilian reais for teams in Brazil.
- On a free team, choosing a monthly allowance on the homepage or Pricing page preselects that allowance in Billing if it is available. An admin can review the local price, change the selection and confirm the upgrade. Selecting an allowance alone never starts a subscription.
- Rollover: unused Team plan credits roll over for one month, then expire.
- Spending order: Waka spends rolled-over credits first, then this month's plan credits, then top-up credits, and free credits last.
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
- Separately from credits, a single conversation that has used a lot pauses with a usage-limit question. Approve to keep going.

## Common misconceptions

- "Each member has their own credits." No. The balance belongs to the team, and everyone's requests draw from it.
- "Only chat messages cost credits." Scheduled task runs and paid data lookups use credits too.
- "Members can buy credits." Only admins change the plan or buy credits. Members can ask an admin from the Billing page.
- "Waka can add credits for me." No. Credits are added on the Billing page by an admin.
