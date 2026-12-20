import { companion, id, type Case } from "../user-cases/fixture";
import { admin } from "./fixture";

export async function subscribed(f: Case, pixPlus = false) {
  const fake = f.setup.userCases.stripe;
  if (!fake || process.env.STRIPE_API_URL !== fake.origin) throw new Error("Expected local Stripe");
  const actor = await admin(f), org = actor.orgId, sub = fake.seedSubscription(org, pixPlus);
  await f.sql('UPDATE organization SET "starterCreditsEligible"=false,"stripeCustomerId"=$1 WHERE id=$2', sub.customer, org);
  await f.sql(`INSERT INTO subscription (id,plan,"referenceId","stripeCustomerId","stripeSubscriptionId",status,"periodStart","periodEnd","updatedAt")
    VALUES ($1,$5,$2,$3,$4,'active',now()-interval '1 day',now()+interval '30 days',now())`, id(), org, sub.customer, sub.id, pixPlus ? "plus" : "basic");
  const { getStripeConnection } = companion<typeof import("../../lib/billing/stripe")>("./lib/billing/stripe.ts");
  const { stripe, webhookSecret } = getStripeConnection()!;
  const { POST } = companion<typeof import("../../app/api/auth/[...all]/route")>("./app/api/auth/[...all]/route.ts");
  async function webhook(secret: string, type: string, object: object, event = "evt_" + id(), created = Math.floor(Date.now() / 1000)) {
    const payload = JSON.stringify({ id: event, object: "event", type, created, data: { object } });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return POST(new Request(new URL("/api/auth/stripe/webhook", process.env.BETTER_AUTH_URL), {
      method: "POST", body: payload, headers: { "content-type": "application/json", "stripe-signature": signature },
    }));
  }
  async function deliver(type: string, object: object, event?: string, created?: number) {
    const response = await webhook(webhookSecret, type, object, event, created);
    if (!response.ok) throw new Error(type + " local webhook HTTP " + response.status);
  }
  const grants = (invoice: string) => f.sql<{ amountMicros: string; remainingMicros: string; unpaid_grace: boolean; expiresAt: Date | null }>('SELECT * FROM credit_grant WHERE "organizationId"=$1 AND "stripeInvoiceId"=$2', org, invoice);
  return { actor, org, sub, fake, stripe, deliver, grants, webhook };
}
