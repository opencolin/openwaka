import { captureProductEvents, ownProperties } from "../../lib/analytics/capture-fixture";
import { db, requireRow, sealChannelSecret, tables, whereSql } from "@waka/db";

import { eq, inArray, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

import type { RouteHandlerArgs } from "eve/channels";
import { slackContinuationToken, type SlackChannelState } from "eve/channels/slack";

import { invalidateSlackConnections, resolveSlackBotToken } from "../../lib/slack-connection";
import slack from "../channels/slack";
import { turnModel, type TurnModel } from "./model-selection";
import { slackModelFooter } from "./slack-follow";
import {
  currentSlackReply,
  trackSlackReply,
  finishSlackAgentSessionTurn,
  formatAgentSessionTitle,
  parseAgentSessionStoppedEvent,
  resumeSlackAgentSession,
  setSlackAgentSessionStatus,
  startSlackAgentSessionTurn,
  suspendSlackAgentSession,
  type SlackAgentSessionState,
} from "./slack-agent-session";
import { slackBudgetSelection } from "./batch-channel-controls";
import { checkSlackScheduledMember, slackSessionAddress } from "./slack-auth";
import { readCurrentSlackChannelHistory } from "./slack-channel-history";
import { createSlackMemberResolver, createSlackSenderResolver } from "./slack-member";
import {
  followsSlackThread,
  isSlackHelp,
  parseSlackChannelJoinMessage,
  reactToSlackMessage,
  SLACK_CHANNEL_JOIN_REACTION,
  slackHelp,
  slackTextControl,
  SLACK_FOLLOW_MS,
  SLACK_GREETING,
  SLACK_REFUSAL,
} from "./slack-follow";
import { isSlackRefusal, SLACK_EXTERNAL_NOTICE } from "./slack-refusal";
import { claimPublicSlackRefusal, hydrateSlackThreadCache, readSlackThreadCache, readWakaSlackPost, recordSlackInboundEvent, recordSlackOutboundMessage, recordWakaSlackEcho, recordWakaSlackPost } from "./slack-thread-cache";
import { slackWorkspace } from "./slack-room-fixture";
import { type MemberAuth } from "./tool-support";
import { fetchSlack, slackWebhookContext, verifySlackWebhook } from "./slack-webhook";

const orgId = randomUUID();
const otherOrg = randomUUID();
const userId = randomUUID();
const email = `${userId}@example.test`;
const teamId = "T" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
const appId = "ALOCAL";
const botToken = "xoxb-local";
const secret = "abcdef123456";

async function connect(organizationId = orgId, slackTeamId = teamId, slackAppId = appId, token = botToken) {
  const connection = await db.insert(tables.slackConnection).values({
      organizationId, slackTeamId, slackTeamName: "Local", appId: slackAppId, botUserId: "UBOT",
      botTokenSealed: sealChannelSecret(token),
    }).returning().then(([row]) => requireRow(row));
  invalidateSlackConnections();
  return connection;
}

before(async () => {
  process.env.SLACK_SIGNING_SECRET = ` ${secret} `;
  process.env.CHANNEL_SECRET_KEY = "slack-tests-local-encryption-key";
  await db.insert(tables.user).values({ id: userId, email, name: "Slack User", emailVerified: true });
  await db.insert(tables.organization).values([orgId, otherOrg].map((id) => ({ id, name: id, slug: id })));
});

after(async () => {
  await db.delete(tables.organization).where(inArray(tables.organization.id, [orgId, otherOrg]));
  await db.delete(tables.user).where(whereSql("user", { OR: [{ id: userId }, { email: { like: `slack-${teamId.toLowerCase()}-` + "%" } }] }));
  await db.$client.end();
});

test("Slack matches a verified email only inside the connection's team and rechecks membership on a cache hit", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const other = await db
    .insert(tables.member)
    .values({ id: randomUUID(), organizationId: otherOrg, userId, role: "member", createdAt: new Date(1) })
    .returning()
    .then(([row]) => requireRow(row));
  const own = await db
    .insert(tables.member)
    .values({ id: randomUUID(), organizationId: orgId, userId, role: "admin", createdAt: new Date(2) })
    .returning()
    .then(([row]) => requireRow(row));

  let now = 0;
  let address = email.toUpperCase();
  const request = t.mock.fn(async (input: Parameters<typeof import("eve/channels/slack").callSlackApi>[0]) => {
    assert.deepEqual(input, { botToken, operation: "users.info", body: { user: "USLACK" } });
    return { ok: true, user: { id: "USLACK", team_id: teamId, profile: { email: address } } };
  });
  const resolve = createSlackMemberResolver(request, () => now);
  assert.deepEqual(await resolve("USLACK", teamId), { orgId, userId, memberId: own.id });

  await db.delete(tables.member).where(eq(tables.member.id, own.id)).returning().then(([row]) => requireRow(row));
  const autoMember = await resolve("USLACK", teamId);
  assert.ok(autoMember);
  assert.notEqual(autoMember.userId, userId);
  assert.deepEqual(await db.query.member.findMany({ where: { userId } }), [other]);
  await db.insert(tables.member).values(own);
  assert.deepEqual(await resolve("USLACK", teamId), { orgId, userId, memberId: own.id });
  await db.update(tables.user).set({ emailVerified: false }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  assert.deepEqual(await resolve("USLACK", teamId), autoMember);
  assert.equal(request.mock.callCount(), 1);

  address = "no-account@example.test";
  now = 5 * 60_000;
  assert.deepEqual(await resolve("USLACK", teamId), autoMember);
  assert.equal(request.mock.callCount(), 2);
  assert.equal(await resolve("USLACK", "TEXTERNAL"), null);
});

test("Slack creates a regular member for an unknown email and reuses the cached profile", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const sender = "UNEW";
  const request = t.mock.fn(async () => ({
    ok: true, user: { id: sender, team_id: teamId, profile: { email: "unknown@example.test", real_name: " New Slack Member " } },
  }));
  const resolve = createSlackMemberResolver(request);
  assert.equal(await resolve(sender, teamId, false), null);
  const member = await resolve(sender, teamId);
  assert.ok(member);
  assert.equal(member.orgId, orgId);
  assert.deepEqual(await resolve(sender, teamId), member);
  assert.equal(request.mock.callCount(), 1);
  const stored = await db.query.member.findFirst({ where: { id: member.memberId }, with: { user: true } }).then(requireRow);
  const digest = createHash("sha256").update(`${teamId}:${sender}`).digest("hex").slice(0, 24);
  assert.equal(stored.role, "member");
  assert.equal(stored.user.email, `slack-${teamId.toLowerCase()}-${digest}@slack.invalid`);
  assert.equal(stored.user.emailVerified, false);
  assert.equal(stored.user.name, "New Slack Member");
  assert.equal(await checkSlackScheduledMember(orgId, member.userId, member.memberId), teamId);
  await db
    .update(tables.slackConnection)
    .set({ slackTeamId: "TDIFFERENT" })
    .where(eq(tables.slackConnection.id, connection.id))
    .returning()
    .then(([row]) => requireRow(row));
  await assert.rejects(checkSlackScheduledMember(orgId, member.userId, member.memberId), /slack_member_unavailable/);
});

test("Slack creates one user and membership for concurrent first messages", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const events = captureProductEvents(t);
  const sender = "UCONCURRENT";
  const resolve = createSlackMemberResolver(async () => ({
    ok: true, user: { id: sender, team_id: teamId },
  }));
  const results = await Promise.all(Array.from({ length: 8 }, () => resolve(sender, teamId)));
  const [member] = results;
  assert.ok(member);
  assert.deepEqual(results, Array(8).fill(member));
  const joined = await events.next();
  assert.deepEqual([joined.event, joined.distinct_id], ["waka_channel_member_joined", member.userId]);
  assert.deepEqual(ownProperties(joined), { product: "waka", source: "slack", org_id: orgId, channel: "slack", account_kind: "placeholder" });
  await events.none();
  const stored = await db.query.user.findFirst({ where: { id: member.userId }, with: { members: true } }).then(requireRow);
  assert.equal(stored.name, "Slack user");
  assert.equal(stored.members.length, 1);
});

test("Slack uses the display name when the profile has no email or real name", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const member = await createSlackMemberResolver(async () => ({
    ok: true, user: { id: "UNOEMAIL", team_id: teamId, profile: { display_name: "Slack Display Name" } },
  }))("UNOEMAIL", teamId);
  assert.ok(member);
  const user = await db.query.user.findFirst({ where: { id: member.userId } }).then(requireRow);
  assert.equal(user.name, "Slack Display Name");
  assert.match(user.email, /@slack\.invalid$/);
});

test("Slack rejects bots, deleted users, strangers and senders in a different workspace", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const before = await db.$count(tables.member, eq(tables.member.organizationId, orgId));
  for (const [sender, flags] of Object.entries({
    UBOT: { is_bot: true },
    UDELETED: { deleted: true },
    USTRANGER: { is_stranger: true },
    UEXTERNAL: { team_id: "TEXTERNAL" },
  })) {
    const request = t.mock.fn(async () => ({
      ok: true, user: { id: sender, team_id: teamId, profile: { email }, ...flags },
    }));
    const resolve = createSlackMemberResolver(request);
    assert.equal(await resolve(sender, teamId), null);
    assert.equal(await resolve(sender, teamId), null);
    assert.equal(request.mock.callCount(), 1);
  }
  assert.equal(await db.$count(tables.member, eq(tables.member.organizationId, orgId)), before);
});

test("Slack refuses single- and multi-channel guests without creating or reusing a member", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const count = () => db.$count(tables.member, eq(tables.member.organizationId, orgId));
  const before = await count();
  for (const [sender, flags] of Object.entries({
    USINGLE: { is_restricted: true, is_ultra_restricted: true },
    UMULTI: { is_restricted: true, is_ultra_restricted: false },
  })) {
    const request = t.mock.fn(async () => ({
      ok: true, user: { id: sender, team_id: teamId, profile: { email: `${sender}@example.test` }, ...flags },
    }));
    const resolveSender = createSlackSenderResolver(request);
    assert.deepEqual(await resolveSender(sender, teamId), { guest: true });
    assert.equal(await createSlackMemberResolver(request)(sender, teamId), null);
    assert.equal(await resolveSender(sender, teamId, true, true), null);
  }
  assert.equal(await count(), before);

  // A member created for someone before they became a guest (or before this rule) is no longer used.
  let now = 0;
  let restricted = false;
  const request = async () => ({ ok: true, user: { id: "UDEMOTED", team_id: teamId, is_restricted: restricted, profile: { email: "demoted@example.test" } } });
  const resolve = createSlackMemberResolver(request, () => now);
  const earlier = await resolve("UDEMOTED", teamId);
  assert.ok(earlier);
  restricted = true;
  assert.deepEqual(await resolve("UDEMOTED", teamId), earlier, "the cached profile is used for five minutes");
  now = 5 * 60_000;
  assert.equal(await resolve("UDEMOTED", teamId), null);
  assert.equal(await count(), before + 1);
});

test("Slack lets a guest whose verified email matches a team account act as that account", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  // The first test leaves the account on the team, unverified.
  const own = await db.query.member.findFirst({ where: { organizationId: orgId, userId } }).then(requireRow);
  await db.update(tables.user).set({ emailVerified: true }).where(eq(tables.user.id, userId));
  t.after(async () => { await db.update(tables.user).set({ emailVerified: false }).where(eq(tables.user.id, userId)); });
  const resolve = createSlackSenderResolver(async () => ({
    ok: true, user: { id: "UGUESTACCOUNT", team_id: teamId, is_restricted: true, profile: { email } },
  }));
  assert.deepEqual(await resolve("UGUESTACCOUNT", teamId), { member: { orgId, userId, memberId: own.id } });
});

test("Slack refuses mentions privately until the team is targeted, then publicly once without following", async (t) => {
  t.mock.property(process, "env", { ...process.env, FLAGS: "", WAKA_FLAG_SLACK_EXTERNAL_UX: otherOrg });
  const connection = await connect();
  t.after(async () => {
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row));
    await db.update(tables.organization).set({ replyLanguage: null }).where(eq(tables.organization.id, orgId));
  });
  await db.update(tables.organization).set({ replyLanguage: "pt-BR" }).where(eq(tables.organization.id, orgId));
  const before = await db.$count(tables.member, eq(tables.member.organizationId, orgId));
  const sent: [string, Record<string, string>][] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const operation = String(input instanceof Request ? input.url : input).replace("https://slack.com/api/", "");
    const raw = String(init?.body ?? "");
    const fields = raw.startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    if (operation === "users.info") {
      if (fields.user === "UOUTSIDE") return Response.json({ ok: true, user: { id: fields.user, team_id: "TOUTSIDE" } });
      return Response.json({ ok: true, user: { id: fields.user, team_id: teamId, is_restricted: true, is_ultra_restricted: fields.user === "USINGLEDM", profile: {} } });
    }
    sent.push([operation, fields]);
    return Response.json({ ok: true, channel: fields.channel, ts: slackTs(Date.now(), sent.length), message_ts: slackTs(Date.now(), sent.length) });
  });
  const pending: Promise<unknown>[] = [];
  // Eve binds the session operations up front; a refused sender must never use them.
  const guestArgs = {
    ...args,
    from: () => ({ send: never, respond: never, cancel: never }),
    waitUntil: (promise: Promise<unknown>) => { pending.push(promise); },
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  const deliver = async (event: object) => {
    const authorizations = [{ team_id: teamId, user_id: "UBOT", is_bot: true }];
    assert.equal((await slackPostRoute.handler(slackRequest(eventBody(event, { event_id: randomUUID(), authorizations }), { signedWith: secret }), guestArgs)).status, 200);
    await Promise.all(pending.splice(0));
  };
  const root = slackTs(Date.now() - 2_000);
  const mention = { type: "app_mention", team: teamId, channel: "CGUEST", text: "<@UBOT> hello" };
  await deliver({ ...mention, user: "UOUTSIDE", ts: root });
  await deliver({ ...mention, user: "UMULTIDM", ts: slackTs(Date.now() - 1_000), thread_ts: root });
  const legacy = sent.filter(([operation]) => operation === "chat.postMessage" || operation === "chat.postEphemeral");
  assert.deepEqual(legacy.map(([operation, fields]) => [operation, fields.channel, fields.text, fields.user]), [
    ["chat.postEphemeral", "CGUEST", "A Waka não pode responder a esta conta do Slack.", "UOUTSIDE"],
    ["chat.postEphemeral", "CGUEST", SLACK_REFUSAL.guest["pt-BR"], "UMULTIDM"],
  ]);
  sent.length = 0;

  // The private refusals above must not consume the first public notice for this thread.
  process.env.WAKA_FLAG_SLACK_EXTERNAL_UX = orgId;
  await deliver({ type: "message", channel_type: "im", team: teamId, user: "USINGLEDM", channel: "DGUEST", ts: slackTs(Date.now(), 1), text: "hello" });
  await deliver({ ...mention, user: "UOUTSIDE", ts: slackTs(Date.now(), 8), thread_ts: root });
  await deliver({ ...mention, user: "UOUTSIDE", ts: slackTs(Date.now(), 9), thread_ts: root });
  await deliver({ ...mention, user: "UMULTIDM", ts: slackTs(Date.now(), 10), thread_ts: root });
  const next = slackTs(Date.now(), 11);
  await deliver({ ...mention, user: "UMULTIDM", ts: next });
  const text = SLACK_REFUSAL.guest["pt-BR"];
  const external = SLACK_REFUSAL.unknown["pt-BR"];
  const replies = sent.filter(([operation]) => operation === "chat.postMessage" || operation === "chat.postEphemeral");
  assert.deepEqual(replies.map(([operation, fields]) => [operation, fields.channel, fields.text, fields.user]), [
    ["chat.postMessage", "DGUEST", text, undefined],
    ["chat.postMessage", "CGUEST", external, undefined],
    ["chat.postEphemeral", "CGUEST", external, "UOUTSIDE"],
    ["chat.postEphemeral", "CGUEST", text, "UMULTIDM"],
    ["chat.postMessage", "CGUEST", text, undefined],
  ]);
  assert.deepEqual(replies.slice(1, 4).map(([, fields]) => fields.thread_ts), [root, root, root]);
  assert.equal(await followsSlackThread(connection, "CGUEST", root), false);
  assert.equal(await followsSlackThread(connection, "CGUEST", next), false);
  const echo = external.replace("https://openwaka.com/channels", "<https://openwaka.com/channels>")
    .replace("https://openwaka.com.", "<https://openwaka.com/|https://openwaka.com>.");
  await deliver({ type: "message", channel: "CGUEST", user: "UBOT", app_id: appId, ts: slackTs(Date.now(), 12), thread_ts: root, text: echo });
  assert.equal(await followsSlackThread(connection, "CGUEST", root), false);
  assert.equal(await db.$count(tables.member, eq(tables.member.organizationId, orgId)), before);
});

test("Slack refusal cooldown is atomic, lasts ten minutes and is scoped to the organization, channel and thread", async () => {
  const claim = () => claimPublicSlackRefusal(orgId, "CCOOLDOWN", "123.456");
  assert.equal(await claim(), true);
  const where = { keyPrefix: "openwaka:slack-ext-refusal:" + orgId, cacheKey: "CCOOLDOWN:123.456" };
  const row = await db.query.chatStateCache.findFirst({ where });
  assert.equal(row!.expiresAt!.getTime() - row!.updatedAt.getTime(), 10 * 60_000);
  assert.equal(await claim(), false);
  assert.deepEqual(await db.query.chatStateCache.findFirst({ where }), row);
  assert.equal(await claimPublicSlackRefusal(orgId, "CCOOLDOWN", "123.457"), true);
  assert.equal(await claimPublicSlackRefusal(orgId, "COTHER", "123.456"), true);
  assert.equal(await claimPublicSlackRefusal(otherOrg, "CCOOLDOWN", "123.456"), true);
  await db.execute(sql`UPDATE chat_state_cache SET expires_at = now()
    WHERE key_prefix = ${where.keyPrefix} AND cache_key = ${where.cacheKey}`);
  assert.equal((await Promise.all([claim(), claim(), claim()])).filter(Boolean).length, 1);
  assert.equal(await claim(), false);
});

test("Slack greetings, guest refusals and external access directions agree in every language", () => {
  const teamOnly = {
    en: "team members only",
    zh: "仅响应本团队成员",
    "pt-BR": "apenas a membros da equipe",
    de: "derzeit nur Teammitgliedern",
  };
  const guestEmail = {
    en: /verified Waka team account.*same email/i,
    zh: /同邮箱.*已验证.*Waka 团队账号/,
    "pt-BR": /conta de equipe verificada na Waka.*mesmo e-mail/i,
    de: /verifiziertes Waka-Teamkonto.*derselben E-Mail-Adresse/i,
  };
  for (const locale of ["en", "zh", "pt-BR", "de"] as const) {
    const greeting = SLACK_GREETING[locale];
    const bullets = greeting.split("\n").filter((line) => line.startsWith("• "));
    assert.equal(bullets.length, 6, locale);
    assert.match(greeting, /@Waka/, locale);
    assert.match(greeting, /`help`/, locale);
    assert.doesNotMatch(greeting, /\b7\b|7 days|7 天|7 dias|7 Tage/i, locale);
    assert.doesNotMatch(greeting, /guests?|访客|convidados|Gäste/i, locale);
    assert.doesNotMatch(greeting, /don't need to mention|不用 @|não precisa me mencionar|admin|管理员|administrador/i, locale);
    if (locale !== "en") assert.doesNotMatch(greeting, /\bcoworker\b/i, locale);

    assert.ok(isSlackRefusal(SLACK_REFUSAL.guest[locale]), locale);
    assert.match(SLACK_REFUSAL.guest[locale], guestEmail[locale], locale);
    assert.doesNotMatch(SLACK_REFUSAL.guest[locale], /can't use Waka yet|暂时不能使用|ainda não podem usar|noch nicht nutzen/i, locale);

    const text = SLACK_REFUSAL.unknown[locale];
    assert.ok(isSlackRefusal(SLACK_REFUSAL.legacy[locale]));
    assert.ok(isSlackRefusal(text));
    assert.ok(text.includes(teamOnly[locale]), locale);
    assert.match(text, /admin|管理员/i, locale);
    assert.match(text, /https:\/\/openwaka\.com\/channels.+https:\/\/openwaka\.com[. 。]/, locale);
    assert.doesNotMatch(text, /email|邮箱|e-mail/i, locale);
  }
});

test("Slack resolves a distinct token per workspace and fails closed without a known workspace", async (t) => {
  const first = await connect();
  const second = await connect(otherOrg, "TSECOND", appId, "xoxb-second");
  t.after(async () => { await db.delete(tables.slackConnection).where(inArray(tables.slackConnection.id, [first.id, second.id])); });
  assert.equal(await resolveSlackBotToken({ teamId }), botToken);
  assert.equal(await resolveSlackBotToken({ teamId: "TSECOND" }), "xoxb-second");
  await assert.rejects(resolveSlackBotToken({ teamId: "TUNKNOWN" }), /slack_not_configured/);
  await assert.rejects(resolveSlackBotToken({}), /slack_not_configured/);
});

test("Slack accepts incoming attachments up to 100 MiB without restricting media types", () => {
  assert.partialDeepStrictEqual(slack, { adapter: { uploadPolicy: { maxBytes: 100 * 1024 * 1024, allowedMediaTypes: "*" } } });
});

const route = slack.routes.find((entry) => entry.method === "POST");
assert.ok(route && route.transport !== "websocket");
const slackPostRoute = route;
const never = () => assert.fail("This Slack payload must not dispatch a session");
const args = { from: never, resolveSession: never, waitUntil: never } as unknown as RouteHandlerArgs<SlackChannelState>;

function slackRequest(body: string, options: { contentType?: string; signedWith?: string; timestamp?: number; retry?: number } = {}) {
  const { contentType = "application/json", signedWith, timestamp = Math.floor(Date.now() / 1_000), retry } = options;
  const headers: Record<string, string> = { "content-type": contentType };
  if (retry !== undefined) headers["x-slack-retry-num"] = String(retry);
  if (signedWith) {
    headers["x-slack-request-timestamp"] = String(timestamp);
    headers["x-slack-signature"] = "v0=" + createHmac("sha256", signedWith).update(`v0:${timestamp}:${body}`).digest("hex");
  }
  return new Request("http://localhost/eve/v1/slack", { method: "POST", body, headers });
}

async function post(body: string, options?: Parameters<typeof slackRequest>[1]) {
  const tasks: Promise<unknown>[] = [];
  const response = await slackPostRoute.handler(slackRequest(body, options), { ...args, waitUntil: task => { tasks.push(task); } });
  await Promise.all(tasks);
  return response;
}

function eventBody(event: object, overrides: object = {}) {
  return JSON.stringify({ type: "event_callback", api_app_id: appId, team_id: teamId, event, ...overrides });
}

test("Slack echoes only signed URL verification challenges before a team connects", async () => {
  const body = JSON.stringify({ type: "url_verification", challenge: "slack-challenge" });
  assert.equal((await post(body)).status, 401);
  assert.equal((await post(body, { signedWith: "forged" })).status, 401);
  const response = await post(body, { signedWith: secret });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "slack-challenge");
});

test("Slack verifies JSON and form payloads against the deployment signing secret", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const body = eventBody({ type: "team_join" });
  assert.equal((await post(body, { signedWith: secret })).status, 200);
  assert.equal((await post(body)).status, 401);
  assert.equal((await post(body, { signedWith: "forged" })).status, 401);
  assert.equal((await post(body, { signedWith: secret, timestamp: Math.floor(Date.now() / 1_000) - 301 })).status, 401);

  const formBody = new URLSearchParams({ payload: JSON.stringify({ type: "block_actions", api_app_id: appId, team: { id: teamId }, actions: [] }) }).toString();
  const options = { contentType: "application/x-www-form-urlencoded", signedWith: secret };
  assert.equal((await post(formBody, options)).status, 200);
  assert.equal((await post(formBody, { ...options, signedWith: "forged" })).status, 401);
});

test("Slack acknowledges signed messages and interactions without a matching installation", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const fetch = t.mock.method(globalThis, "fetch", never);
  const message = { type: "app_mention", user: "USLACK", channel: "CLOCAL", ts: "1796000010.000001", text: "<@UBOT> hello" };
  const unconnected = eventBody(message, { team_id: "TUNKNOWN" });
  const wrongApp = eventBody(message, { api_app_id: "AUNKNOWN" });
  const interaction = new URLSearchParams({ payload: JSON.stringify({
    type: "block_actions", api_app_id: "AUNKNOWN", team: { id: teamId }, user: { id: "USLACK" },
    channel: { id: "CLOCAL" }, message: { ts: message.ts }, actions: [{ action_id: "approve", value: "yes" }],
  }) }).toString();

  for (const [body, contentType] of [
    [unconnected, "application/json"], [wrongApp, "application/json"], [interaction, "application/x-www-form-urlencoded"],
  ]) {
    const options = { signedWith: secret, contentType };
    await slackWebhookContext.run({}, async () => {
      assert.equal(await verifySlackWebhook(slackRequest(body, options), body), true);
      assert.equal(slackWebhookContext.getStore()?.connection, undefined);
    });
    // The route's test args fail if Eve tries to open a session or schedule a turn.
    assert.equal((await post(body, options)).status, 200);
  }
  assert.equal(await verifySlackWebhook(slackRequest(unconnected, { signedWith: "forged" }), unconnected), false);
  assert.equal((await post(unconnected, { signedWith: "forged" })).status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Slack deletes a connection only for a signed uninstall or revocation of its bot", async () => {
  const connection = await connect();
  const exists = () => db.query.slackConnection.findFirst({ where: { id: connection.id }, columns: { id: true } }).then((row) => row ?? null);
  const uninstall = eventBody({ type: "app_uninstalled" });
  assert.equal((await post(uninstall, { signedWith: "forged" })).status, 401);
  assert.ok(await exists());
  await post(eventBody({ type: "tokens_revoked", tokens: { bot: ["UOTHER"], oauth: ["UBOT"] } }), { signedWith: secret });
  assert.ok(await exists());
  assert.equal((await post(eventBody({ type: "tokens_revoked", tokens: { bot: ["UBOT"] } }), { signedWith: secret })).status, 200);
  assert.equal(await exists(), null);
  const reinstalled = await connect();
  const ts = slackTs(Date.now());
  await hydrateSlackThreadCache(reinstalled.id, "CTEST", ts, [{ ts, text: "cached" }], true);
  await recordWakaSlackPost(reinstalled.id, "CTEST", ts, ts);
  assert.ok(await readWakaSlackPost(reinstalled.id, "CTEST", ts));
  assert.equal((await post(uninstall, { signedWith: secret })).status, 200);
  assert.equal(await readWakaSlackPost(reinstalled.id, "CTEST", ts), null);
  assert.equal(await readSlackThreadCache(reinstalled.id, "CTEST", ts), null);
  assert.equal(await db.query.slackConnection.findFirst({ where: { id: reinstalled.id } }).then((row) => row ?? null), null);
});

test("Slack removes a revoked outbound credential without removing a replacement saved during the call", async (t) => {
  const first = await connect();
  await resolveSlackBotToken({ teamId });
  const apiUrl = "https://slack.com/api/chat.postMessage";
  const init = { headers: { authorization: `Bearer ${botToken}` } };
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    await db
      .update(tables.slackConnection)
      .set({ botTokenSealed: sealChannelSecret("xoxb-new") })
      .where(eq(tables.slackConnection.id, first.id))
      .returning()
      .then(([row]) => requireRow(row));
    invalidateSlackConnections();
    return Response.json({ ok: false, error: "account_inactive" });
  });
  await fetchSlack(apiUrl, init);
  assert.equal(await resolveSlackBotToken({ teamId }), "xoxb-new");
  fetch.mock.mockImplementation(async () => Response.json({ ok: false, error: "invalid_auth" }));
  await fetchSlack(apiUrl, { headers: { authorization: "Bearer xoxb-new" } });
  await assert.rejects(resolveSlackBotToken({ teamId }), /slack_not_configured/);
});

/** A Slack ts for an instant: seconds, then a sequence suffix. */
const slackTs = (ms: number, sequence = 1) => `${Math.floor(ms / 1_000)}.${String(sequence).padStart(6, "0")}`;

test("Slack follows a thread for 7 days after Waka's latest post there, whoever else writes", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const now = Date.now();
  const identity = { botUserId: "UBOT", appId };
  const root = slackTs(now - 8 * 86_400_000);
  // Only people wrote in this thread.
  await recordSlackInboundEvent(connection, { type: "event_callback", event: { type: "message", channel: "CFOLLOW", user: "UPERSON", ts: root, text: "hi" } });
  assert.equal(await followsSlackThread(connection, "CFOLLOW", root), false);
  // Waka's reply 8 days ago no longer counts; another app's bot never does.
  await recordSlackOutboundMessage(connection.id, identity, "chat.postMessage", { channel: "CFOLLOW", thread_ts: root, text: "old" }, { ok: true, ts: slackTs(now - 8 * 86_400_000, 2) });
  await recordSlackInboundEvent(connection, { type: "event_callback", event: { type: "message", subtype: "bot_message", channel: "CFOLLOW", bot_id: "BOTHER", app_id: "AOTHER", thread_ts: root, ts: slackTs(now - 60_000, 3), text: "other bot" } });
  assert.equal(await followsSlackThread(connection, "CFOLLOW", root), false);
  // A post within the window, recorded either from Waka's own call or from Slack's echo of it, starts following.
  await recordSlackInboundEvent(connection, { type: "event_callback", event: { type: "message", channel: "CFOLLOW", user: "UBOT", bot_id: "BWAKA", app_id: appId, thread_ts: root, ts: slackTs(now - SLACK_FOLLOW_MS + 60_000, 4), text: "scheduled result" } });
  // A new access notice in Slack's history must neither cancel nor extend the normal reply's window.
  await hydrateSlackThreadCache(connection.id, "CFOLLOW", root, [
    { ts: slackTs(now, 5), thread_ts: root, user: "UBOT", text: SLACK_REFUSAL.unknown.zh },
  ], true);
  assert.equal(await followsSlackThread(connection, "CFOLLOW", root, now), true);
  assert.equal(await followsSlackThread(connection, "CFOLLOW", root, now + 2 * 60_000), false);
  assert.equal(await followsSlackThread(connection, "COTHER", root), false);
});

test("Slack greets a channel Waka joins once, in the team's reply language, and follows the greeting's thread", async (t) => {
  const connection = await connect();
  t.after(async () => {
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row));
    await db.update(tables.organization).set({ replyLanguage: null }).where(eq(tables.organization.id, orgId));
  });
  const posts: Record<string, string>[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    assert.equal(url, "https://slack.com/api/chat.postMessage");
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body)));
    const ts = slackTs(Date.now(), posts.length + 1);
    posts.push({ ...fields, ts });
    return Response.json({ ok: true, channel: fields.channel, ts, message: { text: fields.text, user: "UBOT", app_id: appId } });
  });
  const joined = (user: string, channel: string, channelType: string) =>
    eventBody({ type: "member_joined_channel", user, channel, channel_type: channelType, team: teamId }, { event_id: randomUUID() });

  await db.update(tables.organization).set({ replyLanguage: "zh" }).where(eq(tables.organization.id, orgId));
  const body = joined("UBOT", "CGREET", "C");
  assert.equal((await post(body, { signedWith: secret })).status, 200);
  assert.deepEqual(posts.map((fields) => [fields.channel, fields.text]), [["CGREET", SLACK_GREETING.zh]]);
  // Slack's redelivery of the same event, another member joining and a forged event post nothing.
  assert.equal((await post(body, { signedWith: secret, retry: 1 })).status, 200);
  assert.equal((await post(joined("UPERSON", "CGREET", "C"), { signedWith: secret })).status, 200);
  assert.equal((await post(joined("UBOT", "CFORGED", "C"), { signedWith: "forged" })).status, 401);
  assert.equal(posts.length, 1);
  assert.ok(await followsSlackThread(connection, "CGREET", posts[0]!.ts!));

  await db.update(tables.organization).set({ replyLanguage: null }).where(eq(tables.organization.id, orgId));
  assert.equal((await post(joined("UBOT", "GPRIVATE", "G"), { signedWith: secret })).status, 200);
  assert.deepEqual(posts.slice(1).map((fields) => [fields.channel, fields.text]), [["GPRIVATE", SLACK_GREETING.en]]);
});

test("Slack channel greeting lists active team tools only in verified internal channels when team accounts are enabled", async (t) => {
  const previousKey = process.env.OOMOL_PERSONAL_API_KEY;
  process.env.OOMOL_PERSONAL_API_KEY = "test-key";
  const connection = await connect();
  const userId = randomUUID();
  const memberId = randomUUID();
  await db.insert(tables.user).values({ id: userId, name: "Owner", email: `${userId}@example.com`, emailVerified: true });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "owner" });
  await db.insert(tables.connection).values([
    {
      organizationId: orgId,
      provider: "shopify",
      accountLabel: "Team Store",
      connectedByUserId: userId,
      connectedAccountId: "ca-slack-shopify",
      providerConfigId: "pc-shopify",
      remoteUserId: orgId,
      remoteProjectId: "proj",
      status: "active",
    },
    {
      organizationId: orgId,
      provider: "gmail",
      accountLabel: "Private Mail",
      ownerMemberId: memberId,
      connectedByUserId: userId,
      connectedAccountId: "ca-slack-gmail",
      providerConfigId: "pc-gmail",
      remoteUserId: userId,
      remoteProjectId: "proj",
      status: "active",
    },
  ]);
  await db.insert(tables.mcpServer).values({
    organizationId: orgId,
    name: "Ops MCP",
    url: "https://mcp.example.test/ops",
    enabled: true,
  });
  await db.update(tables.organization).set({ replyLanguage: "en" }).where(eq(tables.organization.id, orgId));
  t.after(async () => {
    if (previousKey === undefined) delete process.env.OOMOL_PERSONAL_API_KEY;
    else process.env.OOMOL_PERSONAL_API_KEY = previousKey;
    await db.delete(tables.connection).where(eq(tables.connection.organizationId, orgId));
    await db.delete(tables.mcpServer).where(eq(tables.mcpServer.organizationId, orgId));
    await db.delete(tables.member).where(eq(tables.member.id, memberId));
    await db.delete(tables.user).where(eq(tables.user.id, userId));
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
    await db.update(tables.organization).set({ replyLanguage: null }).where(eq(tables.organization.id, orgId));
    invalidateSlackConnections();
  });

  const posts: Record<string, string>[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    if (url.pathname === "/api/conversations.info") {
      const channel = fields.channel ?? url.searchParams.get("channel") ?? "";
      if (channel === "CEXT") {
        return Response.json({ ok: true, channel: { id: channel, is_channel: true, is_private: false, is_shared: true, is_ext_shared: true } });
      }
      return Response.json({ ok: true, channel: { id: channel, is_channel: true, is_private: false, is_shared: false, is_ext_shared: false } });
    }
    if (url.pathname === "/api/conversations.members") {
      return Response.json({ ok: true, members: ["UBOT", "UINTERNAL"] });
    }
    if (url.pathname === "/api/users.list") {
      return Response.json({
        ok: true,
        members: [{ id: "UINTERNAL", team_id: teamId, deleted: false, is_bot: false, is_restricted: false, is_ultra_restricted: false }],
      });
    }
    assert.equal(url.pathname, "/api/chat.postMessage");
    const ts = slackTs(Date.now(), posts.length + 1);
    posts.push({ ...fields, ts });
    return Response.json({ ok: true, channel: fields.channel, ts, message: { text: fields.text, user: "UBOT", app_id: appId } });
  });
  const joined = (channel: string) =>
    eventBody({ type: "member_joined_channel", user: "UBOT", channel, channel_type: "C", team: teamId }, { event_id: randomUUID() });

  // Verified internal channel includes active team connector + MCP, never personal account.
  assert.equal((await post(joined("CINT"), { signedWith: secret })).status, 200);
  const internalText = posts.at(-1)?.text ?? "";
  assert.match(internalText, /Already connected for your team: Shopify \(Team Store\), Ops MCP/);
  assert.doesNotMatch(internalText, /Private Mail/);

  // External Slack Connect channel omits connected team tools.
  assert.equal((await post(joined("CEXT"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING.en);

  // Turning off allowTeamAccountsInChannels omits connected team tools immediately without waiting for the 60s connection cache to expire.
  await db.update(tables.slackConnection).set({ allowTeamAccountsInChannels: false }).where(eq(tables.slackConnection.id, connection.id));
  assert.equal((await post(joined("COFF"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING.en);
});

test("Slack channel greeting falls back from Auto reply language to inviter, then owner/admin, then English without creating members", async (t) => {
  const fallbackOrg = randomUUID();
  const fallbackTeam = "T" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  const inviterId = randomUUID();
  const ownerId = randomUUID();
  const adminId = randomUUID();
  const inviterEmail = `${inviterId}@example.test`;
  await db.insert(tables.organization).values({ id: fallbackOrg, name: fallbackOrg, slug: fallbackOrg, replyLanguage: "de" });
  await db.insert(tables.user).values([
    { id: inviterId, email: inviterEmail, name: "Inviter", emailVerified: true, locale: "zh" },
    { id: ownerId, email: `${ownerId}@example.test`, name: "Owner", emailVerified: true, locale: "pt-BR" },
    { id: adminId, email: `${adminId}@example.test`, name: "Admin", emailVerified: true, locale: "de" },
  ]);
  await db.insert(tables.member).values([
    { id: randomUUID(), organizationId: fallbackOrg, userId: adminId, role: "admin", createdAt: new Date(1) },
    { id: randomUUID(), organizationId: fallbackOrg, userId: ownerId, role: "owner", createdAt: new Date(2) },
    { id: randomUUID(), organizationId: fallbackOrg, userId: inviterId, role: "member", createdAt: new Date(3) },
  ]);
  const connection = await connect(fallbackOrg, fallbackTeam, "AFALLBACK", "xoxb-fallback");
  t.after(async () => {
    await db.delete(tables.organization).where(eq(tables.organization.id, fallbackOrg));
    await db.delete(tables.user).where(inArray(tables.user.id, [inviterId, ownerId, adminId]));
    await db.delete(tables.user).where(whereSql("user", { email: { like: `slack-${fallbackTeam.toLowerCase()}-` + "%" } }));
    invalidateSlackConnections();
  });

  const posts: Record<string, string>[] = [];
  let userLookups = 0;
  let failUserInfo = false;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    if (url.pathname === "/api/users.info") {
      userLookups++;
      if (failUserInfo) return Response.json({ ok: false, error: "internal_error" });
      if (fields.user === "UINVITER") {
        return Response.json({ ok: true, user: { id: "UINVITER", team_id: fallbackTeam, is_restricted: false, profile: { email: inviterEmail } } });
      }
      return Response.json({ ok: true, user: { id: fields.user, team_id: fallbackTeam, is_restricted: false, profile: {} } });
    }
    assert.equal(url.pathname, "/api/chat.postMessage");
    const ts = slackTs(Date.now(), posts.length + 1);
    posts.push({ ...fields, ts });
    return Response.json({ ok: true, channel: fields.channel, ts, message: { text: fields.text, user: "UBOT", app_id: "AFALLBACK" } });
  });
  const joined = (channel: string, inviter?: string) =>
    eventBody(
      { type: "member_joined_channel", user: "UBOT", ...(inviter ? { inviter } : {}), channel, channel_type: "C", team: fallbackTeam },
      { event_id: randomUUID(), api_app_id: "AFALLBACK", team_id: fallbackTeam },
    );

  // 1. Explicit team replyLanguage wins without hitting Slack users.info.
  assert.equal((await post(joined("CEXP", "UINVITER"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING.de);
  assert.equal(userLookups, 0);

  // 2. Auto replyLanguage follows the inviter's account locale.
  await db.update(tables.organization).set({ replyLanguage: null }).where(eq(tables.organization.id, fallbackOrg));
  assert.equal((await post(joined("CINV", "UINVITER"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING.zh);
  assert.equal(userLookups, 1);

  // 3. Unknown Slack inviter creates no Slack-only member and falls back to owner over earlier admin.
  assert.equal((await post(joined("COWN", "UNONE"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING["pt-BR"]);
  assert.equal((await db.query.member.findMany({ where: { organizationId: fallbackOrg } })).length, 3);

  // 4. Failed users.info lookup still greets using owner/admin fallback.
  failUserInfo = true;
  await db.update(tables.user).set({ locale: null }).where(eq(tables.user.id, ownerId));
  assert.equal((await post(joined("CADM", "UERR"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING.de);
  failUserInfo = false;

  // 5. When neither inviter nor owner/admin has a locale, fall back to English.
  await db.update(tables.user).set({ locale: null }).where(eq(tables.user.id, adminId));
  assert.equal((await post(joined("CDEF"), { signedWith: secret })).status, 200);
  assert.equal(posts.at(-1)?.text, SLACK_GREETING.en);
  assert.ok(connection.id);
});

test("Slack reacts with :wave: when another member joins a public or private channel, skipping bots, retries, DMs and paused external rooms", async (t) => {
  const connection = await connect();
  t.after(async () => {
    await db.delete(tables.slackChannelPolicy).where(eq(tables.slackChannelPolicy.organizationId, orgId));
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row));
  });

  const reactions: Record<string, string>[] = [];
  const warnings: unknown[][] = [];
  t.mock.method(console, "warn", (...items: unknown[]) => { warnings.push(items); });
  let reactionOutcome: { ok: boolean; error?: string } = { ok: true };
  let externalChannel = false;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    if (url.pathname === "/api/conversations.info") {
      return Response.json({ ok: true, channel: { id: fields.channel, is_channel: true, is_shared: externalChannel, is_ext_shared: externalChannel } });
    }
    if (url.pathname === "/api/reactions.add") {
      reactions.push(fields);
      return Response.json(reactionOutcome);
    }
    assert.fail(`Unexpected Slack API call: ${url.pathname}`);
  });

  const pending: Promise<unknown>[] = [];
  const reactArgs = {
    ...args,
    waitUntil: (promise: Promise<unknown>) => { pending.push(promise); },
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  const sendJoin = async (event: object, options: { signedWith?: string; retry?: number } = { signedWith: secret }) => {
    const response = await slackPostRoute.handler(
      slackRequest(eventBody({ type: "message", ...event }, { event_id: randomUUID() }), options),
      reactArgs,
    );
    await Promise.all(pending.splice(0));
    return response;
  };

  // Unit checks for payload parsing.
  assert.deepEqual(
    parseSlackChannelJoinMessage({ botUserId: "UBOT" }, { type: "event_callback", event: { type: "message", subtype: "channel_join", channel: "CPUB", ts: "1700.1", user: "U1" } }),
    { channel: "CPUB", ts: "1700.1" },
  );
  assert.equal(
    parseSlackChannelJoinMessage({ botUserId: "UBOT" }, { type: "event_callback", event: { type: "message", subtype: "channel_join", channel: "DDM", ts: "1700.1", user: "U1" } }),
    null,
  );

  // Public channel_join and private group_join both add :wave:, without starting thread follow or caching the system message.
  const pubTs = slackTs(Date.now(), 1);
  const privTs = slackTs(Date.now(), 2);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "UJOIN1", ts: pubTs })).status, 200);
  assert.equal((await sendJoin({ subtype: "group_join", channel: "GPRIV", channel_type: "group", user: "UJOIN2", ts: privTs })).status, 200);
  assert.deepEqual(reactions, [
    { channel: "CPUB", timestamp: pubTs, name: SLACK_CHANNEL_JOIN_REACTION },
    { channel: "GPRIV", timestamp: privTs, name: SLACK_CHANNEL_JOIN_REACTION },
  ]);
  assert.equal(await followsSlackThread(connection, "CPUB", pubTs), false);
  assert.equal(await readSlackThreadCache(connection.id, "CPUB", pubTs), null);

  // Skipped cases: Waka itself, Slackbot, bots/apps, DMs, MPIMs, retries, and forged signatures.
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "UBOT", ts: slackTs(Date.now(), 3) })).status, 200);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "USLACKBOT", ts: slackTs(Date.now(), 4) })).status, 200);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "UOTHERBOT", bot_id: "B99", ts: slackTs(Date.now(), 5) })).status, 200);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "UAPPBOT", app_id: "A99", ts: slackTs(Date.now(), 6) })).status, 200);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "DDM1", channel_type: "im", user: "UJOIN1", ts: slackTs(Date.now(), 7) })).status, 200);
  assert.equal((await sendJoin({ subtype: "group_join", channel: "GMPIM", channel_type: "mpim", user: "UJOIN1", ts: slackTs(Date.now(), 8) })).status, 200);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "UJOIN1", ts: pubTs }, { signedWith: secret, retry: 1 })).status, 200);
  assert.equal((await sendJoin({ subtype: "channel_join", channel: "CPUB", channel_type: "channel", user: "UJOIN1", ts: slackTs(Date.now(), 9) }, { signedWith: "forged" })).status, 401);
  assert.equal(reactions.length, 2);

  // Paused external Slack Connect channels skip reactions; unpaused external and internal channels still react.
  const prevFlag = process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  try {
    await db.update(tables.slackConnection).set({ allowExternalChannels: false }).where(eq(tables.slackConnection.id, connection.id));
    invalidateSlackConnections();
    externalChannel = true;
    assert.equal((await sendJoin({ subtype: "channel_join", channel: "CEXTPAUSED", channel_type: "channel", user: "UEXT", ts: slackTs(Date.now(), 10) })).status, 200);
    assert.equal(reactions.length, 2);

    externalChannel = false;
    const internalTs = slackTs(Date.now(), 11);
    assert.equal((await sendJoin({ subtype: "channel_join", channel: "CINTACTIVE", channel_type: "channel", user: "UJOIN3", ts: internalTs })).status, 200);
    assert.equal(reactions.length, 3);
    assert.deepEqual(reactions[2], { channel: "CINTACTIVE", timestamp: internalTs, name: "wave" });
  } finally {
    if (prevFlag === undefined) delete process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS;
    else process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = prevFlag;
    await db.update(tables.slackConnection).set({ allowExternalChannels: true }).where(eq(tables.slackConnection.id, connection.id));
    invalidateSlackConnections();
  }

  // already_reacted is treated as success with no warning; missing_scope warns and keeps the Slack connection intact.
  reactionOutcome = { ok: false, error: "already_reacted" };
  assert.equal(await reactToSlackMessage({ botToken }, "CPUB", pubTs), true);
  assert.equal(warnings.length, 0);

  reactionOutcome = { ok: false, error: "missing_scope" };
  assert.equal(await reactToSlackMessage({ botToken }, "CPUB", pubTs), false);
  assert.equal(warnings.length, 1);
  assert.equal(await resolveSlackBotToken({ teamId }), botToken);
});

test("Slack keeps following after 50 member replies push Waka's post out of the thread cache", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const now = Date.now();
  const greeting = slackTs(now - 90_000);
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, channel: "CBUSY", ts: greeting, message: { ts: greeting, text: "Hi", user: "UBOT", app_id: appId } }));
  // The greeting goes out through fetchSlack, which records it in the thread cache and as Waka's latest post.
  await slackWebhookContext.run({ connection: { ...connection, botToken } }, () => fetchSlack("https://slack.com/api/chat.postMessage", {
    method: "POST", headers: { authorization: `Bearer ${botToken}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ channel: "CBUSY", text: "Hi" }),
  }));
  for (let index = 1; index <= 51; index += 1) {
    await recordSlackInboundEvent(connection, { type: "event_callback", event: { type: "message", channel: "CBUSY", user: `U${index}`, text: `reply ${index}`, ts: slackTs(now - 60_000 + index * 100, index), thread_ts: greeting } });
    if (index === 49 || index === 50 || index === 51) assert.equal(await followsSlackThread(connection, "CBUSY", greeting), true, `after ${index} replies`);
  }
  // The cache now holds only the 50 newest replies; the record still has the greeting.
  const { readSlackThreadCache } = await import("./slack-thread-cache");
  const cached = await readSlackThreadCache(connection.id, "CBUSY", greeting);
  assert.equal(cached?.messages.some((message) => message.user === "UBOT"), false);
  assert.equal(await readWakaSlackPost(connection.id, "CBUSY", greeting), greeting);
  // Seven days after the greeting the thread is no longer followed.
  assert.equal(await followsSlackThread(connection, "CBUSY", greeting, slackTsMs(greeting) + SLACK_FOLLOW_MS + 1), false);
});

const slackTsMs = (ts: string) => Math.round(Number(ts) * 1_000);

test("Slack records Waka's latest delivered post per installation and thread, never moving it back", async (t) => {
  const connection = await connect();
  const other = await connect(otherOrg, "TOTHERFOLLOW", "AOTHER", "xoxb-other-follow");
  t.after(async () => { await db.delete(tables.slackConnection).where(inArray(tables.slackConnection.id, [connection.id, other.id])); });
  const now = Date.now();
  const root = slackTs(now - 3 * 86_400_000);
  const app = { id: connection.id, botUserId: "UBOT", appId };
  // Echoes: Waka's own message and file share count; a person, another app, an edit and a deletion do not.
  await recordWakaSlackEcho(app, { type: "event_callback", event: { type: "message", channel: "CREC", user: "UPERSON", ts: slackTs(now - 1_000), thread_ts: root } });
  await recordWakaSlackEcho(app, { type: "event_callback", event: { type: "message", subtype: "bot_message", channel: "CREC", bot_id: "BX", app_id: "AOTHER", ts: slackTs(now - 900), thread_ts: root } });
  await recordWakaSlackEcho(app, { type: "event_callback", event: { type: "message", subtype: "message_changed", channel: "CREC", message: { user: "UBOT", ts: root }, ts: slackTs(now - 800) } });
  await recordWakaSlackEcho(app, { type: "event_callback", event: { type: "message", subtype: "message_deleted", channel: "CREC", deleted_ts: root, ts: slackTs(now - 700) } });
  assert.equal(await readWakaSlackPost(connection.id, "CREC", root), null);
  const first = slackTs(now - 2 * 86_400_000);
  await recordWakaSlackEcho(app, { type: "event_callback", event: { type: "message", subtype: "file_share", channel: "CREC", user: "UBOT", ts: first, thread_ts: root } });
  assert.equal(await readWakaSlackPost(connection.id, "CREC", root), first);
  // Concurrent and out-of-order records keep the newest.
  const newest = slackTs(now - 60_000, 9);
  await Promise.all([
    recordWakaSlackPost(connection.id, "CREC", root, slackTs(now - 120_000, 1)),
    recordWakaSlackPost(connection.id, "CREC", root, newest),
    recordWakaSlackPost(connection.id, "CREC", root, slackTs(now - 86_400_000, 2)),
  ]);
  await recordWakaSlackEcho(app, { type: "event_callback", event: { type: "message", channel: "CREC", user: "UBOT", ts: first, thread_ts: root } });
  assert.equal(await readWakaSlackPost(connection.id, "CREC", root), newest);
  // Another thread, channel or installation has its own record.
  assert.equal(await readWakaSlackPost(connection.id, "CREC", slackTs(now - 3 * 86_400_000, 7)), null);
  assert.equal(await readWakaSlackPost(connection.id, "COTHER", root), null);
  assert.equal(await readWakaSlackPost(other.id, "CREC", root), null);
  // A hydrated thread whose cached Waka post predates the record still counts.
  const legacy = slackTs(now - 86_400_000, 3);
  await hydrateSlackThreadCache(connection.id, "CLEGACY", legacy, [{ ts: legacy, text: "old reply", user: "UBOT", app_id: appId }], true);
  assert.equal(await followsSlackThread(connection, "CLEGACY", legacy), true);
});

test("Slack records streamed replies and thread files as posts, but not message updates", async (t) => {
  const connection = await connect();
  t.after(async () => { await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id)).returning().then(([row]) => requireRow(row)); });
  const root = slackTs(Date.now() - 86_400_000);
  const streamed = slackTs(Date.now() - 5_000, 4);
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const operation = String(input instanceof Request ? input.url : input).split("/api/")[1];
    if (operation === "chat.startStream") return Response.json({ ok: true, channel: "CSTREAM", ts: streamed });
    if (operation === "chat.update") return Response.json({ ok: true, channel: "CSTREAM", ts: slackTs(Date.now(), 8) });
    return Response.json({ ok: true, files: [{ id: "F1" }] });
  });
  const call = (operation: string, fields: Record<string, string>) => slackWebhookContext.run({ connection: { ...connection, botToken } }, () => fetchSlack(`https://slack.com/api/${operation}`, {
    method: "POST", headers: { authorization: `Bearer ${botToken}`, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields),
  }));
  await call("chat.update", { channel: "CSTREAM", ts: root, thread_ts: root, text: "edited" });
  assert.equal(await readWakaSlackPost(connection.id, "CSTREAM", root), null);
  await call("chat.startStream", { channel: "CSTREAM", thread_ts: root });
  assert.equal(await readWakaSlackPost(connection.id, "CSTREAM", root), streamed);
  const fileRoot = slackTs(Date.now() - 86_400_000, 5);
  await call("files.completeUploadExternal", { channel_id: "CSTREAM", thread_ts: fileRoot, files: "[]" });
  assert.ok(await readWakaSlackPost(connection.id, "CSTREAM", fileRoot));
});

test("Slack shares only internal team-account threads within an installation", () => {
  const alice = { memberId: "a" }, bob = { memberId: "b" };
  const connection = { id: "install", allowTeamAccountsInChannels: true };
  const personal = { ...connection, allowTeamAccountsInChannels: false };
  for (const address of ["CROOM:1.1", "GGROUP:2.1"]) {
    const shared = slackSessionAddress(address, connection, alice);
    assert.equal(shared, JSON.stringify([address, "team", connection.id]));
    assert.equal(slackSessionAddress(address, connection, bob), shared);
    assert.notEqual(slackSessionAddress(address, { ...connection, id: "other" }, alice), shared);
    assert.equal(slackSessionAddress(address, personal, alice), JSON.stringify([address, "a"]));
    assert.equal(slackSessionAddress(address, personal, bob), JSON.stringify([address, "b"]));
    const external = (slackUserId: string) => slackSessionAddress(address, connection, { slackExternalSender: "true", slackUserId });
    assert.equal(external("UA"), JSON.stringify([address, "external", connection.id, "UA"]));
    assert.notEqual(external("UA"), external("UB"));
    assert.notEqual(external("UA"), shared);
    assert.throws(() => slackSessionAddress(address, connection, {}));
  }
  assert.equal(slackSessionAddress("DDM:3.1", connection, alice), JSON.stringify(["DDM:3.1", "a"]));
});

function slackStart(auth: NonNullable<MemberAuth["current"]>, turnId: string) {
  const deliveryId = randomUUID();
  const principal = { id: auth.principalId, type: auth.principalType, issuer: auth.issuer };
  return [
    { type: "delivery.admitted", data: { deliveryId, principal } },
    { type: "turn.started", data: { turnId, cause: { deliveryId } } },
  ];
}

test("signed Slack follow-ups can revise open requests without approving them or interrupting on assent or mentions", async t => {
  const connection = await connect();
  t.after(async () => {
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
    invalidateSlackConnections();
  });
  const user = "UDETAIL";
  const colleague = "UCOLLEAGUE";
  const channel = "CDETAIL";
  const root = slackTs(Date.now() - 2_000);
  const notices: { user: string; text: string }[] = [];
  t.mock.method(globalThis, "fetch", async (input: Request | string | URL, init?: RequestInit) => {
    const operation = String(input instanceof Request ? input.url : input).split("/").at(-1);
    const fields = new URLSearchParams(String(init?.body));
    if (operation === "users.info") return Response.json({ ok: true, user: { id: fields.get("user"), team_id: teamId, is_restricted: false } });
    if (operation === "chat.postEphemeral") notices.push({ user: fields.get("user")!, text: fields.get("text")! });
    return Response.json({ ok: true, channel: { id: channel, is_channel: true }, messages: [] });
  });
  const { resolveSlackMember } = await import("./slack-member");
  await resolveSlackMember(colleague, teamId);
  const events: { type: string; data: object; scope?: { turnId: string } }[] = [];
  let sessionExists = false;
  type Options = { auth: NonNullable<MemberAuth["current"]>; turnPolicy?: unknown; state: { quiet?: boolean; wakaTypedText?: string } };
  const sends: (Options & { address: string; message: unknown })[] = [];
  const pending: Promise<unknown>[] = [];
  const routes = {
    resolveSession: async () => sessionExists ? { async *stream() { yield* events; } } : undefined,
    from: (address: string) => ({
      respond: never, cancel: never,
      send: async (message: unknown, options: Options) => { sends.push({ ...options, address, message }); },
    }),
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  let sequence = 1;
  async function deliver(text: string, mention = false, sender = user) {
    const start = sends.length;
    const body = eventBody({
      type: mention ? "app_mention" : "message", channel, channel_type: "channel", user: sender, text,
      ...(mention && !start ? { ts: root } : { ts: slackTs(Date.now(), ++sequence), thread_ts: root }),
    }, { event_id: randomUUID(), authorizations: [{ team_id: teamId, user_id: "UBOT", is_bot: true }] });
    assert.equal((await slackPostRoute.handler(slackRequest(body, { signedWith: secret }), routes)).status, 200);
    await Promise.all(pending.splice(0));
    return sends.slice(start);
  }
  await deliver("<@UBOT> !fast Draft a report", true);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].auth.attributes.slackModelCommand, "fast");
  assert.equal(sends[0].auth.attributes.slackMessageTs, root);
  assert.equal(await followsSlackThread(connection, channel, root), false);
  await deliver("No session");
  assert.equal(sends.length, 1, "a cached mention alone does not authorize delivery");
  sessionExists = true;
  await deliver("Start with sales");
  assert.equal(sends.length, 2, "the session can accept details before its first turn.started");
  events.push(...slackStart(sends[0].auth, "t1"));
  for (const mention of [true, false]) {
    const [detail] = await deliver("!deep Also include returns", mention, colleague);
    assert.equal(detail.address, sends[0].address);
    assert.equal(detail.auth.attributes.slackModelCommand, "deep");
    assert.ok(detail.auth.attributes.slackMessageTs && detail.auth.attributes.slackMessageTs !== root);
    assert.notEqual(detail.auth.principalId, sends[0].auth.principalId);
    assert.deepEqual(detail.turnPolicy, { mode: "steer", principal: "retain" });
    events.push(slackStart(detail.auth, "steer")[0]);
  }
  await deliver("Include returns");
  assert.equal(sends.length, 5);
  assert.equal(sends[4].auth.attributes.slackFollow, "true");
  assert.equal(sends[4].state.quiet, true);
  assert.equal(sends[4].state.wakaTypedText, undefined);
  events.push({ type: "interaction.opened", scope: { turnId: "t1" }, data: { interactionId: "early" } });
  for (const text of ["yes", "1", "Change the report"]) {
    for (const mention of [false, true]) assert.equal((await deliver(text, mention, colleague)).length, 0);
  }
  assert.deepEqual(notices.map(n => n.user), [colleague, colleague, colleague]);
  const click = new URLSearchParams({ payload: JSON.stringify({
    type: "block_actions", api_app_id: appId, team: { id: teamId }, user: { id: colleague }, channel: { id: channel },
    container: { type: "message", channel_id: channel, message_ts: root, thread_ts: root },
    message: { ts: root, thread_ts: root },
    actions: [{ action_id: "eve_input:tool-approval:early:button:0", value: "approve", type: "button", action_ts: root }],
  }) }).toString();
  const request = slackRequest(click, { signedWith: secret, contentType: "application/x-www-form-urlencoded" });
  assert.equal((await slackPostRoute.handler(request, routes)).status, 200);
  await Promise.all(pending.splice(0));
  assert.deepEqual(notices.at(-1), { user: colleague, text: "Only the person who requested this can respond to an open request." });
  await deliver("yes");
  assert.equal(sends.length, 5);
  await deliver("Make that a list");
  assert.equal(sends.length, 6, "a pending request can be revised before the first post");
  events.push({ type: "interaction.settled", data: { interactionId: "early" } });
  events.push({ type: "turn.settled", data: { turnId: "t1" } });
  await deliver("No active turn");
  assert.equal(sends.length, 6, "an old mention alone does not start following");
  await recordWakaSlackPost(connection.id, channel, root, slackTs(Date.now(), ++sequence));
  // Finished requests deep in the session history must not mask a live one.
  for (let i = 0; i < 500; i++) {
    const interactionId = String(i);
    events.push({ type: "interaction.opened", data: { interactionId } }, { type: "interaction.settled", data: { interactionId } });
  }
  events.push(...slackStart(sends[0].auth, "t2"));
  await deliver("For this week");
  assert.equal(sends.length, 7, "a running turn accepts a follow-up in a followed thread");
  const adapter = Reflect.get(slack, "adapter");
  const keep = ["yes", "批准", "继续", "<@UOTHER> check this", "<!here> look"];
  const steer = ["Make it shorter with bullet points", "cancel", "停止"];
  const states = {
    approval: { wakaPromptOrder: ["approval"], wakaPendingApprovals: { approval: { optionIds: ["approve", "deny"] } } },
    budget: { wakaPromptOrder: ["budget"], wakaPendingApprovals: { budget: { kind: "budget", optionIds: ["approve", "deny"] } } },
    question: { wakaPromptOrder: ["question"], wakaOpenOtherPrompts: ["question"] },
    "sign-in": { wakaSignIns: { pending: {} } },
  };
  for (const state of Object.values(states)) {
    const ctx = { state, session: { auth: { current: sends[0].auth } } };
    for (const colleague of sends.slice(2, 4)) {
      assert.equal(await adapter.deliver({ ...colleague, message: "yes", state: { wakaTypedText: "yes" } }, ctx), undefined);
    }
  }
  // Replay the actual wrapped deliveries against a card that opened after the session read.
  for (const text of [...keep, ...steer]) {
    const sent = await deliver(text);
    assert.equal(sent.length, 1, text);
    const [payload] = sent;
    assert.equal(payload.state.wakaTypedText, undefined);
    for (const [kind, state] of Object.entries(states)) {
      const result = await adapter.deliver(payload, { state });
      if (keep.includes(text)) assert.equal(result, undefined, kind + " " + text);
      else assert.deepEqual(result.message, payload.message, kind + " " + text);
    }
  }
  const follow = { auth: sends[4].auth };
  const ctx = { state: { ...states.approval, botUserId: "UBOT" } };
  for (const text of keep) {
    assert.equal(await adapter.deliver({ ...follow, message: [{ type: "text", text }] }, ctx), undefined);
  }
  const cancel = await adapter.deliver({ ...follow, message: "cancel", state: { wakaTypedText: "yes" } }, ctx);
  assert.equal(cancel.message, "cancel", "a follow-up never submits a typed answer");
  assert.equal(cancel.answers, undefined);
  for (const kind of Object.keys(states)) {
    events.push({ type: "interaction.opened", scope: { turnId: "t2" }, data: { interactionId: kind, request: { kind } } });
    for (const text of keep) assert.equal((await deliver(text)).length, 0, kind + " " + text);
    for (const text of steer) {
      const sent = await deliver(text);
      assert.equal(sent.length, 1, kind + " " + text);
      assert.equal(sent[0].auth.attributes.slackFollow, "true");
      assert.equal(sent[0].state.wakaTypedText, undefined);
    }
    events.push({ type: "interaction.settled", data: { interactionId: kind } });
  }
  assert.equal((await deliver("And last week")).length, 1);
});

test("signed Slack mute stays quiet across late posts and keeps context until a member mentions Waka", async t => {
  const connection = await connect();
  t.mock.property(process, "env", { ...process.env, WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: orgId });
  t.after(async () => {
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
    invalidateSlackConnections();
  });
  const channel = "CMUTE", user = "UMUTE", root = slackTs(Date.now() - 5_000);
  const reactions: Record<string, string>[] = [];
  t.mock.method(globalThis, "fetch", async (input: Request | string | URL, init?: RequestInit) => {
    const op = String(input instanceof Request ? input.url : input).split("/").at(-1);
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body)));
    if (op === "users.info") return Response.json({ ok: true, user: { id: fields.user,
      team_id: fields.user === "UEXT" ? "TOTHER" : teamId, is_restricted: fields.user === "UGUEST" } });
    if (op === "reactions.add") {
      reactions.push(fields);
      return Response.json(reactions.length === 1 ? { ok: true } : { ok: false, error: "missing_scope" });
    }
    if (op === "conversations.info") return Response.json({ ok: true, channel: {
      id: fields.channel, is_channel: true, is_private: false, is_shared: fields.channel === "CPAUSED",
    } });
    return Response.json({ ok: true, messages: [], members: [] });
  });
  const pending: Promise<unknown>[] = [], sends: string[] = [];
  const routes = {
    resolveSession: async () => ({ async *stream() {} }),
    from: () => ({ send: async (text: string) => { sends.push(text); } }),
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  let seq = 0;
  const deliver = async (text: string, extra = {}, retry?: number) => {
    const ts = slackTs(Date.now(), ++seq);
    const body = eventBody({ type: "message", channel, channel_type: "channel", user, ts, thread_ts: root, text, ...extra },
      { event_id: randomUUID(), authorizations: [{ team_id: teamId, user_id: "UBOT", is_bot: true }] });
    assert.equal((await slackPostRoute.handler(slackRequest(body, { signedWith: secret, retry }), routes)).status, 200);
    await Promise.all(pending.splice(0));
    return ts;
  };
  await deliver("<@UBOT> Start", { type: "app_mention", ts: root, thread_ts: undefined });
  await recordWakaSlackPost(connection.id, channel, root);
  await recordWakaSlackPost(connection.id, "CPAUSED", root);
  await db.update(tables.slackConnection).set({ allowExternalChannels: false }).where(eq(tables.slackConnection.id, connection.id));
  const events = captureProductEvents(t);
  for (const extra of [{ user: "UEXT" }, { user: "UGUEST" }, { user: "UNOBODY" }, { bot_id: "B1" },
    { channel: "CPAUSED" }, { channel: "CUNRELATED" }, { channel: "DSELF", channel_type: "im" },
    { subtype: "message_changed", message: { text: "!mute" } }]) {
    await deliver("!mute", extra);
  }
  await deliver("!mute", {}, 1);
  assert.equal(reactions.length, 0);
  await deliver("Private discussion", { channel: "CUNRELATED" });
  assert.equal(await readSlackThreadCache(connection.id, "CUNRELATED", root), null);
  assert.ok(await followsSlackThread(connection, channel, root));
  await events.none();
  const ts = await deliver("  !MuTe  ");
  assert.deepEqual(reactions, [{ name: "mute", channel, timestamp: ts }]);
  const event = await events.next();
  assert.equal(event.event, "waka_slack_thread_control");
  assert.equal(event.properties.action, "mute");
  assert.doesNotMatch(JSON.stringify(event), /CMUTE|UMUTE|!mute/);
  await recordWakaSlackPost(connection.id, channel, root);
  await deliver("<@UBOT> !stop", { type: "app_mention" });
  await deliver("Side discussion");
  assert.equal(await followsSlackThread(connection, channel, root), false);
  assert.ok((await readSlackThreadCache(connection.id, channel, root))?.messages.some(m => m.text === "Side discussion"));
  assert.equal(sends.length, 1);
  await deliver("<@UBOT> What did we decide?", { type: "app_mention" });
  assert.equal((await events.next()).properties.action, "unmute");
  assert.ok(await followsSlackThread(connection, channel, root));
  await deliver("How do I use !mute here?");
  assert.equal(sends.length, 3);
  const mentioned = "<@UBOT> !mute";
  const duplicate = await deliver(mentioned);
  await deliver(mentioned, { type: "app_mention", ts: duplicate });
  assert.equal(reactions.length, 2);
  assert.equal(await followsSlackThread(connection, channel, root), false, "missing reaction scope leaves mute in place");
  assert.equal(sends.length, 3);
});

test("Slack text controls require a standalone command, a live human message and the right room", () => {
  const parse = (text: string, extra = {}) => slackTextControl({ type: "event_callback", event: {
    type: "message", channel: "CROOM", thread_ts: "1.0", ts: "2.0", user: "USER", text, ...extra,
  } }, "UBOT");
  for (const command of ["!mute", "!stop"]) {
    for (const text of [command + " please", "send " + command, "<@UOTHER> " + command, command + "!"]) {
      assert.equal(parse(text), undefined);
    }
    for (const extra of [{ bot_id: "B1" }, { app_id: "A1" }, { user: "UBOT" }, { edited: {} },
      { subtype: "message_changed", message: { text: command } }, { subtype: "bot_message" }, { thread_ts: undefined }]) {
      assert.equal(parse(command, extra), "ignore");
    }
  }
  assert.equal(parse("!mute", { channel: "DDM" }), "ignore");
  assert.equal(parse("!mute", { channel: "GGROUP", channel_type: "mpim" }), "ignore");
});

test("Slack agent session helpers parse stop events, format titles, and log errors without throwing", async (t) => {
  assert.deepEqual(
    parseAgentSessionStoppedEvent({
      type: "event_callback",
      event: { type: "agent_session_stopped", channel: "DAGENT", thread_ts: "1782234671.392669", user: "U123" },
    }),
    { channelId: "DAGENT", threadTs: "1782234671.392669", userId: "U123" },
  );
  assert.equal(
    parseAgentSessionStoppedEvent({ type: "event_callback", event: { type: "agent_session_stopped", channel: "C1", user: "U1" } }),
    null,
  );
  assert.equal(parseAgentSessionStoppedEvent({ type: "event_callback", event: { type: "message", channel: "C1", thread_ts: "1.1", user: "U1" } }), null);

  assert.equal(formatAgentSessionTitle("   \n\t  "), undefined);
  assert.equal(formatAgentSessionTitle("  Draft   Q4   review  "), "Draft Q4 review");
  assert.equal(formatAgentSessionTitle("QA146-报价｜算出十二乘以三十"), "QA146-报价 算出十二乘以三十");
  assert.equal(formatAgentSessionTitle("Topic | subtopic ¦ detail"), "Topic subtopic detail");
  const longTitle = formatAgentSessionTitle("a".repeat(120));
  assert.ok(longTitle && longTitle.length === 80 && longTitle.endsWith("…"));

  const warnings: unknown[][] = [];
  t.mock.method(console, "warn", (...items: unknown[]) => { warnings.push(items); });

  const calls: [string, Record<string, unknown>][] = [];
  const okWithWarning = await setSlackAgentSessionStatus({
    request: async (operation, body) => {
      calls.push([operation, body]);
      return { ok: true, warning: "missing_agent_session_stopped_event_subscription" } as { ok: boolean; warning?: string };
    },
    channelId: "DAGENT",
    threadTs: "1782234671.392669",
    status: "processing",
    initiatorUserId: "U123",
    title: "Draft Q4 review",
  });
  assert.equal(okWithWarning, true);
  assert.deepEqual(calls, [[
    "agents.sessions.setStatus",
    {
      channel_id: "DAGENT",
      thread_ts: "1782234671.392669",
      status: "processing",
      initiator_user_id: "U123",
      title: "Draft Q4 review",
    },
  ]]);
  assert.equal(warnings.length, 1);

  // Non-processing transitions omit title/initiator_user_id and non-ok/thrown responses never throw.
  const activeBody: Record<string, unknown>[] = [];
  assert.equal(await setSlackAgentSessionStatus({
    request: async (_op, body) => { activeBody.push(body); return { ok: false, error: "not_authorized" }; },
    channelId: "DAGENT",
    threadTs: "1782234671.392669",
    status: "active",
    initiatorUserId: "U123",
    title: "ignored",
  }), false);
  assert.deepEqual(activeBody, [{ channel_id: "DAGENT", thread_ts: "1782234671.392669", status: "active" }]);

  assert.equal(await setSlackAgentSessionStatus({
    request: async () => { throw new Error("network down"); },
    channelId: "DAGENT",
    threadTs: "1782234671.392669",
    status: "suspended",
  }), false);
  assert.equal(warnings.length, 3);
});

test("Slack Stop targets another member’s exact interactive turn, skips retries and guests, and names the stopper", async (t) => {
  const connection = await connect();
  const token = slackContinuationToken({ channelId: "CSTOP", threadTs: "1700.1" });
  const attrs = { orgId, slackTeamId: teamId, slackThreadId: token, slackUserId: "UOTHER" };
  // Eve turn IDs are local to a session. Two members may both be on turn_0.
  const prior = await trackSlackReply({ attributes: attrs }, token, "earlier-session", "interactive");
  assert.ok(prior);
  const key = await trackSlackReply({ attributes: attrs }, token, "other-session", "interactive");
  assert.ok(key);
  await finishSlackAgentSessionTurn({ state: { wakaActiveTurnKey: prior }, request: never, channelId: "CSTOP", threadTs: "1700.1" });
  await trackSlackReply({ attributes: { ...attrs, scheduledSegmentId: "segment" } }, token, "task", "scheduled");
  assert.equal(await currentSlackReply(connection.id, "CSTOP:1700.2"), null);
  const posts: Record<string, string>[] = [];
  await db.update(tables.user).set({ emailVerified: true }).where(eq(tables.user.id, userId));
  t.after(async () => {
    await db.update(tables.user).set({ emailVerified: false }).where(eq(tables.user.id, userId));
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
  });

  const statusCalls: Record<string, string>[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const operation = String(input instanceof Request ? input.url : input).replace("https://slack.com/api/", "");
    const raw = String(init?.body ?? "");
    const fields = raw.startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    if (operation === "users.info") {
      if (fields.user === "USTOPMEMBER" || fields.user === "UOTHER") {
        return Response.json({ ok: true, user: { id: fields.user, team_id: teamId, is_restricted: false, profile: { email } } });
      }
      if (fields.user === "USTOPGUEST") {
        return Response.json({ ok: true, user: { id: "USTOPGUEST", team_id: teamId, is_restricted: true, profile: { email: "guest@example.test" } } });
      }
      return Response.json({ ok: true, user: { id: fields.user, team_id: teamId, profile: { email: "newcomer@example.test" } } });
    }
    if (operation === "agents.sessions.setStatus") {
      statusCalls.push(fields);
      return Response.json({ ok: true });
    }
    if (operation === "chat.postMessage") {
      posts.push(fields);
      return Response.json({ ok: true });
    }
    assert.fail(`Unexpected Slack API call: ${operation}`);
  });

  const cancelledAddresses: string[] = [];
  let cancelOutcome: "applied" | "ignored" = "applied";
  const pending: Promise<unknown>[] = [];
  const stopArgs = {
    ...args,
    attachSession: (address: string) => ({
      cancel: async ({ turnId }: { turnId: string }) => {
        assert.equal(turnId, "interactive");
        cancelledAddresses.push(address);
        return { result: async () => ({ outcome: cancelOutcome }) };
      },
    }),
    waitUntil: (promise: Promise<unknown>) => { pending.push(promise); },
  } as unknown as RouteHandlerArgs<SlackChannelState>;

  const sendStop = async (event: object, options: { signedWith?: string; retry?: number } = { signedWith: secret }) => {
    const response = await slackPostRoute.handler(
      slackRequest(eventBody({ type: "agent_session_stopped", ...event }, { event_id: randomUUID() }), options),
      stopArgs,
    );
    await Promise.all(pending.splice(0));
    return response;
  };

  // Forged signature is rejected.
  assert.equal((await sendStop({ channel: "DSTOP", thread_ts: "1700.1", user: "USTOPMEMBER" }, { signedWith: "forged" })).status, 401);

  // A different thread must not cancel this reply.
  await sendStop({ channel: "CSTOP", thread_ts: "1700.2", user: "USTOPMEMBER" });
  assert.equal((await sendStop({ channel: "CSTOP", thread_ts: "1700.1", user: "USTOPMEMBER" })).status, 200);
  assert.deepEqual(cancelledAddresses, ["other-session"]);
  assert.equal(posts[0]?.text, "Stopped by <@USTOPMEMBER>");
  assert.equal(posts[0]?.thread_ts, "1700.1");
  assert.deepEqual(statusCalls, [{ channel_id: "CSTOP", thread_ts: "1700.1", status: "active" }]);

  // A stale Stop ignored by Eve must not announce a cancellation.
  cancelOutcome = "ignored";
  assert.equal((await sendStop({ channel: "CSTOP", thread_ts: "1700.1", user: "USTOPMEMBER" })).status, 200);
  assert.equal(statusCalls.length, 1);

  // In a DM, even if the turn already finished ("ignored"), reset status to active so the stop button clears.
  assert.equal((await sendStop({ channel: "DSTOP", thread_ts: "1700.2", user: "USTOPMEMBER" })).status, 200);
  assert.equal(statusCalls.length, 2);
  assert.deepEqual(statusCalls[1], { channel_id: "DSTOP", thread_ts: "1700.2", status: "active" });

  // Slack retries are skipped cleanly.
  cancelOutcome = "applied";
  const countBeforeRetry = cancelledAddresses.length;
  assert.equal((await sendStop({ channel: "DSTOP", thread_ts: "1700.2", user: "USTOPMEMBER" }, { signedWith: secret, retry: 1 })).status, 200);
  assert.equal(cancelledAddresses.length, countBeforeRetry);

  // Guests and non-members never create a membership and never trigger cancel or Slack API calls.
  const memberCountBefore = await db.$count(tables.member, eq(tables.member.organizationId, orgId));
  assert.equal((await sendStop({ channel: "CSTOP", thread_ts: "1700.1", user: "USTOPGUEST" })).status, 200);
  assert.equal((await sendStop({ channel: "CSTOP", thread_ts: "1700.1", user: "UNEWCOMER" })).status, 200);
  assert.equal(cancelledAddresses.length, countBeforeRetry);
  assert.equal(statusCalls.length, 2);
  assert.equal(await db.$count(tables.member, eq(tables.member.organizationId, orgId)), memberCountBefore);
  assert.equal(posts.length, 1);
  const textStop = { type: "message", channel: "CSTOP", thread_ts: "1700.1", user: "USTOPMEMBER", ts: "1700.3", text: "  !StOp " };
  await sendStop(textStop, { signedWith: secret, retry: 1 });
  for (const extra of [{ user: "USTOPGUEST" }, { user: "UNEWCOMER" }, { bot_id: "B1" }, { edited: {} }]) {
    await sendStop({ ...textStop, ...extra });
  }
  assert.equal(cancelledAddresses.length, countBeforeRetry);
  await sendStop(textStop);
  const mentioned = { ...textStop, text: "<@UBOT|Waka> !stop", ts: "1700.4" };
  await sendStop(mentioned);
  await sendStop({ ...mentioned, type: "app_mention" });
  assert.deepEqual(cancelledAddresses.slice(countBeforeRetry), ["other-session", "other-session"]);
  assert.equal(posts.length, 3);
  assert.equal(posts.at(-1)?.text, "Stopped by <@USTOPMEMBER>");
  const dm = { ...textStop, channel: "DSTOP", channel_type: "im" };
  const dmToken = "DSTOP:1700.1";
  const dmKey = await trackSlackReply({ attributes: { ...attrs, slackThreadId: dmToken, slackUserId: dm.user } }, dmToken, "dm-session", "interactive");
  await sendStop({ ...dm, user: "UOTHER" });
  assert.equal(posts.length, 3);
  await sendStop({ ...dm, text: "<@UBOT> !STOP" });
  await sendStop({ ...dm, type: "app_mention", text: "<@UBOT> !STOP" });
  await sendStop({ ...dm, thread_ts: undefined, ts: "1700.5" });
  assert.deepEqual(cancelledAddresses.slice(-2), ["dm-session", "dm-session"]);
  assert.equal(posts.length, 5);
  assert.equal(posts.at(-1)?.thread_ts, dm.thread_ts);
  await finishSlackAgentSessionTurn({ state: { wakaActiveTurnKey: dmKey }, request: never, channelId: dm.channel, threadTs: dm.thread_ts });
  await sendStop(dm);
  assert.equal(posts.length, 5, "an idle DM stays quiet");
  await finishSlackAgentSessionTurn({ state: { wakaActiveTurnKey: key }, request: never, channelId: "CSTOP", threadTs: "1700.1" });
  assert.equal(await currentSlackReply(connection.id, token), null);
  await sendStop(textStop);
  assert.equal(posts.length, 5);
});

test("Slack agent session lifecycle transitions processing -> suspended -> processing -> active and skips follow/scheduled turns", async (t) => {
  const requests: [string, Record<string, unknown>][] = [];
  const warnings: unknown[][] = [];
  t.mock.method(console, "warn", (...items: unknown[]) => { warnings.push(items); });
  const request = async (op: string, body: Record<string, unknown>) => {
    requests.push([op, body]);
    return { ok: true };
  };
  const baseAuth = { attributes: { orgId, userId, memberId: "m1", slackUserId: "U1" } };

  // Standard DM turn: processing (with title on opening turn) -> suspended -> processing -> active.
  const dmState: SlackAgentSessionState = {
    channelId: "DDM1",
    threadTs: "1700.10",
    triggeringUserId: "U1",
    wakaTypedText: "Summarize Q4 metrics",
    wakaIsDm: true,
  };
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: dmState, request, channelId: "DDM1", threadTs: "1700.10" }), true);
  assert.equal(await suspendSlackAgentSession({ auth: baseAuth, state: dmState, request, channelId: "DDM1", threadTs: "1700.10" }), true);
  assert.equal(await resumeSlackAgentSession({ auth: baseAuth, state: dmState, request, channelId: "DDM1", threadTs: "1700.10", requireActive: true }), true);
  assert.equal(await finishSlackAgentSessionTurn({ state: dmState, request, channelId: "DDM1", threadTs: "1700.10" }), true);
  // Second finish is a no-op once inactive.
  assert.equal(await finishSlackAgentSessionTurn({ state: dmState, request, channelId: "DDM1", threadTs: "1700.10" }), false);

  // Follow-up DM turn omits title because the session is already titled.
  dmState.wakaTypedText = "Second prompt";
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: dmState, request, channelId: "DDM1", threadTs: "1700.10" }), true);
  assert.equal(await finishSlackAgentSessionTurn({ state: dmState, request, channelId: "DDM1", threadTs: "1700.10" }), true);

  assert.deepEqual(requests, [
    ["agents.sessions.setStatus", { channel_id: "DDM1", thread_ts: "1700.10", status: "processing", initiator_user_id: "U1", title: "Summarize Q4 metrics" }],
    ["agents.sessions.rename", { channel_id: "DDM1", thread_ts: "1700.10", title: "Summarize Q4 metrics" }],
    ["agents.sessions.setStatus", { channel_id: "DDM1", thread_ts: "1700.10", status: "suspended" }],
    ["agents.sessions.setStatus", { channel_id: "DDM1", thread_ts: "1700.10", status: "processing" }],
    ["agents.sessions.setStatus", { channel_id: "DDM1", thread_ts: "1700.10", status: "active" }],
    ["agents.sessions.setStatus", { channel_id: "DDM1", thread_ts: "1700.10", status: "processing", initiator_user_id: "U1" }],
    ["agents.sessions.setStatus", { channel_id: "DDM1", thread_ts: "1700.10", status: "active" }],
  ]);
  assert.equal(dmState.wakaAgentSessionTitled, true);
  assert.equal(dmState.wakaAgentSessionActive, false);

  // Channel @mention never sets a DM session title.
  requests.length = 0;
  const channelState: SlackAgentSessionState = { channelId: "C1", threadTs: "1700.20", wakaTypedText: "Review PR", wakaIsDm: false };
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: channelState, request, channelId: "C1", threadTs: "1700.20" }), true);
  assert.deepEqual(requests, [
    ["agents.sessions.setStatus", { channel_id: "C1", thread_ts: "1700.20", status: "processing", initiator_user_id: "U1" }],
  ]);

  // Quiet follow turn and scheduled turn do not touch agents.sessions.setStatus.
  requests.length = 0;
  const quietFollowState: SlackAgentSessionState = { channelId: "C1", threadTs: "1700.40", wakaIsDm: false };
  const quietAuth = { attributes: { ...baseAuth.attributes, slackFollow: "true" } };
  assert.equal(await startSlackAgentSessionTurn({ auth: quietAuth, state: quietFollowState, request, channelId: "C1", threadTs: "1700.40" }), false);
  assert.equal(await finishSlackAgentSessionTurn({ state: quietFollowState, request, channelId: "C1", threadTs: "1700.40" }), false);

  const scheduledState: SlackAgentSessionState = { channelId: "DDM1", threadTs: "1700.50", wakaIsDm: true };
  const scheduledAuth = { attributes: { ...baseAuth.attributes, scheduledSegmentId: "seg-1" } };
  assert.equal(await startSlackAgentSessionTurn({ auth: scheduledAuth, state: scheduledState, request, channelId: "DDM1", threadTs: "1700.50" }), false);
  assert.equal(await suspendSlackAgentSession({ auth: scheduledAuth, state: scheduledState, request, channelId: "DDM1", threadTs: "1700.50" }), false);
  assert.equal(await resumeSlackAgentSession({ auth: scheduledAuth, state: scheduledState, request, channelId: "DDM1", threadTs: "1700.50" }), false);
  assert.equal(requests.length, 0);

  // Fallback: Slack returning not_authorized logs warning, caches unsupported, skips rename and finish.
  const failingOps: string[] = [];
  const failingState: SlackAgentSessionState = { channelId: "DDM3", threadTs: "1700.60", wakaTypedText: "Hello", wakaIsDm: true };
  const failingRequest = async (op: string) => {
    failingOps.push(op);
    return { ok: false, error: "not_authorized" };
  };
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: failingState, request: failingRequest, channelId: "DDM3", threadTs: "1700.60" }), false);
  assert.equal(failingState.agentSessionStatus?.status, "unsupported");
  assert.equal(await finishSlackAgentSessionTurn({ state: failingState, request: failingRequest, channelId: "DDM3", threadTs: "1700.60" }), false);
  assert.deepEqual(failingOps, ["agents.sessions.setStatus"]);
  assert.equal(warnings.length, 1);

  // Transient error does not permanently mark unsupported; finish still attempts reset to active.
  const transientOps: string[] = [];
  const transientState: SlackAgentSessionState = { channelId: "DDM3B", threadTs: "1700.61", wakaTypedText: "Hello", wakaIsDm: true };
  const transientRequest = async (op: string) => {
    transientOps.push(op);
    return { ok: false, error: "internal_error" };
  };
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: transientState, request: transientRequest, channelId: "DDM3B", threadTs: "1700.61" }), false);
  assert.equal(transientState.agentSessionStatus?.status, "failed");
  assert.equal(await finishSlackAgentSessionTurn({ state: transientState, request: transientRequest, channelId: "DDM3B", threadTs: "1700.61" }), false);
  assert.deepEqual(transientOps, ["agents.sessions.setStatus", "agents.sessions.setStatus"]);
  assert.equal(warnings.length, 3);

  // Rename failure is logged best-effort without failing startSlackAgentSessionTurn; invalid_name stays quiet at debug level.
  const renameFailState: SlackAgentSessionState = { channelId: "DDM4", threadTs: "1700.70", wakaTypedText: "Plan Q1", wakaIsDm: true };
  const renameFailRequest = async (op: string) => (op === "agents.sessions.rename" ? { ok: false, error: "session_not_found" } : { ok: true });
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: renameFailState, request: renameFailRequest, channelId: "DDM4", threadTs: "1700.70" }), true);
  assert.equal(warnings.length, 4);

  const invalidNameState: SlackAgentSessionState = { channelId: "DDM5", threadTs: "1700.80", wakaTypedText: "Title", wakaIsDm: true };
  const invalidNameRequest = async (op: string) => (op === "agents.sessions.rename" ? { ok: false, error: "invalid_name" } : { ok: true });
  assert.equal(await startSlackAgentSessionTurn({ auth: baseAuth, state: invalidNameState, request: invalidNameRequest, channelId: "DDM5", threadTs: "1700.80" }), true);
  assert.equal(warnings.length, 4);
});

test("Slack budget clicks preserve direct and routed action IDs for native settlement", () => {
  for (const prefix of ["", "route:DLOCAL:1700.1:", "route:CLOCAL:1700.2:", "code:CLOCAL:"]) {
    const actionId = "eve_input:" + prefix + "tool-approval:lookup:button:0";
    const action = { action_id: "waka_budget:2000000:" + actionId, value: "approve" };
    assert.deepEqual(slackBudgetSelection(action), {
      actionId, attributes: { budgetInteraction: "lookup", budgetMicros: "2000000" },
    });
    assert.equal(slackBudgetSelection({ ...action, value: "deny" }), null);
    assert.equal(slackBudgetSelection({ ...action, action_id: actionId }), null);
  }
});

test("signed Slack DM approvals, denials, budgets and batch selections answer the member's original channel thread", async t => {
  const { orgId, memberId, userId, room, makeContext } = await slackWorkspace(t);
  room.external = true;
  const { teamId } = makeContext("CEXT").channel.metadata;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  const thread = "CEXT:1700.000100";
  const connection = await db.query.slackConnection.findFirst({ where: { slackTeamId: teamId } });
  assert.ok(connection);
  const owner = makeContext("CEXT").session.auth.current;
  owner.issuer = `slack:${connection.id}:${memberId}:USENDER`;
  const pending: Promise<unknown>[] = [];
  const deliveries: unknown[] = [];
  const routes = {
    from: (address: string) => ({
      respond: async (answers: unknown, { auth }: { auth: NonNullable<MemberAuth["current"]> }) => {
        deliveries.push({ address, answers, attributes: auth.attributes });
        return { result: async () => ({ outcome: "completed" }) };
      },
      send: never, cancel: never,
    }),
    resolveSession: async () => ({ async *stream() {
      yield* slackStart(owner, "t1");
      for (const interactionId of ["single", "budget", "batch"]) {
        yield { type: "interaction.opened", scope: { turnId: "t1" }, data: { interactionId } };
      }
    } }),
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  for (const [id, value, extra] of [
    ["single", "approve", {}], ["single", "deny", {}],
    ["budget", "approve", { budgetInteraction: "budget", budgetMicros: "2000000" }],
    ["batch", "approve", { batchInteraction: "batch", batchSelection: "2" }],
  ] as const) {
    const prefix = id === "budget" ? "waka_budget:2000000:" : "";
    const actionId = `${prefix}eve_input:route:${thread}:tool-approval:${id}:button:${value === "deny" ? 1 : 0}`;
    const group = "waka_batch:batch:0";
    const body = new URLSearchParams({ payload: JSON.stringify({
      type: "block_actions", api_app_id: "AAPP", team: { id: teamId }, user: { id: "USENDER" }, channel: { id: "DDM" },
      container: { type: "message", channel_id: "DDM", message_ts: "1800.1" },
      message: { ts: "1800.1", blocks: id === "batch" ? [{ type: "container", child_blocks: [{ block_id: group }] }] : [] },
      state: { values: { [group]: { waka_batch_pick: { selected_options: [{ value: "2" }] } } } },
      actions: [{ type: "button", action_id: actionId, value, action_ts: "1800.2" }],
    }) }).toString();
    const request = slackRequest(body, { signedWith: secret, contentType: "application/x-www-form-urlencoded" });
    assert.equal((await slackPostRoute.handler(request, routes)).status, 200);
    await Promise.all(pending.splice(0));
    assert.deepEqual(deliveries.splice(0), [{
      address: JSON.stringify([thread, "team", connection.id]), answers: [{ interactionId: id, optionId: value }],
      attributes: { orgId, userId, memberId, slackTeamId: teamId, slackUserId: "USENDER", slackThreadId: thread, ...extra },
    }]);
  }
});

test("Slack help is exact, localized and links to this installation", () => {
  for (const text of [" help ", "HELP", " <@UBOT>   hElP  ", "<@UBOT|Waka> help"]) assert.ok(isSlackHelp(text, "UBOT"));
  for (const text of ["help me", "help!", "<@UOTHER> help", "<@UBOT> hello"]) assert.equal(isSlackHelp(text, "UBOT"), false);
  for (const locale of ["zh", "en", "de", "pt-BR"] as const) {
    const text = slackHelp(locale, "https://waka.example.test/");
    for (const path of ["/connector", "/docs/channel-slack", "/privacy", "/support"]) {
      assert.ok(text.includes("https://waka.example.test" + path));
    }
    assert.match(SLACK_GREETING[locale], /`help`/);
    assert.match(text, /!mute/);
    assert.match(text, /!stop/);
  }
});

test("signed Slack mentions name thread participants, limit channel context to roots and tolerate lookup failures", async t => {
  const connection = await connect();
  t.after(async () => {
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
    invalidateSlackConnections();
  });
  const channel = "CHISTORY";
  const user = "UASK";
  const root = slackTs(Date.now() - 5_000);
  const reads: Record<string, string>[] = [];
  let room = "internal";
  let profileReads = 0;
  let audienceChecks = 0;
  let limitedReads = 0;
  let dmReads = 0;
  const helpPosts: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: Request | string | URL, init?: RequestInit) => {
    const operation = String(input instanceof Request ? input.url : input).split("/").at(-1);
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body)));
    if (operation === "users.info") {
      profileReads++;
      // Eve's optional name lookup runs before Waka verifies this new DM sender.
      if (fields.user === "UDIRECT" && ++dmReads === 1) return Response.json({ ok: false, error: "user_not_found" });
      if (fields.user === "ULIMITED") {
        limitedReads++;
        return Response.json({ ok: false, error: "ratelimited" }, { status: 429, headers: { "retry-after": "30" } });
      }
      const profile = fields.user === user
        ? { display_name: "Amber", real_name: "Amber Reviewer", email: "reviewer@example.test" }
        : { display_name: "Blue", real_name: "Blue Author", email: "author@example.test" };
      return Response.json({ ok: true, user: { id: fields.user, team_id: teamId, is_restricted: false, profile } });
    }
    if (operation === "conversations.info") return Response.json(room === "unknown"
      ? { ok: false, error: "missing_scope" }
      : { ok: true, channel: { id: fields.channel, is_channel: true, is_private: false, is_shared: room === "external" } });
    if (operation === "conversations.members") {
      audienceChecks++;
      return Response.json({ ok: true, members: [user, "UFOLLOWUP"] });
    }
    if (operation === "users.list") return Response.json({ ok: true, members: [
      { id: user, team_id: teamId, is_restricted: false },
      { id: "UFOLLOWUP", team_id: teamId, is_restricted: room === "guest" },
    ] });
    if (operation === "chat.postMessage") helpPosts.push(fields.text);
    if (operation === "conversations.history") {
      reads.push(fields);
      return Response.json(reads.length === 1
        ? { ok: true, messages: [{ ts: slackTs(Date.now() - 10_000), text: "Earlier discussion" }] }
        : { ok: false, error: "missing_scope" });
    }
    return Response.json({ ok: true, messages: [], channel, ts: root });
  });
  const pending: Promise<unknown>[] = [];
  const sends: { message: string; context?: string[]; auth: NonNullable<MemberAuth["current"]> }[] = [];
  const routes = {
    resolveSession: async () => ({ async *stream() {} }),
    from: () => ({
      send: async (message: string, options: Omit<typeof sends[number], "message">) => {
        sends.push({ ...options, message });
        return { result: async () => ({ outcome: "completed" }) };
      },
      respond: never, cancel: never,
    }),
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  const deliver = async (event: object) => {
    const body = eventBody(event, { event_id: randomUUID(), authorizations: [{ team_id: teamId, user_id: "UBOT", is_bot: true }] });
    assert.equal((await slackPostRoute.handler(slackRequest(body, { signedWith: secret }), routes)).status, 200);
    await Promise.all(pending.splice(0));
  };
  const mention = { type: "app_mention", user, channel, channel_type: "channel", text: "<@UBOT> What did we decide?", ts: root };
  await deliver(mention);
  assert.match(sends[0].context?.join("") ?? "", /<slack_channel_context>[\s\S]*Earlier discussion/);
  assert.equal(reads[0].channel, channel);
  assert.equal(reads[0].latest, root);
  const names = "<sender>\ntype: user\nid: UASK\ndisplay_name: Amber\nreal_name: Amber Reviewer\n";
  const sender = names + "email: reviewer@example.test\n</sender>";
  assert.ok(sends[0].message.includes(sender));
  await deliver({ type: "message", channel, channel_type: "channel", user: "ULIMITED", text: "Check the notes",
    ts: slackTs(Date.now() - 2_000), thread_ts: root });
  await deliver({ ...mention, user: "UFOLLOWUP", text: "<@UBOT> What did Amber ask?", ts: slackTs(Date.now(), 2), thread_ts: root });
  const [history, current] = sends[1].message.split("</slack_thread_context>");
  assert.ok(history.includes(sender));
  assert.ok(history.includes("<sender>\ntype: user\nid: ULIMITED\n</sender>"));
  assert.equal(limitedReads, 2, "first-post membership verification is separate from thread profile lookup");
  assert.ok(current.includes("<sender>\ntype: user\nid: UFOLLOWUP\ndisplay_name: Blue\nreal_name: Blue Author\nemail: author@example.test\n</sender>"));
  assert.equal(audienceChecks, 2, "one audience check per mention, shared by all thread participants");
  await deliver({ type: "message", channel_type: "im", channel: "DDIRECT", user: "UDIRECT", text: "Hello", ts: slackTs(Date.now(), 3) });
  assert.equal(sends.length, 3, "thread reply and DM");
  assert.equal(dmReads, 2, "a failed name lookup does not replace sender verification");
  assert.ok(sends[2].message.includes("<sender>\ntype: user\nid: UDIRECT\n</sender>"));
  const edited = slackTs(Date.now(), 4);
  await deliver({ type: "message", subtype: "message_changed", channel, channel_type: "channel", hidden: true, ts: edited, event_ts: edited,
    message: { type: "message", user, text: "<@UBOT> Updated question", ts: root, edited: { user, ts: edited } },
    previous_message: { type: "message", user, text: mention.text, ts: root },
  });
  assert.equal(sends.length, 4, "edit");
  assert.ok(sends[3].message.includes(sender));
  await recordWakaSlackPost(connection.id, channel, root, slackTs(Date.now(), 5));
  await deliver({ type: "message", channel_type: "channel", user, channel, text: "And then?", ts: slackTs(Date.now(), 6), thread_ts: root });
  assert.equal(sends.length, 5);
  assert.equal(sends[4].auth.attributes.slackFollow, "true");
  assert.equal(reads.length, 1);
  const page = await readCurrentSlackChannelHistory(sends[4].auth, { threadTs: root, limit: 1 });
  assert.equal(page.count, 1);
  assert.equal(page.hasMore, true, "a limited read of the cached thread still reports earlier messages");
  const next = slackTs(Date.now(), 7);
  await deliver({ ...mention, ts: next, thread_ts: next });
  assert.equal(reads.length, 2);
  assert.equal(sends.length, 6);
  assert.match(sends[5].context?.join("") ?? "", /channel-context-unavailable reason="missing_scope"/);
  const help = { ...mention, text: "<@UBOT> HELP", ts: slackTs(Date.now(), 8) };
  await deliver({ ...help, type: "message", channel_type: "im", channel: "DDIRECT", text: "help", ts: slackTs(Date.now(), 9) });
  assert.equal(helpPosts.length, 1);
  assert.ok(helpPosts[0].includes("/docs/channel-slack"));
  assert.equal(sends.length, 6, "DM help bypasses Eve turns, credits and pending interactions");
  assert.equal(reads.length, 2);
  // Channel @mentions and followed threads pass "help" to the model so conversation context is preserved.
  await deliver(help);
  await deliver({ ...help, type: "message", thread_ts: root, text: " Help ", ts: slackTs(Date.now(), 10) });
  assert.equal(helpPosts.length, 1);
  assert.equal(sends.length, 8);
  assert.equal(reads.length, 3);
  assert.equal(limitedReads, 2, "failed profile lookups are cached across replies");
  for (const send of sends.slice(1)) assert.doesNotMatch(send.context?.join("") ?? "", /slack_channel_context/);

  // Re-evaluate the same thread with warm profiles when its audience changes.
  const before = profileReads;
  for (room of ["external", "unknown", "guest"]) {
    const sent: number = sends.length;
    await deliver({ ...mention, ts: slackTs(Date.now(), sent + 10), thread_ts: root });
    assert.equal(sends.length, sent + 1, room);
    const [history, current] = sends.at(-1)!.message.split("</slack_thread_context>");
    assert.ok(history.includes("display_name: Blue\nreal_name: Blue Author\n</sender>"), room);
    assert.ok(current.includes(names + "</sender>"), room);
    assert.doesNotMatch(history + current, /email:|@example\.test/, room);
  }
  const dm = { type: "message", channel_type: "im", channel: "DASK", user, text: "Hello", ts: slackTs(Date.now(), 25) };
  await deliver(dm);
  assert.ok(sends.at(-1)!.message.includes(sender));
  await deliver({ ...dm, text: "Follow up", thread_ts: dm.ts, ts: slackTs(Date.now(), 26) });
  const [dmHistory, dmCurrent] = sends.at(-1)!.message.split("</slack_thread_context>");
  assert.ok(dmHistory.includes(sender) && dmCurrent.includes(sender));
  assert.equal(profileReads, before, "cached profiles are filtered for each delivery");
});

test("signed Slack Connect mentions use isolated seatless sessions, respect pauses and requester identity, and refuse non-human senders", async t => {
  const connection = await connect();
  const channel = "CPARTNERS";
  t.mock.property(process, "env", { ...process.env, FLAGS: "", WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: orgId });
  t.after(async () => {
    await db.delete(tables.slackChannelPolicy).where(eq(tables.slackChannelPolicy.organizationId, orgId));
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
    invalidateSlackConnections();
  });
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: orgId, slackTeamId: teamId, slackChannelId: channel,
    allowExternalPrompt: true, threadReplyMode: "auto",
  });
  const count = () => db.$count(tables.member, eq(tables.member.organizationId, orgId));
  const seats = await count();
  let shared = false;
  let profileReads = 0;
  let historyReads = 0;
  const notices: string[] = [];
  const helpPosts: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const operation = String(input).split("/").at(-1);
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body)));
    const id = fields.user;
    if (operation === "users.info") profileReads++;
    if (operation === "users.info") return Response.json({ ok: true, user: {
      id, team_id: id === "UGUEST" ? teamId : "TPARTNER", is_restricted: id === "UGUEST" || id === "UFOREIGNGUEST",
      is_bot: id === "UROBOT", deleted: id === "UGONE", is_stranger: id === "USTRANGER",
      profile: { display_name: "Visitor", real_name: "Partner Visitor", email: "visitor@example.test" },
    } });
    if (operation === "conversations.info") return Response.json({ ok: true, channel: { id: channel, is_ext_shared: shared } });
    if (operation === "conversations.history") {
      historyReads++;
      return Response.json({ ok: true, messages: [{ ts: slackTs(Date.now() - 60_000), text: "Shared discussion" }] });
    }
    if (operation === "chat.postEphemeral") notices.push(fields.text);
    if (operation === "chat.postMessage" && fields.text?.includes("/docs/channel-slack")) helpPosts.push(fields.text);
    return Response.json({ ok: true, messages: [], channel, ts: slackTs(Date.now(), 1), message_ts: slackTs(Date.now(), 2) });
  });
  const pending: Promise<unknown>[] = [];
  const sends: { address: string; auth: NonNullable<MemberAuth["current"]> }[] = [];
  const messages: string[] = [];
  const contexts: string[] = [];
  const answers: typeof sends = [];
  const routes = {
    resolveSession: async () => ({ async *stream() {
      yield* slackStart(sends[0].auth, "t1");
      yield { type: "interaction.opened", scope: { turnId: "t1" }, data: { interactionId: "lookup" } };
    } }),
    from: (address: string) => ({
      send: async (message: string, { auth, context }: { auth: NonNullable<MemberAuth["current"]>; context?: string[] }) => {
        messages.push(message);
        contexts.push(...context ?? []);
        sends.push({ address, auth });
        return { result: async () => ({ outcome: "completed" }) };
      },
      respond: async (_input: unknown, { auth }: { auth: NonNullable<MemberAuth["current"]> }) => {
        answers.push({ address, auth });
        return { result: async () => ({ outcome: "completed" }) };
      },
      cancel: never,
    }),
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  } as unknown as RouteHandlerArgs<SlackChannelState>;
  const root = slackTs(Date.now() - 1_000);
  let seq = 0;
  const deliver = async (user: string, mention = true, topLevel = false, help = false) => {
    const event = { type: mention ? "app_mention" : "message", user, team: "TPARTNER", channel, channel_type: "channel",
      ts: slackTs(Date.now(), ++seq), thread_ts: topLevel ? undefined : root, text: help ? (mention ? "<@UBOT> help" : "help") : mention ? "<@UBOT> hello" : "side chat" };
    const body = eventBody(event, { event_id: randomUUID(), authorizations: [{ team_id: teamId, user_id: "UBOT", is_bot: true }] });
    assert.equal((await slackPostRoute.handler(slackRequest(body, { signedWith: secret }), routes)).status, 200);
    await Promise.all(pending.splice(0));
  };
  await deliver("UVISITOR");
  shared = true;
  for (const user of ["UGUEST", "UFOREIGNGUEST", "UROBOT", "UGONE", "USTRANGER"]) await deliver(user);
  const pause = (allowExternalChannels: boolean) => db.update(tables.slackConnection).set({ allowExternalChannels })
    .where(eq(tables.slackConnection.id, connection.id));
  await pause(false);
  await deliver("UVISITOR", true, true);
  assert.equal(notices.at(-1), SLACK_EXTERNAL_NOTICE.paused.en);
  await pause(true);
  await recordWakaSlackPost(connection.id, channel, root, slackTs(Date.now(), 1));
  await deliver("UVISITOR", false);
  await deliver("UGUEST", true, true, true);
  await deliver("UFOREIGNGUEST", false, false, true);
  assert.equal(helpPosts.length, 0);
  // External channel "help" is not intercepted with the fixed DM reply: mentions run normally, unmentioned replies stay ignored.
  await deliver("UVISITOR", false, false, true);
  assert.equal(helpPosts.length, 0);
  assert.equal(sends.length, 0);
  await deliver("UVISITOR");
  await deliver("UOTHER");
  await deliver("UVISITOR");
  assert.equal(sends.length, 3);
  assert.ok(messages[0].includes("<sender>\ntype: user\nid: UVISITOR\ndisplay_name: Visitor\nreal_name: Partner Visitor\n</sender>"));
  assert.doesNotMatch(messages.join(""), /email:|@example\.test/);
  assert.notEqual(sends[0].address, sends[1].address);
  assert.deepEqual(sends[0].auth, { authenticator: "waka-slack", principalType: "service", principalId: orgId,
    attributes: { orgId, slackTeamId: teamId, slackUserId: "UVISITOR", slackThreadId: channel + ":" + root, slackExternalSender: "true" } });
  assert.equal(sends[0].address, sends[2].address);
  assert.equal(historyReads, 0);
  await deliver("UVISITOR", true, true);
  assert.equal(sends[3].auth.attributes.slackExternalSender, "true");
  assert.match(contexts.at(-1) ?? "", /<slack_channel_context>[\s\S]*Shared discussion/);
  assert.equal(historyReads, 1);
  assert.equal((await readCurrentSlackChannelHistory(sends[3].auth, {})).count, 1);
  assert.equal(historyReads, 2);
  const beforeClick = profileReads;
  const answer = async (user: string) => {
    const click = new URLSearchParams({ payload: JSON.stringify({
      type: "block_actions", api_app_id: appId, team: { id: teamId }, user: { id: user }, channel: { id: channel },
      container: { type: "message", channel_id: channel, message_ts: root, thread_ts: root },
      message: { ts: root, thread_ts: root },
      actions: [{ action_id: "eve_input:tool-approval:lookup:button:0", value: "approve", type: "button", action_ts: root }],
    }) }).toString();
    const request = slackRequest(click, { signedWith: secret, contentType: "application/x-www-form-urlencoded" });
    assert.equal((await slackPostRoute.handler(request, routes)).status, 200);
    await Promise.all(pending.splice(0));
  };
  await answer("UVISITOR");
  assert.deepEqual(answers[0], sends[0]);
  await answer("UOTHER");
  assert.deepEqual(answers[1], sends[1]);
  await answer("UGUEST");
  await answer("UROBOT");
  shared = false;
  await answer("UVISITOR");
  shared = true;
  await pause(false);
  await answer("UVISITOR");
  await pause(true);
  await db.update(tables.slackChannelPolicy).set({ allowExternalPrompt: false })
    .where(eq(tables.slackChannelPolicy.organizationId, orgId));
  await answer("UVISITOR");
  assert.equal(answers.length, 2);
  assert.ok((await readCurrentSlackChannelHistory(sends[3].auth, {})).error);
  assert.equal(historyReads, 2, "an external session loses history access when the policy is disabled");
  assert.ok(profileReads > beforeClick, "approval clicks must recheck the sender");
  assert.equal(sends.length, 4);
  assert.equal(await count(), seats);
});

test("Composed Slack adapter deduplicates Eve and Waka agent session status calls and preserves title ordering", async () => {
  const adapter = Reflect.get(slack, "adapter") as Record<string, (...args: unknown[]) => Promise<unknown>> & { state: SlackChannelState };
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels/slack"));
  const { ContextContainer, contextStorage } = requireEve("#context/container.js");
  const { SessionKey } = requireEve("#context/keys.js");
  const { emptySessionView, foldLine } = requireEve("#protocol/session-projection/fold.js");

  const runLifecycle = async (opts: {
    channelId: string;
    threadTs: string;
    auth: Record<string, unknown>;
    extraState?: Record<string, unknown>;
    deliverQuiet?: boolean;
    withPauseResume?: boolean;
    withToolCall?: boolean;
  }) => {
    const timeline: [string, unknown][] = [];
    const view = emptySessionView();
    const session = { id: randomUUID(), auth: { current: opts.auth, initiator: opts.auth }, turn: { id: "turn-1" } };
    const context = new ContextContainer();
    context.set(SessionKey, { sessionId: session.id, ...session });
    const state = {
      ...structuredClone(adapter.state),
      channelId: opts.channelId,
      threadTs: opts.threadTs,
      installationTeamId: teamId,
      triggeringUserId: "U1",
      ...opts.extraState,
    };
    const ctx = {
      session,
      view,
      state,
      slack: {
        channelId: opts.channelId,
        threadTs: opts.threadTs,
        teamId,
        request: async (op: string, body: Record<string, unknown>) => {
          timeline.push([op, body]);
          return { ok: true };
        },
      },
      thread: {
        async post(input: unknown) { timeline.push(["thread.post", input]); return { id: "m1" }; },
        async postEphemeral(user: string, input: unknown) { timeline.push(["thread.postEphemeral", { user, input }]); return { id: "e1" }; },
        async startTyping(text?: string) { timeline.push(["thread.startTyping", text ?? ""]); },
      },
    };
    const emit = async (type: string, data: object = {}) => {
      const baseData = type === "turn.started" ? { turnId: "turn-1", cause: { deliveryId: "d1" }, ...data } : { turnId: "turn-1", ...data };
      const event = { type, data: baseData, scope: { turnId: "turn-1" } };
      if (type === "interaction.opened" || type === "call.requested") {
        foldLine(view, { facts: [event] }, view.position, { retention: "operational" });
      }
      await contextStorage.run(context, () => adapter[type](event, ctx));
    };
    if (opts.deliverQuiet) {
      await adapter.deliver({ message: "casual reply", state: { quiet: true }, auth: opts.auth }, ctx);
    }
    await emit("turn.started");
    await emit("model.started", { runId: "r1" });
    if (opts.withToolCall) {
      await emit("call.requested", { callId: "c1", owner: { runId: "r1" }, capability: { kind: "tool", name: "read_file" }, input: {} });
      await emit("call.settled", { callId: "c1", outcome: "completed", label: "Read file" });
      await emit("model.started", { runId: "r2" });
    }
    if (opts.withPauseResume) {
      await emit("turn.paused");
      await emit("interaction.settled", { interactionId: "int-1", outcome: "accepted" });
      await emit("call.started", { callId: "c2" });
    }
    await emit("turn.settled", { outcome: "completed" });
    return timeline;
  };

  // 1. Interactive DM turn: Waka's processing (with title + initiator_user_id) + rename run strictly before Eve's startTyping,
  // and each lifecycle transition (processing -> suspended -> processing -> active) calls agents.sessions.setStatus exactly once.
  const dmAuth = {
    authenticator: "waka-slack",
    principalType: "user",
    principalId: userId,
    attributes: { orgId, userId, memberId: "m1", slackUserId: "U1", slackTeamId: teamId, slackThreadId: "DDM10:1700.10" },
  };
  const dmTimeline = await runLifecycle({
    channelId: "DDM10",
    threadTs: "1700.10",
    auth: dmAuth,
    extraState: { wakaTypedText: "Summarize Q4 metrics", wakaIsDm: true },
    withPauseResume: true,
  });
  const dmStatusCalls = dmTimeline.filter(([op]) => op === "agents.sessions.setStatus");
  assert.deepEqual(dmStatusCalls, [
    ["agents.sessions.setStatus", { channel_id: "DDM10", thread_ts: "1700.10", status: "processing", initiator_user_id: "U1", title: "Summarize Q4 metrics" }],
    ["agents.sessions.setStatus", { channel_id: "DDM10", thread_ts: "1700.10", status: "suspended" }],
    ["agents.sessions.setStatus", { channel_id: "DDM10", thread_ts: "1700.10", status: "processing" }],
    ["agents.sessions.setStatus", { channel_id: "DDM10", thread_ts: "1700.10", status: "active" }],
  ]);
  const firstSetStatusIdx = dmTimeline.findIndex(([op]) => op === "agents.sessions.setStatus");
  const firstRenameIdx = dmTimeline.findIndex(([op]) => op === "agents.sessions.rename");
  const firstTypingIdx = dmTimeline.findIndex(([op]) => op === "thread.startTyping");
  assert.ok(firstSetStatusIdx >= 0 && firstRenameIdx > firstSetStatusIdx && firstTypingIdx > firstRenameIdx,
    `Expected setStatus -> rename -> startTyping ordering, got: ${JSON.stringify(dmTimeline.map(([op]) => op))}`);

  // 2. Scheduled turn (even across tool calls) never calls agents.sessions.setStatus.
  const scheduledAuth = {
    authenticator: "waka-slack",
    principalType: "user",
    principalId: userId,
    attributes: { orgId, userId, memberId: "m1", slackUserId: "U1", slackTeamId: teamId, scheduledSegmentId: "seg-1", scheduledOccurrenceId: "occ-1" },
  };
  const scheduledTimeline = await runLifecycle({
    channelId: "DDM10",
    threadTs: "1700.20",
    auth: scheduledAuth,
    withToolCall: true,
  });
  assert.deepEqual(scheduledTimeline.filter(([op]) => op === "agents.sessions.setStatus"), []);

  // 3. Quiet follow turn (no tools) never calls agents.sessions.setStatus.
  const quietAuth = {
    authenticator: "waka-slack",
    principalType: "user",
    principalId: userId,
    attributes: { orgId, userId, memberId: "m1", slackUserId: "U1", slackTeamId: teamId, slackThreadId: "C10:1700.30", slackFollow: "true" },
  };
  const quietTimeline = await runLifecycle({
    channelId: "C10",
    threadTs: "1700.30",
    auth: quietAuth,
    deliverQuiet: true,
  });
  assert.deepEqual(quietTimeline.filter(([op]) => op === "agents.sessions.setStatus"), []);
});

test("Slack content.completed resolves names only in internal rooms and preserves explicit IDs and tables", async (t) => {
  const replyOrgId = randomUUID();
  const replyUserId = randomUUID();
  const replyEmail = `${replyUserId}@example.test`;
  const replyTeamId = "T" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  await db.insert(tables.user).values({ id: replyUserId, email: replyEmail, name: "Reply User", emailVerified: true });
  await db.insert(tables.organization).values({ id: replyOrgId, name: replyOrgId, slug: replyOrgId });
  const connection = await connect(replyOrgId, replyTeamId);
  const member = await db
    .insert(tables.member)
    .values({ id: randomUUID(), organizationId: replyOrgId, userId: replyUserId, role: "admin", createdAt: new Date() })
    .returning()
    .then(([row]) => requireRow(row));
  t.after(async () => {
    await db.delete(tables.slackConnection).where(eq(tables.slackConnection.id, connection.id));
    await db.delete(tables.organization).where(eq(tables.organization.id, replyOrgId));
    await db.delete(tables.user).where(eq(tables.user.id, replyUserId));
    invalidateSlackConnections();
  });

  let directoryReads = 0;
  t.mock.method(globalThis, "fetch", async (input: Request | string | URL, init?: RequestInit) => {
    const operation = new URL(input instanceof Request ? input.url : input).pathname.split("/").at(-1);
    if (operation === "conversations.info") {
      const id = new URLSearchParams(String(init?.body)).get("channel");
      return Response.json({ ok: true, channel: id === "DDM11" ? { id, is_im: true, user: "UREPLY1" }
        : { id, is_channel: true, is_private: false, is_shared: false } });
    }
    if (operation === "conversations.members") return Response.json({ ok: true, members: ["UBOT", "UREPLY1"] });
    if (operation === "users.list") {
      if (++directoryReads === 1) throw new Error("Directory unavailable");
      return Response.json({ ok: true, members: [
        { id: "U00000001", team_id: replyTeamId, is_restricted: false, profile: { real_name: "Maya Lin" } },
      ] });
    }
    if (operation === "users.info") {
      return Response.json({ ok: true, user: { id: "UREPLY1", team_id: replyTeamId, is_restricted: false, is_ultra_restricted: false, profile: { email: replyEmail } } });
    }
    return Response.json({ ok: true });
  });

  const adapter = Reflect.get(slack, "adapter") as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels/slack"));
  const { ContextContainer, contextStorage } = requireEve("#context/container.js");
  const { SessionKey } = requireEve("#context/keys.js");
  const { emptySessionView } = requireEve("#protocol/session-projection/fold.js");

  const reactions: [string, unknown][] = [];
  const runReply = async (value: string, model?: TurnModel, channelId = "DDM11") => {
    const posts: unknown[] = [];
    const view = emptySessionView();
    const slackThreadId = slackContinuationToken({ channelId, threadTs: "1700.40" });
    const auth = {
      authenticator: "waka-slack",
      principalType: "user",
      principalId: replyUserId,
      attributes: { orgId: replyOrgId, userId: replyUserId, memberId: member.id, slackUserId: "UREPLY1", slackTeamId: replyTeamId, slackThreadId, slackMessageTs: "1700.42" },
    };
    const session = { id: randomUUID(), auth: { initiator: auth, current: auth }, turn: { id: "turn-1" } };
    const context = new ContextContainer();
    context.set(SessionKey, session);
    const ctx = {
      session,
      view,
      state: { channelId, threadTs: "1700.40", installationTeamId: replyTeamId, triggeringUserId: "UREPLY1", postedInThread: true },
      slack: {
        channelId,
        threadTs: "1700.40",
        teamId: replyTeamId,
        request: async (op: string, body: unknown) => {
          if (op.startsWith("reactions.")) {
            reactions.push([op, body]);
            if (model?.command === "deep") throw new Error("missing_scope");
          }
          return { ok: true };
        },
      },
      thread: {
        async post(input: unknown) { posts.push(input); return { id: "m1" }; },
        async postEphemeral() { return { id: "e1" }; },
        async startTyping() {},
      },
    };
    await contextStorage.run(context, async () => {
      if (model) {
        await adapter["turn.started"]({ type: "turn.started", data: { turnId: "turn-1", cause: { deliveryId: "d1" } } }, ctx);
        turnModel.update(() => ({ ...model, turnId: "turn-1" }));
        for (const runId of ["r1", "r2"]) await adapter["model.started"]({ type: "model.started", data: { runId } }, ctx);
      }
      await adapter["content.completed"](
        { type: "content.completed", data: { kind: "text", phase: "reply", runId: "r1", value }, scope: { turnId: "turn-1" } },
        ctx,
      );
      if (model) await adapter["turn.settled"]({ type: "turn.settled", data: { turnId: "turn-1", outcome: "completed" } }, ctx);
    });
    return posts;
  };

  const fast: TurnModel = { modelId: "anthropic/claude-haiku-5.5", command: "fast", commandApplied: true,
    internal: true, locale: "en", displayName: "Claude Haiku 5.5" };
  assert.deepEqual(await runReply("Report", fast), ["Report\n\n_⚡ Fast reply · Claude Haiku 5.5_"]);
  const deep: TurnModel = { ...fast, command: "deep", modelId: "openai/gpt-6.3-astra", displayName: "GPT-6.3 Astra", locale: "zh" };
  assert.deepEqual(await runReply("报告", deep), ["报告\n\n_🧠 深度回复 · GPT-6.3 Astra_"]);
  assert.match(slackModelFooter({ ...fast, locale: "pt-BR" }), /Resposta rápida/);
  assert.match(slackModelFooter({ ...deep, locale: "de" }), /Ausführliche Antwort/);
  for (const inactive of [{ ...fast, internal: false }, { ...fast, commandApplied: false }]) {
    assert.deepEqual(await runReply("Report", inactive), ["Report"]);
  }
  assert.deepEqual(reactions, ["zap", "brain"].flatMap(name => ["reactions.add", "reactions.remove"].map(op =>
    [op, { channel: "DDM11", timestamp: "1700.42", name }])));
  // 1. Plain reply with bare @U ID wraps it as <@U...> before posting markdown.
  const plainPosts = await runReply("Here is the pass. @U0C9FQPDK3L, tell me what to cross-check.");
  assert.deepEqual(plainPosts, ["Here is the pass. <@U0C9FQPDK3L>, tell me what to cross-check."]);

  // 2. Reply with a compact Markdown table sends Block Kit markdown + table blocks and normalizes @U mentions.
  const tablePosts = await runReply([
    "@U0C9FQPDK3L Cheapest nonstops:",
    "",
    "| Airline | Out | Back |",
    "| --- | --- | --- |",
    "| Frontier | $44 | $158 |",
    "| Southwest | $174 | $210 |",
    "",
    "I'd pick Southwest.",
  ].join("\n"));
  assert.equal(tablePosts.length, 1);
  const posted = tablePosts[0] as { blocks: { type: string }[]; text: string };
  assert.ok(Array.isArray(posted.blocks));
  assert.deepEqual(posted.blocks.map((b) => b.type), ["markdown", "table", "markdown"]);
  assert.match(JSON.stringify(posted.blocks[0]), /<@U0C9FQPDK3L>/);
  assert.match(posted.text, /<@U0C9FQPDK3L>/);

  assert.deepEqual(await runReply("Draft for @Maya Lin"), ["Draft for @Maya Lin"]);
  assert.deepEqual(await runReply("Done", undefined, "CROOM"), ["Done"]);
  assert.equal(directoryReads, 0);
  assert.deepEqual(await runReply("@Maya Lin", undefined, "CROOM"), ["@Maya Lin"], "lookup failure still delivers");
  assert.deepEqual(await runReply("@Maya Lin", undefined, "CROOM"), ["<@U00000001>"]);
  assert.deepEqual(await runReply("@Maya Lin"), ["@Maya Lin"], "DM drafts never use a warm cache");
  const footer = slackModelFooter(fast);
  assert.deepEqual(await runReply("@Maya Lin", fast), ["@Maya Lin" + footer]);
  assert.deepEqual(await runReply("@Maya Lin", fast, "CROOM"), ["<@U00000001>" + footer]);
  const table = "| Owner | Status |\n| --- | --- |\n| @Maya Lin | Done |";
  const [reply] = await runReply(table, fast, "CROOM") as [typeof posted];
  assert.equal(reply.text, table.replace("@Maya Lin", "<@U00000001>") + footer);
  assert.match(JSON.stringify(reply.blocks[0]), /"user_id":"U00000001"/);
  assert.deepEqual(reply.blocks.slice(1), [{ type: "markdown", text: footer.trim() }]);
  assert.equal(directoryReads, 2);
});
