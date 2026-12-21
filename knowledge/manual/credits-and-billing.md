---
id: credits-and-billing
title: Credits and billing
summary: Check the team balance, plan and credit usage in Billing or chat. Learn who can see the breakdown, what costs credits and what happens at zero.
category: billing
visibility: public
status: shipped
coversTools: [usage_balance]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/billing.md
---

## What it does

The team shares prepaid credits across chat apps. Model work, tool steps, paid AIsa calls (data, images and video at actual cost) and scheduled runs use credits. Long conversations, large files and extra steps can cost more.

Only your first team gets starter credits. They never expire and unlock in four steps, by default up to US$25:

- US$2.50 when you start.
- US$10 more once the team connects Slack.
- US$2.50 more once a member links a chat app (WhatsApp, Telegram or iMessage).
- US$10 more once a second member joins the team, or the team upgrades to a paid plan.

Unlock steps in any order. Earned credits stay if you disconnect an app or a member leaves. Billing lists unfinished steps. Your installation can change or disable rewards. Later teams start at zero, even after team or account deletion.

## Availability and prerequisites

Billing is on at openwaka.com. With billing off, usage is unmetered. Credits and Billing are hidden and no top-up is needed. Outside services may still charge. Plans, top-ups and invoices require Stripe. Without it, you can check usage and the operator adds credits.

The account menu shows the team balance. In Settings, open Billing. Overview shows rolled-over, monthly plan, top-up and free credits, expiry or reset dates and an estimate based on the last 7 days. Everyone sees the plan, monthly credits and renewal or end date. Admins manage plans, purchases, auto top-ups and invoices.

## How to use it

- Open **Usage** for daily costs over 7, 30 or 90 days or the current cycle (30 days without an active cycle). Admins see team spend by member, scheduled task and channel. Other members’ private tasks appear together without titles. Members see only their own activity. Older charges may lack a task name.
- In any verified internal chat, ask Waka for the balance, plan or usage breakdown. The same access rules apply. Shared chats hide all private task names. These checks are unavailable in Slack Connect, guest chats and scheduled runs.
- Teams start on Free. Admins can upgrade to Team for monthly credits. Billing lists sizes and prices in US dollars or Brazilian reais for teams in Brazil.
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

- At zero credits Waka pauses, including balance checks in chat. Ongoing work stops at the next step. New requests point admins to Billing and members to an admin.
- At US$0.50 or less without automatic card top-up, the team runs one request at a time. Retry after it finishes or add credits.
- At zero, Waka skips scheduled runs permanently and notifies the task creator.
- Waka starts working again as soon as credits are added.
- While a Team renewal invoice is unpaid, Waka grants only a limited temporary grace (10% of the plan's monthly credits, capped at US$25) for up to 7 days and shows a banner with the deadline on Billing. Paying the invoice adds the rest of the plan credits and restores the full validity period; if it goes unpaid, the unused grace expires. A partial refund or payment dispute limits the remaining credits from that invoice to its unrefunded, undisputed share. A full refund, full dispute, void or uncollectible invoice removes the remaining credits.
- Asking an admin for credits needs email to be set up on the installation and at least one admin with a verified email.
- A team with a pending or active Stripe subscription or an unpaid Pix upgrade invoice cannot be deleted (including via solo-admin account deletion) until the subscription is cancelled on Billing; see [Data and privacy](data-and-privacy.md).
- Waka normally pauses after 15 minutes per request. Choose **Approve** to continue or **Stop** to end the request. Model spending limits per request and per conversation are off by default. Your installation can change these settings. Approving does not add credits or authorize paid lookups. See [Approvals](approvals.md).

## Common misconceptions

- "Each member has their own credits." No. The balance belongs to the team, and everyone's requests draw from it.
- "Only chat messages cost credits." Scheduled task runs and paid AIsa calls use credits too.
- "Members can buy credits." Only admins change the plan or buy credits. Members can ask an admin from the Billing page.
- "Waka can add credits for me." Ask an admin to add credits in Billing.
