import { db, requireRow, startWhatsappBinding, tables, webThreadId } from "@waka/db";
import { eq, inArray, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";

import type { DynamicContext, ToolContext } from "eve/tools";
import type { TelegramMessage } from "eve/channels/telegram";

import { GET as connectIcon } from "../../app/(app)/connect/[token]/icon/route";
import { GET as slackOAuthCallback } from "../../app/api/slack/oauth/callback/route";
import { setActiveOrgSwitcherForTests, setSessionResolverForTests } from "../../lib/auth/session-user";
import { connectsDirectly, readChatConnect, setConnectCallbackDeliveryForTests, startChatConnect, startChatConnectDirect } from "../../lib/api/chat-connect";
import { setSlackConnectCallbackDeliveryForTests } from "../../lib/api/slack-oauth";
import { sealConnectLink, type ConnectLink } from "../../lib/connect-link";
import { invalidateSlackConnections } from "../../lib/slack-connection";
import { chatAppAuthKey, chatAppSignIn, chatAppSignInInstructions } from "./chat-app-sign-in";
import { runtimeCapabilities } from "./runtime-capabilities";
import { resolveSlackMember } from "./slack-member";
import { slackRoomFixture } from "./slack-room-fixture";
import { telegramIntake } from "./telegram-intake";
import { memberAuth } from "./whatsapp-auth";
import { whatsappIntake } from "./whatsapp-intake";
import dynamicChatApps, { chatAppTools } from "../tools/chat-apps";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");

const orgId = randomUUID();
const adminUserId = randomUUID();
const memberUserId = randomUUID();
const adminMemberId = randomUUID();
const regularMemberId = randomUUID();
const base = "http://localhost:3000";
const CALLBACK = "https://waka.test/eve/connections/chat-app/callback/attempt/secret";

let delivered: { url: string; params: Record<string, string> }[] = [];

function webCtx(userId: string, memberId: string, authenticator: "waka-web" | "waka-slack" | "waka-whatsapp" = "waka-web") {
  const threadId = authenticator === "waka-web" ? webThreadId(memberId) : "slack:C123:1.0";
  const auth = memberAuth(authenticator, { orgId, userId, memberId }, authenticator === "waka-web"
    ? { webThreadId: threadId }
    : authenticator === "waka-slack"
      ? { slackTeamId: "T_TEAM", slackUserId: "U_USER", slackThreadId: threadId }
      : { waUserId: "wa-1", waChatId: "wa-chat-1" });
  const session = { auth: { current: auth, initiator: auth } };
  return { auth, session };
}

async function exec<TOut = Record<string, unknown>>(
  tool: { execute?: (input: never, ctx: ToolContext) => unknown },
  input: unknown,
  ctx: ToolContext,
): Promise<TOut> {
  return await (tool.execute as (i: unknown, c: ToolContext) => Promise<TOut>)(input, ctx);
}

before(async () => {
  process.env.CHANNEL_SECRET_KEY ||= "test-channel-secret-key-32chars!!";
  process.env.BETTER_AUTH_URL = base;
  delete process.env.WAKA_E2E_SLACK_ORIGIN;
  await db.insert(tables.user).values([
    { id: adminUserId, name: "Tom Admin", email: `tom-${adminUserId.slice(0, 6)}@example.test`, locale: "zh", emailVerified: true },
    { id: memberUserId, name: "Mia Member", email: `mia-${memberUserId.slice(0, 6)}@example.test`, locale: "zh", emailVerified: true },
  ]);
  await db.insert(tables.organization).values({ id: orgId, name: "Chat App Org", slug: `ca-${orgId.slice(0, 8)}` });
  await db.insert(tables.member).values([
    { id: adminMemberId, organizationId: orgId, userId: adminUserId, role: "admin" },
    { id: regularMemberId, organizationId: orgId, userId: memberUserId, role: "member" },
  ]);
  const deliverSpy = async (url: string, params: Record<string, string>) => {
    delivered.push({ url, params });
    return "delivered" as const;
  };
  setConnectCallbackDeliveryForTests(deliverSpy);
  setSlackConnectCallbackDeliveryForTests(deliverSpy);
});

beforeEach(async () => {
  delivered = [];
  setSessionResolverForTests(async () => null);
  setActiveOrgSwitcherForTests(undefined);
  await db.delete(tables.whatsappBinding).where(inArray(tables.whatsappBinding.memberId, [adminMemberId, regularMemberId]));
  await db.delete(tables.telegramBinding).where(inArray(tables.telegramBinding.memberId, [adminMemberId, regularMemberId]));
  await db.delete(tables.slackConnection).where(eq(tables.slackConnection.organizationId, orgId));
  await db.execute(sql`DELETE FROM chat_state_cache WHERE key_prefix IN ('connect-link', 'telegram-connect-cb', 'whatsapp-connect-cb', 'slack-connect-cb')`);
  invalidateSlackConnections();
});

after(async () => {
  setConnectCallbackDeliveryForTests(null);
  setSlackConnectCallbackDeliveryForTests(null);
  setSessionResolverForTests(undefined);
  setActiveOrgSwitcherForTests(undefined);
  await db.delete(tables.whatsappBinding).where(inArray(tables.whatsappBinding.memberId, [adminMemberId, regularMemberId]));
  await db.delete(tables.telegramBinding).where(inArray(tables.telegramBinding.memberId, [adminMemberId, regularMemberId]));
  await db.delete(tables.slackConnection).where(eq(tables.slackConnection.organizationId, orgId));
  await db.delete(tables.member).where(eq(tables.member.organizationId, orgId));
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId));
  await db.delete(tables.user).where(inArray(tables.user.id, [adminUserId, memberUserId]));
  await db.$client.end();
});

test("runtimeCapabilities exposes memberRole, teamAdmins (name + email), and chatApps in verified chats while hiding them in unverified rooms", async (t) => {
  t.mock.property(process, "env", {
    ...process.env,
    // A developer's .env may set up a Linq line; this test expects none.
    LINQ_API_KEY: "",
    TELEGRAM_BOT_TOKEN: "123456:fake-tg-token",
    WHATSAPP_PHONE_NUMBER_ID: "wa-phone-1",
    WHATSAPP_ACCESS_TOKEN: "wa-token-1",
    WHATSAPP_APP_SECRET: "wa-secret-1",
    WHATSAPP_VERIFY_TOKEN: "wa-verify-1",
    WHATSAPP_DISPLAY_NUMBER: "15550001111",
    SLACK_CLIENT_ID: "cid",
    SLACK_CLIENT_SECRET: "csecret",
    SLACK_SIGNING_SECRET: "ssecret",
  });
  const signal = new AbortController().signal;

  const adminCaps = await runtimeCapabilities(webCtx(adminUserId, adminMemberId).session.auth, signal);
  assert.equal(adminCaps.memberRole, "admin");
  assert.deepEqual(adminCaps.teamAdmins, [{ name: "Tom Admin", email: `tom-${adminUserId.slice(0, 6)}@example.test` }]);
  assert.deepEqual(adminCaps.chatApps, {
    slack: { configured: true, connected: false },
    telegram: { configured: true, linked: false },
    whatsapp: { configured: true, linked: false },
    imessage: { configured: false, linked: false },
  });

  const memberCaps = await runtimeCapabilities(webCtx(memberUserId, regularMemberId).session.auth, signal);
  assert.equal(memberCaps.memberRole, "member");
  assert.deepEqual(memberCaps.teamAdmins, [{ name: "Tom Admin", email: `tom-${adminUserId.slice(0, 6)}@example.test` }]);

  // WhatsApp-only admin stays in teamAdmins by name without leaking synthetic @whatsapp.invalid email.
  const waAdminUserId = randomUUID();
  const waAdminMemberId = randomUUID();
  await db.insert(tables.user).values({
    id: waAdminUserId,
    name: "WhatsApp Admin",
    email: `wa-${waAdminUserId.slice(0, 6)}@whatsapp.invalid`,
    emailVerified: false,
  });
  await db.insert(tables.member).values({
    id: waAdminMemberId,
    organizationId: orgId,
    userId: waAdminUserId,
    role: "admin",
  });
  try {
    const withWaAdmin = await runtimeCapabilities(webCtx(memberUserId, regularMemberId).session.auth, signal);
    assert.deepEqual(withWaAdmin.teamAdmins, [
      { name: "Tom Admin", email: `tom-${adminUserId.slice(0, 6)}@example.test` },
      { name: "WhatsApp Admin" },
    ]);
  } finally {
    await db.delete(tables.member).where(eq(tables.member.id, waAdminMemberId));
    await db.delete(tables.user).where(eq(tables.user.id, waAdminUserId));
  }

  // Unverified Slack room (no matching slackConnection) hides role, teamAdmins, and chatApps.
  const unverified = await runtimeCapabilities(webCtx(memberUserId, regularMemberId, "waka-slack").session.auth, signal);
  assert.equal(unverified.memberRole, "hidden");
  assert.deepEqual(unverified.teamAdmins, { status: "hidden", reason: "audience_unverified" });
  assert.deepEqual(unverified.chatApps, { status: "hidden", reason: "audience_unverified" });
});

test("runtimeCapabilities counts an iMessage link only when it was made through the deployment's current line", async (t) => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LINQ_API_KEY: "key", LINQ_WEBHOOK_SECRET: "whsec_test", LINQ_PHONE_NUMBER: "+15550002222",
    PHOTON_PROJECT_ID: "", PHOTON_API_KEY: "", PHOTON_WEBHOOK_SECRET: "", PHOTON_PHONE_NUMBER: "",
  };
  t.mock.property(process, "env", env);
  await db.insert(tables.imessageBinding).values({
    memberId: regularMemberId, handle: `+1202${String(Date.now()).slice(-7)}`, threadId: `linq:${randomUUID()}`,
    line: "+15550002222", boundAt: new Date(),
  });
  t.after(() => db.delete(tables.imessageBinding).where(eq(tables.imessageBinding.memberId, regularMemberId)));
  const imessage = async () => {
    const caps = await runtimeCapabilities(webCtx(memberUserId, regularMemberId).session.auth, new AbortController().signal);
    assert.ok("imessage" in caps.chatApps);
    return caps.chatApps.imessage;
  };
  assert.deepEqual(await imessage(), { configured: true, linked: true });
  // The deployment now uses another number: the link made through the old one connects nothing.
  env.LINQ_PHONE_NUMBER = "+15550003333";
  assert.deepEqual(await imessage(), { configured: true, linked: false });
});

test("connect_chat_app hides slack from non-admins and from Slack chat, follows chat language, and guides slack_only_unlinked members", async (t) => {
  const env = {
    ...process.env,
    BETTER_AUTH_URL: base,
    TELEGRAM_BOT_TOKEN: "123456:fake-tg-token",
    SLACK_CLIENT_ID: "cid",
    SLACK_CLIENT_SECRET: "csecret",
    SLACK_SIGNING_SECRET: "ssecret",
  };
  t.mock.property(process, "env", env);

  // Dynamic tool registration: Web admin gets whatsapp + telegram + slack; Web member and Slack admin get whatsapp + telegram only.
  const adminWebTools = await dynamicEvaluate(dynamicChatApps)({ session: webCtx(adminUserId, adminMemberId).session } as unknown as DynamicContext);
  assert.ok(adminWebTools?.connect_chat_app);
  assert.equal(adminWebTools.connect_chat_app.inputSchema.safeParse({ channel: "slack" }).success, true);
  assert.equal(adminWebTools.connect_chat_app.inputSchema.safeParse({ channel: "telegram" }).success, true);
  assert.equal(adminWebTools.connect_chat_app.inputSchema.safeParse({ channel: "whatsapp" }).success, true);

  const memberWebTools = await dynamicEvaluate(dynamicChatApps)({ session: webCtx(memberUserId, regularMemberId).session } as unknown as DynamicContext);
  assert.ok(memberWebTools?.connect_chat_app);
  assert.equal(memberWebTools.connect_chat_app.inputSchema.safeParse({ channel: "whatsapp" }).success, true);
  assert.equal(memberWebTools.connect_chat_app.inputSchema.safeParse({ channel: "telegram" }).success, true);
  assert.equal(memberWebTools.connect_chat_app.inputSchema.safeParse({ channel: "slack" }).success, false);

  const { team, attrs, room } = await slackRoomFixture(t, orgId, { USENDER: `tom-${adminUserId.slice(0, 6)}@example.test` });
  const adminSlack = (channel: string) => ({ auth: { current: memberAuth("waka-slack",
    { orgId, userId: adminUserId, memberId: adminMemberId }, attrs(channel + ":1.0")) } });
  const adminSlackTools = await dynamicEvaluate(dynamicChatApps)({ session: adminSlack("DDIRECT") } as unknown as DynamicContext);
  const shared = { session: adminSlack("CPUBLIC") };
  const caps = await runtimeCapabilities(shared.session.auth, new AbortController().signal);
  assert.equal(caps.audience, "public");
  assert.ok("telegram" in caps.chatApps && !("linked" in caps.chatApps.telegram));
  assert.ok("whatsapp" in caps.chatApps && !("linked" in caps.chatApps.whatsapp));
  assert.ok("imessage" in caps.chatApps && !("linked" in caps.chatApps.imessage));
  assert.equal(await dynamicEvaluate(dynamicChatApps)(shared as unknown as DynamicContext), null);
  assert.deepEqual(await exec(adminWebTools.connect_chat_app, { channel: "telegram" }, shared as unknown as ToolContext),
    { ok: false, status: "direct_chat_required", channel: "telegram" });
  assert.deepEqual(await exec(adminWebTools.connect_chat_app, { channel: "whatsapp" }, shared as unknown as ToolContext),
    { ok: false, status: "direct_chat_required", channel: "whatsapp" });
  assert.ok(adminSlackTools?.connect_chat_app);
  assert.equal(adminSlackTools.connect_chat_app.inputSchema.safeParse({ channel: "whatsapp" }).success, true);
  assert.equal(adminSlackTools.connect_chat_app.inputSchema.safeParse({ channel: "telegram" }).success, true);
  assert.equal(adminSlackTools.connect_chat_app.inputSchema.safeParse({ channel: "slack" }).success, false);

  // WhatsApp and scheduled runs do not expose connect_chat_app.
  assert.equal(await dynamicEvaluate(dynamicChatApps)({ session: webCtx(adminUserId, adminMemberId, "waka-whatsapp").session } as unknown as DynamicContext), null);

  // Chinese account (locale=zh) writing in English gets an English connect card; omitting language falls back to zh.
  const targetEn = { orgId, userId: memberUserId, memberId: regularMemberId, channel: "telegram" as const, locale: "en" as const, callId: "c-en" };
  const startedEn = await chatAppSignIn(targetEn, env).startAuthorization({
    principal: { type: "user", id: memberUserId },
    callbackUrl: CALLBACK,
  } as never);
  assert.equal(startedEn.challenge.instructions, chatAppSignInInstructions("telegram", "en"));

  let capturedInstructions = "";
  const memberSession = webCtx(memberUserId, regularMemberId).session;
  await assert.rejects(() => exec(memberWebTools.connect_chat_app, { channel: "telegram", language: "en" }, {
    session: memberSession,
    callId: "c-lang-en",
    abortSignal: new AbortController().signal,
    async getToken(provider: ReturnType<typeof chatAppSignIn>) {
      const started = await provider.startAuthorization({ principal: { type: "user", id: memberUserId }, callbackUrl: CALLBACK } as never);
      capturedInstructions = started.challenge.instructions ?? "";
      throw new Error("WAIT_SIGN_IN");
    },
  } as unknown as ToolContext), /WAIT_SIGN_IN/);
  assert.equal(capturedInstructions, chatAppSignInInstructions("telegram", "en"));

  await assert.rejects(() => exec(memberWebTools.connect_chat_app, { channel: "telegram" }, {
    session: memberSession,
    callId: "c-lang-default",
    abortSignal: new AbortController().signal,
    async getToken(provider: ReturnType<typeof chatAppSignIn>) {
      const started = await provider.startAuthorization({ principal: { type: "user", id: memberUserId }, callbackUrl: CALLBACK } as never);
      capturedInstructions = started.challenge.instructions ?? "";
      throw new Error("WAIT_SIGN_IN");
    },
  } as unknown as ToolContext), /WAIT_SIGN_IN/);
  assert.equal(capturedInstructions, chatAppSignInInstructions("telegram", "zh"));

  // slack_only_unlinked member asking for Telegram is guided to link web account first (no sign-in card).
  let signInCalled = false;
  room.peer = "USLACKONLY";
  const slackOnly = await resolveSlackMember(room.peer, team);
  assert.ok(slackOnly);
  t.after(async () => { await db.delete(tables.user).where(eq(tables.user.id, slackOnly.userId)); });
  const slackOnlySession = { auth: { current: memberAuth("waka-slack", slackOnly, attrs("DSECOND:1.0", room.peer)) } };
  const slackOnlyRes = await exec<{ ok: boolean; status: string }>(chatAppTools(false, env).connect_chat_app, { channel: "telegram" }, {
    session: slackOnlySession,
    callId: "c-slack-only",
    abortSignal: new AbortController().signal,
    async getToken() {
      signInCalled = true;
      return { token: "unused" };
    },
  } as unknown as ToolContext);
  assert.equal(slackOnlyRes.ok, false);
  assert.equal(slackOnlyRes.status, "requires_web_account");
  assert.equal(signInCalled, false);

  // Defense-in-depth: non-admin invoking slack connect directly is denied with teamAdmins.
  const deniedSlack = await exec<{ ok: boolean; status: string; teamAdmins?: unknown[] }>(chatAppTools(true, env).connect_chat_app, { channel: "slack" }, {
    session: memberSession,
    callId: "c-non-admin-slack",
    abortSignal: new AbortController().signal,
    async getToken() {
      signInCalled = true;
      return { token: "unused" };
    },
  } as unknown as ToolContext);
  assert.equal(deniedSlack.ok, false);
  assert.equal(deniedSlack.status, "admin_required");
  assert.equal(deniedSlack.teamAdmins?.length, 1);
  assert.equal(signInCalled, false);
});

test("Telegram chat-connect link serves SVG icon, mints one-time /start code, and resumes chat exactly once on duplicate /start", async (t) => {
  const env = { ...process.env, BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: "test-auth-secret-32chars-minimum!", TELEGRAM_BOT_TOKEN: "123456:fake-tg-token" };
  t.mock.property(process, "env", env);
  t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith("/getMe")) return Response.json({ ok: true, result: { username: "waka_test_bot" } });
    if (url.endsWith("/setWebhook")) return Response.json({ ok: true, result: true });
    throw new Error(`Unexpected fetch ${url}`);
  });

  const token = sealConnectLink({
    kind: "channel", orgId, userId: memberUserId, memberId: regularMemberId,
    service: "telegram", scope: "personal", callbackUrl: CALLBACK, expiresAt: Date.now() + 60_000,
  });

  // Icon route serves inline Telegram SVG without consuming the link.
  const iconRes = await connectIcon(new Request(`${base}/connect/${token}/icon`), { params: Promise.resolve({ token }) });
  assert.equal(iconRes.status, 200);
  assert.match(iconRes.headers.get("content-type") ?? "", /image\/svg\+xml/);
  assert.match(await iconRes.text(), /<svg/);

  // Landing page works even without a browser session (e.g. opened from Slack).
  const read = await readChatConnect(token, null);
  assert.equal(read.ok, true);
  if (!read.ok) return;
  assert.equal(read.summary.serviceName, "Telegram");
  assert.equal(read.adminRequired, false);

  // POST /api/connect/start claims the link and redirects to t.me with a 10-minute one-time code.
  const startRes = await startChatConnect(new Request(`${base}/api/connect/start`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }).toString(),
  }));
  assert.equal(startRes.status, 303);
  const location = startRes.headers.get("location") ?? "";
  const match = /^https:\/\/t\.me\/waka_test_bot\?start=([a-zA-Z0-9_-]{32})$/.exec(location);
  assert.ok(match, `expected t.me deep link, got ${location}`);
  const code = match[1]!;

  // Second click on the same link is rejected as expired.
  const secondStart = await startChatConnect(new Request(`${base}/api/connect/start`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }).toString(),
  }));
  assert.equal(secondStart.headers.get("location"), "/connect/done?state=expired");

  // Telegram /start binds the account and wakes the chat callback once; duplicate /start wakes 0 additional times.
  const tgMessage = (text: string): TelegramMessage => ({
    chat: { id: "998877", type: "private" },
    from: { id: "998877", isBot: false },
    text,
    caption: "",
    attachments: [],
  } as unknown as TelegramMessage);
  const intake1 = await telegramIntake(tgMessage(`/start ${code}`), env);
  assert.ok(intake1 && "reply" in intake1);
  assert.match(intake1.reply, /Linked to Waka for Chat App Org/);
  assert.equal(delivered.length, 1);
  assert.deepEqual(delivered[0], { url: CALLBACK, params: { outcome: "connected", connection: regularMemberId } });

  const intake2 = await telegramIntake(tgMessage(`/start ${code}`), env);
  assert.ok(intake2 && "reply" in intake2);
  assert.match(intake2.reply, /wrong or expired/);
  assert.equal(delivered.length, 1);

  // Resumed connect_chat_app settles eve's sign-in via finishedChatAppSignIn and reports connected (not already_connected).
  const resumed = await exec<{ ok: boolean; status: string; openUrl: string | null }>(
    chatAppTools(false, env).connect_chat_app,
    { channel: "telegram" },
    {
      session: webCtx(memberUserId, regularMemberId).session,
      callId: "c-tg-resume",
      abortSignal: new AbortController().signal,
      async getToken(provider: ReturnType<typeof chatAppSignIn>, opts: { authKey: string }) {
        assert.equal(opts.authKey, chatAppAuthKey({ channel: "telegram", callId: "c-tg-resume" }));
        return provider.completeAuthorization({ callback: { params: { outcome: "connected", connection: regularMemberId } } } as never);
      },
    } as unknown as ToolContext,
  );
  assert.equal(resumed.ok, true);
  assert.equal(resumed.status, "connected");
  assert.equal(resumed.openUrl, "https://t.me/waka_test_bot");
});

test("Slack chat-connect link enforces admin session, serves SVG icon, completes OAuth once, and ignores tampered state callbacks", async (t) => {
  const env = {
    ...process.env,
    BETTER_AUTH_URL: base,
    SLACK_CLIENT_ID: "cid",
    SLACK_CLIENT_SECRET: "csecret",
    SLACK_SIGNING_SECRET: "ssecret",
  };
  t.mock.property(process, "env", env);
  let exchangeCalls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    const url = new URL(input);
    if (url.pathname === "/api/oauth.v2.access") {
      exchangeCalls++;
      if (exchangeCalls > 1) return Response.json({ ok: false, error: "invalid_code" }, { status: 400 });
      await new Promise((resolve) => setTimeout(resolve, 25));
      return Response.json({
        ok: true, token_type: "bot", access_token: "xoxb-chat-slack-token",
        team: { id: "T_CHAT_CONNECT", name: "Chat Connected Workspace" }, bot_user_id: "UBOT99", app_id: "AAPP99",
      });
    }
    throw new Error(`Unexpected fetch ${url}`);
  });

  const slackLink: ConnectLink = {
    kind: "channel", orgId, userId: adminUserId, memberId: adminMemberId,
    service: "slack", scope: "team", callbackUrl: CALLBACK, expiresAt: Date.now() + 60_000,
  };
  const token = sealConnectLink(slackLink);

  // Icon route serves Slack SVG.
  const iconRes = await connectIcon(new Request(`${base}/connect/${token}/icon`), { params: Promise.resolve({ token }) });
  assert.equal(iconRes.status, 200);
  assert.match(iconRes.headers.get("content-type") ?? "", /image\/svg\+xml/);

  // Without signed-in admin browser session, adminRequired is true and start is blocked.
  const anonRead = await readChatConnect(token, null);
  assert.equal(anonRead.ok, true);
  if (anonRead.ok) assert.equal(anonRead.adminRequired, true);
  const anonStart = await startChatConnect(new Request(`${base}/api/connect/start`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }).toString(),
  }));
  assert.equal(anonStart.headers.get("location"), "/connect/done?state=admin_required");

  // Signed in as the requesting admin starts Slack OAuth with encrypted cookie carrying connectCallbackUrl.
  setSessionResolverForTests(async () => adminUserId);
  const adminStart = await startChatConnect(new Request(`${base}/api/connect/start`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }).toString(),
  }));
  assert.equal(adminStart.status, 302);
  const oauthUrl = new URL(adminStart.headers.get("location")!);
  assert.equal(oauthUrl.origin, "https://slack.com");
  const state = oauthUrl.searchParams.get("state")!;
  const cookie = adminStart.headers.get("set-cookie")!.split(";")[0]!;

  // Tampered state callback must NOT deliver a failure or kill the pending sign-in.
  const tampered = await slackOAuthCallback(new Request(`${base}/api/slack/oauth/callback?state=wrong-state&code=abc`, {
    headers: { cookie },
  }));
  assert.equal(tampered.status, 302);
  assert.match(tampered.headers.get("location")!, /\/connect\/done\?state=expired/);
  assert.equal(delivered.length, 0);

  // Concurrent callbacks with the same state/code exchange the code once and deliver connected once (never failed).
  const [doneA, doneB] = await Promise.all([
    slackOAuthCallback(new Request(`${base}/api/slack/oauth/callback?state=${encodeURIComponent(state)}&code=good`, {
      headers: { cookie },
    })),
    slackOAuthCallback(new Request(`${base}/api/slack/oauth/callback?state=${encodeURIComponent(state)}&code=good`, {
      headers: { cookie },
    })),
  ]);
  assert.equal(doneA.status, 302);
  assert.equal(doneB.status, 302);
  assert.equal(exchangeCalls, 1);
  const locations = [doneA.headers.get("location")!, doneB.headers.get("location")!];
  assert.ok(locations.includes(`${base}/connect/done?state=connected&service=Slack&svc=slack&delivery=delivered`), `unexpected locations: ${locations}`);
  assert.ok(locations.some((loc) => loc.includes("state=processing") || loc.includes("delivery=ended")), `unexpected duplicate location: ${locations}`);
  assert.equal(delivered.length, 1);
  assert.deepEqual(delivered[0], { url: CALLBACK, params: { outcome: "connected", connection: orgId } });
  const stored = await db.query.slackConnection.findFirst({ where: { organizationId: orgId } }).then(requireRow);
  assert.equal(stored.slackTeamName, "Chat Connected Workspace");

  // Replaying the exact callback after completion delivers 0 additional callbacks and reports connected/ended.
  const done2 = await slackOAuthCallback(new Request(`${base}/api/slack/oauth/callback?state=${encodeURIComponent(state)}&code=good`, {
    headers: { cookie },
  }));
  assert.equal(done2.status, 302);
  assert.equal(done2.headers.get("location"), `${base}/connect/done?state=connected&service=Slack&svc=slack&delivery=ended`);
  assert.equal(exchangeCalls, 1);
  assert.equal(delivered.length, 1);
});

test("WhatsApp chat-connect guards unconfigured/unverified/slack-only, redirects to /channels?connect=whatsapp, stays reusable, switches active org, and resumes chat once on link", async (t) => {
  const waEnv = {
    ...process.env,
    BETTER_AUTH_URL: base,
    WHATSAPP_PHONE_NUMBER_ID: "wa-phone-9",
    WHATSAPP_ACCESS_TOKEN: "wa-token-9",
    WHATSAPP_APP_SECRET: "wa-secret-9",
    WHATSAPP_VERIFY_TOKEN: "wa-verify-9",
    WHATSAPP_DISPLAY_NUMBER: "15550009999",
  };
  t.mock.property(process, "env", waEnv);

  const memberSession = webCtx(memberUserId, regularMemberId).session;

  // Unconfigured deployment returns not_configured without calling getToken.
  const unconfiguredEnv = { ...waEnv, WHATSAPP_DISPLAY_NUMBER: "" };
  assert.deepEqual(
    await exec(chatAppTools(false, unconfiguredEnv).connect_chat_app, { channel: "whatsapp" }, {
      session: memberSession,
      callId: "c-wa-unconfigured",
      abortSignal: new AbortController().signal,
      async getToken() { throw new Error("should not call getToken"); },
    } as unknown as ToolContext),
    { ok: false, status: "not_configured", channel: "whatsapp" },
  );

  // Unverified email member is prompted to verify email before linking WhatsApp.
  const unverifiedUserId = randomUUID();
  const unverifiedMemberId = randomUUID();
  await db.insert(tables.user).values({ id: unverifiedUserId, name: "Unverified", email: `unv-${unverifiedUserId.slice(0, 6)}@example.test`, emailVerified: false });
  await db.insert(tables.member).values({ id: unverifiedMemberId, organizationId: orgId, userId: unverifiedUserId, role: "member" });
  t.after(async () => {
    await db.delete(tables.member).where(eq(tables.member.id, unverifiedMemberId));
    await db.delete(tables.user).where(eq(tables.user.id, unverifiedUserId));
  });
  const unverifiedRes = await exec<{ ok: boolean; status: string }>(
    chatAppTools(false, waEnv).connect_chat_app,
    { channel: "whatsapp" },
    {
      session: webCtx(unverifiedUserId, unverifiedMemberId).session,
      callId: "c-wa-unverified",
      abortSignal: new AbortController().signal,
      async getToken() { throw new Error("should not call getToken"); },
    } as unknown as ToolContext,
  );
  assert.equal(unverifiedRes.ok, false);
  assert.equal(unverifiedRes.status, "email_verification_required");

  // Instructions follow requested language across all 4 locales.
  for (const locale of ["zh", "en", "pt-BR", "de"] as const) {
    const started = await chatAppSignIn(
      { orgId, userId: memberUserId, memberId: regularMemberId, channel: "whatsapp", locale, callId: `c-wa-${locale}` },
      waEnv,
    ).startAuthorization({ principal: { type: "user", id: memberUserId }, callbackUrl: CALLBACK } as never);
    assert.equal(started.challenge.displayName, "WhatsApp");
    assert.equal(started.challenge.instructions, chatAppSignInInstructions("whatsapp", locale));
  }

  const token = sealConnectLink({
    kind: "channel", orgId, userId: memberUserId, memberId: regularMemberId,
    service: "whatsapp", scope: "personal", callbackUrl: CALLBACK, expiresAt: Date.now() + 60_000,
  });

  // Icon route serves WhatsApp green SVG without consuming the link.
  const iconRes = await connectIcon(new Request(`${base}/connect/${token}/icon`), { params: Promise.resolve({ token }) });
  assert.equal(iconRes.status, 200);
  assert.match(iconRes.headers.get("content-type") ?? "", /image\/svg\+xml/);
  assert.match(await iconRes.text(), /#25D366/);

  // Anonymous visitor (e.g. from Slack DM before web sign-in) must sign in first and is bounced to /login?next=/connect/<token>.
  const anonRead = await readChatConnect(token, null);
  assert.equal(anonRead.ok, true);
  if (!anonRead.ok) return;
  assert.equal(anonRead.summary.serviceName, "WhatsApp");
  assert.equal(anonRead.signInRequired, true);
  assert.equal(anonRead.signedInAsOther, false);
  assert.equal(connectsDirectly(anonRead, null), false);
  const anonStart = await startChatConnect(new Request(`${base}/api/connect/start`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }).toString(),
  }));
  assert.equal(anonStart.status, 303);
  assert.equal(anonStart.headers.get("location"), `/login?next=${encodeURIComponent(`/connect/${token}`)}`);

  // Different signed-in user sees wrong-account notice and does not loop into /login or open another member's dialog.
  setSessionResolverForTests(async () => adminUserId);
  const otherRead = await readChatConnect(token, adminUserId);
  assert.equal(otherRead.ok, true);
  if (!otherRead.ok) return;
  assert.equal(otherRead.signInRequired, true);
  assert.equal(otherRead.signedInAsOther, true);
  assert.equal(connectsDirectly(otherRead, adminUserId), false);
  const otherStart = await startChatConnect(new Request(`${base}/api/connect/start`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }).toString(),
  }));
  assert.equal(otherStart.status, 303);
  assert.equal(otherStart.headers.get("location"), `/connect/${token}?stay=1`);

  // Signed in as link owner: connectsDirectly=true, syncs active org, redirects to /channels?connect=whatsapp, and stays reusable!
  const orgSwitches: { userId: string; orgId: string }[] = [];
  setSessionResolverForTests(async () => memberUserId);
  setActiveOrgSwitcherForTests(async (_req, userId, targetOrgId) => {
    orgSwitches.push({ userId, orgId: targetOrgId });
  });
  const ownerRead = await readChatConnect(token, memberUserId);
  assert.equal(ownerRead.ok, true);
  if (!ownerRead.ok) return;
  assert.equal(ownerRead.signInRequired, false);
  assert.equal(connectsDirectly(ownerRead, memberUserId), true);

  const direct1 = await startChatConnectDirect(new Request(`${base}/api/connect/start?token=${encodeURIComponent(token)}`, {
    method: "GET",
    headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
  }));
  assert.equal(direct1.status, 303);
  assert.equal(direct1.headers.get("location"), "/channels?connect=whatsapp");
  assert.deepEqual(orgSwitches, [{ userId: memberUserId, orgId }]);

  // Re-opening the same card button before linking finishes still jumps cleanly to /channels?connect=whatsapp.
  const direct2 = await startChatConnectDirect(new Request(`${base}/api/connect/start?token=${encodeURIComponent(token)}`, {
    method: "GET",
    headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
  }));
  assert.equal(direct2.status, 303);
  assert.equal(direct2.headers.get("location"), "/channels?connect=whatsapp");

  // WhatsappLinkDialog issues a bind code (or regenerates one) and WhatsApp inbound message completes binding -> callback fires once.
  await startWhatsappBinding(regularMemberId);
  const { code: regenerated } = await startWhatsappBinding(regularMemberId);
  const intake1 = await whatsappIntake({
    waUserId: "5511988887777",
    text: regenerated,
    displayNumber: "15550009999",
    env: waEnv,
  });
  assert.equal(intake1.kind, "reply");
  assert.equal(intake1.reason, "linked");
  assert.equal(delivered.length, 1);
  assert.deepEqual(delivered[0], { url: CALLBACK, params: { outcome: "connected", connection: regularMemberId } });

  // Duplicate / late bind code fires 0 extra callbacks.
  const intake2 = await whatsappIntake({
    waUserId: "5511988887777",
    text: regenerated,
    displayNumber: "15550009999",
    env: waEnv,
  });
  assert.equal(intake2.kind, "reply");
  assert.equal(intake2.reason, "link_invalid");
  assert.equal(delivered.length, 1);

  // Resumed connect_chat_app settles eve's sign-in and reports connected + openUrl; a fresh call reports already_connected.
  const resumed = await exec<{ ok: boolean; status: string; aiChatAvailable: boolean | null; openUrl: string | null }>(
    chatAppTools(false, waEnv).connect_chat_app,
    { channel: "whatsapp" },
    {
      session: memberSession,
      callId: "c-wa-resume",
      abortSignal: new AbortController().signal,
      async getToken(provider: ReturnType<typeof chatAppSignIn>, opts: { authKey: string }) {
        assert.equal(opts.authKey, chatAppAuthKey({ channel: "whatsapp", callId: "c-wa-resume" }));
        return provider.completeAuthorization({ callback: { params: { outcome: "connected", connection: regularMemberId } } } as never);
      },
    } as unknown as ToolContext,
  );
  assert.deepEqual(resumed, {
    ok: true,
    status: "connected",
    channel: "whatsapp",
    aiChatAvailable: true,
    openUrl: "https://wa.me/15550009999",
  });

  const already = await exec<{ ok: boolean; status: string; aiChatAvailable: boolean | null; openUrl: string | null }>(
    chatAppTools(false, waEnv).connect_chat_app,
    { channel: "whatsapp" },
    {
      session: memberSession,
      callId: "c-wa-already",
      abortSignal: new AbortController().signal,
      async getToken(provider: ReturnType<typeof chatAppSignIn>) {
        return provider.getToken({} as never);
      },
    } as unknown as ToolContext,
  );
  assert.deepEqual(already, {
    ok: true,
    status: "already_connected",
    channel: "whatsapp",
    aiChatAvailable: true,
    openUrl: "https://wa.me/15550009999",
  });

  // If WhatsApp was linked in another tab after the card was issued, clicking the pending link settles the turn once.
  const outOfBandCallback = "https://waka.test/eve/connections/chat-app/callback/out-of-band/secret";
  const outOfBandToken = sealConnectLink({
    kind: "channel", orgId, userId: memberUserId, memberId: regularMemberId,
    service: "whatsapp", scope: "personal", callbackUrl: outOfBandCallback, expiresAt: Date.now() + 60_000,
  });
  const settledOnce = await startChatConnectDirect(new Request(`${base}/api/connect/start?token=${encodeURIComponent(outOfBandToken)}`, {
    method: "GET",
    headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
  }));
  assert.equal(settledOnce.status, 303);
  assert.equal(settledOnce.headers.get("location"), "/connect/done?state=connected&service=WhatsApp&svc=whatsapp&delivery=delivered");
  assert.equal(delivered.length, 2);
  assert.deepEqual(delivered[1], { url: outOfBandCallback, params: { outcome: "connected", connection: regularMemberId } });

  const settledReplay = await startChatConnectDirect(new Request(`${base}/api/connect/start?token=${encodeURIComponent(outOfBandToken)}`, {
    method: "GET",
    headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
  }));
  assert.equal(settledReplay.status, 303);
  assert.equal(settledReplay.headers.get("location"), "/connect/done?state=expired");
  assert.equal(delivered.length, 2);
});
