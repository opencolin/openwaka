// Local Stripe API and Checkout fixture. The web always verifies signed events through Better Auth.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";

const Stripe = createRequire(new URL("../../apps/web/package.json", import.meta.url))("stripe");
const SECRET_KEY = "sk_test_waka_e2e_fixture";
const WEBHOOK_SECRET = "whsec_waka_e2e_fixture";
const signing = new Stripe(SECRET_KEY, { host: "127.0.0.1", port: 1, protocol: "http" });

function plan(name, brl, value, usd) {
  return {
    id: "price_" + name, object: "price", lookup_key: "waka_plan_" + name, active: true,
    currency: "brl", type: "recurring", unit_amount: brl, product: "prod_" + name, metadata: { waka_value_usd: String(value) },
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
    ...(usd === undefined ? {} : { currency_options: { usd: { unit_amount: usd } } }),
  };
}

function pack(value, brl, usd) {
  return {
    id: "price_pack_" + value, object: "price", lookup_key: "waka_topup_" + value, active: true,
    currency: brl === undefined ? "usd" : "brl", type: "one_time", unit_amount: brl ?? usd,
    metadata: { waka_value_usd: String(value) },
    ...(brl !== undefined && usd !== undefined ? { currency_options: { usd: { unit_amount: usd } } } : {}),
  };
}

const standardPrices = [
  plan("basic", 9_900, 25, 2_000), plan("plus", 19_900, 50, 5_000),
  plan("pro", 39_900, 100), plan("max", 79_900, 200),
  pack(10, undefined, 1250), pack(20, 9900), pack(25, undefined, 3125),
  pack(50, 24900, 6250), pack(100, 49900, 12500), pack(200, 99900),
];

function priceAmount(price, currency) {
  return price?.currency === currency ? price.unit_amount : price?.currency_options?.[currency]?.unit_amount;
}

function serializePrice(price, expand) {
  if (expand || !price) return price;
  const { currency_options, ...primary } = price;
  return primary;
}

function serializeSubscription(subscription, expand = false) {
  return {
    ...subscription,
    items: { ...subscription.items, data: subscription.items.data.map((item) =>
      ({ ...item, price: serializePrice(item.price, expand) })) },
  };
}

const unix = () => Math.floor(Date.now() / 1_000);
const list = (data) => ({ object: "list", has_more: false, data });

export async function startFakeStripe({ webUrl, extraPack = undefined }) {
  const prices = extraPack ? [...standardPrices, pack(extraPack.value, undefined, extraPack.cents)] : standardPrices;
  const webhookUrls = new Map();
  const customers = new Map();
  const checkouts = new Map();
  const portalUpgrades = new Map();
  const portalCancels = new Map();
  const subscriptions = new Map();
  const schedules = new Map();
  const invoices = new Map();
  const charges = new Map(), disputes = new Map();
  const invoiceQueries = [], chargeRequests = [], disputeQueries = [];
  const blockedVoids = new Set();
  const topUpPayments = [];
  const nextPayment = new Map();
  let sequence = 0;
  const id = (type) => type + "_" + ++sequence;

  function invoiceFor(subscription, cents, reason, oldPrice, { store = true, status = "paid" } = {}) {
    const item = subscription.items.data[0];
    const { currency } = subscription;
    const line = (amount, price) => ({
      id: id("il"), object: "line_item", amount, subtotal: amount, currency,
      pricing: { type: "price_details", price_details: { price: price.id, product: price.product } },
      period: { start: oldPrice ? unix() : item.current_period_start, end: item.current_period_end },
      parent: {
        type: "subscription_item_details", invoice_item_details: null,
        subscription_item_details: {
          subscription: subscription.id, subscription_item: item.id, invoice_item: null,
          proration: Boolean(oldPrice), proration_details: null,
        },
      },
      subscription: subscription.id,
    });
    // Plan updates include a credit for the old price and a charge for the new price.
    const data = oldPrice ? [line(-priceAmount(oldPrice, currency) / 2, oldPrice), line(priceAmount(item.price, currency) / 2, item.price)] : [line(cents, item.price)];
    const invoice = {
      id: id("in"), object: "invoice", currency, customer: subscription.customer,
      status, created: unix(), status_transitions: { paid_at: status === "paid" ? unix() : null }, billing_reason: reason, subtotal: cents, subtotal_excluding_tax: cents, total: cents,
      amount_paid: status === "paid" ? cents : 0, amount_remaining: status === "paid" ? 0 : cents,
      parent: { type: "subscription_details", quote_details: null, subscription_details: { subscription: subscription.id, metadata: subscription.metadata } },
      lines: list(data),
    };
    invoice.invoice_pdf = origin + "/pdf/" + invoice.id;
    if (store) {
      invoices.set(invoice.id, invoice);
      subscription.latest_invoice = invoice.id;
      if (status === "open") invoice.hosted_invoice_url = origin + "/invoice/" + invoice.id;
    }
    return invoice;
  }

  async function emit(type, object, eventId = id("evt"), created = unix()) {
    if (object.object === "subscription") object = serializeSubscription(object);
    const payload = JSON.stringify({ id: eventId, object: "event", type, api_version: Stripe.API_VERSION, livemode: false, created, data: { object } });
    const signature = signing.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const customer = object.object === "customer" ? object.id : object.customer;
    const response = await fetch((webhookUrls.get(customer) ?? webUrl) + "/api/auth/stripe/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      body: payload,
    });
    assert.equal(response.status, 200, await response.text());
  }

  let requests = 0;
  const server = createServer(async (req, res) => {
    requests++;
    const requestUrl = new URL(req.url, origin);
    const { pathname, searchParams } = requestUrl;
    function send(value, status = 200) {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    }
    if (req.method === "GET" && (pathname.startsWith("/checkout/") || pathname === "/portal" || pathname.startsWith("/portal/upgrade/") || pathname.startsWith("/portal/cancel/"))) {
      const title = pathname.startsWith("/portal/upgrade/") ? "Fake Stripe upgrade confirmation"
        : pathname.startsWith("/portal/cancel/") ? "Fake Stripe cancellation"
        : pathname === "/portal" ? "Fake Stripe billing portal" : "Fake Stripe Checkout";
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><h1>" + title + "</h1>");
      return;
    }
    if (req.method === "GET" && pathname.startsWith("/invoice/")) {
      const invoice = invoices.get(pathname.split("/").at(-1));
      if (invoice?.hosted_invoice_url) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><h1>Fake Stripe invoice</h1>");
        return;
      }
    }
    if (req.headers.authorization !== "Bearer " + SECRET_KEY) {
      send({ error: { type: "invalid_request_error", message: "Expected fake Stripe key" } }, 401);
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      const [, group, resource, command] = pathname.split("/").slice(1);
      if (req.method === "GET") {
        const expand = [...searchParams].flatMap(([key, value]) => /^expand\[\d*\]$/.test(key) ? [value] : []);
        if (group === "prices") {
          if (resource) return send(serializePrice(prices.find((price) => price.id === resource), expand.includes("currency_options")));
          const currency = searchParams.get("currency");
          return send(list(prices.filter((price) =>
            (!currency || priceAmount(price, currency) != null) &&
            (!searchParams.get("type") || searchParams.get("type") === price.type),
          ).map((price) => serializePrice(price, expand.includes("data.currency_options")))));
        }
        if (group === "customers" && resource === "search") {
          const org = searchParams.get("query")?.match(/metadata\["organizationId"\]:"([^"]+)"/)?.[1];
          return send(list([...customers.values()].filter((customer) => org && customer.metadata.organizationId === org)));
        }
        if (group === "customers" && customers.has(resource)) return send(customers.get(resource));
        if (group === "subscriptions") {
          if (resource && subscriptions.has(resource)) {
            return send(serializeSubscription(subscriptions.get(resource), expand.includes("items.data.price.currency_options")));
          }
          if (!resource) return send(list([...subscriptions.values()].filter((sub) => sub.customer === searchParams.get("customer")).map((sub) => serializeSubscription(sub))));
        }
        if (group === "checkout" && resource === "sessions" && !command) {
          return send(list([...checkouts.values()].map(({ checkout }) => checkout).filter((session) =>
            session.customer === searchParams.get("customer") && session.status === searchParams.get("status"))));
        }
        if (group === "checkout" && resource === "sessions" && checkouts.has(command)) return send(checkouts.get(command).checkout);
        if (group === "subscription_schedules") {
          if (!resource) return send(list([...schedules.values()].filter((schedule) => schedule.customer === searchParams.get("customer"))));
          if (schedules.has(resource)) return send(schedules.get(resource));
        }
        if (group === "payment_methods" && resource) {
          return send(resource.startsWith("pm_pix")
            ? { id: resource, type: "pix" }
            : { id: resource, type: "card", card: { brand: "visa", last4: "4242" } });
        }
        if (group === "charges" && charges.has(resource)) {
          chargeRequests.push(resource);
          return send(charges.get(resource));
        }
        if (group === "disputes" && !resource && charges.has(searchParams.get("charge"))) {
          const charge = searchParams.get("charge");
          disputeQueries.push({ charge, limit: Number(searchParams.get("limit")) });
          return send(list([...disputes.values()].filter((item) => item.charge === charge)));
        }
        if (group === "invoices" && invoices.has(resource)) return send(command === "lines" ? invoices.get(resource).lines : invoices.get(resource));
        if (group === "invoices" && !resource) {
          invoiceQueries.push(Object.fromEntries(searchParams));
          const entries = [...invoices.values()].reverse().filter((invoice) =>
            (!searchParams.get("customer") || searchParams.get("customer") === invoice.customer) &&
            (!searchParams.get("subscription") || searchParams.get("subscription") === invoice.parent?.subscription_details?.subscription) &&
            (!searchParams.get("status") || searchParams.get("status") === invoice.status) &&
            invoice.created >= Number(searchParams.get("created[gte]") ?? 0));
          const after = searchParams.get("starting_after");
          if (after) assert.ok(entries.some((invoice) => invoice.id === after));
          const start = after ? entries.findIndex((invoice) => invoice.id === after) + 1 : 0;
          const limit = Number(searchParams.get("limit") ?? 20);
          return send({ ...list(entries.slice(start, start + limit)), has_more: start + limit < entries.length });
        }
      }
      if (req.method === "POST") {
        if (group === "customers" && !resource) {
          const customer = {
            id: id("cus"), object: "customer", name: form.get("name"),
            invoice_settings: { default_payment_method: "pm_customer_fixture" },
            metadata: { organizationId: form.get("metadata[organizationId]"), customerType: form.get("metadata[customerType]") },
          };
          assert.equal(customer.metadata.customerType, "organization");
          customers.set(customer.id, customer);
          return send(customer);
        }
        if (group === "customers" && customers.has(resource)) {
          const customer = customers.get(resource);
          customer.name = form.get("name");
          return send(customer);
        }
        if (group === "checkout" && resource === "sessions" && command && pathname.endsWith("/expire")) {
          const checkout = checkouts.get(command)?.checkout;
          if (checkout?.status !== "open") return send({ error: { type: "invalid_request_error", message: "Session is no longer open" } }, 400);
          checkout.status = "expired";
          return send(checkout);
        }
        if (group === "checkout" && resource === "sessions") {
          assert.equal(form.get("mode"), "subscription");
          const hasPaymentMethodTypes = [...form.keys()].some((key) => key === "allowed_payment_method_types" || key.startsWith("allowed_payment_method_types["));
          if (hasPaymentMethodTypes && form.get("managed_payments[enabled]") !== "false") {
            return send({ error: {
              type: "invalid_request_error", param: "allowed_payment_method_types",
              message: "Unsupported parameter: allowed_payment_method_types. Managed Payments, which is enabled by default on your account, handles this parameter for you.",
            } }, 400);
          }
          for (const param of [
            "payment_method_options[pix][amount_includes_iof]",
            "payment_method_options[pix][mandate_options][amount_type]",
            "payment_method_options[pix][mandate_options][currency]",
          ]) {
            if (form.has(param)) {
              return send({ error: {
                type: "invalid_request_error", param, message: `You can not pass \`${param}\` in \`subscription\` mode.`,
              } }, 400);
            }
          }
          assert.equal(form.get("adaptive_pricing[enabled]"), "false");
          assert.equal(form.get("allow_promotion_codes"), "true");
          const currency = form.get("currency");
          const price = prices.find((price) => price.id === form.get("line_items[0][price]"));
          assert.ok(priceAmount(price, currency) > 0);
          if (currency === "brl") {
            assert.deepEqual([form.get("allowed_payment_method_types[0]"), form.get("allowed_payment_method_types[1]")], ["pix", "card"]);
            const field = (name) => form.get(`payment_method_options[pix][mandate_options][${name}]`);
            assert.equal(field("amount"), "79900");
            assert.equal(field("payment_schedule"), "monthly");
            assert.equal(field("amount_includes_iof"), "always");
          } else {
            assert.equal(currency, "usd");
            assert.equal(form.get("allowed_payment_method_types[0]"), "card");
          }
          assert.ok(customers.has(form.get("customer")));
          const checkoutId = id("cs");
          const metadata = (field) => Object.fromEntries(["subscriptionId", "userId", "referenceId"]
            .map((key) => [key, form.get(`${field}[${key}]`)]));
          const checkout = {
            id: checkoutId, status: "open", object: "checkout.session", mode: "subscription", currency,
            url: origin + "/checkout/" + checkoutId, customer: form.get("customer"), subscription: null,
            payment_status: "unpaid", success_url: form.get("success_url"), cancel_url: form.get("cancel_url"),
            client_reference_id: form.get("client_reference_id"),
            metadata: metadata("metadata"),
            line_items: list([{ price: serializePrice(price), quantity: 1 }]),
          };
          checkouts.set(checkout.id, { checkout, price, subscriptionData: {
            billing_mode: { type: form.get("subscription_data[billing_mode][type]") ?? "flexible" },
            metadata: metadata("subscription_data[metadata]"),
          } });
          return send(checkout);
        }
        if (group === "subscriptions" && subscriptions.has(resource)) {
          const subscription = subscriptions.get(resource);
          if (form.get("cancel_at_period_end") === "false") subscription.cancel_at_period_end = false;
          else if (form.get("cancel_at") === "") subscription.cancel_at = null;
          else if (form.has("items[0][price]")) {
            assert.equal(form.get("proration_behavior"), "none");
            assert.equal(form.get("items[0][id]"), subscription.items.data[0].id);
            subscription.items.data[0].price = prices.find((price) => price.id === form.get("items[0][price]"));
            setImmediate(() => emit("customer.subscription.updated", subscription).catch(console.error));
          } else assert.fail("Unexpected subscription update");
          return send(serializeSubscription(subscription));
        }
        if (group === "subscription_schedules" && !resource) {
          const subscription = subscriptions.get(form.get("from_subscription"));
          assert.ok(subscription);
          const item = subscription.items.data[0];
          const schedule = {
            id: id("sub_sched"), object: "subscription_schedule", subscription: subscription.id,
            customer: subscription.customer, status: "active", metadata: {},
            phases: [{ start_date: item.current_period_start, end_date: item.current_period_end, items: [{ price: item.price.id, quantity: 1 }] }],
          };
          schedules.set(schedule.id, schedule);
          subscription.schedule = schedule.id;
          return send(schedule);
        }
        if (group === "subscription_schedules" && schedules.has(resource)) {
          const schedule = schedules.get(resource);
          const subscription = subscriptions.get(schedule.subscription);
          if (command === "release") {
            schedule.status = "released";
            subscription.schedule = null;
            return send(schedule);
          }
          const end = schedule.phases[0].end_date;
          assert.equal(form.get("phases[0][end_date]"), String(end));
          assert.equal(form.get("phases[1][start_date]"), String(end));
          assert.equal(form.get("phases[1][proration_behavior]"), "none");
          const newPrice = prices.find((price) => price.id === form.get("phases[1][items][0][price]"));
          assert.ok(newPrice && priceAmount(newPrice, subscription.currency) < priceAmount(subscription.items.data[0].price, subscription.currency));
          schedule.metadata.source = form.get("metadata[source]");
          schedule.phases.push({ start_date: end, items: [{ price: newPrice.id, quantity: 1 }] });
          return send(schedule);
        }
        if (group === "invoices" && resource === "create_preview") {
          const sub = subscriptions.get(form.get("subscription"));
          const original = sub.items.data[0];
          const price = prices.find((price) => price.id === form.get("subscription_details[items][0][price]"));
          assert.equal(form.get("subscription_details[proration_behavior]"), "always_invoice");
          const projected = { ...sub, items: list([{ ...original, price }]) };
          return send(invoiceFor(projected, (priceAmount(price, sub.currency) - priceAmount(original.price, sub.currency)) / 2, "subscription_update", original.price, { store: false }));
        }
        if (group === "invoices" && !resource) {
          const customer = form.get("customer");
          assert.ok(customers.has(customer));
          const currency = form.get("currency");
          const pix = form.get("collection_method") === "send_invoice";
          if (pix) {
            assert.equal(currency, "brl");
            assert.equal(form.get("payment_settings[payment_method_types][0]"), "pix");
            assert.equal(form.get("payment_settings[payment_method_options][pix][amount_includes_iof]"), "always");
            assert.equal(form.has("default_payment_method"), false);
          } else {
            assert.equal(form.get("collection_method"), "charge_automatically");
            assert.equal(form.get("default_payment_method"), "pm_subscription_fixture");
          }
          assert.equal(form.get("auto_advance"), "false");
          assert.equal(form.get("pending_invoice_items_behavior"), "exclude");
          const metadata = Object.fromEntries([...form].flatMap(([key, value]) =>
            key.startsWith("metadata[") ? [[key.slice(9, -1), value]] : []));
          assert.ok(["top_up", "auto_top_up", "pix_upgrade"].includes(metadata.waka_kind));
          assert.equal(metadata.organizationId, customers.get(customer).metadata.organizationId);
          const invoice = {
            id: id("in"), object: "invoice", currency, customer, status: "draft", metadata,
            created: unix(), status_transitions: { paid_at: null },
            billing_reason: "manual", lines: list([]),
          };
          invoice.invoice_pdf = origin + "/pdf/" + invoice.id;
          invoices.set(invoice.id, invoice);
          return send(invoice);
        }
        if (group === "invoiceitems" && !resource) {
          const invoice = invoices.get(form.get("invoice"));
          assert.ok(invoice?.status === "draft" && !invoice.lines.data.length);
          assert.equal(form.get("customer"), invoice.customer);
          const price = prices.find((price) => price.id === form.get("pricing[price]"));
          const amount = price ? priceAmount(price, invoice.currency) : Number(form.get("amount"));
          if (!price) assert.equal(form.get("currency"), invoice.currency);
          assert.ok(Number.isSafeInteger(amount) && amount > 0);
          const line = { object: "invoiceitem", id: id("ii"), amount, currency: invoice.currency, invoice: invoice.id };
          invoice.lines.data.push(line);
          invoice.subtotal = invoice.subtotal_excluding_tax = invoice.total = amount;
          return send(line);
        }
        if (group === "invoices" && invoices.has(resource) && command === "finalize") {
          const invoice = invoices.get(resource);
          assert.ok(invoice.status === "draft" && invoice.lines.data.length === 1);
          assert.equal(form.get("auto_advance"), "false");
          invoice.status = "open";
          invoice.hosted_invoice_url = origin + "/invoice/" + resource;
          return send(invoice);
        }
        if (group === "invoices" && invoices.has(resource) && command === "void") {
          const invoice = invoices.get(resource);
          assert.equal(invoice.status, "open");
          if (blockedVoids.has(resource)) {
            return send({ error: { type: "invalid_request_error", message: "Invoice payment in progress" } }, 400);
          }
          invoice.status = "void";
          return send(invoice);
        }
        if (group === "invoices" && invoices.has(resource) && command === "pay") {
          const invoice = invoices.get(resource);
          assert.equal(invoice.status, "open");
          assert.equal(form.get("off_session"), String(invoice.metadata.waka_kind === "auto_top_up"));
          topUpPayments.push(invoice);
          const failure = nextPayment.get(invoice.customer);
          nextPayment.delete(invoice.customer);
          if (failure) return send({ error: { type: "card_error", code: failure, message: "Fake card error" } }, 402);
          invoice.status = "paid";
          invoice.amount_paid = invoice.total;
          invoice.status_transitions.paid_at = unix();
          return send(invoice);
        }
        if (group === "billing_portal" && resource === "sessions") {
          assert.ok(customers.has(form.get("customer")));
          const sessionId = id("bps");
          const flow = form.get("flow_data[type]");
          if (!flow) {
            const pix = [...subscriptions.values()].some(({ customer, default_payment_method }) =>
              customer === form.get("customer") && default_payment_method === "pm_pix_fixture");
            assert.equal(form.get("configuration"), pix ? "bpc_pix_fixture" : null);
          }
          let url = origin + "/portal";
          if (flow === "subscription_cancel") {
            const subscription = subscriptions.get(form.get("flow_data[subscription_cancel][subscription]"));
            assert.ok(subscription && subscription.customer === form.get("customer"));
            const pix = subscription.default_payment_method === "pm_pix_fixture";
            const returnUrl = form.get("return_url");
            assert.equal(form.get("configuration"), pix ? "bpc_pix_fixture" : null);
            assert.equal(form.get("flow_data[after_completion][type]"), pix ? "redirect" : null);
            assert.equal(form.get("flow_data[after_completion][redirect][return_url]"), pix ? returnUrl : null);
            assert.notEqual(form.get("locale")?.trim(), "");
            portalCancels.set(sessionId, { subscription, returnUrl });
            url = origin + "/portal/cancel/" + sessionId;
          } else if (flow) {
            assert.equal(flow, "subscription_update_confirm");
            const prefix = "flow_data[subscription_update_confirm]";
            const subscription = subscriptions.get(form.get(prefix + "[subscription]"));
            assert.ok(subscription && subscription.customer === form.get("customer"));
            const [item] = subscription.items.data;
            assert.equal(form.get(prefix + "[items][0][id]"), item.id);
            const price = prices.find((candidate) => candidate.id === form.get(prefix + "[items][0][price]"));
            assert.ok(price && priceAmount(price, subscription.currency) >= priceAmount(item.price, subscription.currency));
            assert.equal(form.get("flow_data[after_completion][type]"), "redirect");
            const returnUrl = form.get("flow_data[after_completion][redirect][return_url]");
            assert.equal(returnUrl, form.get("return_url"));
            portalUpgrades.set(sessionId, { subscription, price, returnUrl });
            url += "/upgrade/" + sessionId;
          }
          return send({ id: sessionId, object: "billing_portal.session", url });
        }
      }
      send({ error: { type: "invalid_request_error", code: "resource_missing", message: req.method + " " + pathname } }, 404);
    } catch (error) {
      send({ error: { type: "invalid_request_error", message: error.message } }, 400);
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  return {
    get requests() { return requests; },
    seedSubscription(organizationId = "", pixPlus = false) {
      const currency = pixPlus ? "brl" : "usd";
      const customer = id("cus"), now = unix();
      customers.set(customer, { id: customer, object: "customer", currency, metadata: organizationId ? { organizationId } : {} });
      const subscription = { id: id("sub"), object: "subscription", customer, currency, status: "active",
        ...(pixPlus && { metadata: { referenceId: organizationId } }),
        default_payment_method: pixPlus ? "pm_pix_fixture" : "pm_subscription_fixture", cancel_at: null, cancel_at_period_end: false, schedule: null,
        items: list([{ id: id("si"), object: "subscription_item", price: prices[pixPlus ? 1 : 0], quantity: 1,
          current_period_start: now, current_period_end: now + 30 * 86_400 }]) };
      subscriptions.set(subscription.id, subscription);
      return subscription;
    },
    charges, disputes, invoiceQueries, chargeRequests, disputeQueries,
    origin, schedules, topUpPayments, invoices, blockedVoids,
    failNextPayment(customerId, code) {
      nextPayment.set(customerId, code);
    },
    publishTopUp(invoice) {
      assert.equal(invoice.status, "paid");
      return emit("invoice.paid", invoice);
    },
    completeHostedInvoice(invoiceUrl) {
      const invoice = invoices.get(new URL(invoiceUrl).pathname.split("/").at(-1));
      assert.equal(invoice.status, "open");
      invoice.status = "paid";
      invoice.amount_paid = invoice.total;
      invoice.status_transitions.paid_at = unix();
      return emit("invoice.paid", invoice).then(() => invoice);
    },
    env: {
      STRIPE_SECRET_KEY: SECRET_KEY, STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, STRIPE_API_URL: origin,
      STRIPE_PIX_PORTAL_CONFIGURATION_ID: "bpc_pix_fixture",
    },
    completeCheckout(checkoutUrl, { method = "card", webhookUrl, periodStart } = {}) {
      const session = checkouts.get(new URL(checkoutUrl).pathname.split("/").at(-1));
      assert.ok(session && session.checkout.status === "open");
      const { checkout, price, subscriptionData } = session;
      assert.ok(method !== "pix" || checkout.currency === "brl");
      if (webhookUrl) webhookUrls.set(checkout.customer, webhookUrl);
      const now = periodStart ?? unix();
      const [line] = checkout.line_items.data;
      const subscription = {
        id: id("sub"), object: "subscription", customer: checkout.customer, currency: checkout.currency, ...subscriptionData,
        status: "active", default_payment_method: method === "pix" ? "pm_pix_fixture" : "pm_subscription_fixture", cancel_at: null, cancel_at_period_end: false, schedule: null,
        items: list([{
          id: id("si"), object: "subscription_item", price, quantity: line.quantity,
          current_period_start: now, current_period_end: now + 30 * 86_400,
        }]),
      };
      subscriptions.set(subscription.id, subscription);
      checkout.subscription = subscription.id;
      checkout.payment_status = "paid";
      checkout.status = "complete";
      const invoice = invoiceFor(subscription, priceAmount(price, subscription.currency), "subscription_create");
      const eventId = id("evt");
      return {
        subscription,
        successUrl: checkout.success_url.replace("{CHECKOUT_SESSION_ID}", checkout.id),
        publishSubscription: async () => {
          await emit("customer.subscription.created", subscription);
          await emit("checkout.session.completed", checkout);
        },
        publishInvoice: () => emit("invoice.paid", invoice, eventId),
      };
    },
    async finalizeRenewal(subscription, { periodStart } = {}) {
      const item = subscription.items.data[0];
      item.current_period_start = periodStart ?? item.current_period_end;
      item.current_period_end = item.current_period_start + 30 * 86_400;
      const invoice = invoiceFor(subscription, priceAmount(item.price, subscription.currency), "subscription_cycle", undefined, { status: "open" });
      await emit("customer.subscription.updated", subscription);
      await emit("invoice.finalized", invoice);
      return invoice;
    },
    async failRenewal(invoice, created = unix()) {
      const subscription = subscriptions.get(invoice.parent.subscription_details.subscription);
      subscription.status = "past_due";
      await emit("customer.subscription.updated", subscription);
      await emit("invoice.payment_failed", invoice, undefined, created);
    },
    async payRenewal(invoice) {
      const subscription = subscriptions.get(invoice.parent.subscription_details.subscription);
      subscription.status = "active";
      await emit("customer.subscription.updated", subscription);
      invoice.status = "paid";
      invoice.amount_paid = invoice.total;
      invoice.amount_remaining = 0;
      invoice.status_transitions.paid_at = unix();
      await emit("invoice.paid", invoice);
    },
    /** The admin confirms the cancellation in the portal: the plan ends at the period end. */
    async confirmCancel(portalUrl) {
      const sessionId = new URL(portalUrl).pathname.split("/").at(-1);
      const cancel = portalCancels.get(sessionId);
      assert.ok(cancel);
      portalCancels.delete(sessionId);
      cancel.subscription.cancel_at_period_end = true;
      await emit("customer.subscription.updated", cancel.subscription);
      return cancel.returnUrl;
    },
    /** `deferInvoice`: send the paid invoice later, as `publishInvoice` on the result, instead of before returning. */
    async confirmUpgrade(portalUrl, { deferInvoice = false } = {}) {
      const sessionId = new URL(portalUrl).pathname.split("/").at(-1);
      const upgrade = portalUpgrades.get(sessionId);
      assert.ok(upgrade);
      portalUpgrades.delete(sessionId);
      const { subscription, price, returnUrl } = upgrade;
      const [item] = subscription.items.data;
      const oldPrice = item.price;
      item.price = price;
      const invoice = invoiceFor(subscription, (priceAmount(price, subscription.currency) - priceAmount(oldPrice, subscription.currency)) / 2, "subscription_update", oldPrice);
      await emit("customer.subscription.updated", subscription);
      if (deferInvoice) return { returnUrl, publishInvoice: () => emit("invoice.paid", invoice) };
      await emit("invoice.paid", invoice);
      return returnUrl;
    },
    clearSchedule(subscription) {
      schedules.get(subscription.schedule).status = "released";
      subscription.schedule = null;
      return emit("customer.subscription.updated", subscription);
    },
    publishUpdate: (subscription) => emit("customer.subscription.updated", subscription),
    publishCancellation: (subscription) => emit("customer.subscription.deleted", subscription),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
