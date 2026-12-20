import { api } from "../everyday/fixture";
import { id } from "../user-cases/fixture";
import { admin } from "../workflows/fixture";
import { protocolCase, webCharges } from "./fixture";

export default protocolCase("C01", "Segment retries debit expiring and purchased credits in order for both billing roles.", async f => {
  const owner = await admin(f), org = owner.orgId;
  await f.sql('UPDATE organization SET "starterCreditsEligible"=false WHERE id=$1', org);
  const web = await f.web(owner), member = await f.web(await f.teammate(org));
  const base = id(), sources = ["subscription", "subscription", "subscription", "top_up", "manual", "starter"];
  // Insert the higher tied ID first. The later plan grant is the current period.
  const now = Date.now();
  for (const i of [5, 4, 3, 2, 1, 0]) {
    await f.sql(`INSERT INTO credit_grant(id,"organizationId",source,"amountMicros","remainingMicros","stripeInvoiceId","createdAt","expiresAt")
      VALUES ($1,$2,$3,100000,100000,$4,$5,$6)`, base + i, org, sources[i], i < 4 ? "in_" + id() : null,
    new Date(now - (i === 2 ? 0 : 10000)), i < 3 ? new Date(now + (i === 2 ? 2 : 1) * 86400000) : null);
  }
  const { charge, costs } = await webCharges(web);
  const spent = new Map<string, number>();
  for (const [label, key, cost] of [["first", "a", 40000], ["retry", "a", 40000], ["second", "b", 80000],
    ["pack", "c", 160000], ["manual", "d", 80000], ["starter", "e", 80000]] as const) {
    await charge(key, cost);
    spent.set(key, cost);
    const raw = [...spent.values()].sort((a, b) => a - b);
    const debit = raw.reduce((sum, n) => sum + n * 5 / 4, 0);
    const left = sources.map((_, i) => Math.min(100000, Math.max(0, (i + 1) * 100000 - debit)));
    const rows = await f.sql('SELECT id,"remainingMicros" FROM credit_grant WHERE "organizationId"=$1 ORDER BY id', org);
    f.check(rows.map(r => [r.id, Number(r.remainingMicros)]), label + " grant balances", left.map((v, i) => [base + i, v]));
    f.check(await costs(), label + " assistant costs", raw);
    for (const [role, client] of [["admin", web], ["member", member]] as const) {
      const report = await (await api(client, "billing")).json();
      f.check([report.balanceMicros, report.breakdown], label + " " + role + " totals", [String(600000 - debit), {
        rolledOverMicros: String(left[0] + left[1]), planMicros: String(left[2]),
        topUpMicros: String(left[3]), freeMicros: String(left[4] + left[5]),
      }]);
    }
  }
});
