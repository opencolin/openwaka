import { db } from "@waka/db";
import type Stripe from "stripe";

import { claimPaymentEvent, paymentAttribution } from "../analytics/attribution";
import { adChannels, analyticsConfig } from "../analytics/config";
import { captureConversion, conversionId } from "../analytics/server";
import { isOrgAdminRole } from "../api/org-role";
import { PIX_UPGRADE } from "./pix-upgrades";
import { stripeId } from "./stripe";
import { invoiceTopUpSource } from "./top-ups";

const SUBSCRIPTION_KINDS: Record<string, string> = {
  subscription_create: "subscription_started",
  subscription_cycle: "subscription_renewed",
  subscription_update: "subscription_upgraded",
};

export function paymentKind(invoice: Stripe.Invoice): string | undefined {
  if (invoice.metadata?.waka_kind === PIX_UPGRADE) return "subscription_upgraded";
  return invoiceTopUpSource(invoice) ?? SUBSCRIPTION_KINDS[invoice.billing_reason ?? ""];
}

/** A verified invoice.paid can race a direct top-up response or arrive more than once. Billing never waits for PostHog. */
export async function capturePayment(invoice: Stripe.Invoice) {
  if (!analyticsConfig(process.env.POSTHOG_KEY, process.env.POSTHOG_HOST)) return;
  try {
    const kind = paymentKind(invoice);
    const stripeCustomerId = stripeId(invoice.customer);
    if (!kind || !invoice.id || !stripeCustomerId || invoice.status !== "paid" || !(invoice.amount_paid > 0)) return;
    const organization = await db.query.organization.findFirst({
      where: { stripeCustomerId },
      columns: { id: true },
      with: { members: { columns: { userId: true, role: true }, orderBy: { createdAt: "asc" } } },
    });
    if (!organization) return;
    // Checkout and manual top-ups record the authenticated buyer. Never use a different admin's click.
    const subscription = invoice.parent?.subscription_details?.metadata;
    const buyerId = kind === "subscription_started" && subscription?.referenceId === organization.id ? subscription.userId
      : kind === "top_up" && invoice.metadata?.organizationId === organization.id ? invoice.metadata.waka_buyer_id : undefined;
    const buyer = adChannels().enabled ? organization.members.find(({ userId }) => userId === buyerId) : undefined;
    const actor = buyer ?? organization.members.find(({ role }) => role.split(",").includes("owner"))
      ?? organization.members.find(({ role }) => isOrgAdminRole(role));
    if (!actor) return;
    const timestamp = new Date((invoice.status_transitions?.paid_at ?? invoice.created) * 1_000);
    const uuid = conversionId("waka_payment_received", invoice.id);
    if (!await claimPaymentEvent(uuid)) return;
    const click = buyer && await paymentAttribution(buyer.userId, timestamp);
    const amount = invoice.amount_paid / 100;
    captureConversion("waka_payment_received", actor.userId, undefined, {
      org_id: organization.id, kind, amount, currency: invoice.currency, source: "stripe",
      transaction_id: invoice.id, value: amount, currency_code: invoice.currency.toUpperCase(), ...click,
    }, { uuid, timestamp });
  } catch {
    console.warn("Product analytics delivery failed");
  }
}
