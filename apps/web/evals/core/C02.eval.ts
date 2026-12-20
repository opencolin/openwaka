import { api } from "../everyday/fixture";
import { id } from "../user-cases/fixture";
import { subscribed } from "../workflows/billing";
import { protocolCase } from "./fixture";

export default protocolCase("C02", "Top-ups distinguish missing amounts, stale prices and retries of a paid order.", async f => {
  const { actor, sub, fake, deliver, grants, webhook } = await subscribed(f);
  const web = await f.web(actor);
  const buy = async (terms: object) => {
    const response = await api(web, "billing/top-up", "POST", terms);
    const result = await response.json();
    return [response.status, result.error ?? result.status];
  };
  const invoices = () => [...fake.invoices.values()].filter(r => r.customer === sub.customer);
  const priceId = "price_pack_10", amountMicros = "10000000", terms = { priceId, amountMicros, idempotencyKey: id() };
  const missing = await buy({ priceId, idempotencyKey: id() });
  f.t.log(JSON.stringify({ missing }));
  f.check(missing, "new purchase requires an amount", [400, "invalid_top_up_amount"]);
  f.check(invoices().length, "missing amount creates no invoice", 0);
  f.check(await buy({ amountMicros, priceId: "price_retired", idempotencyKey: id() }), "stale quote rejected", [409, "price_changed"]);
  f.check(invoices().length, "stale quote creates no invoice", 0);
  f.check(await buy(terms), "valid purchase paid", [200, "paid"]);
  const [invoice] = invoices();
  f.check(invoice.status === "paid" && invoice.amount_paid === 1250 && invoice.metadata.amountMicros === amountMicros, "confirmed pack terms");
  f.check((await webhook(id(), "invoice.paid", invoice)).status, "wrong webhook signature refused", 400);
  await deliver("invoice.paid", invoice);
  f.check(await buy(terms), "same terms replay receipt", [200, "paid"]);
  f.check(await buy({ ...terms, amountMicros: "25000000", priceId: "price_pack_25" }), "altered retry refused", [409, "idempotency_conflict"]);
  f.check(invoices().length === 1 && fake.topUpPayments.filter(p => p.customer === sub.customer).length === 1, "one invoice and payment");
  f.check((await grants(invoice.id)).map(g => [String(g.amountMicros), String(g.remainingMicros)]), "one credited pack", [[amountMicros, amountMicros]]);
});
