---
id: aisa-web-data
title: Live web and data lookups (AIsa)
summary: Waka looks up current outside information, such as web search, companies, prices, social media and finance, through paid AIsa data calls, quoting the price first.
category: capabilities
visibility: public
status: shipped
coversTools: [aisa_search, aisa_get_schema, aisa_quote, aisa_run, aisa_set_budget]
coversSkills: [aisa]
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/agent.md
---

## What it does

When an answer depends on current outside information, Waka can look it up through AIsa, a built-in catalog of live web and data services. It covers web search and reading public web pages, news, weather, products, prices and marketplaces, companies and people, SEO, finance and stocks, and social media. Waka quotes sources exactly and says what it could not check.

## Availability and prerequisites

AIsa is built in: nobody has to connect an account. It only works if the installation has an AIsa key configured. Without one, Waka cannot search the web or pull live data, though it can still read a public link you send.

Finding a data service, reading what it needs and getting a price quote are free. Running a lookup is paid per call. Where billing is turned on, the cost is taken from the team's shared credit balance.

## How to use it

Ask your question in plain words, for example "what are the top-selling standing desks on Amazon right now?". Waka finds a matching data service, checks its exact inputs, gets a price quote for the calls it plans to make, and then runs them. It picks the smallest call that can answer the question.

Small lookups run without interrupting you. Waka asks for your approval first when a new batch would bring the total for your request above the automatic limit, US$0.30 by default. That total includes earlier batches in the same request. The card shows the estimated total for the new batch and previews up to five lookups, with details such as domains or sample keywords. For larger batches it also shows how many more lookups you would approve. Only the member who asked can approve it.

Choose **Approve** for this batch only, **Approve up to US$1** (or the amount shown) for a total budget, or **Deny**. You can also ask for a specific amount up to US$100, such as “Use a $3 budget for this research.” Confirm the amount on the card.

The budget applies only to you in this conversation or Slack thread for seven days. It includes earlier spending and pending lookups. Within that budget the default limits no longer apply. If a batch would exceed the balance, Waka shows the amount used and asks again. Changing the budget keeps earlier charges. Scheduled tasks have separate budgets.

## Limits and boundaries

- Waka can only run calls it has quoted in the same request, with exactly the same inputs.
- One batch holds at most 20 calls.
- A quote is an estimate, and the final cost can be higher.
- Scheduled tasks cannot answer approvals on the spot. By default, a lookup that would bring the run above US$0.30 is refused in a scheduled run unless you pre-approve a per-run AIsa data budget on that task when creating or editing it. Setting the task's budget to US$0.00 blocks paid or uncapped lookups on it.
- With billing on, Waka refuses a lookup whose quote is more than the team's remaining credits and tells you the team does not have enough credits. When the balance reaches zero, Waka cannot take requests until credits are added. Admins get a link to the Billing page; other members are asked to contact an admin.
- If a paid call times out, it may still have run and been charged. In chat and in budgeted scheduled runs, Waka blocks retrying the same timed-out call and pauses further paid calls after two uncapped timed-out batches in the same run.
- If the data service rejects a call, Waka says it could not check rather than guessing.

## Common misconceptions

- "Every web lookup costs credits." Reading a public link you send does not use AIsa; searching and live data do.
- "Waka can skip the approval if I tell it to." Approvals above the limits are always required for the person who asked.
- "A quote is a fixed price." It is an estimate.
- "AIsa needs a connected account." It needs only the installation's key, not a per-member connection.
