import { api } from "../everyday/fixture";
import { id } from "../user-cases/fixture";
import { subscribed } from "../workflows/billing";
import { protocolCase } from "./fixture";

export default protocolCase("C05", "A lost dispute between invoice pages reclaims only the unspent disputed pack.", async f => {
  const { org, actor, sub, fake, grants, deliver } = await subscribed(f);
  const admin = await f.web(actor), member = await f.web(await f.teammate(org));
  const customer = sub.customer, now = Math.floor(Date.now() / 1000);
  const invoices = Array.from({ length: 22 }, (_, index) => {
    const created = now - index;
    return { id: "in_" + id().replaceAll("-", ""), object: "invoice", customer, created, billing_reason: "manual",
      currency: "usd", status: "paid", amount_paid: 1250, subtotal: 1250, total: 1250, status_transitions: { paid_at: created },
      metadata: { waka_kind: "top_up", organizationId: org, amountMicros: "10000000" },
      lines: { data: [{ amount: 1250, pricing: { price_details: { price: "price_pack_10" } } }], has_more: false } };
  });
  for (const row of [...invoices].reverse()) fake.invoices.set(row.id, row);
  const disputed = invoices[0], other = invoices[21];
  for (const row of [disputed, other]) await deliver("invoice.paid", row);
  await f.sql('UPDATE credit_grant SET "remainingMicros"=3000000 WHERE "stripeInvoiceId"=$1', disputed.id);
  const cursor = invoices[19].id, before = fake.invoiceQueries.length;
  const first = await (await api(admin, "billing")).json();
  const ids = (rows: { id: string }[]) => rows.map(r => r.id);
  f.check(ids(first.stripe.invoices), "first twenty invoices", ids(invoices.slice(0, 20)));
  f.check(first.stripe.invoiceNextCursor === cursor && first.balanceMicros === "13000000", "pre-dispute balance and cursor");
  const charge = "ch_" + id(), event = "evt_" + id();
  fake.charges.set(charge, { id: charge, object: "charge", customer, invoice: disputed.id, currency: "usd", amount: 1250, amount_refunded: 0 });
  const dispute = { id: "dp_" + id(), object: "dispute", charge, amount: 1250, currency: "usd", status: "lost" };
  fake.disputes.set(dispute.id, dispute);
  for (const label of ["loss", "replay"]) {
    await deliver("charge.dispute.closed", dispute, event);
    f.check((await grants(disputed.id)).map(g => String(g.remainingMicros)), label + " only unspent balance reclaimed", ["0"]);
    f.check((await grants(other.id)).map(g => String(g.remainingMicros)), label + " second pack intact", ["10000000"]);
  }
  f.check(fake.chargeRequests.filter(c => c === charge).length === 2 &&
    fake.disputeQueries.filter(q => q.charge === charge && q.limit === 100).length === 2, "charge and dispute list reconciled on replay");
  const page = (after: string) => api(admin, "billing", "GET", undefined, {}, "?invoiceAfter=" + after);
  const next = await (await page(first.stripe.invoiceNextCursor)).json();
  f.check(ids(next.stripe.invoices), "disjoint second page", ids(invoices.slice(20)));
  f.check(next.stripe.invoiceNextCursor === null && next.balanceMicros === "10000000", "final page and adjusted balance");
  f.check(fake.invoiceQueries.slice(before).filter(q => q.limit === "20").map(q => [q.customer, q.starting_after ?? null]),
    "customer and cursor sent to provider", [[customer, null], [customer, cursor]]);
  const calls = fake.invoiceQueries.length, report = await (await api(member, "billing")).json();
  f.check(report.balanceMicros === next.balanceMicros && !("stripe" in report) && !("grants" in report) &&
    fake.invoiceQueries.length === calls, "member sees balance without invoice access");
  const invalid = await page("invalid");
  f.check(invalid.status === 400 && (await invalid.json()).error === "invalid_invoice_cursor" &&
    fake.invoiceQueries.length === calls, "invalid cursor rejected locally");
});
