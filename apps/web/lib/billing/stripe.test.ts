import { captureEvents } from "../event-log-fixture";
import { db, requireRow, tables } from "@waka/db";
import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, describe, it, mock } from "node:test";
import Stripe from "stripe";

import { POST as authPost } from "../../app/api/auth/[...all]/route";
import { getAuth, resetAuthForTests } from "../auth/auth";
import { signupAttribution } from "../analytics/attribution";
import { consentedClick } from "../analytics/ad-click";
import { captureProductEvents, ownProperties } from "../analytics/capture-fixture";
import { mintSignInCode } from "../auth/sign-in-code";
import { authorizeStripeReference } from "../auth/stripe";
import { getStripeConnection, packsFromPrices, plansFromPrices, requestCurrency, resetStripeForTests } from "./stripe";
import { validateBillingSettings } from "./settings";
import { capturePayment, paymentKind } from "./payment-event";
import { unpaidRenewal } from "./invoice-report";
import { grantPaidSubscriptionInvoice, handleChargeDispute, handleRefundedCharge, handleSubscriptionInvoice, handleVoidedOrUncollectibleInvoice, renewalGraceMicros } from "./stripe-invoices";
import { grantPaidTopUpInvoice } from "./top-ups";

const stripe = new Stripe("sk_test_fixture", { host: "127.0.0.1", port: 1, protocol: "http", maxNetworkRetries: 0 });
const webhookSecret = "whsec_fixture";
const teamId = randomUUID();
const otherId = randomUUID();
const customer = "cus_fixture";
const adminId = randomUUID();
const memberId = randomUUID();

before(async () => {
  process.env.BETTER_AUTH_SECRET = "local-test-secret-at-least-32-chars";
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
  process.env.STRIPE_WEBHOOK_SECRET = webhookSecret;
  process.env.STRIPE_API_URL = "http://127.0.0.1:1";
  process.env.WAKA_BILLING = "1";
  resetStripeForTests();
  resetAuthForTests();
  await db.insert(tables.organization).values([
    { id: teamId, slug: teamId, name: "Billing team", stripeCustomerId: customer },
    { id: otherId, slug: otherId, name: "Other team" },
  ]);
  await db.insert(tables.user).values([adminId, memberId].map((id) => ({ id, email: id + "@example.test", name: id })));
  await db.insert(tables.member).values([
    // The admin created the team: Checkout names the earliest member as Dub's customer.
    { id: randomUUID(), organizationId: teamId, userId: adminId, role: "admin", createdAt: new Date(Date.now() - 60_000) },
    { id: randomUUID(), organizationId: teamId, userId: memberId, role: "member" },
  ]);
});

after(async () => {
  await db.delete(tables.organization).where(inArray(tables.organization.id, [teamId, otherId]));
  await db.delete(tables.user).where(inArray(tables.user.id, [adminId, memberId]));
  await db.$client.end();
});

const monthly = { interval: "month", interval_count: 1, usage_type: "licensed" };
const price = (name: string, cents: number, overrides: Partial<Stripe.Price> = {}) => ({
  id: "price_" + name, lookup_key: "waka_plan_" + name, unit_amount: cents,
  active: true, currency: "usd", type: "recurring", recurring: monthly, metadata: {}, ...overrides,
} as Stripe.Price);
const basic = price("basic", 2_000);
const bonus = price("bonus", 30_000, { metadata: { waka_value_usd: "312.50" } });
const usdOption = (unit_amount: number) => ({ usd: { unit_amount } as Stripe.Price.CurrencyOptions });
const brazil = price("brazil", 9_900, { currency: "brl", currency_options: usdOption(2_500) });

it("chooses a free team's currency from the request country", () => {
  for (const [country, expected] of [["BR", "brl"], ["br", "brl"], ["US", "usd"], ["PT", "usd"]] as const) {
    assert.equal(requestCurrency(new Headers({ "x-vercel-ip-country": country })), expected);
  }
  assert.equal(requestCurrency(new Headers()), "usd");
  assert.equal(requestCurrency(), "usd");
});

async function adminCookie() {
  const email = adminId + "@example.test";
  const signIn = await (await getAuth()).api.signInEmailOTP({ body: { email, otp: await mintSignInCode(email) }, asResponse: true });
  assert.equal(signIn.status, 200);
  return signIn.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}

for (const currency of ["brl", "usd"] as const) {
  it(`keeps only the latest ${currency.toUpperCase()} Checkout payable and preserves Better Auth metadata`, async (t) => {
    t.after(async () => {
      // The upgrade leaves an incomplete subscription row and caches the mocked catalog; the plugin keeps its own client.
      await db.delete(tables.subscription).where(eq(tables.subscription.referenceId, teamId));
      resetStripeForTests();
      resetAuthForTests();
    });

    const previousKey = process.env.DUB_API_KEY;
    if (currency === "brl") process.env.DUB_API_KEY = "dub_test_fixture";
    else delete process.env.DUB_API_KEY;
    resetAuthForTests();
    t.after(() => {
      if (previousKey === undefined) delete process.env.DUB_API_KEY;
      else process.env.DUB_API_KEY = previousKey;
    });
    const selected = currency === "brl" ? brazil : basic;
    const stripe = getStripeConnection()!.stripe;
    t.mock.method(stripe.prices, "list", async function* () {
      yield selected;
      if (currency === "brl") yield price("max", 79_900, { currency, metadata: { waka_value_usd: "200" } });
    });
    t.mock.method(stripe.prices, "retrieve", async () => selected);
    t.mock.method(stripe.subscriptions, "list", () => Object.assign(Promise.resolve({ data: [] }), { async *[Symbol.asyncIterator]() {} }));
    const open = new Map<string, { id: string; client_reference_id: string; mode: string }>();
    t.mock.method(stripe.checkout.sessions, "list", async function* () { yield* [...open.values()]; });
    t.mock.method(stripe.checkout.sessions, "expire", async (id: string) => { assert.ok(open.delete(id)); });
    const checkout = t.mock.method(stripe.checkout.sessions, "create", async () => {
      const id = "cs_" + randomUUID();
      open.set(id, { id, client_reference_id: teamId, mode: "subscription" });
      return { id, url: "https://checkout.stripe.test/example" };
    });

    const cookie = await adminCookie();
    const product = captureProductEvents(t);
    const start = () => authPost(new Request("http://localhost:3000/api/auth/subscription/upgrade", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie,
        ...(currency === "brl" && { "x-vercel-ip-country": "BR" }),
      },
      body: JSON.stringify({
        plan: currency === "brl" ? "brazil" : "basic", customerType: "organization", referenceId: teamId,
        metadata: { origin: "billing_test", dubCustomerExternalId: otherId, dubClickId: "forged" },
        currency: currency === "brl" ? "usd" : "brl",
      }),
    }));
    const responses = await Promise.all([start(), start()]);
    for (const response of responses) assert.equal(response.status, 200, await response.text());
    const starts = [await product.next(), await product.next()];
    assert.ok(starts.every(e => e.event === "waka_checkout_started" && e.distinct_id === adminId
      && e.properties.currency === currency && e.properties.kind === "subscription"));
    await product.none();
    assert.equal(open.size, 1, "only one Checkout URL may remain payable");
    assert.equal(await db.$count(tables.subscription, eq(tables.subscription.referenceId, teamId)), 1);
    const [params] = checkout.mock.calls[0].arguments;
    assert.ok(params);
    assert.equal(params.mode, "subscription");
    assert.equal(params.allow_promotion_codes, true);
    assert.equal(params.currency, currency);
    assert.deepEqual(params.managed_payments, { enabled: false });
    assert.deepEqual(params.adaptive_pricing, { enabled: false });
    assert.deepEqual(params.allowed_payment_method_types, currency === "brl" ? ["pix", "card"] : ["card"]);
    assert.deepEqual(params.payment_method_options, currency === "brl" ? {
      pix: { mandate_options: { amount: 79_900, payment_schedule: "monthly", amount_includes_iof: "always" } },
    } : undefined);
    const subscription = await db.query.subscription.findFirst({ where: { referenceId: teamId } }).then(requireRow);
    const metadata = { subscriptionId: subscription.id, userId: adminId, referenceId: teamId, origin: "billing_test" };
    assert.deepEqual(params.metadata, currency === "brl" ? { ...metadata, dubCustomerExternalId: adminId } : metadata);
    assert.deepEqual(params.subscription_data?.metadata, metadata);
    assert.deepEqual(params.subscription_data?.billing_mode, currency === "brl" ? { type: "classic" } : undefined);
  });
}

it("upgrades a USD subscription with a BRL-primary price from Brazil using USD amounts", async (t) => {
  const stripe = getStripeConnection()!.stripe;
  const stripeSubscriptionId = "sub_multicurrency";
  await db
    .insert(tables.subscription)
    .values({
      id: randomUUID(),
      referenceId: teamId,
      stripeCustomerId: customer,
      stripeSubscriptionId,
      plan: "brazil",
      status: "active",
    });
  t.after(async () => {
    await db.delete(tables.subscription).where(eq(tables.subscription.referenceId, teamId));
    resetStripeForTests();
    resetAuthForTests();
  });
  const target = price("usd-only", 3_000);
  const live = {
    id: stripeSubscriptionId, customer, status: "active",
    items: { data: [{ id: "si_fixture", price: brazil, quantity: 1 }] },
    currency: "usd",
  };
  t.mock.method(stripe.prices, "list", async function* (params: Stripe.PriceListParams) {
    assert.deepEqual(params.expand, ["data.currency_options"]);
    assert.equal(params.currency, undefined);
    yield brazil;
    yield target;
  });
  t.mock.method(stripe.prices, "retrieve", async () => target);
  t.mock.method(stripe.subscriptions, "retrieve", async (_id: string, params?: Stripe.SubscriptionRetrieveParams) => {
    assert.ok(params?.expand?.includes("items.data.price.currency_options"));
    return live;
  });
  t.mock.method(stripe.subscriptions, "list", async () => ({ data: [live] }));
  const portal = t.mock.method(stripe.billingPortal.sessions, "create", async () => ({ url: "https://stripe.example.test" }));
  const cookie = await adminCookie();
  const product = captureProductEvents(t);
  const response = await authPost(new Request("http://localhost:3000/api/auth/subscription/upgrade", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie, "x-vercel-ip-country": "BR" },
    body: JSON.stringify({ plan: "usd-only", customerType: "organization", referenceId: teamId, scheduleAtPeriodEnd: false }),
  }));
  assert.equal(response.status, 200, await response.text());
  const event = await product.next();
  assert.deepEqual([event.event, event.properties.kind, event.properties.currency], ["waka_checkout_started", "upgrade", "usd"]);
  await product.none();
  assert.equal(portal.mock.callCount(), 1);
  assert.equal(portal.mock.calls[0].arguments[0]?.flow_data?.type, "subscription_update_confirm");
});

const monthEnd = Date.parse("2028-01-31T10:15:00Z") / 1_000;
function invoice(overrides: Partial<Stripe.Invoice> = {}, entries = [{ amount: 2_000, price: basic }]): Stripe.Invoice {
  const subscription = "sub_fixture";
  const line = (amount: number, price: Stripe.Price, end = monthEnd, id = subscription) => ({
    amount,
    pricing: { type: "price_details", price_details: { price: price.id, product: "prod_fixture" }, unit_amount_decimal: null },
    parent: {
      type: "subscription_item_details",
      invoice_item_details: null,
      subscription_item_details: { subscription: id, proration: false, invoice_item: null, subscription_item: "si_fixture", proration_details: null },
    },
    period: { start: end - 86400, end },
  } satisfies Pick<Stripe.InvoiceLineItem, "parent" | "period" | "amount" | "pricing">);
  const body = {
    id: "in_" + randomUUID(),
    object: "invoice",
    status: "paid",
    currency: "usd",
    billing_reason: "subscription_create",
    customer,
    subtotal: 2000,
    subtotal_excluding_tax: 2000,
    total: 2000,
    parent: { type: "subscription_details", subscription_details: { subscription, metadata: {} }, quote_details: null },
  } satisfies Pick<Stripe.Invoice, "id" | "object" | "status" | "currency" | "billing_reason" | "customer" | "subtotal" | "subtotal_excluding_tax" | "total" | "parent">;
  return {
    ...body,
    lines: { data: [...entries.map((entry) => line(entry.amount, entry.price)), line(9_999, basic, monthEnd + 86400, "sub_other")], has_more: false },
    ...overrides,
  } as Stripe.Invoice;
}

function readGrant(stripeInvoiceId: string) {
  return db.query.creditGrant.findFirst({ where: { stripeInvoiceId } }).then((row) => row ?? null);
}

describe("subscription invoice credits", () => {
  before(() => {
    const retrieve = async (id: string, params: Stripe.PriceRetrieveParams) => {
      assert.deepEqual(params.expand, ["currency_options"]);
      const plan = [basic, bonus, brazil].find((plan) => plan.id === id);
      assert.ok(plan, id);
      return plan;
    };
    mock.method(stripe.prices, "retrieve", retrieve);
    mock.method(getStripeConnection()!.stripe.prices, "retrieve", retrieve);
  });
  for (const [label, reason, currency, entries, expectedMicros, paid] of [
    ["first USD invoice", "subscription_create", "usd", [{ price: basic, amount: 2_000 }], BigInt(20_000_000)],
    ["bonus renewal", "subscription_cycle", "usd", [{ price: bonus, amount: 30_000 }], BigInt(312_500_000)],
    ["prorated upgrade", "subscription_update", "usd", [{ price: basic, amount: -1_000 }, { price: bonus, amount: 15_000 }], BigInt(146_250_000)],
    ["BRL invoice", "subscription_cycle", "brl", [{ price: brazil, amount: 9_900 }], BigInt(25_000_000)],
    ["USD invoice on a BRL-primary price", "subscription_cycle", "usd", [{ price: brazil, amount: 2_500 }], BigInt(25_000_000)],
    ["discounted first USD invoice", "subscription_create", "usd", [{ price: basic, amount: 2_000 }], BigInt(20_000_000), 1_600],
    ["discounted first BRL invoice", "subscription_create", "brl", [{ price: brazil, amount: 9_900 }], BigInt(25_000_000), 7_920],
    ["fully discounted renewal", "subscription_cycle", "usd", [{ price: basic, amount: 2_000 }], BigInt(20_000_000), 0],
  ] as const) {
    it(`grants the value of subscription lines for a ${label} through the next calendar month`, async () => {
      const subtotal = entries.reduce<number>((sum, entry) => sum + entry.amount, 0);
      const data = invoice({
        billing_reason: reason, currency, subtotal, subtotal_excluding_tax: subtotal,
        total: paid ?? subtotal, amount_paid: paid ?? subtotal,
      }, [...entries]);
      await handleSubscriptionInvoice(stripe, data, "invoice.paid", monthEnd);
      const grant = await readGrant(data.id);
      assert.equal(grant?.organizationId, teamId);
      assert.equal(grant?.source, "subscription");
      assert.equal(grant?.amountMicros, expectedMicros);
      assert.equal(grant?.remainingMicros, expectedMicros);
      assert.equal(grant?.expiresAt?.toISOString(), "2028-02-29T10:15:00.000Z");
    });
  }

  it("grants bounded grace on finalize, keeps the first failure deadline, and tops up the exact remainder on late payment", async (t) => {
    const events = captureEvents(t);
    const data = invoice({ billing_reason: "subscription_cycle", status: "open" });
    const read = async () => db.query.creditGrant.findFirst({ where: { stripeInvoiceId: data.id } }).then(requireRow);
    const failure = Math.floor(Date.now() / 1_000) - 8 * 86_400;
    let liveStatus: Stripe.Invoice.Status = "open";
    t.mock.method(stripe.subscriptions, "retrieve", async () => ({ status: "active" }));
    t.mock.method(stripe.invoices, "retrieve", async () => ({ ...data, status: liveStatus }));
    t.mock.method(stripe.invoices, "list", async function* () { yield data; });
    await handleSubscriptionInvoice(stripe, data, "invoice.finalized", failure - 1);
    const firstExpiry = new Date((failure - 1 + 7 * 86_400) * 1_000).toISOString();
    const initial = await read();
    // $20 plan -> bounded grace is 10% = $2 (2_000_000 micros), flagged unpaidGrace: true.
    assert.equal(initial.amountMicros, BigInt(2_000_000));
    assert.equal(initial.remainingMicros, BigInt(2_000_000));
    assert.equal(initial.unpaidGrace, true);
    assert.equal(initial.expiresAt?.toISOString(), firstExpiry);
    await db
      .update(tables.creditGrant)
      .set({ remainingMicros: BigInt(4) })
      .where(eq(tables.creditGrant.stripeInvoiceId, data.id))
      .returning()
      .then(([row]) => requireRow(row));
    await handleSubscriptionInvoice(stripe, data, "invoice.payment_failed", failure);
    assert.equal((await read()).expiresAt?.toISOString(), firstExpiry);
    await handleSubscriptionInvoice(stripe, data, "invoice.payment_failed", failure + 3600);
    assert.equal((await read()).expiresAt?.toISOString(), firstExpiry);
    assert.ok((await read()).expiresAt! < new Date());
    liveStatus = "paid";
    await handleSubscriptionInvoice(stripe, { ...data, status: "paid" }, "invoice.paid", failure + 8 * 86_400);
    // Duplicate invoice.paid and delayed payment_failed are both idempotent.
    await handleSubscriptionInvoice(stripe, { ...data, status: "paid" }, "invoice.paid", failure + 8 * 86_400 + 60);
    await handleSubscriptionInvoice(stripe, data, "invoice.payment_failed", failure);
    const settled = await read();
    assert.equal(settled.amountMicros, BigInt(20_000_000));
    assert.equal(settled.remainingMicros, BigInt(18_000_004));
    assert.equal(settled.unpaidGrace, false);
    assert.equal(settled.expiresAt?.toISOString(), "2028-02-29T10:15:00.000Z");
    assert.deepEqual(events.map(e => e.attributes), Array.from({ length: 2 }, () => ({
      event: "billing.failed", org_id: teamId, reason: "stripe_invoice_failed",
    })));
  });

  it("enforces bounded renewal grace ($100/$300 caps, exhausted grace top-up, no stacking, void/legacy safety, and unpaid banner)", async (t) => {
    assert.equal(renewalGraceMicros(BigInt(100_000_000)), BigInt(10_000_000));
    assert.equal(renewalGraceMicros(BigInt(300_000_000)), BigInt(25_000_000));

    const plan100 = price("plan100", 10_000);
    const plan300 = price("plan300", 30_000);
    t.mock.method(stripe.prices, "retrieve", async (id: string) => {
      const found = [basic, bonus, brazil, plan100, plan300].find((p) => p.id === id);
      assert.ok(found, id);
      return found;
    });
    t.mock.method(stripe.subscriptions, "retrieve", async () => ({ status: "active" }));

    const nowSec = Math.floor(Date.now() / 1_000);
    const periodStartDate = new Date((nowSec - 60) * 1_000);
    const periodEndDate = new Date((nowSec + 30 * 86_400) * 1_000);
    const makeCycleInvoice = (p: Stripe.Price, amount: number) => {
      const inv = invoice({ billing_reason: "subscription_cycle", status: "open" }, [{ price: p, amount }]);
      inv.lines.data[0]!.period = { start: nowSec, end: nowSec + 30 * 86_400 };
      return inv;
    };

    // Case A: $100 plan -> $10 grace, spend $4 ($6 left), invoice.paid -> exact $96, banner clears.
    const inv100Partial = makeCycleInvoice(plan100, 10_000);
    let liveMap = new Map<string, Stripe.Invoice>([[inv100Partial.id, inv100Partial]]);
    t.mock.method(stripe.invoices, "retrieve", async (id: string) => liveMap.get(id)!);
    t.mock.method(stripe.invoices, "list", async function* () { yield* [...liveMap.values()].filter((i) => i.status === "open"); });

    await handleSubscriptionInvoice(stripe, inv100Partial, "invoice.finalized", nowSec);
    const g1 = await readGrant(inv100Partial.id);
    assert.equal(g1?.amountMicros, BigInt(10_000_000));
    assert.equal(g1?.unpaidGrace, true);
    const bannerOpen = await unpaidRenewal(teamId, periodStartDate, periodEndDate);
    assert.equal(bannerOpen?.stripeInvoiceId, inv100Partial.id);

    // No stacking while an unpaid grace invoice is already active on this team/subscription.
    const invSecond = makeCycleInvoice(plan100, 10_000);
    liveMap.set(invSecond.id, invSecond);
    await handleSubscriptionInvoice(stripe, invSecond, "invoice.finalized", nowSec + 10);
    assert.equal(await readGrant(invSecond.id), null);
    liveMap.delete(invSecond.id);

    // Spend $4 (remaining $6), then pay -> exact $96 (96_000_000 micros), duplicate paid idempotent.
    await db.update(tables.creditGrant).set({ remainingMicros: BigInt(6_000_000) }).where(eq(tables.creditGrant.stripeInvoiceId, inv100Partial.id));
    liveMap.set(inv100Partial.id, { ...inv100Partial, status: "paid" });
    await handleSubscriptionInvoice(stripe, { ...inv100Partial, status: "paid" }, "invoice.paid", nowSec + 100);
    await handleSubscriptionInvoice(stripe, { ...inv100Partial, status: "paid" }, "invoice.paid", nowSec + 120);
    const g1Paid = await readGrant(inv100Partial.id);
    assert.equal(g1Paid?.amountMicros, BigInt(100_000_000));
    assert.equal(g1Paid?.remainingMicros, BigInt(96_000_000));
    assert.equal(g1Paid?.unpaidGrace, false);
    assert.equal(await unpaidRenewal(teamId, periodStartDate, periodEndDate), null);

    // Case B: $100 plan -> $10 grace, spend ALL $10 (remaining = 0), invoice.paid -> STILL adds $90!
    const inv100Exhausted = makeCycleInvoice(plan100, 10_000);
    liveMap = new Map([[inv100Exhausted.id, inv100Exhausted]]);
    await handleSubscriptionInvoice(stripe, inv100Exhausted, "invoice.finalized", nowSec);
    await db.update(tables.creditGrant).set({ remainingMicros: BigInt(0) }).where(eq(tables.creditGrant.stripeInvoiceId, inv100Exhausted.id));
    liveMap.set(inv100Exhausted.id, { ...inv100Exhausted, status: "paid" });
    await handleSubscriptionInvoice(stripe, { ...inv100Exhausted, status: "paid" }, "invoice.paid", nowSec + 100);
    const g2Paid = await readGrant(inv100Exhausted.id);
    assert.equal(g2Paid?.amountMicros, BigInt(100_000_000));
    assert.equal(g2Paid?.remainingMicros, BigInt(90_000_000));
    assert.equal(g2Paid?.unpaidGrace, false);

    // Case C: $300 plan -> capped at $25 grace, spend ALL $25 (remaining = 0), invoice.paid -> exact $275 (NOT $270!).
    const inv300 = makeCycleInvoice(plan300, 30_000);
    liveMap = new Map([[inv300.id, inv300]]);
    await handleSubscriptionInvoice(stripe, inv300, "invoice.finalized", nowSec);
    assert.equal((await readGrant(inv300.id))?.amountMicros, BigInt(25_000_000));
    await db.update(tables.creditGrant).set({ remainingMicros: BigInt(0) }).where(eq(tables.creditGrant.stripeInvoiceId, inv300.id));
    liveMap.set(inv300.id, { ...inv300, status: "paid" });
    await handleSubscriptionInvoice(stripe, { ...inv300, status: "paid" }, "invoice.paid", nowSec + 100);
    const g3Paid = await readGrant(inv300.id);
    assert.equal(g3Paid?.amountMicros, BigInt(300_000_000));
    assert.equal(g3Paid?.remainingMicros, BigInt(275_000_000));
    assert.equal(g3Paid?.unpaidGrace, false);

    // Case D: Void clears unpaidGrace and zeroes remaining; legacy unpaidGrace=false grant is never clawed back.
    const invVoid = makeCycleInvoice(plan100, 10_000);
    liveMap = new Map([[invVoid.id, invVoid]]);
    await handleSubscriptionInvoice(stripe, invVoid, "invoice.finalized", nowSec);
    await handleVoidedOrUncollectibleInvoice(stripe, { ...invVoid, status: "void" }, "invoice.voided");
    const gVoid = await readGrant(invVoid.id);
    assert.equal(gVoid?.remainingMicros, BigInt(0));
    assert.equal(gVoid?.unpaidGrace, false);

    const invLegacy = makeCycleInvoice(plan100, 10_000);
    await db.insert(tables.creditGrant).values({
      organizationId: teamId,
      source: "subscription",
      stripeInvoiceId: invLegacy.id,
      amountMicros: BigInt(100_000_000),
      remainingMicros: BigInt(60_000_000),
      expiresAt: new Date((nowSec + 60 * 86_400) * 1_000),
      unpaidGrace: false,
    });
    liveMap = new Map([[invLegacy.id, invLegacy]]);
    await handleSubscriptionInvoice(stripe, invLegacy, "invoice.payment_failed", nowSec);
    const gLegacy = await readGrant(invLegacy.id);
    assert.equal(gLegacy?.amountMicros, BigInt(100_000_000));
    assert.equal(gLegacy?.remainingMicros, BigInt(60_000_000));
  });

  it("handles Stripe charge disputes proportionally across top_up/auto_top_up/subscription without violating DB constraints", async (t) => {
    const events = captureEvents(t);
    const warns: string[] = [];
    t.mock.method(console, "warn", (...args: unknown[]) => { warns.push(args.map(String).join(" ")); });

    const topUpInvoiceId = "in_topup_" + randomUUID();
    const autoTopUpInvoiceId = "in_autotopup_" + randomUUID();
    await grantPaidTopUpInvoice({
      id: topUpInvoiceId,
      status: "paid",
      currency: "usd",
      customer,
      subtotal: 5_000,
      metadata: { waka_kind: "top_up", organizationId: teamId, amountMicros: "50000000" },
    } as unknown as Stripe.Invoice);
    await grantPaidTopUpInvoice({
      id: autoTopUpInvoiceId,
      status: "paid",
      currency: "usd",
      customer,
      subtotal: 5_000,
      metadata: { waka_kind: "auto_top_up", organizationId: teamId, amountMicros: "50000000" },
    } as unknown as Stripe.Invoice);

    let activeCharge: Partial<Stripe.Charge> & { invoice?: string } = {
      id: "ch_topup",
      customer,
      currency: "usd",
      amount: 5_000,
      amount_refunded: 1_000, // $10 already refunded
      invoice: topUpInvoiceId,
    };
    let listedDisputes: Stripe.Dispute[] = [];
    const hasMoreDisputes = false;

    t.mock.method(stripe.charges, "retrieve", async () => activeCharge as Stripe.Charge);
    t.mock.method(stripe.disputes, "list", async () => ({ data: listedDisputes, has_more: hasMoreDisputes }));

    // 1. Partial refund ($10) + partial dispute ($20) on $50 top_up -> remaining clamped to $20, expiresAt stays NULL!
    await handleRefundedCharge(stripe, activeCharge as Stripe.Charge);
    assert.equal((await readGrant(topUpInvoiceId))?.remainingMicros, BigInt(40_000_000));

    const dPartial = { id: "dp_1", charge: "ch_topup", amount: 2_000, currency: "usd", status: "needs_response" } as Stripe.Dispute;
    listedDisputes = [dPartial];
    await handleChargeDispute(stripe, dPartial, "charge.dispute.created");
    const afterPartial = await readGrant(topUpInvoiceId);
    assert.equal(afterPartial?.remainingMicros, BigInt(20_000_000));
    assert.equal(afterPartial?.expiresAt, null);
    const log1 = JSON.parse(warns.at(-1)!);
    assert.equal(log1.event, "waka.billing.stripe_dispute");
    assert.equal(log1.beforeRemainingMicros, "40000000");
    assert.equal(log1.afterRemainingMicros, "20000000");
    assert.equal(log1.reclaimedMicros, "20000000");
    assert.equal(log1.manualReviewRequired, false);

    // Duplicate dispute delivery is idempotent.
    await handleChargeDispute(stripe, dPartial, "charge.dispute.funds_withdrawn");
    assert.equal((await readGrant(topUpInvoiceId))?.remainingMicros, BigInt(20_000_000));

    // 2. Full dispute on auto_top_up -> remaining=0, expiresAt set, satisfies credit_grant_top_up_check; won dispute does NOT auto-regrant!
    activeCharge = { id: "ch_auto", customer, currency: "usd", amount: 5_000, amount_refunded: 0, invoice: autoTopUpInvoiceId };
    const dFull = { id: "dp_full", charge: "ch_auto", amount: 5_000, currency: "usd", status: "needs_response" } as Stripe.Dispute;
    listedDisputes = [dFull];
    await handleChargeDispute(stripe, dFull, "charge.dispute.created");
    const afterFull = await readGrant(autoTopUpInvoiceId);
    assert.equal(afterFull?.remainingMicros, BigInt(0));
    assert.ok(afterFull?.expiresAt && afterFull.expiresAt <= new Date());

    // Late duplicate invoice.paid cannot restore disputed auto_top_up grant.
    await grantPaidTopUpInvoice({
      id: autoTopUpInvoiceId,
      status: "paid",
      currency: "usd",
      customer,
      subtotal: 5_000,
      metadata: { waka_kind: "auto_top_up", organizationId: teamId, amountMicros: "50000000" },
    } as unknown as Stripe.Invoice);
    assert.equal((await readGrant(autoTopUpInvoiceId))?.remainingMicros, BigInt(0));

    // Dispute closes as "won" -> does NOT auto-regrant, logs manualReviewRequired: true.
    const dWon = { ...dFull, status: "won" } as Stripe.Dispute;
    listedDisputes = [dWon];
    await handleChargeDispute(stripe, dWon, "charge.dispute.closed");
    assert.equal((await readGrant(autoTopUpInvoiceId))?.remainingMicros, BigInt(0));
    assert.equal(JSON.parse(warns.at(-1)!).manualReviewRequired, true);

    // 3. FX currency mismatch sets manualReviewRequired: true without corrupting USD math.
    const dFx = { id: "dp_fx", charge: "ch_topup", amount: 1_500, currency: "eur", status: "needs_response" } as Stripe.Dispute;
    activeCharge = { id: "ch_topup", customer, currency: "usd", amount: 5_000, amount_refunded: 0, invoice: topUpInvoiceId };
    listedDisputes = [dFx];
    await handleChargeDispute(stripe, dFx, "charge.dispute.created");
    assert.equal((await readGrant(topUpInvoiceId))?.remainingMicros, BigInt(20_000_000));
    assert.equal(JSON.parse(warns.at(-1)!).manualReviewRequired, true);

    // 4. Dispute arriving before invoice.paid throws for Stripe retry.
    const pendingInvId = "in_pending_" + randomUUID();
    activeCharge = { id: "ch_pending", customer, currency: "usd", amount: 5_000, amount_refunded: 0, invoice: pendingInvId };
    listedDisputes = [{ id: "dp_early", charge: "ch_pending", amount: 5_000, currency: "usd", status: "needs_response" } as Stripe.Dispute];
    t.mock.method(stripe.invoices, "retrieve", async () => ({
      id: pendingInvId, customer, billing_reason: "subscription_create", metadata: {},
    }));
    await assert.rejects(() => handleChargeDispute(stripe, listedDisputes[0]!, "charge.dispute.created"), /no credit grant yet/);

    assert.ok(events.some((e) => e.attributes.event === "billing.failed" && e.attributes.reason === "stripe_dispute" && e.attributes.org_id === teamId));
  });

  it("produces identical final balances for partial disputes/refunds on unpaid grace grants regardless of invoice.paid arrival order, replays, or exhausted grace", async (t) => {
    const plan100 = price("plan100_race", 10_000);
    t.mock.method(stripe.prices, "retrieve", async (id: string) => {
      const found = [basic, bonus, brazil, plan100].find((p) => p.id === id);
      assert.ok(found, id);
      return found;
    });
    t.mock.method(stripe.subscriptions, "retrieve", async () => ({ status: "active" }));
    t.mock.method(console, "warn", () => {});

    const nowSec = Math.floor(Date.now() / 1_000);
    const runScenario = async (opts: {
      kind: "dispute" | "refund";
      order: "reclaim_first" | "paid_first";
      spentMicros: bigint;
      reclaimCents: number;
    }) => {
      const inv = invoice({ billing_reason: "subscription_cycle", status: "open" }, [{ price: plan100, amount: 10_000 }]);
      inv.lines.data[0]!.period = { start: nowSec, end: nowSec + 30 * 86_400 };
      let liveStatus: Stripe.Invoice.Status = "open";
      t.mock.method(stripe.invoices, "retrieve", async () => ({ ...inv, status: liveStatus }));
      t.mock.method(stripe.invoices, "list", async function* () { if (liveStatus === "open") yield inv; });

      await handleSubscriptionInvoice(stripe, inv, "invoice.finalized", nowSec);
      const grace = await readGrant(inv.id);
      assert.equal(grace?.amountMicros, BigInt(10_000_000));
      assert.equal(grace?.unpaidGrace, true);
      if (opts.spentMicros > BigInt(0)) {
        await db.update(tables.creditGrant)
          .set({ remainingMicros: BigInt(10_000_000) - opts.spentMicros })
          .where(eq(tables.creditGrant.stripeInvoiceId, inv.id));
      }

      // Stripe has collected payment for the invoice.
      liveStatus = "paid";
      const paidInv = { ...inv, status: "paid" as const };
      const charge = {
        id: "ch_" + inv.id,
        customer,
        currency: "usd",
        amount: 10_000,
        amount_refunded: opts.kind === "refund" ? opts.reclaimCents : 0,
        invoice: inv.id,
      } as unknown as Stripe.Charge;
      const dispute = {
        id: "dp_" + inv.id,
        charge: charge.id,
        amount: opts.reclaimCents,
        currency: "usd",
        status: "needs_response",
      } as Stripe.Dispute;
      t.mock.method(stripe.charges, "retrieve", async () => charge);
      t.mock.method(stripe.disputes, "list", async () => ({
        data: opts.kind === "dispute" ? [dispute] : [],
        has_more: false,
      }));

      const deliverPaid = () => handleSubscriptionInvoice(stripe, paidInv, "invoice.paid", nowSec + 30);
      const deliverReclaim = () => (opts.kind === "dispute"
        ? handleChargeDispute(stripe, dispute, "charge.dispute.created")
        : handleRefundedCharge(stripe, charge));

      if (opts.order === "reclaim_first") {
        await deliverReclaim();
        await deliverPaid();
      } else {
        await deliverPaid();
        await deliverReclaim();
      }
      // Replay both webhooks to prove idempotency.
      await deliverPaid();
      await deliverReclaim();

      const finalGrant = await readGrant(inv.id);
      assert.equal(finalGrant?.amountMicros, BigInt(100_000_000));
      assert.equal(finalGrant?.unpaidGrace, false);
      return finalGrant!.remainingMicros;
    };

    // 1. $100 renewal, $0 spent, $20 partial dispute -> BOTH orders MUST end at exact $80 (never $98!).
    assert.equal(await runScenario({ kind: "dispute", order: "reclaim_first", spentMicros: BigInt(0), reclaimCents: 2_000 }), BigInt(80_000_000));
    assert.equal(await runScenario({ kind: "dispute", order: "paid_first", spentMicros: BigInt(0), reclaimCents: 2_000 }), BigInt(80_000_000));

    // 2. $100 renewal, $0 spent, $20 partial refund -> BOTH orders MUST end at exact $80.
    assert.equal(await runScenario({ kind: "refund", order: "reclaim_first", spentMicros: BigInt(0), reclaimCents: 2_000 }), BigInt(80_000_000));
    assert.equal(await runScenario({ kind: "refund", order: "paid_first", spentMicros: BigInt(0), reclaimCents: 2_000 }), BigInt(80_000_000));

    // 3. $100 renewal, ALL $10 grace exhausted, $20 partial dispute -> BOTH orders end at $80; $5 partial dispute preserves $10 spent ($90).
    assert.equal(await runScenario({ kind: "dispute", order: "reclaim_first", spentMicros: BigInt(10_000_000), reclaimCents: 2_000 }), BigInt(80_000_000));
    assert.equal(await runScenario({ kind: "dispute", order: "paid_first", spentMicros: BigInt(10_000_000), reclaimCents: 2_000 }), BigInt(80_000_000));
    assert.equal(await runScenario({ kind: "dispute", order: "reclaim_first", spentMicros: BigInt(10_000_000), reclaimCents: 500 }), BigInt(90_000_000));
    assert.equal(await runScenario({ kind: "dispute", order: "paid_first", spentMicros: BigInt(10_000_000), reclaimCents: 500 }), BigInt(90_000_000));
  });

  it("does not grant when matched lines total zero or less", async () => {
    for (const amount of [0, -1_000]) {
      const data = invoice({}, [{ amount, price: basic }]);
      await grantPaidSubscriptionInvoice(stripe, data);
      assert.equal(await readGrant(data.id), null);
    }
  });

  for (const [label, overrides] of [
    ["unpaid invoice", { status: "open" }],
    ["unknown customer", { customer: "cus_unknown" }],
    ["manual invoice", { billing_reason: "manual" }],
    ["missing subscription", { parent: null }],
  ] satisfies [string, Partial<Stripe.Invoice>][]) {
    it(`does not grant credits for a ${label}`, async () => {
      const data = invoice(overrides);
      await grantPaidSubscriptionInvoice(stripe, data);
      assert.equal(await readGrant(data.id), null);
    });
  }

  it("accepts a verified invoice webhook and grants once across concurrent redelivery", async (t) => {
    const events = captureEvents(t);
    const product = captureProductEvents(t);
    const paidAt = Math.floor(Date.now() / 1_000) - 7_200;
    const data = invoice({ amount_paid: 2_000, created: paidAt - 60, status_transitions: { paid_at: paidAt, finalized_at: null, marked_uncollectible_at: null, voided_at: null } });
    const payload = JSON.stringify({ id: "evt_fixture", type: "invoice.paid", data: { object: data } });
    const signed = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
    const post = (signature: string) => authPost(new Request("http://localhost:3000/api/auth/stripe/webhook", {
      method: "POST", body: payload, headers: { "content-type": "application/json", "stripe-signature": signature },
    }));
    assert.equal((await post(stripe.webhooks.generateTestHeaderString({ payload, secret: "wrong" }))).status, 400);
    assert.equal(await readGrant(data.id), null);
    await product.none();
    const responses = await Promise.all([post(signed), post(signed)]);
    assert.deepEqual(events.map(e => e.attributes), [{ event: "billing.failed", reason: "webhook_error" }]);
    for (const response of responses) assert.equal(response.status, 200, await response.text());
    const grants = await db.query.creditGrant.findMany({ where: { stripeInvoiceId: data.id } });
    assert.equal(grants.length, 1);
    assert.equal(grants[0].amountMicros, BigInt(20_000_000));
    const captured = [await product.next(), await product.next()];
    const entitlement = captured.find(({ event }) => event === "waka_entitlement_applied");
    assert.equal(entitlement?.properties.kind, "plan");
    assert.equal(entitlement?.properties.org_id, teamId);
    assert.equal(entitlement?.properties.latency_band, "hour_plus");
    const first = captured.find(({ event }) => event === "waka_payment_received")!;
    await product.none();
    assert.deepEqual([first.event, first.distinct_id], ["waka_payment_received", adminId]);
    assert.deepEqual(ownProperties(first), {
      source: "stripe", product: "waka", org_id: teamId, kind: "subscription_started", amount: 20, currency: "usd",
      transaction_id: data.id, value: 20, currency_code: "USD",
    });
    assert.match(first.uuid!, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(new Date(first.timestamp!).getTime(), paidAt * 1_000);
  });

  it("joins only the initiating member's ad click to initial subscriptions and manual top-ups", async (t) => {
    t.mock.property(process, "env", { ...process.env, WAKA_GOOGLE_ADS_ATTRIBUTION: "1" });
    const product = captureProductEvents(t);
    const clicked = Date.now() - 60_000;
    const created = Math.floor(Date.now() / 1000);
    await signupAttribution(memberId, { google: consentedClick({ key: "wbraid", id: "buyer-click" }, clicked) }, new Date());
    await signupAttribution(adminId, { google: consentedClick({ key: "gclid", id: "admin-click" }, clicked) }, new Date());
    const parent = invoice().parent!;
    parent.subscription_details!.metadata = { userId: memberId, referenceId: teamId };
    const metadata = { waka_kind: "top_up", organizationId: teamId, waka_buyer_id: memberId };
    for (const data of [
      invoice({ parent, created, amount_paid: 2999 }),
      invoice({ billing_reason: "manual", created, amount_paid: 2999, metadata }),
    ]) {
      await Promise.all([capturePayment(data), capturePayment(data)]);
      const event = await product.next();
      assert.equal(event.distinct_id, memberId);
      assert.equal(event.properties.transaction_id, data.id);
      assert.equal(event.properties.value, 29.99);
      assert.equal(event.properties.wbraid, "buyer-click");
      assert.equal(event.properties.gclid, undefined);
      assert.equal(event.properties.click_time, new Date(clicked).toISOString());
      await product.none();
    }
    for (const data of [
      invoice({ parent, billing_reason: "subscription_cycle" }),
      invoice({ parent, billing_reason: "subscription_update" }),
      invoice({ metadata: { ...metadata, waka_kind: "auto_top_up" } }),
      invoice({ metadata: { ...metadata, waka_buyer_id: "not-a-member" } }),
      invoice({ parent, created: created - 120 }),
    ]) {
      await capturePayment({ ...data, created: data.created ?? created, amount_paid: 100 });
      const event = await product.next();
      assert.equal(event.properties.wbraid, undefined);
      assert.equal(event.properties.gclid, undefined);
    }
    await product.none();
  });

  it("attributes a Meta buyer once per eligible invoice with Google off and stops when Meta is disabled", async (t) => {
    t.mock.property(process, "env", { ...process.env, WAKA_META_ADS_ATTRIBUTION: "1", WAKA_GOOGLE_ADS_ATTRIBUTION: "" });
    const product = captureProductEvents(t);
    const buyerId = randomUUID();
    await db.insert(tables.user).values({ id: buyerId, email: `${buyerId}@example.test`, name: "Meta buyer" });
    await db.insert(tables.member).values({ id: randomUUID(), organizationId: teamId, userId: buyerId, role: "member" });
    t.after(async () => { await db.delete(tables.user).where(eq(tables.user.id, buyerId)); });
    const clicked = Date.now() - 60_000;
    const created = Math.floor(Date.now() / 1000);
    await signupAttribution(buyerId, { meta: `${clicked}.fbclid.buyer-AbC` }, new Date());
    const parent = invoice().parent!;
    parent.subscription_details!.metadata = { userId: buyerId, referenceId: teamId };
    const metadata = { waka_kind: "top_up", organizationId: teamId, waka_buyer_id: buyerId };
    for (const data of [invoice({ parent, created, amount_paid: 2999 }), invoice({ billing_reason: "manual", created, amount_paid: 1250, metadata })]) {
      await Promise.all([capturePayment(data), capturePayment(data)]);
      const event = await product.next();
      assert.equal(event.distinct_id, buyerId);
      assert.equal(event.properties.fbc, `fb.1.${clicked}.buyer-AbC`);
      assert.equal(event.properties.transaction_id, data.id);
      assert.equal(event.properties.value, data.amount_paid / 100);
      assert.equal(event.properties.wbraid, undefined);
      await product.none();
    }
    await capturePayment(invoice({ parent, created, amount_paid: 2900, billing_reason: "subscription_cycle" }));
    assert.equal((await product.next()).properties.fbc, undefined);
    process.env.WAKA_META_ADS_ATTRIBUTION = "";
    process.env.WAKA_GOOGLE_ADS_ATTRIBUTION = "1";
    await capturePayment(invoice({ parent, created, amount_paid: 2900 }));
    assert.equal((await product.next()).properties.fbc, undefined);
    await product.none();
  });

  it("records no payment for a free, unpaid or unrelated invoice, and names each kind", async (t) => {
    const product = captureProductEvents(t);
    await capturePayment(invoice({ amount_paid: 0 }));
    await capturePayment(invoice({ amount_paid: 2_000, status: "open" }));
    await capturePayment(invoice({ amount_paid: 2_000, billing_reason: "manual" }));
    await capturePayment(invoice({ amount_paid: 2_000, customer: "cus_unknown" }));
    await product.none();
    assert.equal(paymentKind(invoice({ billing_reason: "subscription_cycle" })), "subscription_renewed");
    assert.equal(paymentKind(invoice({ billing_reason: "subscription_update" })), "subscription_upgraded");
    assert.equal(paymentKind(invoice({ billing_reason: "manual", metadata: { waka_kind: "auto_top_up" } })), "auto_top_up");
  });
});

it("keeps a canceled subscription terminal after an older active webhook and paid invoice return", async (t) => {
  const stripe = getStripeConnection()!.stripe;
  const id = "sub_fixture";
  const row = await db.insert(tables.subscription).values({
    id: randomUUID(), plan: "basic", referenceId: teamId, stripeCustomerId: customer, stripeSubscriptionId: id, status: "active",
  }).returning().then(([row]) => requireRow(row));
  t.after(async () => {
    await db.delete(tables.subscription).where(eq(tables.subscription.id, row.id)).returning().then(([row]) => requireRow(row));
    resetStripeForTests();
    resetAuthForTests();
  });
  t.mock.method(stripe.prices, "list", async function* () { yield basic; });
  t.mock.method(stripe.invoices, "list", async function* () {});
  t.mock.method(stripe.prices, "retrieve", async () => basic);
  const now = Math.floor(Date.now() / 1000);
  const active = { id, customer, currency: "usd", status: "active", metadata: { subscriptionId: row.id },
    items: { data: [{ price: basic, quantity: 1, current_period_start: now - 1000, current_period_end: now + 1000 }] } };
  t.mock.method(stripe.subscriptions, "list", async function* () { yield { ...active, status: "canceled" }; });
  const paid = invoice();
  async function deliver(type: string, object: unknown) {
    const payload = JSON.stringify({ id: "evt_" + randomUUID(), type, created: now, data: { object } });
    const response = await authPost(new Request("http://localhost:3000/api/auth/stripe/webhook", {
      method: "POST", body: payload, headers: { "content-type": "application/json",
        "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret }) },
    }));
    assert.equal(response.status, 200, await response.text());
  }
  await deliver("invoice.paid", paid);
  assert.ok(await readGrant(paid.id));
  const product = captureProductEvents(t);
  await deliver("customer.subscription.deleted", { ...active, status: "canceled", ended_at: now });
  const ended = await product.next();
  assert.deepEqual([ended.event, ended.properties.action, ended.properties.org_id], ["waka_subscription_changed", "ended", teamId]);
  await deliver("customer.subscription.updated", active);
  await product.none();
  await deliver("invoice.paid", paid);
  assert.equal((await db.query.subscription.findFirst({ where: { id: row.id } }).then(requireRow)).status, "canceled");
  assert.equal((await readGrant(paid.id))?.expiresAt?.getTime(), now * 1000);
});

it("captures the Stripe-confirmed payment attempt for a known customer without treating it as a grant", async (t) => {
  const product = captureProductEvents(t);
  const data = invoice({ status: "open", billing_reason: "manual", attempt_count: 2, metadata: { waka_kind: "top_up" } });
  const payload = JSON.stringify({ id: "evt_top_up_failure", type: "invoice.payment_failed", created: Math.floor(Date.now() / 1000), data: { object: data } });
  const response = await authPost(new Request("http://localhost:3000/api/auth/stripe/webhook", {
    method: "POST", body: payload, headers: { "content-type": "application/json",
      "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret }) },
  }));
  assert.equal(response.status, 200, await response.text());
  const event = await product.next();
  assert.deepEqual([event.event, event.properties.org_id, event.properties.kind, event.properties.attempt_band],
    ["waka_payment_failed", teamId, "top_up", "repeat"]);
  assert.equal(await readGrant(data.id), null);
  await product.none();
});

it("allows only admins of the referenced organization to manage Stripe", async () => {
  assert.equal(await authorizeStripeReference(adminId, teamId, "organization"), true);
  assert.equal(await authorizeStripeReference(memberId, teamId, "organization"), false);
  assert.equal(await authorizeStripeReference(adminId, otherId, "organization"), false);
  assert.equal(await authorizeStripeReference(adminId, teamId, "user"), false);
  assert.equal(await authorizeStripeReference(adminId, teamId, undefined), false);
});

it("selects active monthly USD plan prices in amount order", () => {
  assert.deepEqual(plansFromPrices([
    bonus,
    price("plus", 5000),
    price("bad", 750, { metadata: { waka_value_usd: "invalid" } }),
    price("base", 750),
    price("annual", 6000, { recurring: { ...monthly, interval: "year" } as Stripe.Price.Recurring }),
    price("quarter", 1800, { recurring: { ...monthly, interval_count: 3 } as Stripe.Price.Recurring }),
    price("inactive", 750, { active: false }),
    price("other", 750, { lookup_key: "another_plan" }),
    price("eur", 750, { currency: "eur" }),
    price("one_time", 750, { type: "one_time", recurring: null }),
  ], "usd"), [
    { name: "base", priceId: "price_base", priceCents: 750, valueMicros: "7500000", prorationBehavior: "always_invoice" },
    { name: "plus", priceId: "price_plus", priceCents: 5000, valueMicros: "50000000", prorationBehavior: "always_invoice" },
    { name: "bonus", priceId: "price_bonus", priceCents: 30000, valueMicros: "312500000", prorationBehavior: "always_invoice" },
  ]);
});

it("rejects personal references and hides the plan-change endpoint while billing is disabled", async () => {
  const upgrade = (customerType: string) => authPost(new Request("http://localhost:3000/api/auth/subscription/upgrade", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ plan: "basic", customerType, referenceId: teamId }),
  }));
  assert.equal((await upgrade("user")).status, 403);
  process.env.WAKA_BILLING = "0";
  try {
    assert.equal((await upgrade("organization")).status, 404);
  } finally {
    process.env.WAKA_BILLING = "1";
  }
});

it("derives plans and packs per currency and values a plan using its USD option", () => {
  const makePack = (name: string, cents: number, currency: string, value?: string, usd?: number) =>
    price(name, cents, {
      lookup_key: "waka_topup_" + name, currency, type: "one_time", recurring: null,
      metadata: value === undefined ? {} : { waka_value_usd: value },
      ...(usd !== undefined && { currency_options: usdOption(usd) }),
    });
  const prices = [
    basic, brazil, price("bad-brl", 19_900, { currency: "brl" }),
    price("shared", 39_900, { currency: "brl", currency_options: usdOption(7_500) }),
    makePack("small", 9900, "brl", "20"), makePack("large", 24900, "brl", "50", 6250),
    makePack("missing", 49900, "brl"), makePack("bad", 99900, "brl", "0"),
    makePack("usd", 1250, "usd", "10"), makePack("missing-usd", 1000, "usd"),
  ];
  const plans = (currency: "usd" | "brl") => plansFromPrices(prices, currency)
    .map(({ priceId, priceCents, valueMicros }) => [priceId, priceCents, valueMicros]);
  assert.deepEqual(plans("brl"), [["price_brazil", 9_900, "25000000"], ["price_shared", 39_900, "75000000"]]);
  assert.deepEqual(plans("usd"), [["price_basic", 2_000, "20000000"], ["price_brazil", 2_500, "25000000"], ["price_shared", 7_500, "75000000"]]);
  assert.deepEqual(packsFromPrices(prices.reverse(), "brl").map(({ name, amountMicros, priceCents }) => [name, amountMicros, priceCents]),
    [["small", "20000000", 9900], ["large", "50000000", 24900]]);
  assert.deepEqual(packsFromPrices(prices, "usd").map(({ name, amountMicros, priceCents }) => [name, amountMicros, priceCents]),
    [["usd", "10000000", 1250], ["large", "50000000", 6250]]);
});

it("uses the same billing validators at startup and before a deploy", async () => {
  assert.doesNotThrow(() => validateBillingSettings({}));
  assert.doesNotThrow(() => validateBillingSettings({ WAKA_CREDIT_MARKUP: "1.25" }));
  for (const [key, value] of [["WAKA_CREDIT_USD", "0"], ["WAKA_CREDIT_MARKUP", "0.99"]] as const) {
    assert.throws(() => validateBillingSettings({ [key]: value }), new RegExp(key));
    const result = spawnSync(process.execPath, ["../../scripts/vercel-build.mjs"], {
      env: { ...process.env, [key]: value, VERCEL_ENV: "production", DATABASE_URL_UNPOOLED: "" },
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(key));
    assert.match(result.stderr, /billing_settings_invalid/);
    assert.doesNotMatch(result.stderr, /refusing to build without migrating/);
  }
});
