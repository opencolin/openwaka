---
id: aisa-web-data
title: Live web data and paid AIsa calls
summary: Waka searches the web on its own and uses paid AIsa calls for live data such as companies, prices, social media and finance, and for image or video generation, quoting the price first.
category: capabilities
visibility: public
status: shipped
coversTools: [aisa_search, aisa_get_schema, aisa_quote, aisa_run, aisa_set_budget]
coversSkills: [aisa]
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/agent.md
---

## What it does

Waka can search the public web and read public pages on its own. For deeper or structured information, it uses AIsa, a built-in catalog of paid live data services: news, weather, products, prices and marketplaces, companies and people, SEO, finance and stocks, and social media. AIsa also offers paid generation services, such as images and short videos. Waka quotes sources exactly and says what it could not check.

For a batch of lookups, Waka reports what each lookup found and which ones it could not verify. An empty result means the service completed the lookup and returned no matches. If only some lookups fail, you keep the others’ results. Waka identifies which failed lookups you can try again after correcting the input, restoring access, adding funds or waiting for a rate limit to clear. If the service sends conflicting replies for a lookup or omits its status, the quoted price counts toward your budget while the actual charge remains unconfirmed. Waka blocks another paid attempt in the same chat or budgeted scheduled run.

## Availability and prerequisites

AIsa is built in: nobody has to connect an account. It only works if the installation has an AIsa key configured. Without one, Waka can still search the web and read a public link you send, but it cannot use AIsa's data or generation services.

Finding a data service, reading what it needs and getting a price quote are free. Running a lookup is paid per call. Where billing is turned on, the cost is taken from the team's shared credit balance.

## How to use it

Ask your question in plain words, for example "what are the top-selling standing desks on Amazon right now?". Waka finds a matching data service, checks its exact inputs, gets a price quote for the calls it plans to make, and then runs them. It picks the smallest call that can answer the question.

Small lookups run without interrupting you. Waka asks for your approval first when a new batch would bring the total for your request above the automatic limit, US$0.30 by default. That total includes earlier batches in the same request. The card shows the estimated total for the new batch and previews up to five lookups, with details such as domains or sample keywords. For larger batches it also shows how many more lookups you would approve. Only the member who asked can approve it.

Choose **Approve** for this batch only, **Approve up to US$1** (or the amount shown) for a total budget, or **Deny**. You can also ask for a specific amount up to US$100, such as “Use a $3 budget for this research.” Confirm the amount on the card.

The budget applies only to you in this conversation or Slack thread for seven days. It includes earlier spending and pending lookups. Within that budget the default limits no longer apply. If a batch would exceed the balance, Waka shows the amount used and asks again. Changing the budget keeps earlier charges. Scheduled tasks have separate budgets.

## Limits and boundaries

- Waka can only run calls it has quoted in the same request, with exactly the same inputs. If a new quote for the same lookup fails, Waka must get a fresh price before it can run that lookup.
- One batch holds at most 20 calls.
- If any lookup has no price ceiling, the approval card warns that the actual cost may be higher, even when the estimate is zero.
- Scheduled tasks cannot answer approvals on the spot. By default, a lookup that would bring the run above US$0.30 is refused in a scheduled run unless you pre-approve a per-run AIsa data budget on that task when creating or editing it. Setting the task's budget to US$0.00 blocks paid or uncapped lookups on it.
- With billing on, Waka refuses a lookup whose quote is more than the team's remaining credits and tells you the team does not have enough credits. When the balance reaches zero, Waka cannot take requests until credits are added. Admins get a link to the Billing page; other members are asked to contact an admin.
- If a paid call times out, it may still have run and been charged. In chat and in budgeted scheduled runs, Waka blocks retrying the same timed-out call and pauses further paid calls after two uncapped timed-out batches in the same run.
- If a service rejects a lookup or a price request, Waka can explain why when the service gives a reason it can share. Otherwise, Waka tells you what it could not verify.

## Common misconceptions

- "Every web lookup is a paid AIsa call." Ordinary web searches and reading a public link do not use AIsa; AIsa data and generation calls do.
- "Waka can skip the approval if I tell it to." Approvals above the limits are always required for the person who asked.
- "A quote is a fixed price." It is an estimate.
- "AIsa needs a connected account." It needs only the installation's key, not a per-member connection.
