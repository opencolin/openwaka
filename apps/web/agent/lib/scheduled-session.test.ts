import {
  createReminder,
  db,
  ensureChat,
  requireRow,
  readParts,
  scheduledTriggerOf,
  scheduledTriggerParts,
  sealChannelSecret,
  tables,
  telegramThreadId,
  webThreadId,
  whatsappThreadId,
} from "@waka/db";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire, registerHooks } from "node:module";
import { after, before, test } from "node:test";

import { telegramContinuationToken } from "eve/channels/telegram";

import slackChannel from "../channels/slack";
import telegramChannel from "../channels/telegram";
import { memoryGrant } from "./memory-scope";
import reportProblem from "../tools/report_problem";
import { slackWorkspace } from "./slack-room-fixture";
import { scheduledToolsContext } from "./scheduled-tools-fixture";
import scheduledHook from "../hooks/scheduled";
import taskMemory from "../memory/task";
import { invalidateSlackConnections } from "../../lib/slack-connection";
import { dispatchDueReminders, isSharedScheduledAuth, scheduledSessionAddress, scheduledTriggerText } from "./scheduled-run";
import { telegramAuth } from "./telegram-auth";
import { memberAuth } from "./whatsapp-auth";

const orgId = randomUUID();
const userId = randomUUID();
const memberId = randomUUID();
const waUserId = "5511999887766";
const phoneNumberId = "100000000000099";
const telegramUserId = "998877665";
const slackTeamId = "T" + randomUUID().replaceAll("-", "").slice(0, 11).toUpperCase();
const installationId = randomUUID();
const slackChannelId = "C0123456789";
const slackThreadTs = "1796000010.000001";
const slackThread = `${slackChannelId}:${slackThreadTs}`;
const boundAt = new Date("2026-12-01T10:00:00.000Z");

before(async () => {
  process.env.CHANNEL_SECRET_KEY = "scheduled-session-test-encryption-key";
  await db.insert(tables.organization).values({ id: orgId, name: "Scheduled session test", slug: orgId });
  await db
    .insert(tables.user)
    .values({
      id: userId,
      name: "Test Member",
      email: `${userId}@example.test`,
      emailVerified: true,
      timeZone: "UTC",
      locale: "en",
    });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "admin" });
  await db.insert(tables.telegramBinding).values({ memberId, telegramUserId, boundAt });
  await db.insert(tables.slackConnection).values({
      id: installationId, organizationId: orgId, slackTeamId, slackTeamName: "Test Slack", appId: "A12345",
      botUserId: "UBOT", botTokenSealed: sealChannelSecret("xoxb-test-token"),
    });
  invalidateSlackConnections();
});

after(async () => {
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
  await db.delete(tables.user).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  await db.$client.end();
});

function captureReceiveContext<Ctx = never>() {
  const sent: Array<{ address: string; message: unknown; options: Record<string, unknown> }> = [];
  const ctx = {
    from(address: string) {
      return {
        async send(message: unknown, options: Record<string, unknown>) {
          sent.push({ address, message, options });
          return { sessionId: `session:${address}`, deliveryId: "del-1" };
        },
      };
    },
  } as unknown as Ctx;
  return { ctx, sent };
}

test("memberAuth stamps a per-occurrence issuer on scheduled runs and identifies shared personal runs", () => {
  const interactive = memberAuth("waka-web", { orgId, userId, memberId }, { webThreadId: webThreadId(memberId) });
  assert.equal("issuer" in interactive, false);
  assert.equal(isSharedScheduledAuth(interactive), true);

  const personalA = memberAuth("waka-web", { orgId, userId, memberId }, {
    scheduledOccurrenceId: "occ-a", scheduledSegmentId: "seg-a", threadId: webThreadId(memberId), webThreadId: webThreadId(memberId),
  });
  const personalB = memberAuth("waka-web", { orgId, userId, memberId }, {
    scheduledOccurrenceId: "occ-b", scheduledSegmentId: "seg-b", threadId: webThreadId(memberId), webThreadId: webThreadId(memberId),
  });
  assert.equal(personalA.issuer, "scheduled:occ-a");
  assert.equal(personalB.issuer, "scheduled:occ-b");
  assert.notEqual(personalA.issuer, personalB.issuer);
  assert.equal(isSharedScheduledAuth(personalA), true);

  const team = memberAuth("waka-web", { orgId, userId: null, memberId: null }, {
    scheduledOccurrenceId: "occ-org", scheduledSegmentId: "seg-org", threadId: webThreadId(memberId), webThreadId: webThreadId(memberId),
  });
  assert.equal(team.principalType, "service");
  assert.equal(team.issuer, "scheduled:occ-org");
  assert.equal(isSharedScheduledAuth(team), false);

  const baseJob = {
    occurrenceId: "occ-1",
    trigger: "schedule" as const,
    scheduleKind: "once",
    reminderId: "rem-1",
    createdByUserId: userId,
    title: "Follow up",
    instruction: "Check status",
    aisaBudgetMicros: null as number | null,
    scheduledAt: new Date("2026-12-03T10:00:00Z"),
    timeZone: "UTC",
    target: { platform: "web" as const, organizationId: orgId, chatRowId: "chat-1", threadId: webThreadId(memberId), userId, memberId },
  };
  assert.match(scheduledTriggerText({ ...baseJob, visibility: "personal", contextMode: "conversation" }), /original Web chat conversation/);
  assert.doesNotMatch(scheduledTriggerText({ ...baseJob, visibility: "org", contextMode: "task" }), /original Web chat conversation/);
  assert.doesNotMatch(scheduledTriggerText({ ...baseJob, visibility: "personal", contextMode: "conversation" }), /Pre-approved AIsa data budget/);
  assert.match(
    scheduledTriggerText({ ...baseJob, visibility: "personal", contextMode: "task", aisaBudgetMicros: 500_000 }),
    /Pre-approved AIsa data budget for this run: up to US\$0\.50/,
  );
  assert.match(
    scheduledTriggerText({ ...baseJob, visibility: "org", contextMode: "task", aisaBudgetMicros: 0 }),
    /Pre-approved AIsa data budget for this run: US\$0\.00/,
  );
});

test("scheduledSessionAddress maps personal tasks to the conversation address and keeps org tasks isolated across all 4 platforms", () => {
  const webId = webThreadId(memberId);
  const waId = whatsappThreadId(phoneNumberId, waUserId);
  const tgMember = { orgId, userId, memberId, boundAt };

  // Web
  assert.equal(
    scheduledSessionAddress("web", webId, memberAuth("waka-web", { orgId, userId, memberId }, { scheduledOccurrenceId: "occ-web-p" })),
    webId,
  );
  assert.equal(
    scheduledSessionAddress("web", webId, memberAuth("waka-web", { orgId, userId: null, memberId: null }, { scheduledOccurrenceId: "occ-web-o" })),
    JSON.stringify([webId, "occ-web-o"]),
  );

  // WhatsApp
  assert.equal(
    scheduledSessionAddress("whatsapp", waId, memberAuth("waka-whatsapp", { orgId, userId, memberId }, { scheduledOccurrenceId: "occ-wa-p" })),
    JSON.stringify([waId, memberId]),
  );
  assert.equal(
    scheduledSessionAddress("whatsapp", waId, memberAuth("waka-whatsapp", { orgId, userId: null, memberId: null }, { scheduledOccurrenceId: "occ-wa-o" })),
    JSON.stringify([waId, "occ-wa-o"]),
  );

  // Telegram
  assert.equal(
    scheduledSessionAddress("telegram", telegramUserId, telegramAuth(tgMember, telegramUserId, { scheduledOccurrenceId: "occ-tg-p" }, false)),
    JSON.stringify([telegramUserId, memberId, boundAt.toISOString()]),
  );
  assert.equal(
    scheduledSessionAddress("telegram", telegramUserId, telegramAuth(tgMember, telegramUserId, { scheduledOccurrenceId: "occ-tg-o" }, true)),
    JSON.stringify([telegramUserId, "occ-tg-o"]),
  );

  const connection = { id: installationId, allowTeamAccountsInChannels: true };
  const personal = memberAuth("waka-slack", { orgId, userId, memberId }, { scheduledOccurrenceId: "occ-sl-p" });
  assert.equal(scheduledSessionAddress("slack", slackThread, personal, connection), JSON.stringify([slackThread, "team", installationId]));
  assert.equal(scheduledSessionAddress("slack", slackThread, personal, { ...connection, allowTeamAccountsInChannels: false }),
    JSON.stringify([slackThread, memberId]));
  const dm = "D123:" + slackThreadTs;
  assert.equal(scheduledSessionAddress("slack", dm, personal, connection), JSON.stringify([dm, memberId]));
  assert.equal(scheduledSessionAddress("slack", slackThread, { ...personal, attributes: {
    ...personal.attributes, scheduledContextMode: "task",
  } }, connection), JSON.stringify([slackThread, "occ-sl-p"]));
  assert.equal(
    scheduledSessionAddress("slack", slackThread, memberAuth("waka-slack", { orgId, userId: null, memberId: null }, { scheduledOccurrenceId: "occ-sl-o" })),
    JSON.stringify([slackThread, "occ-sl-o"]),
  );
});

test("interactive channels steer but each reminder queues behind running and paused turns", async (t) => {
  t.mock.property(process, "env", {
    ...process.env, TELEGRAM_BOT_TOKEN: "123456:test-telegram-token", BETTER_AUTH_SECRET: "test",
    WHATSAPP_PHONE_NUMBER_ID: phoneNumberId, WHATSAPP_DISPLAY_NUMBER: "100",
    WHATSAPP_ACCESS_TOKEN: "test", WHATSAPP_APP_SECRET: "test", WHATSAPP_VERIFY_TOKEN: "test",
    LINQ_API_KEY: "test", LINQ_WEBHOOK_SECRET: "test", LINQ_PHONE_NUMBER: "+14155550100",
  });
  // tsx loads the channels as CommonJS. Chat SDK exposes only its import condition.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
        return next(specifier, { ...context, conditions: [...context.conditions, "import"] });
      }
    },
  });
  t.after(() => hook.deregister());
  const { reminderSender } = await import("../schedules/reminders");
  const { default: web, retireWebTurn } = await import("../channels/web");
  await t.test("late settlement cannot retire another Web session or turn", async () => {
    const thread = webThreadId(memberId), key = "active:" + thread;
    const sessionId = randomUUID(), turnId = randomUUID();
    const active = JSON.stringify({ sessionId, turnId, receipts: [randomUUID()] });
    await db.execute(sql`INSERT INTO chat_state_cache (key_prefix, cache_key, value) VALUES ('web', ${key}, ${active})`);
    const read = () => db.execute<{ value: string }>(sql`SELECT value FROM chat_state_cache
      WHERE key_prefix = 'web' AND cache_key = ${key}`, "objects");
    await retireWebTurn(thread, randomUUID(), turnId);
    await retireWebTurn(thread, sessionId, randomUUID());
    assert.equal((await read())[0]?.value, active);
    await retireWebTurn(thread, sessionId, turnId);
    assert.equal((await read()).length, 0);
  });
  const { default: imessage, configuredImessage } = await import("../channels/imessage");
  const { default: whatsapp, configuredWhatsapp } = await import("../channels/whatsapp");
  for (const bridge of [await configuredImessage(), await configuredWhatsapp()]) {
    assert.ok(bridge);
    t.after(() => bridge.state.disconnect());
    assert.equal(bridge.channel.turnPolicy, "steer");
  }

  // Exercise Eve's real to().send → receive → from().send path, stopping at the session inbox.
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels"));
  const { createCrossChannelToFn } = requireEve("#channel/cross-channel-receive.js");
  const { isSteeringDelivery } = requireEve("#kernel/admission.js");
  const { principalOf } = requireEve("#kernel/principal.js");
  const channels = { web, imessage, whatsapp, slack: slackChannel, telegram: telegramChannel };
  const targets = Object.entries(channels).map(([name, definition]) => ({ ...definition, name, definition }));
  const inbox = t.mock.fn(async ({ continuationToken }: {
    continuationToken: string;
    command: { turnPolicy: string; auth: unknown; idempotencyKey: string };
  }) => ({
    status: "accepted", sessionId: continuationToken,
  }));
  const send = reminderSender(createCrossChannelToFn({ dispatchContinuation: inbox }, targets));
  const identity = { orgId, userId, memberId };
  const base = { organizationId: orgId, chatRowId: "chat", userId, memberId };
  const destinations = [
    { ...base, platform: "web", threadId: webThreadId(memberId) },
    { ...base, platform: "slack", threadId: slackThread },
    { ...base, platform: "telegram", threadId: telegramThreadId(telegramUserId), telegramUserId },
    { ...base, platform: "whatsapp", threadId: whatsappThreadId(phoneNumberId, waUserId), phoneNumberId, waUserId },
    { ...base, platform: "imessage", threadId: "linq:meeting", handle: "+14155550101", chatType: "p2p" },
  ] as const;
  for (const target of destinations) {
    const { platform, threadId } = target;
    const turnPolicy = channels[platform].turnPolicy;
    assert.equal(turnPolicy, "steer", platform);
    const authenticator = `waka-${platform}` as const;
    const interactive = memberAuth(authenticator, identity);
    const turn = { principal: principalOf(interactive) };
    assert.equal(isSteeringDelivery({ auth: interactive, turnPolicy }, turn), true);
    const occurrenceId = randomUUID();
    const auth = memberAuth(authenticator, identity, {
      scheduledOccurrenceId: occurrenceId, scheduledSegmentId: "segment", threadId,
      webThreadId: threadId, telegramBoundAt: boundAt.toISOString(), slackTeamId,
    });
    await send({ target, occurrenceId, auth, text: "Check stock", title: "Stock" });
    const { command } = inbox.mock.calls.at(-1)!.arguments[0];
    assert.equal(command.idempotencyKey, occurrenceId, platform);
    assert.equal(command.turnPolicy, "queue", platform);
    assert.equal(isSteeringDelivery(command, turn), false, platform);
    // A queued message from the same principal can still withdraw a waiting request.
    assert.equal(isSteeringDelivery({ ...command, auth: interactive }, turn, { heldOnPerson: true }), true, platform);
    assert.equal(isSteeringDelivery(command, turn, { heldOnPerson: true }), false, platform);
  }
  assert.equal(inbox.mock.callCount(), destinations.length);
});

test("Telegram and Slack route receive() to shared vs isolated sessions", async (t) => {
  t.mock.property(process, "env", {
    ...process.env,
    TELEGRAM_BOT_TOKEN: "123456:test-telegram-token",
    BETTER_AUTH_SECRET: "test-auth-secret",
  });

  // Telegram receive()
  {
    const tgMember = { orgId, userId, memberId, boundAt };
    const tgAddress = telegramContinuationToken({ chatId: telegramUserId });
    const personal = captureReceiveContext();
    await telegramChannel.receive!({
      message: "personal tg",
      target: { chatId: telegramUserId },
      auth: telegramAuth(tgMember, telegramUserId, {
        scheduledOccurrenceId: "occ-tg-p", scheduledSegmentId: "seg-tg-p", threadId: telegramThreadId(telegramUserId),
      }, false),
    }, personal.ctx);
    assert.equal(personal.sent[0].address, JSON.stringify([tgAddress, memberId, boundAt.toISOString()]));

    const org = captureReceiveContext();
    await telegramChannel.receive!({
      message: "org tg",
      target: { chatId: telegramUserId },
      auth: telegramAuth(tgMember, telegramUserId, {
        scheduledOccurrenceId: "occ-tg-o", scheduledSegmentId: "seg-tg-o", threadId: telegramThreadId(telegramUserId),
      }, true),
    }, org.ctx);
    assert.equal(org.sent[0].address, JSON.stringify([tgAddress, "occ-tg-o"]));
  }

  // Slack receive()
  {
    const personal = captureReceiveContext();
    await slackChannel.receive!({
      message: "personal slack",
      target: { channelId: slackChannelId, threadTs: slackThreadTs },
      auth: memberAuth("waka-slack", { orgId, userId, memberId }, {
        scheduledOccurrenceId: "occ-sl-p", scheduledSegmentId: "seg-sl-p", threadId: slackThread, slackTeamId,
      }),
    }, personal.ctx);
    assert.equal(personal.sent[0].address, JSON.stringify([slackThread, "team", installationId]));

    const org = captureReceiveContext();
    await slackChannel.receive!({
      message: "org slack",
      target: { channelId: slackChannelId, threadTs: slackThreadTs },
      auth: memberAuth("waka-slack", { orgId, userId: null, memberId: null }, {
        scheduledOccurrenceId: "occ-sl-o", scheduledSegmentId: "seg-sl-o", threadId: slackThread, slackTeamId,
      }),
    }, org.ctx);
    assert.equal(org.sent[0].address, JSON.stringify([slackThread, "occ-sl-o"]));
  }
});

function slackListenerPage(url: string | URL | Request, guest = false) {
  if (String(url).endsWith("/conversations.members")) return Response.json({ ok: true, members: ["UBOT", "ULISTENER"] });
  if (String(url).endsWith("/users.list")) return Response.json({ ok: true, members: [{ id: "ULISTENER", team_id: slackTeamId, is_restricted: guest }] });
}

test("scheduled Slack memory follows the current recipient's workspace role and DM identity", async t => {
  t.mock.property(process, "env", { ...process.env, WAKA_LOCAL_BLOB_DIR: "/tmp/scheduled-test-memory" });
  let guest = true;
  let peer = "UMEMBER";
  const email = `${userId}@example.test`;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init: RequestInit) => {
    const page = slackListenerPage(url);
    if (page) return page;
    const body = Object.fromEntries(new URLSearchParams(String(init.body)));
    if (String(url).endsWith("/conversations.info")) {
      const dm = body.channel.startsWith("D");
      return Response.json({ ok: true, channel: { id: body.channel, is_im: dm, user: dm ? peer : undefined,
        is_channel: !dm, is_shared: false, is_private: false } });
    }
    const byEmail = String(url).endsWith("/users.lookupByEmail");
    assert.ok(byEmail || String(url).endsWith("/users.info"));
    if (byEmail) assert.equal(body.email, email);
    const id = byEmail ? "UMEMBER" : body.user;
    return Response.json({ ok: true, user: { id, team_id: slackTeamId, is_restricted: guest,
      profile: { email: id === "UMEMBER" ? email : "another@example.test" } } });
  });
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
  for (const [channel, visibility] of [["D123", "personal"], ["C123", "org"]] as const) {
    const direct = visibility === "personal";
    const chat = await ensureChat({ platform: "slack", channelId: channel + ":" + slackThreadTs,
      threadRootId: memberId, organizationId: orgId, chatType: direct ? "p2p" : "group" });
    const reminder = await createReminder({ organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Check", instruction: "Check.",
      visibility, timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) }, now: new Date(at.getTime() - 60_000) });
    const jobs: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
    guest = false;
    peer = "UMEMBER";
    await dispatchDueReminders(async job => { jobs.push(job); }, undefined, { reminderIds: [reminder.id] });
    const job = jobs.find(job => job.target.chatRowId === chat.id);
    assert.ok(job);
    const check = (slot: "organization" | "personal") => memoryGrant(slot, { current: job.auth }, new AbortController().signal);
    guest = true;
    peer = "UMEMBER";
    assert.equal(await check("organization"), undefined);
    assert.equal(await check("personal"), undefined);
    guest = false;
    assert.deepEqual(await check("organization"), { scope: [orgId], writable: false });
    assert.deepEqual(await check("personal"), direct ? { scope: [orgId, memberId], writable: false } : undefined);
    if (direct) {
      peer = "UOTHER";
      assert.equal(await check("personal"), undefined);
      peer = "";
      assert.equal(await check("organization"), undefined);
    }
  }
});

test("Telegram reports a missing file as blocked and Slack reports mixed source coverage as partial", async t => {
  const eve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
  const { dynamicEvaluate } = eve("#dynamic/definition.js");
  const { SessionKey } = eve("#context/keys.js");
  const { ContextContainer, contextStorage } = eve("#context/container.js");
  const { emptySessionView } = eve("#protocol/session-projection/fold.js");
  for (const platform of ["telegram", "slack"] as const) {
    const slack = platform === "slack";
    let principal;
    if (slack) {
      const workspace = await slackWorkspace(t);
      const { ctx } = await scheduledToolsContext(workspace, "CPUBLIC:123.456");
      principal = ctx.session.auth.current;
    } else {
      const threadId = telegramThreadId(telegramUserId);
      const chat = await ensureChat({ organizationId: orgId, platform, channelId: threadId, threadRootId: memberId, chatType: "p2p" });
      const turnId = randomUUID(), segmentId = randomUUID();
      const fields = { organizationId: orgId, chatId: chat.id, turnId };
      const parts = scheduledTriggerParts({ reminderId: randomUUID(), title: "Check folder", instruction: "Find the report.", scheduledAt: new Date(), timeZone: "UTC" });
      await db.insert(tables.message).values({ ...fields, id: turnId, role: "user", createdByUserId: userId, parts: JSON.parse(JSON.stringify(parts)) });
      await db.insert(tables.message).values({ ...fields, id: segmentId, role: "assistant", status: "unknown", parts: [] });
      principal = telegramAuth({ orgId, userId, memberId, boundAt }, telegramUserId, { scheduledSegmentId: segmentId, scheduledOccurrenceId: randomUUID(), threadId });
    }
    const outcome = slack ? "partial" : "blocked";
    const text = slack ? "Checked the order feed. The partner site was unavailable." : "I could not locate the report. Which folder contains it?";
    const session = { id: randomUUID(), auth: { current: principal, initiator: principal }, turn: { id: randomUUID() } };
    const tool = dynamicEvaluate(reportProblem)({ session });
    await tool.execute({ outcome, problem: slack ? "missing_tool" : "instruction_unclear", what: "Private diagnostic" }, { session });
    const container = new ContextContainer();
    container.set(SessionKey, session);
    const posts: unknown[] = [];
    const post = async (body: unknown) => { posts.push(body); return { id: "posted" }; };
    const attrs: Record<string, string | undefined> = principal.attributes;
    const teamId = attrs.slackTeamId;
    const segmentId = attrs.scheduledSegmentId;
    assert.ok(segmentId);
    const state = slack ? { channelId: "CPUBLIC", threadTs: "123.456", installationTeamId: teamId, postedInThread: true } : {};
    const context = { state, session, view: emptySessionView(),
      thread: { post }, slack: { channelId: "CPUBLIC", threadTs: "123.456", teamId }, telegram: { chatId: telegramUserId, post },
    };
    const adapter = Reflect.get(slack ? slackChannel : telegramChannel, "adapter");
    await contextStorage.run(container, () => adapter["content.completed"]({
      type: "content.completed", data: { partId: "reply", kind: "text", phase: "reply", value: text }, scope: { turnId: session.turn.id },
    }, context));
    assert.deepEqual(posts, [text]);
    const segment = await db.query.message.findFirst({ where: { id: segmentId }, with: { turn: true } }).then(requireRow);
    assert.equal(segment.status, "done");
    assert.equal(scheduledTriggerOf(readParts(segment.turn.parts))?.taskOutcome, outcome);
    assert.deepEqual(readParts(segment.parts).map(part => part.type), ["tool-post_message"]);
  }
});

test("scheduled hook uses session.auth.current, preserves shared personal sessions, and ends only isolated org sessions", async () => {
  const threadId = webThreadId(memberId);
  const chat = await ensureChat({ platform: "web", channelId: threadId, threadRootId: memberId, organizationId: orgId, chatType: "p2p" });
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);

  async function createScheduledSegment(visibility: "personal" | "org") {
    const reminder = await createReminder({
      organizationId: orgId, createdByUserId: userId, chatId: chat.id,
      title: `Hook ${visibility}`, instruction: "Check.", visibility, timeZone: "UTC",
      schedule: { kind: "once", at: at.toISOString().slice(0, 16) },
      now: new Date(at.getTime() - 60_000),
    });
    const dispatched: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
    await dispatchDueReminders(async (job) => { dispatched.push(job); }, undefined, { reminderIds: [reminder.id] });
    assert.equal(dispatched.length, 1);
    const attributes: Record<string, unknown> = dispatched[0].auth.attributes;
    const segmentId = String(attributes.scheduledSegmentId);
    return { auth: dispatched[0].auth, segmentId };
  }

  const interactiveAuth = memberAuth("waka-web", { orgId, userId, memberId }, { webThreadId: threadId });
  const settledHandler = scheduledHook.events["turn.settled"]!;
  const pausedHandler = scheduledHook.events["turn.paused"]!;

  // Case 1: User started the session (initiator = interactive), then a personal scheduled turn runs (current = personal scheduled).
  {
    const { auth: personalAuth, segmentId } = await createScheduledSegment("personal");
    const tgAuth = { ...personalAuth, authenticator: "waka-telegram" as const };
    const ended: string[] = [];
    const cancelled: string[] = [];
    const ctx = {
      session: { auth: { initiator: interactiveAuth, current: tgAuth } },
      end: (reason?: string) => ended.push(reason ?? ""),
      cancel: (reason?: string) => cancelled.push(reason ?? ""),
    } as never;

    await pausedHandler({ data: { turnId: "turn", awaiting: [] } } as never, ctx);
    assert.equal(cancelled.length, 1);
    assert.match(cancelled[0], /Telegram chat/);
    assert.equal(ended.length, 0);

    await settledHandler({ data: { outcome: "completed" } } as never, ctx);
    assert.equal(ended.length, 0, "personal scheduled run must keep the shared session open");
    const row = await db.query.message.findFirst({ where: { id: segmentId } }).then(requireRow);
    assert.equal(row.status, "done");
  }

  // Case 2: Personal scheduled turn started the session (initiator = scheduled), then a normal user turn runs (current = interactive).
  {
    const { auth: personalAuth, segmentId } = await createScheduledSegment("personal");
    const ended: string[] = [];
    const cancelled: string[] = [];
    const ctx = {
      session: { auth: { initiator: personalAuth, current: interactiveAuth } },
      end: (reason?: string) => ended.push(reason ?? ""),
      cancel: (reason?: string) => cancelled.push(reason ?? ""),
    } as never;

    await pausedHandler({ data: {} } as never, ctx);
    await settledHandler({ data: { outcome: "completed" } } as never, ctx);
    assert.equal(cancelled.length, 0, "interactive user turn must not be cancelled when initiator was scheduled");
    assert.equal(ended.length, 0, "interactive user turn must not end the session");
    const row = await db.query.message.findFirst({ where: { id: segmentId } }).then(requireRow);
    assert.equal(row.status, "unknown");
    await db
      .update(tables.message)
      .set({ status: "done", finishedAt: new Date() })
      .where(eq(tables.message.id, segmentId))
      .returning()
      .then(([row]) => requireRow(row));
  }

  // Case 3: Isolated team (org) scheduled turn settles -> ends its disposable session.
  {
    const { auth: orgAuth, segmentId } = await createScheduledSegment("org");
    const tgOrgAuth = { ...orgAuth, authenticator: "waka-telegram" as const };
    const ended: string[] = [];
    const ctx = {
      session: { auth: { initiator: tgOrgAuth, current: tgOrgAuth } },
      end: (reason?: string) => ended.push(reason ?? ""),
      cancel: () => {},
    } as never;

    await settledHandler({ data: { outcome: "completed" } } as never, ctx);
    assert.deepEqual(ended, ["Scheduled run settled."]);
    const row = await db.query.message.findFirst({ where: { id: segmentId } }).then(requireRow);
    assert.equal(row.status, "done");
  }
});

test("only a scheduled budget pause records the usage limit and sends one notice in either settlement order", async t => {
  t.mock.property(process, "env", { ...process.env, TELEGRAM_BOT_TOKEN: "test" });
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels"));
  const { ContextContainer, contextStorage } = requireEve("#context/container.js");
  const { SessionKey } = requireEve("#context/keys.js");
  const { emptySessionView, foldLine } = requireEve("#protocol/session-projection/fold.js");
  const { snapshotOf } = requireEve("#protocol/session-projection/session-view.js");
  const adapter = Reflect.get(telegramChannel, "adapter");
  const chat = await ensureChat({ platform: "telegram", channelId: telegramThreadId(telegramUserId),
    threadRootId: memberId, organizationId: orgId, chatType: "p2p" });
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
  for (const [kind, hookFirst, locale, expected] of [
    ["budget", true, "en", /usage limit.*smaller.*admin/],
    ["budget", false, "zh", /用量上限.*拆.*管理员/],
    ["budget", true, "de", /Nutzungslimit.*kleinere.*Admin/],
    ["approval", true, "en", /hit an error/],
  ] as const) {
    await db.update(tables.user).set({ locale }).where(eq(tables.user.id, userId));
    const reminder = await createReminder({
      organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Digest", instruction: "Check.",
      visibility: "personal", timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) },
      now: new Date(at.getTime() - 60_000),
    });
    const jobs: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
    await dispatchDueReminders(async job => { jobs.push(job); }, undefined, { reminderIds: [reminder.id] });
    const current = jobs[0].auth;
    const id = String((current.attributes as Record<string, unknown>).scheduledSegmentId);
    const row = () => db.query.message.findFirst({ where: { id } }).then(requireRow);
    const turnId = "turn";
    const paused = { type: "turn.paused", data: { turnId, awaiting: [{ interactionId: "pending" }] } } as const;
    const facts = [
      { type: "turn.started", data: { turnId, follows: null, cause: { deliveryId: "delivery" } } },
      { type: "interaction.opened", data: { interactionId: "pending", subject: { turnId }, request: { kind, prompt: "Continue?" } } },
      paused,
    ] as const;
    const view = emptySessionView();
    for (const fact of facts) foldLine(view, { facts: [fact] }, view.position, { retention: "operational" });
    const session = { sessionId: "test", auth: { current } };
    const context = new ContextContainer();
    context.set(SessionKey, session);
    const notices: string[] = [];
    const telegram = { chatId: telegramUserId, async post(text: string) { notices.push(text); return { id: "notice" }; } };
    const channelCtx = { session, view, state: {}, telegram };
    if (kind === "budget") {
      await contextStorage.run(context, () => adapter["interaction.opened"](facts[1], channelCtx));
      assert.deepEqual(notices, [], "a scheduled run cannot answer a continuation prompt");
    }
    const cancel = t.mock.fn();
    const ctx = { session, view: snapshotOf(view), cancel } as never;
    await scheduledHook.events["turn.paused"]!(paused, ctx);
    assert.equal(cancel.mock.callCount(), 1);
    assert.equal((await row()).error, kind === "budget" ? "turn_limit_reached" : null);

    const settled = { type: "turn.settled", data: { turnId, outcome: "cancelled" } } as const;
    const hook = () => scheduledHook.events["turn.settled"]!(settled, ctx);
    const channel = () => contextStorage.run(context, () => adapter["turn.settled"](settled, channelCtx));
    if (hookFirst) await hook();
    await Promise.all([channel(), channel()]);
    if (!hookFirst) await hook();
    assert.equal((await row()).status, "failed");
    assert.equal((await row()).error, kind === "budget" ? "turn_limit_reached" : "eve_turn_cancelled");
    assert.equal(notices.length, 1);
    assert.match(notices[0], /Digest/);
    assert.match(notices[0], expected);
  }
});

test("a legacy personal task in an internal Slack channel is refused before dispatch", async t => {
  const email = `${userId}@example.test`;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request) => slackListenerPage(url) ??
    Response.json(String(url).endsWith("/conversations.info")
      ? { ok: true, channel: { id: "C777", is_channel: true, is_shared: false, is_private: false } }
      : { ok: true, user: { id: "UMEMBER", team_id: slackTeamId, is_restricted: false, profile: { email } } }));
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
  const chat = await ensureChat({ platform: "slack", channelId: "C777:" + slackThreadTs, threadRootId: memberId, organizationId: orgId, chatType: "group" });
  const reminder = await createReminder({ organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Digest", instruction: "Post the digest.",
    visibility: "personal", contextMode: "task", timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) }, now: new Date(at.getTime() - 60_000) });
  const jobs: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
  await dispatchDueReminders(async job => { jobs.push(job); }, undefined, { reminderIds: [reminder.id] });
  assert.equal(jobs.length, 0);
  const segment = await db.query.message.findFirst({ where: { chatId: chat.id, role: "assistant" } }).then(requireRow);
  assert.equal(segment.error, "slack_task_audience_unavailable");
});

test("a Slack room's recent run outcomes follow the audience recorded by each run; a room that became shared starts empty", async t => {
  t.mock.property(process, "env", { ...process.env, WAKA_LOCAL_BLOB_DIR: "/tmp/scheduled-test-memory" });
  let shared = false;
  let audienceLookups = 0;
  const email = `${userId}@example.test`;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init: RequestInit) => {
    const page = slackListenerPage(url);
    if (page) return page;
    const body = Object.fromEntries(new URLSearchParams(String(init.body)));
    if (String(url).endsWith("/conversations.info")) {
      audienceLookups++;
      return Response.json({ ok: true, channel: { id: body.channel, is_channel: true, is_shared: shared, is_ext_shared: shared, is_private: false } });
    }
    return Response.json({ ok: true, user: { id: "UMEMBER", team_id: slackTeamId, is_restricted: false, profile: { email } } });
  });
  const thread = "C888:" + slackThreadTs;
  const chat = await ensureChat({ platform: "slack", channelId: thread, threadRootId: memberId, organizationId: orgId, chatType: "group" });
  const reminder = await createReminder({ organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Room digest", instruction: "Post the digest.",
    visibility: "org", timeZone: "UTC", schedule: { kind: "weekly", minuteOfDay: 540, weekdays: [1] } });
  const base = Math.floor(Date.now() / 60_000) * 60_000;
  const slots: number[] = [];
  async function run(minutesAgo: number) {
    const slot = new Date(base - minutesAgo * 60_000);
    slots.push(slot.getTime());
    await db.$client.query(`UPDATE reminder SET kind = 'interval', "everyMinutes" = 60, weekdays = '{}', "minuteOfDay" = NULL,
      "localStart" = $2::timestamptz AT TIME ZONE "timeZone", "nextRunAt" = $2::timestamptz AT TIME ZONE 'UTC' WHERE id = $1`, [reminder.id, slot]);
    const jobs: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
    await dispatchDueReminders(async job => { jobs.push(job); }, new Date(slot.getTime() + 30_000), { reminderIds: [reminder.id] });
    const job = jobs.find(job => job.target.chatRowId === chat.id);
    if (shared) {
      assert.equal(job, undefined);
      return null;
    }
    assert.ok(job);
    const before = audienceLookups;
    const grant = await memoryGrant("task", { current: job.auth }, new AbortController().signal);
    assert.ok(grant);
    const recalled = await taskMemory.provider.recall["turn.started"]({
      session: { id: "s", auth: { current: job.auth, initiator: job.auth } }, abortSignal: new AbortController().signal, messages: [],
      operationId: randomUUID(), memory: { slot: "task", scope: { key: randomUUID(), namespace: "test", value: grant.scope } }, turn: { id: "t", input: [], sequence: 0 },
    } as never);
    // The recall reuses the grant's room lookup: no extra Slack request.
    assert.equal(audienceLookups - before, 1);
    const text = recalled?.messages.find(message => message.id === "task-recent-runs")?.content ?? "";
    const segment = String((job.auth.attributes as Record<string, unknown>).scheduledSegmentId);
    await db.update(tables.message).set({ status: "done", finishedAt: new Date() }).where(eq(tables.message.id, segment));
    return { audience: grant.scope[4], shown: text.split("\n").filter(line => line.startsWith("- "))
      .map(line => slots.findIndex(time => line.includes(new Date(time).toISOString().slice(11, 16))) + 1) };
  }
  assert.deepEqual(await run(20), { audience: "public", shown: [] });
  assert.deepEqual(await run(15), { audience: "public", shown: [1] });
  shared = true;
  assert.deepEqual(await run(10), null);
  shared = false;
  assert.deepEqual(await run(5), { audience: "public", shown: [2, 1] });
});
