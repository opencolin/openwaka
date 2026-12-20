import { id } from "../user-cases/fixture";
import { subscribed } from "../workflows/billing";
import { auth } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C04", "A confirmed Pix downgrade cancels the unpaid upgrade and starts next period.", async f => {
  const { actor, sub, org, fake, deliver } = await subscribed(f, true);
  const web = await f.web(actor);
  const change = (plan: string, scheduleAtPeriodEnd: boolean) => auth(web.cookie, "subscription/upgrade", {
    referenceId: org, customerType: "organization", plan, scheduleAtPeriodEnd, returnUrl: "/billing", subscriptionId: sub.id,
  });
  const invoices = () => [...fake.invoices.values()].filter(i => i.customer === sub.customer);
  const schedules = () => [...fake.schedules.values()].filter(s => s.customer === sub.customer);
  const start = await change("pro", false), pending = await start.json();
  const [invoice] = invoices();
  f.t.log(JSON.stringify({ upgrade: start.status, action: pending.status, count: invoices().length }));
  f.check(start.ok && pending.status === "requires_action" && invoices().length === 1 &&
    pending.url === invoice.hosted_invoice_url && invoice.status === "open" && invoice.currency === "brl" &&
    invoice.metadata.waka_kind === "pix_upgrade" && invoice.metadata.previousPrice === "price_plus" &&
    invoice.metadata.targetPrice === "price_pro" && invoice.total === 10000, "Pix upgrade awaits payment");
  const stale = await change("basic", false);
  f.check(stale.status === 409 && invoice.status === "open" && !schedules().length, "stale downgrade leaves invoice open");
  const confirm = await change("basic", true);
  f.t.log(JSON.stringify({ stale: stale.status, confirm: confirm.status, schedules: schedules().length, invoice: invoice.status }));
  f.check(confirm.ok && invoice.status === "void" && invoices().length === 1, "confirmed downgrade voids pending upgrade");
  const [schedule] = schedules();
  f.check(schedules().length === 1 && schedule.status === "active" && schedule.subscription === sub.id &&
    schedule.phases.length === 2 && schedule.phases[1].start_date === sub.items.data[0].current_period_end &&
    schedule.phases[1].items[0].price === "price_basic", "one basic phase at period end");
  const state = async () => {
    const rows = await f.sql('SELECT plan,"stripeScheduleId" FROM subscription WHERE "referenceId"=$1', org);
    const grants = await f.sql('SELECT id FROM credit_grant WHERE "organizationId"=$1', org);
    return rows.length === 1 && rows[0].plan === "plus" && rows[0].stripeScheduleId === schedule.id &&
      sub.items.data[0].price.id === "price_plus" && !grants.length;
  };
  f.check(await state(), "no immediate plan change or credit");
  const event = "evt_" + id();
  for (let i = 0; i < 2; i++) await deliver("invoice.voided", invoice, event);
  f.check(await state() && invoices().length === 1 && schedules().length === 1 && schedule.phases.length === 2 &&
    schedule.status === "active", "signed void replay has no extra effect");
});
