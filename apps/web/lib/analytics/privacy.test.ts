import assert from "node:assert/strict";
import { test } from "node:test";
import { consentedClick, CLICK_SECONDS, landingClick, readClick } from "./ad-click";
import { analyticsPath, sanitizeAnalyticsProperties } from "./privacy";

test("analytics removes OAuth parameters, invite tokens, document names, and titles", () => {
  const cleaned = sanitizeAnalyticsProperties({
    $current_url: "https://openwaka.com/join/private-token?code=oauth-secret#fragment",
    $pathname: "/docs/Confidential%20forecast.xlsx",
    $referrer: "https://mail.example.com/inbox/private?token=secret",
    $title: "Secret business document",
    $search_keyword: "private search",
    $set_once: { $initial_current_url: "https://openwaka.com/login?code=secret", $initial_referrer: "https://example.com/private", $initial_utm_source: "newsletter" },
    utm_source: "newsletter",
  });
  assert.deepEqual(cleaned, {
    $current_url: "https://openwaka.com/join/[id]",
    $pathname: "/docs/[id]",
    $referrer: "https://mail.example.com",
    $set_once: { $initial_current_url: "https://openwaka.com/login", $initial_referrer: "https://example.com", $initial_utm_source: "newsletter" },
    utm_source: "newsletter",
  });
});

test("unknown URLs are categorized without exporting arbitrary path segments", () => {
  assert.equal(analyticsPath("/zh/experts?ref=example"), "/zh/experts");
  assert.equal(analyticsPath("/overview?org=private"), "/overview");
  assert.equal(analyticsPath("/channels?slack=connected"), "/channels");
  assert.equal(analyticsPath("/bots?connect=whatsapp"), "/channels");
  assert.equal(analyticsPath("/channels/private-token"), "/channels/[id]");
  assert.equal(analyticsPath("/zh"), "/zh");
  assert.equal(analyticsPath("/pt-br/"), "/pt-br");
  for (const path of ["/slack", "/zh/slack", "/pt-br/slack", "/de/slack"]) {
    assert.equal(analyticsPath(path + "?state=private"), path);
  }
  assert.equal(analyticsPath("/channels?install=slack"), "/channels");
  // Old chat-app addresses only redirect.
  assert.equal(analyticsPath("/integrations"), "/integrations");
  assert.equal(analyticsPath("/zh/integrations?search=private"), "/zh/integrations");
  assert.equal(analyticsPath("/pt-br/integrations#directory"), "/pt-br/integrations");
  assert.equal(analyticsPath("/integrations/whatsapp"), "/other");
  assert.equal(analyticsPath("/zh/integrations/slack"), "/other");
  assert.equal(analyticsPath("/pt-br/solutions/agencies?utm_source=meta"), "/pt-br/solutions/agencies");
  assert.equal(analyticsPath("/product/competitor-ads"), "/other");
  assert.equal(analyticsPath("/product"), "/product");
  assert.equal(analyticsPath("/pricing"), "/pricing");
  assert.equal(analyticsPath("/zh/pricing"), "/zh/pricing");
  assert.equal(analyticsPath("/pt-br/pricing?utm_source=x"), "/pt-br/pricing");
  assert.equal(analyticsPath("/billing"), "/billing");
  assert.equal(analyticsPath("/sign-up?utm_source=hn"), "/sign-up");
  assert.equal(analyticsPath("/privacy"), "/privacy");
  assert.equal(analyticsPath("/zh/privacy"), "/zh/privacy");
  assert.equal(analyticsPath("/pt-br/terms"), "/pt-br/terms");
  assert.equal(analyticsPath("/zh/solutions/agencies"), "/zh/solutions/agencies");
  assert.equal(analyticsPath("/product/private-token"), "/other");
  assert.equal(analyticsPath("/zh/integrations/private-token"), "/other");
  assert.equal(analyticsPath("/integrations/private-token"), "/other");
  assert.equal(analyticsPath("/unexpected/private-token"), "/other");
  assert.equal(analyticsPath("/pages"), "/pages");
  assert.equal(analyticsPath("/p/2f6c1d4e-0000-4000-8000-000000000000?version=2"), "/p/[id]");
  assert.deepEqual(sanitizeAnalyticsProperties({ href: "javascript:secret", $current_url: "invalid" }), { href: "", $current_url: "" });
});

test("Google click IDs are allowed only in consented server conversions", () => {
  const now = Date.now();
  for (const key of ["gclid", "gbraid", "wbraid"] as const) {
    const click = landingClick(new URLSearchParams(`utm_medium=cpc&${key}=Ab_1-2`));
    assert.ok(click);
    const value = consentedClick(click, now);
    assert.deepEqual(readClick("google", value, new Date(now)), { [key]: "Ab_1-2", click_time: new Date(now).toISOString() });
    assert.equal(readClick("meta", value, new Date(now)), undefined);
    assert.equal(readClick("google", value, new Date(now - 1)), undefined);
    assert.equal(readClick("google", value, new Date(now + CLICK_SECONDS * 1000)), undefined);
    assert.deepEqual(landingClick(new URLSearchParams(`fbclid=meta&${key}=Ab_1-2`)), click);
    assert.deepEqual(sanitizeAnalyticsProperties({
      [key]: "private", [`$session_entry_${key}`]: "private", $set_once: { [`$initial_${key}`]: "private" }, utm_source: "google",
    }), { $set_once: {}, utm_source: "google" });
  }
  assert.equal(landingClick(new URLSearchParams("gbraid=b&gclid=a"))?.id, "a");
  for (const query of ["gclid=x&gclid=y", "gclid=", "gbraid=bad%20id", "wbraid=" + "a".repeat(513), "via=test"]) {
    assert.equal(landingClick(new URLSearchParams(query)), undefined);
  }
  for (const value of ["", "bad", `${now}.user_id.x`, `${now}.gclid.<tag>`, `${now}.gbraid.a.b`]) {
    assert.equal(readClick("google", value, new Date(now)), undefined);
  }
});

test("Meta preserves click time and case only on consented server events, never in browser properties", () => {
  const now = Date.now();
  const click = landingClick(new URLSearchParams("utm_source=facebook&fbclid=Ab_1-2"));
  assert.ok(click);
  const value = consentedClick(click, now);
  assert.deepEqual(readClick("meta", value, new Date(now + 5000)), {
    fbc: `fb.1.${now}.Ab_1-2`, click_time: new Date(now).toISOString(),
  });
  assert.equal(readClick("google", value, new Date(now)), undefined);
  assert.equal(readClick("meta", value, new Date(now - 1)), undefined);
  assert.equal(readClick("meta", value, new Date(now + 90 * 86_400_000)), undefined);
  for (const query of ["fbclid=x&fbclid=y", "fbclid=", "fbclid=a.b", "fbclid=" + "x".repeat(401), "fbclid=x&via=y", "gclid=&fbclid=x", "utm_source=meta"]) {
    assert.equal(landingClick(new URLSearchParams(query)), undefined);
  }
  assert.deepEqual(sanitizeAnalyticsProperties({
    fbclid: "private", $session_entry_fbclid: "private", $set: { $fbc: "private", $fbp: "private" },
    $set_once: { $initial_fbclid: "private" }, utm_source: "facebook", utm_campaign: "launch",
  }), { $set: {}, $set_once: {}, utm_source: "facebook", utm_campaign: "launch" });
});

test("analytics keeps chat and setup categories without prompts, fragments or unrecognized subpaths", () => {
  assert.equal(analyticsPath("/chat?prompt=confidential#secret"), "/chat");
  assert.equal(analyticsPath("/setup/?from=private"), "/setup");
  assert.equal(analyticsPath("/chat/private"), "/other");
  assert.equal(analyticsPath("/login?next=%2Fchat%3Fprompt%3Dsecret"), "/login");
  assert.deepEqual(sanitizeAnalyticsProperties({
    $current_url: "https://example.test/chat?prompt=private", $pathname: "/setup?code=private",
  }), { $current_url: "https://example.test/chat", $pathname: "/setup" });
});

test("product analytics strips unregistered data and uses event-local team groups without tracing", async t => {
  const { captureProductEvents, ownProperties } = await import("./capture-fixture");
  const { captureProductEvent, captureAggregateEvent } = await import("./product-server");
  const { captureConversion } = await import("./server");
  t.mock.property(process, "env", { ...process.env, OTEL_SDK_DISABLED: "true", WAKA_AGENT_TRACES_ENDPOINT: "" });
  const sink = captureProductEvents(t);
  const actor = { userId: "member", orgId: "team-a", source: "agent" as const, key: "private-session",
    at: new Date("2026-12-10T00:00:00Z") };
  const props = { channel: "web", chat_type: "p2p", trigger: "message", outcome: "completed",
    duration_ms: 440, reply_kind: "private-reply", tool_count: -1, text: "private-message", $set: "private-email" };
  captureProductEvent("waka_turn_finished", actor, props);
  const received = await sink.next();
  assert.equal(received.distinct_id, "member");
  assert.deepEqual(received.properties.$groups, { team: "team-a" });
  assert.deepEqual(ownProperties(received), { product: "waka", source: "agent", org_id: "team-a",
    channel: "web", chat_type: "p2p", trigger: "message", outcome: "completed", duration_ms: 440 });
  assert.ok(received.uuid);
  assert.equal(received.timestamp, actor.at.toISOString());
  assert.ok(!JSON.stringify(received).includes("private-"));
  captureProductEvent("waka_turn_finished", actor, props);
  const repeat = await sink.next();
  assert.equal(received.uuid, repeat.uuid);
  assert.equal(received.timestamp, repeat.timestamp);
  captureConversion("waka_member_invited", "member", undefined, { org_id: "team-b", method: "email" });
  assert.deepEqual((await sink.next()).properties.$groups, { team: "team-b" });
  captureProductEvent("waka_turn_finished", { orgId: "team-b" }, { trigger: "scheduled" });
  const service = await sink.next();
  assert.equal(service.distinct_id, "org:team-b");
  assert.equal(service.options?.process_person_profile, false);
  captureAggregateEvent("waka_deletion_flow_started", { target_kind: "account", org_id: "team-b" });
  const aggregate = await sink.next();
  assert.equal(aggregate.options?.process_person_profile, false);
  assert.equal(aggregate.properties.$groups, undefined);
  assert.ok(!JSON.stringify(aggregate).includes("team-b"));
  captureProductEvent("unregistered" as never, actor);
  captureProductEvent("waka_turn_finished", {});
  process.env.POSTHOG_KEY = "";
  captureProductEvent("waka_turn_finished", actor, props);
  await sink.none();
});

test("product events have unique schemas, production callers and documented names", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { catalogs, productEvents } = await import("./product-events");
  const web = fileURLToPath(new URL("../../", import.meta.url));
  const docs = readFileSync(join(web, "../../docs/observability.md"), "utf8");
  const registered = new Set(Object.keys(productEvents));
  const schemas = catalogs.flatMap(catalog => Object.keys(catalog));
  assert.equal(registered.size, schemas.length, "a later schema must not shadow an earlier event");
  const used = new Set<string>();
  for (const directory of ["app", "components", "hooks", "agent", "lib"]) {
    const root = join(web, directory);
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!/\.[jt]sx?$/.test(file) || /\.test\.|fixture|analytics\/catalog\//.test(file)) continue;
      const text = readFileSync(join(root, file), "utf8");
      for (const [, name] of text.matchAll(/(?:captureProductEvent|trackProductEvent|captureAggregateEvent|captureConversion|\.capture)\(\s*["'](waka_[a-z0-9_]+)["']/g)) {
        assert.ok(docs.includes("| `" + name + "` |"), "missing event documentation for " + name);
        used.add(name);
      }
    }
  }
  for (const name of registered) {
    assert.ok(docs.includes("| `" + name + "` |"), name);
    assert.ok(used.has(name), "no event producer for " + name);
  }
});
