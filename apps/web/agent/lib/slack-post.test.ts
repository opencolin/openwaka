import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, test, type TestContext } from "node:test";
import { db, tables, webThreadId } from "@waka/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { captureProductEvents } from "../../lib/analytics/capture-fixture";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import { reminderTools } from "../tools/reminders";
import slackPost from "../tools/slack_post";
import { dispatchDueReminders } from "./scheduled-run";
import { slackDeliveryTarget, slackThreadTarget } from "./slack-auth";
import { handleSlackReviewAction, SLACK_EXT_REVIEW_POST_ACTION_ID as post } from "./slack-external-review";
import { placeholderEmail } from "./slack-member";
import { slackWorkspace } from "./slack-room-fixture";
import { readWakaSlackPost } from "./slack-thread-cache";
import { slackWebhookContext } from "./slack-webhook";
import { memberAuth } from "./whatsapp-auth";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
const { ContextContainer, contextStorage } = requireEve("#context/container.js");
after(() => db.$client.end());

const names: Record<string, string> = {
  CROOM: "sales", COTHER: "other", CPRIVATE: "private-a", GHIDDEN: "private-b", CSHARED: "partners",
  CLEFT: "left", COLD: "archived", CGUEST: "guest", CERROR: "unavailable",
};

async function setup(t: TestContext, source = "CROOM", external = false) {
  const workspace = await slackWorkspace(t);
  const { orgId, makeContext } = workspace;
  const ctx = makeContext(source);
  const team = ctx.channel.metadata.teamId;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  const connection = await slackConnectionForTeam(team, true);
  assert.ok(connection);
  if (external) {
    const current = memberAuth("waka-slack", { orgId, userId: null, memberId: null }, {
      slackThreadId: source + ":123.456", slackUserId: "UPARTNER", slackTeamId: team, slackExternalSender: "true",
    });
    ctx.session.auth.current = ctx.session.auth.initiator = current;
  }
  const allowed = new Set(["CPRIVATE", "CSHARED", "CGUEST"]);
  const calls: { op: string; fields: Record<string, string> }[] = [];
  const previous = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const op = String(input).split("/").at(-1)!;
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body)));
    calls.push({ op, fields });
    const id = fields.channel;
    const ok = (data: object) => Response.json({ ok: true, ...data });
    if (op === "conversations.list") return fields.cursor
      ? ok({ channels: Object.entries(names).map(([id, name]) => ({ id, name, is_member: id !== "CLEFT" })) })
      : ok({ channels: [], response_metadata: { next_cursor: "next" } });
    if (op === "conversations.info" && !id.startsWith("D")) return ok({ channel: {
      id, name: names[id], is_channel: true, is_member: !!names[id] && id !== "CLEFT", is_archived: id === "COLD",
      is_shared: id === "CSHARED", is_private: ["CPRIVATE", "GHIDDEN", "CERROR"].includes(id),
    } });
    if (op === "conversations.members") {
      if (id === "CERROR") throw new Error("temporarily unavailable");
      return ok({ members: ["UBOT", ...(allowed.has(id) ? ["USENDER"] : []), ...(id === "CGUEST" ? ["UGUEST"] : [])] });
    }
    if (op === "users.list") return ok({ members: ["USENDER", "UGUEST"].map(user => ({ id: user, team_id: team, is_restricted: user === "UGUEST" })) });
    if (op.startsWith("chat.")) return ok({ channel: id === "USENDER" ? "DPREVIEW" : id,
      ts: fields.ts ?? Math.floor(Date.now() / 1000) + "." + String(calls.length).padStart(6, "0") });
    return previous(input, init);
  });
  const all = (op = "chat.postMessage") => calls.filter(call => call.op === op).map(call => call.fields);
  const tools = () => dynamicEvaluate(slackPost)(ctx);
  async function send(channel?: string, text = "Digest") {
    return (await tools()).post_to_slack_channel.execute({ channel, text }, { ...ctx, callId: randomUUID() });
  }
  const policy = (mode: "auto" | "preview") => db.insert(tables.slackChannelPolicy).values({
    organizationId: orgId, slackTeamId: team, slackChannelId: "CSHARED",
    threadReplyMode: "auto", newPostsMode: mode, allowExternalPrompt: true,
  });
  const approve = async () => {
    const blocks = JSON.parse(all("chat.update").at(-1)!.blocks);
    const { value } = blocks.at(-1).elements[0];
    await slackWebhookContext.run({ connection }, () => handleSlackReviewAction(value, post, "USENDER", team));
  };
  return { ...workspace, connection, ctx, send, tools, all, allowed, policy, approve };
}

test("a new channel post renders Slack tables and becomes a followed root", async t => {
  const f = await setup(t);
  const events = captureProductEvents(t);
  const result = await f.send("", "Sales\n\n| Market | Revenue |\n| --- | --- |\n| Europe | $30 |\n\nhttps://example.com");
  assert.equal(result.status, "posted");
  const [message] = f.all();
  assert.equal(message.channel, "CROOM");
  assert.equal(message.thread_ts, undefined);
  assert.match(message.blocks, /"type":"table"/);
  assert.match(message.blocks, /https:\/\/example.com/);
  assert.ok(await readWakaSlackPost(f.connection.id, "CROOM", result.ts));
  const sent = await events.next();
  assert.equal(sent.event, "waka_reply_delivery_finished");
  assert.equal(sent.properties.outcome, "sent");
  assert.equal(sent.properties.part_count, 1);
  assert.doesNotMatch(JSON.stringify(sent), /CROOM|sales|revenue|example\.com/i);
  assert.equal((await f.send("GHIDDEN")).error, "not_in_channel");
  await events.none();
});

test("DM requests use joined channels, bounded name lookup and verified private membership", async t => {
  const f = await setup(t, "DDM");
  for (const channel of ["#Other", "other", "<#COTHER|other>", "<#COTHER>", "COTHER", "#private-a"]) {
    assert.equal((await f.send(channel)).status, "posted");
  }
  assert.deepEqual(f.all().map(m => m.channel), [...Array(5).fill("COTHER"), "CPRIVATE"]);
  assert.equal(f.all("conversations.list")[1].cursor, "next");
  assert.equal(f.all("conversations.list")[0].types, "public_channel,private_channel");
  for (const channel of [undefined, "DNO", "<#DNO|direct>"]) assert.equal((await f.send(channel)).error, "channel_required");
  for (const channel of ["#private-b", "GHIDDEN", "#left", "CLEFT", "CERROR", "missing"]) {
    assert.equal((await f.send(channel)).error, "not_in_channel");
  }
  assert.equal((await f.send("COLD")).error, "channel_archived");
  assert.equal(f.all().length, 6);
  Object.assign(f.ctx.session.auth.current.attributes, { scheduledOccurrenceId: "occurrence" });
  assert.equal(await f.tools(), null);
});

test("member posts use new-post review even when replies go directly, and approval omits thread_ts", async t => {
  const f = await setup(t);
  await f.policy("preview");
  assert.equal((await f.send("#partners")).status, "pending_review");
  assert.equal(f.all()[0].channel, "USENDER");
  assert.match(f.all()[0].text, /new post in <#CSHARED>/);
  assert.equal(f.all("chat.getPermalink").length, 0);
  await f.approve();
  assert.equal(f.all()[1].channel, "CSHARED");
  assert.equal(f.all()[1].thread_ts, undefined);
  assert.equal((await f.send("CGUEST")).status, "pending_review");
  f.allowed.delete("CGUEST");
  await f.approve();
  assert.equal(f.all().length, 3);
  await db.update(tables.slackConnection).set({ allowExternalChannels: false }).where(eq(tables.slackConnection.id, f.connection.id));
  assert.equal((await f.send("CSHARED")).error, "slack_external_paused");
});

test("a workspace member in a shared channel uses the current new-post policy on every call", async t => {
  const f = await setup(t, "CSHARED");
  await f.policy("preview");
  assert.equal((await f.send()).status, "pending_review");
  await db.update(tables.slackChannelPolicy).set({ newPostsMode: "auto" }).where(eq(tables.slackChannelPolicy.organizationId, f.orgId));
  assert.equal((await f.send()).status, "posted");
  assert.deepEqual(f.all().map(m => [m.channel, m.thread_ts]), [["USENDER", undefined], ["CSHARED", undefined]]);
});

test("external participants can post only to this enabled automatic channel", async t => {
  const f = await setup(t, "CSHARED", true);
  assert.equal(await f.tools(), null);
  await f.policy("auto");
  f.ctx.turn.id = randomUUID();
  assert.equal((await f.send("#partners")).status, "posted");
  assert.equal((await f.send("COTHER")).error, "current_channel_only");
  assert.equal((await f.send("#other")).error, "current_channel_only");
  assert.equal(f.all("conversations.list").length, 0);
  const tools = await f.tools();
  await db.update(tables.slackChannelPolicy).set({ newPostsMode: "preview" }).where(eq(tables.slackChannelPolicy.organizationId, f.orgId));
  assert.equal((await tools.post_to_slack_channel.execute({ text: "Changed" }, f.ctx)).ok, false);
  assert.equal(f.all().length, 1);
  assert.equal(await dynamicEvaluate(slackPost)({ ...f.ctx, turn: { id: randomUUID() } }), null);
});

test("thread destinations stay pinned and a channel run survives Eve assigning a new thread timestamp", () => {
  for (const channelId of ["C0123ABC", "G0123ABC"]) {
    assert.deepEqual(slackThreadTarget(channelId), { channelId });
    const attrs = { threadId: channelId, scheduledOccurrenceId: "occ" };
    for (const threadTs of [null, "", "123.45"]) assert.equal(slackDeliveryTarget(attrs, { channelId, threadTs })?.id, channelId);
    assert.equal(slackDeliveryTarget(attrs, { channelId: "COTHER" }), undefined);
  }
  for (const id of ["D0123ABC", "CABC:", "CABC:1", "GABC:1.2:3", ""]) assert.throws(() => slackThreadTarget(id));
  assert.deepEqual(slackThreadTarget("DDM:12.34"), { channelId: "DDM", threadTs: "12.34" });
  assert.equal(slackDeliveryTarget({ slackThreadId: "CABC:1.2" }, { channelId: "CABC", threadTs: "1.3" }), undefined);
});

type Workspace = Awaited<ReturnType<typeof setup>>;

function schedule(f: Workspace, slackChannel?: string) {
  return proposal(f, "schedule_task", { ...(slackChannel && { slackChannel }), title: "Digest", instruction: "Report sales", kind: "interval", everyMinutes: 60 });
}

function move(f: Workspace, id: string, slackChannel: string) {
  return proposal(f, "update_scheduled_task", { id, slackChannel });
}

async function proposal(f: Workspace, name: "schedule_task" | "update_scheduled_task", input: object) {
  const tools = await reminderTools(f.ctx as never);
  assert.ok(tools);
  const context = new ContextContainer();
  const callId = randomUUID();
  const tool = tools[name];
  const approval = tool.approval as unknown as { request(args: unknown): Promise<unknown>; prompt(args: unknown): string };
  const execute = tool.execute as unknown as (input: unknown, ctx: unknown) => Promise<{ task: { id: string } }>;
  const run = <T>(fn: () => T): T => contextStorage.run(context, fn);
  return {
    request: (extra = {}) => run(() => approval.request({ callId, session: f.ctx.session, toolInput: { ...input, ...extra } })),
    prompt: () => run(() => approval.prompt({ callId, input })),
    execute: (approved = true, extra = {}) => run(() => execute({ ...input, ...extra }, { ...f.ctx, callId, approval: approved ? {} : undefined })),
  };
}

for (const [source, destination, id, name] of [
  ["CROOM", "current", "CROOM", "sales"], ["DDM", "#other", "COTHER", "other"], ["CSHARED", "current", "CSHARED", "partners"],
]) test(`channel schedule from ${source} to ${destination} requires consent and dispatches an isolated team run`, async t => {
  const external = source === "CSHARED";
  const f = await setup(t, source, external);
  if (external) await f.policy("auto");
  if (source === "CROOM") {
    // A Slack-only member has no verified email. Dispatch verifies the workspace and the live Slack profile.
    await db.update(tables.user).set({ email: placeholderEmail(f.connection.slackTeamId, "USENDER"), emailVerified: false })
      .where(eq(tables.user.id, f.userId));
  }
  const task = await schedule(f, destination);
  assert.match(JSON.stringify(await task.request({ visibility: "personal" })), /Personal tasks require/);
  assert.equal(await task.request(), "user-approval");
  assert.ok(task.prompt().includes("#" + name + " (new top-level channel post)"));
  await assert.rejects(task.execute(false), /approval/);
  const { task: { id: reminderId } } = await task.execute();
  const row = await db.query.reminder.findFirst({ where: { id: reminderId }, with: { chat: true } });
  assert.equal(row?.chat?.channelId, id);
  assert.equal(row?.chat?.chatType, "group");
  assert.equal(row?.chat?.threadRootId, external ? f.connection.id : f.memberId);
  assert.equal(row?.visibility, "org");
  assert.equal(row?.contextMode, "task");
  const jobs: string[] = [];
  await dispatchDueReminders(async job => { jobs.push(job.target.threadId); }, row!.nextRunAt!, { reminderIds: [reminderId] });
  assert.deepEqual(jobs, [id]);
  if (external) assert.match(JSON.stringify(await (await schedule(f, "#other")).request()), /only in this channel/);
});

test("only a Slack session can propose changing a Slack task channel", async t => {
  const f = await setup(t, "DDM");
  const task = await schedule(f, "#other");
  assert.match(JSON.stringify(await task.request({ visibility: "personal" })), /Personal tasks require/);
  assert.match(JSON.stringify(await task.request({ contextMode: "conversation" })), /"denied"/);
  assert.equal(await task.request(), "user-approval");
  const lookups = f.all("conversations.list").length;
  const { task: { id } } = await task.execute();
  assert.equal(f.all("conversations.list").length, lookups);
  const tools = await reminderTools(f.ctx as never);
  const schema = tools?.update_scheduled_task.inputSchema;
  assert.ok(schema instanceof z.ZodType);
  assert.ok(schema.safeParse({ id, slackChannel: "#sales" }).success);
  for (const invalid of [{ chatId: "another" }, { slackChannel: "  " }, { slackChannel: "a".repeat(121) }]) {
    assert.equal(schema.safeParse({ id, ...invalid }).success, false);
  }
  const current = memberAuth("waka-web", f, { webThreadId: webThreadId(f.memberId) });
  f.ctx.session.auth.current = f.ctx.session.auth.initiator = current;
  const web = (await reminderTools(f.ctx as never))?.update_scheduled_task.inputSchema;
  assert.ok(web instanceof z.ZodType);
  assert.equal(web.safeParse({ id, slackChannel: "#sales" }).success, false);
});

test("scheduling checks private membership at proposal and execution, and refuses paused external rooms", async t => {
  const f = await setup(t);
  assert.match(JSON.stringify(await (await schedule(f, "#private-b")).request()), /must also belong/);
  const allowed = await schedule(f, "#private-a");
  assert.equal(await allowed.request(), "user-approval");
  f.allowed.delete("CPRIVATE");
  await assert.rejects(allowed.execute(), /must also belong/);
  f.allowed.add("CPRIVATE");
  const { task: { id } } = await allowed.execute();
  f.allowed.delete("CPRIVATE");
  const saved = await db.query.reminder.findFirst({ where: { id } });
  let delivered = false;
  await dispatchDueReminders(async () => { delivered = true; }, saved!.nextRunAt!, { reminderIds: [id] });
  assert.equal(delivered, false);
  await db.update(tables.slackConnection).set({ allowExternalChannels: false }).where(eq(tables.slackConnection.id, f.connection.id));
  assert.match(JSON.stringify(await (await schedule(f, "#partners")).request()), /paused/);
});

async function threadTask(f: Workspace) {
  const task = await schedule(f);
  assert.equal(await task.request(), "user-approval");
  const { task: { id } } = await task.execute();
  const read = () => db.query.reminder.findFirst({ where: { id }, with: { chat: true } });
  const original = await read();
  assert.ok(original && original.chat?.channelId.includes(":"));
  return { id, original, read };
}

for (const [source, requested, destination] of [
  ["CROOM", "current", "CROOM"], ["CROOM", "#other", "COTHER"], ["CROOM", "<#CPRIVATE|private-a>", "CPRIVATE"],
  ["CSHARED", "current", "CSHARED"],
]) test(`move an existing ${source} thread task to ${requested} with one approval and keep its owner`, async t => {
  const external = source === "CSHARED";
  const f = await setup(t, source, external);
  if (external) await f.policy("auto");
  const { id, original, read } = await threadTask(f);
  const update = await move(f, id, requested);
  await assert.rejects(update.execute(), /approval/);
  assert.equal(await update.request(), "user-approval");
  assert.ok(update.prompt().includes("New destination: #" + names[destination] + " (new top-level channel post)"));
  const lookups = f.all("conversations.list").length;
  await assert.rejects(update.execute(false), /approval/);
  await assert.rejects(update.execute(true, { slackChannel: "#changed" }), /changed|current channel/);
  assert.equal((await read())?.chatId, original.chatId);
  const events = captureProductEvents(t);
  const result = await update.execute();
  assert.equal(result.task.id, id);
  assert.equal(f.all("conversations.list").length, lookups, "never resolve a channel name again after approval");
  const changed = await events.next();
  assert.equal(changed.event, "waka_scheduled_task_changed");
  assert.equal(changed.properties.change_group, "audience");
  const saved = await read();
  assert.equal(saved?.chat?.channelId, destination);
  assert.equal(saved?.chat?.threadRootId, external ? f.connection.id : f.memberId);
  assert.equal(saved?.chat?.chatType, "group");
  assert.equal(saved?.scheduleVersion, original.scheduleVersion);
  assert.deepEqual(saved?.nextRunAt, original.nextRunAt);
  const jobs: string[] = [];
  await dispatchDueReminders(async job => { jobs.push(job.target.threadId); }, saved!.nextRunAt!, { reminderIds: [id] });
  assert.deepEqual(jobs, [destination]);
});

test("channel moves enforce eligibility, live membership and pauses before and after approval", async t => {
  const f = await setup(t);
  const { id, original, read } = await threadTask(f);
  for (const target of ["DSELF", "<#DOTHER|other>", "GHIDDEN", "COLD", "CLEFT", "CGUEST", "CERROR"]) {
    assert.match(JSON.stringify(await (await move(f, id, target)).request()), /"denied"/);
  }
  const active = await move(f, id, "#private-a");
  assert.match(JSON.stringify(await active.request({ visibility: "personal" })), /"denied"/);
  assert.equal(await active.request(), "user-approval");
  f.allowed.delete("CPRIVATE");
  await assert.rejects(active.execute(), /must also belong/);
  const shared = await move(f, id, "#partners");
  assert.equal(await shared.request(), "user-approval");
  await db.update(tables.slackConnection).set({ allowExternalChannels: false }).where(eq(tables.slackConnection.id, f.connection.id));
  await assert.rejects(shared.execute(), /paused/);
  assert.match(JSON.stringify(await shared.request()), /paused/);
  assert.equal((await read())?.chatId, original.chatId);
  const admin = await move(f, id, "#other");
  assert.equal(await admin.request(), "user-approval");
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  const owner = randomUUID();
  await db.insert(tables.user).values({ id: owner, name: "Creator", email: owner + "@example.test" });
  t.after(async () => { await db.delete(tables.user).where(eq(tables.user.id, owner)); });
  await db.update(tables.reminder).set({ createdByUserId: owner }).where(eq(tables.reminder.id, id));
  await assert.rejects(admin.execute(), /creator/);
  assert.match(JSON.stringify(await admin.request()), /creator/);
  assert.equal((await read())?.chatId, original.chatId);
});

test("neither a personal task nor a task on another platform can move to a Slack channel", async t => {
  const f = await setup(t, "DDM");
  const { id, original } = await threadTask(f);
  assert.equal(original.visibility, "personal");
  const update = await move(f, id, "#other");
  assert.match(JSON.stringify(await update.request({ visibility: "org" })), /existing Slack team task/);
  await db.update(tables.reminder).set({ visibility: "org", contextMode: "task", chatId: null }).where(eq(tables.reminder.id, id));
  assert.match(JSON.stringify(await update.request()), /existing Slack team task/);
});

test("external team task moves are current-only and recheck automatic posting", async t => {
  const f = await setup(t, "CSHARED", true);
  await f.policy("auto");
  const { id, original, read } = await threadTask(f);
  for (const requested of ["#other", "#partners", "CSHARED"]) {
    assert.match(JSON.stringify(await (await move(f, id, requested)).request()), /current channel/);
  }
  const allowed = await move(f, id, "current");
  assert.equal(await allowed.request(), "user-approval");
  await db.update(tables.slackChannelPolicy).set({ newPostsMode: "preview" }).where(eq(tables.slackChannelPolicy.organizationId, f.orgId));
  await assert.rejects(allowed.execute(), /unavailable|automatic/);
  assert.equal((await read())?.chatId, original.chatId);
});
