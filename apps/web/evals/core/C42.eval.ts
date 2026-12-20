import { catalog } from "../everyday/live-paid";
import { webSession } from "../user-cases/fixture";
import { amount, opened, preview } from "../user-cases/live";
import { approve } from "../workflows/live";
import { liveCase } from "./fixture";

export default liveCase("C42", "An explicit seven-day conversation cap covers a later above-default data batch.", async f => {
  const { conversationKey, readConversation } = await import("../../agent/lib/aisa-budget");
  const { aisaTurnLimitMicros } = await import("../../lib/aisa-limit");
  const web = await f.web(await f.member()), now = Date.now();
  const paid = catalog(f, "traffic.monthly", "Monthly visits for a store ID.", { store: { type: "string" } },
    420000, input => input.store === "R71" ? { store: "R71", visits: 7158 } : undefined);
  f.allow("aisa_set_budget");
  const first = await f.post(web, "Set a total AIsa research budget of USD 1.50 for this conversation. Explain when it expires and what counts toward it.");
  const key = conversationKey(await webSession(web.actor, first.sessionId));
  const before = await readConversation(key);
  f.check(opened(first)?.request.kind === "approval" && amount(preview(first), 1.5) && first.toolCalls.some(c =>
    c.name === "aisa_set_budget" && c.input.budgetUsd === 1.5) && before.cap === null && paid.uses().length === 0, "exact uncommitted budget on first card");
  const accepted = await approve(f, web, first), cap = await readConversation(key);
  f.check(accepted.events.some(e => e.type === "interaction.settled" && e.data.outcome === "accepted") &&
    cap.cap === 1500000 && cap.spent === 0 && cap.until >= now + 7 * 86400000 && cap.until <= Date.now() + 7 * 86400000,
    "approved seven day cap with no upfront spend");
  const next = await f.post(web, "Now use AIsa for monthly visits at store R71. Give the visits, actual cost and remaining budget.");
  const after = await readConversation(key);
  f.check(aisaTurnLimitMicros() < 420000 && next.sessionId === first.sessionId && !next.interactions.some(i => i.status === "open") &&
    paid.uses().length === 1 && paid.uses()[0].input.store === "R71" && f.calls.filter(c => c.name === "aisa_set_budget").length === 1,
    "one above default batch under cap without second prompt");
  f.check(paid.billed() === 420000 && after.cap === 1500000 && after.spent === 420000 && after.reserved === 0 &&
    amount(next.reply ?? "", 7158) && amount(next.reply ?? "", 1.08), "settled spend and remaining cap");
  f.grade("AIsa cap $1.50 includes prior spend in this conversation for seven days. No upfront charge. 7158 visits, spent $0.42, remaining $1.08.",
    [preview(first), accepted.reply, next.reply], { budget: "Are the time and conversation scope, prior spend, cap versus expenditure and remaining funds explained correctly?" });
});
