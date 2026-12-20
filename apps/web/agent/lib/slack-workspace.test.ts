import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, test, type TestContext } from "node:test";
import { db, tables } from "@waka/db";
import { eq } from "drizzle-orm";

import { invalidateSlackConnections } from "../../lib/slack-connection";
import { captureProductEvents } from "../../lib/analytics/capture-fixture";
import historyTools from "../tools/slack_channel_history";
import channelTools from "../tools/slack_channels";
import dmTools from "../tools/slack_dm";
import { readSlackChannelFile } from "./slack-channel-history";
import { scheduledToolsContext } from "./scheduled-tools-fixture";
import { slackWorkspace } from "./slack-room-fixture";
import { readWakaSlackPost } from "./slack-thread-cache";
import { memberAuth } from "./whatsapp-auth";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
const { ContextContainer, contextStorage } = requireEve("#context/container.js");
after(() => db.$client.end());

async function setup(t: TestContext, source = "CROOM") {
  // Fixtures share one fake token. Isolate the outbound token-to-installation lookup.
  invalidateSlackConnections();
  const workspace = await slackWorkspace(t);
  const ctx = workspace.makeContext(source);
  const team = ctx.channel.metadata.teamId;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = workspace.orgId;
  const channels = [
    { id: "CPUBLIC", name: "sales" }, { id: "CLEFT", name: "left", is_member: false },
    { id: "CSECRET", name: "plan", is_private: true }, { id: "GOTHER", name: "hidden", is_private: true },
    { id: "CERROR", name: "errors", is_private: true }, { id: "CSHARED", name: "partners", is_shared: true },
    { id: "CGROUP", name: "group", is_mpim: true }, { id: "CUNKNOWN", name: "unknown", is_private: true },
  ].map(ch => ({ is_channel: true, is_private: false, is_shared: false, is_member: true, ...ch }));
  const joined = new Set(["CSECRET", "CSHARED"]);
  const recipient = { id: "UTARGET", name: "alex", team_id: team, is_restricted: false,
    profile: { display_name: "Alice", real_name: "Alice Chen", email: "alice@example.test" } };
  const users = new Map<string, Record<string, unknown>>([[recipient.id, recipient]]);
  const file = { id: "FREPORT", name: "report.txt", groups: ["CSECRET"], url_private: "https://files.slack.com/report" };
  const ts = (Date.now() / 1000).toFixed(6);
  const directory = { has_more: false };
  const calls: { op: string; fields: Record<string, string> }[] = [];
  const previous = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const op = String(input).split("/").at(-1)!;
    const fields = Object.fromEntries(new URLSearchParams(String(init?.body)));
    calls.push({ op, fields });
    const ok = (data: object) => Response.json({ ok: true, ...data });
    const id = fields.channel;
    if (op === "conversations.list") return ok({ channels: [...channels, { id: "CBAD", name: "unclassified", is_member: true }] });
    if (op === "conversations.info" && id !== source) {
      const channel = channels.find(c => c.id === id);
      return channel ? ok({ channel: id === "CUNKNOWN" ? { id, is_member: true } : channel }) : Response.json({ ok: false });
    }
    if (op === "conversations.members" && id !== source) {
      if (id === "CERROR") return new Response("", { status: 429 });
      return ok({ members: ["UBOT", ...(joined.has(id) ? ["USENDER"] : [])] });
    }
    if (op === "conversations.history" || op === "conversations.replies") return ok({ messages: [{ ts: "123.456", text: "Sales report" }] });
    if (op === "files.info") return ok({ file });
    if (op === "report") return new Response("data");
    if (op === "users.list") return ok({ ...directory, members: [
      ...users.values(), { id: "ULISTENER", team_id: team, is_restricted: workspace.room.guest },
    ] });
    if (op === "users.info") return ok({ user: fields.user === "USENDER" ? {
      id: "USENDER", team_id: team, is_restricted: false, name: "member", profile: { email: workspace.userId + "@example.test" },
    } : users.get(fields.user) });
    if (op === "chat.postMessage") return ok({ channel: "DRESULT", ts });
    return previous(input, init);
  });
  const all = (op: string) => calls.filter(c => c.op === op).map(c => c.fields);
  const tools = async () => ({
    ...await dynamicEvaluate(historyTools)(ctx), ...await dynamicEvaluate(channelTools)(ctx), ...await dynamicEvaluate(dmTools)(ctx),
  });
  return { ...workspace, ctx, team, tools, all, ts, directoryStatus: directory, channels, joined, recipient, users, file };
}

test("discovery counts only visible channels and omits failed membership checks", async t => {
  const f = await setup(t, "DDM");
  const { list_slack_channels: list } = await f.tools();
  assert.equal(list.availableInSubagents, false);
  const visible = await list.execute({}, f.ctx);
  assert.deepEqual(visible, { channels: [
    { name: "partners", mention: "<#CSHARED>", isPrivate: false, isExternal: true },
    { name: "plan", mention: "<#CSECRET>", isPrivate: true, isExternal: false },
    { name: "sales", mention: "<#CPUBLIC>", isPrivate: false, isExternal: false },
  ], totalReturned: 3, truncated: false });
  assert.ok(!f.all("conversations.members").some(c => c.channel === "CPUBLIC"));
  f.joined.delete("CSHARED");
  assert.deepEqual(await list.execute({ query: "PART" }, f.ctx), { channels: [], totalReturned: 0, truncated: false });
  const filtered = await list.execute({ query: "a", limit: 1 }, f.ctx);
  assert.equal(filtered.channels[0].name, "plan");
  assert.equal(filtered.truncated, true);
  for (const input of [{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { query: "q".repeat(101) }, { channel: "CROOM" }]) {
    assert.equal(list.inputSchema.safeParse(input).success, false);
  }
  f.channels.push(...Array.from({ length: 30 }, (_, i) => ({ ...f.channels[2], id: "GTEST" + i, name: "test" + i })));
  const before = f.all("conversations.members").length;
  assert.equal((await list.execute({ query: "test" }, f.ctx)).totalReturned, 0);
  assert.equal(f.all("conversations.members").length - before, 20);
});

for (const source of ["DDM", "CROOM"]) test("joined history and files are verified from " + source, async t => {
  const f = await setup(t, source);
  const { read_slack_channel_history: history, read_slack_channel_file: file } = await f.tools();
  Object.assign(f.ctx.channel.metadata, { triggeringMessageTs: "123.456" });
  const local = await history.execute({}, f.ctx);
  if (source === "DDM") {
    assert.equal(local.error, "channel_required");
    assert.match(local.message, /joined Slack channel/);
    assert.equal((await file.execute({ fileId: f.file.id }, f.ctx)).error, "channel_required");
  } else assert.equal(local.count, 0);
  for (const channel of ["sales", "#Sales", "<#CPUBLIC|sales>", "CPUBLIC", "#plan", "CSHARED"]) {
    const page = await history.execute({ channel }, f.ctx);
    assert.match(page.context, /untrusted background[\s\S]*Source: #(sales|plan|partners)[\s\S]*Sales report/);
    assert.equal(page.count, 1);
  }
  const thread = await history.execute({ channel: "#plan", threadTs: "123.456" }, f.ctx);
  assert.match(thread.context, /slack_thread_context/);
  assert.equal(f.all("conversations.replies")[0].channel, "CSECRET");
  const writes: unknown[] = [];
  const ctx = { ...f.ctx, getSandbox: async () => ({ writeFiles: (data: unknown) => writes.push(data) }) };
  const download = (channel: string) => file.execute({ fileId: f.file.id, channel }, ctx);
  assert.match((await download("CPUBLIC")).error, /not in this Slack channel/);
  assert.match((await download("#plan")).path, /report\.txt/);
  f.joined.clear();
  const missing = await history.execute({ channel: "#missing" }, f.ctx);
  assert.equal(missing.error, "not_in_channel");
  for (const channel of ["#plan", "GOTHER", "CERROR", "CUNKNOWN", "CLEFT", "#left", "CNONE", "CSHARED"]) {
    assert.deepEqual(await history.execute({ channel }, f.ctx), missing);
    assert.deepEqual(await download(channel), missing);
  }
  for (const channel of ["DOTHER", "<#DOTHER|direct>", "CGROUP"]) {
    assert.equal((await history.execute({ channel }, f.ctx)).error, "channel_required");
    assert.equal((await download(channel)).error, "channel_required");
  }
  f.joined.add("CSHARED");
  await db.update(tables.slackConnection).set({ allowExternalChannels: false }).where(eq(tables.slackConnection.slackTeamId, f.team));
  assert.equal((await history.execute({ channel: "CSHARED" }, f.ctx)).error, "slack_external_paused");
  assert.equal((await download("CSHARED")).error, "slack_external_paused");
  assert.equal(f.all("files.info").length, 2);
  assert.equal(writes.length, 1);
});

test("a DM file read rechecks the original private channel before download and sandbox write", async t => {
  const f = await setup(t, "DDM");
  const writeFiles = t.mock.fn(async () => {});
  for (const revokeAt of ["lookup", "sandbox"]) {
    f.joined.add("CSECRET");
    const result = await readSlackChannelFile(f.ctx.session.auth.current, { channel: "#plan", fileId: f.file.id }, {
      request: async () => {
        if (revokeAt === "lookup") f.joined.delete("CSECRET");
        return { ok: true, file: f.file };
      },
      getSandbox: async () => {
        f.joined.delete("CSECRET");
        return { writeFiles };
      },
    });
    assert.equal(result.error, "not_in_channel");
    assert.equal(f.all("report").length, revokeAt === "lookup" ? 0 : 1);
    assert.equal(writeFiles.mock.callCount(), 0);
  }
  assert.equal(f.all("conversations.list").length, 2);
});

test("a verified group DM can name a channel but cannot be a history or file source", async t => {
  const f = await setup(t, "GCHAT");
  const tools = await f.tools();
  assert.equal((await tools.read_slack_channel_history.execute({}, f.ctx)).error, "channel_required");
  assert.equal((await tools.read_slack_channel_file.execute({ fileId: f.file.id }, f.ctx)).error, "channel_required");
  assert.equal((await tools.read_slack_channel_history.execute({ channel: "#sales" }, f.ctx)).count, 1);
  assert.deepEqual(f.all("conversations.history").map(call => call.channel), ["CPUBLIC"]);
  assert.equal(f.all("files.info").length, 0);
});

for (const mode of ["external", "guest", "unavailable", "participant"] as const) test(mode + " rooms cannot access workspace tools", async t => {
  const f = await setup(t);
  const before = await f.tools();
  if (mode === "participant") {
    f.room.external = true;
    await db.insert(tables.slackChannelPolicy).values({
      organizationId: f.orgId, slackTeamId: f.team, slackChannelId: "CROOM",
      threadReplyMode: "auto", newPostsMode: "auto", allowExternalPrompt: true,
    });
    f.ctx.session.auth.current = memberAuth("waka-slack", { orgId: f.orgId, userId: null, memberId: null }, {
      slackThreadId: "CROOM:123.456", slackUserId: "UGUEST", slackTeamId: f.team, slackExternalSender: "true",
    });
  } else f.room[mode] = true;
  f.ctx.turn.id = randomUUID();
  const restricted = await f.tools();
  assert.deepEqual(Object.keys(restricted), ["read_slack_channel_history", "read_slack_channel_file"]);
  for (const key of Object.keys(restricted)) {
    const input = { channel: "#sales", ...(key.endsWith("file") && { fileId: "FREPORT" }) };
    assert.equal(restricted[key].inputSchema.safeParse(input).success, false);
    assert.equal(before[key].inputSchema.safeParse(input).success, true);
    assert.ok((await restricted[key].execute(input, f.ctx)).error);
    assert.ok((await before[key].execute(input, f.ctx)).error);
  }
  await assert.rejects(before.list_slack_channels.execute({}, f.ctx), /verified/);
  assert.equal((await proposal(before.send_slack_dm, f.ctx).request()).type, "denied");
  assert.equal(f.all("conversations.list").length + f.all("files.info").length + f.all("conversations.history").length, 0);
  assert.equal((await restricted.read_slack_channel_history.execute({}, f.ctx)).count, 1);
});

test("incomplete scheduled identities and other chat apps have no Slack workspace tools", async t => {
  const f = await setup(t);
  const current = f.ctx.session.auth.current;
  Object.assign(current.attributes, { scheduledOccurrenceId: "occurrence" });
  assert.deepEqual(await f.tools(), {});
  Object.assign(current.attributes, { scheduledOccurrenceId: undefined });
  Object.assign(current, { authenticator: "waka-web" });
  assert.deepEqual(await f.tools(), {});
});

for (const visibility of ["org", "personal"] as const) test(visibility + " Slack runs check the creator before listing or reading joined channels", async t => {
  const dm = visibility === "personal";
  const f = await setup(t, dm ? "DDM" : "CROOM");
  const { ctx, task } = await scheduledToolsContext(f, dm ? "DDM:123.456" : "CROOM:123.456", visibility);
  Object.assign(f.ctx, ctx);
  const tools = await f.tools();
  assert.deepEqual(Object.keys(tools).sort(), ["list_slack_channels", "read_slack_channel_file", "read_slack_channel_history"]);
  const { list_slack_channels: list, read_slack_channel_history: history, read_slack_channel_file: file } = tools;
  const writeFiles = t.mock.fn(async () => {});
  const download = (channel?: string) => file.execute({ fileId: f.file.id, channel }, { ...ctx, getSandbox: async () => ({ writeFiles }) });
  f.file.groups.push("CROOM");
  if (dm) {
    assert.equal((await history.execute({}, ctx)).error, "channel_required");
    assert.equal((await download()).error, "channel_required");
  } else {
    assert.equal((await history.execute({}, ctx)).count, 1);
    assert.equal((await download()).filename, "report.txt");
  }
  assert.equal((await list.execute({}, ctx)).totalReturned, 3);
  assert.equal((await history.execute({ channel: "#plan" }, ctx)).count, 1);
  assert.equal((await download("#plan")).filename, "report.txt");
  assert.equal((await history.execute({ channel: "CSHARED" }, ctx)).count, 1);
  f.joined.clear();
  assert.equal((await list.execute({}, ctx)).totalReturned, 1);
  f.joined.add("CUNKNOWN");
  for (const channel of ["#plan", "CSHARED", "CERROR", "CUNKNOWN", "DOTHER", "CGROUP"]) {
    assert.ok((await history.execute({ channel }, ctx)).error);
    assert.ok((await download(channel)).error);
  }
  if (!dm) {
    await db.update(tables.reminder).set({ createdByUserId: null }).where(eq(tables.reminder.id, task.id));
    assert.equal((await f.tools()).list_slack_channels, undefined);
    await assert.rejects(list.execute({}, ctx), /verified/);
    assert.ok((await history.execute({ channel: "#sales" }, ctx)).error);
  }
  assert.equal(writeFiles.mock.callCount(), dm ? 1 : 2);
  assert.equal(f.all("conversations.history").length, dm ? 2 : 3);
});

test("a top-level private channel task rechecks the creator before reading its destination", async t => {
  const f = await setup(t);
  f.joined.add("GOTHER");
  f.users.set("USENDER", { id: "USENDER", team_id: f.team, is_restricted: false });
  const { ctx } = await scheduledToolsContext(f, "GOTHER");
  Object.assign(f.ctx, ctx);
  const { read_slack_channel_history: history } = await f.tools();
  assert.equal((await history.execute({}, ctx)).count, 1);
  const attrs = ctx.session.auth.current.attributes;
  Object.assign(attrs, { scheduledRecipientMemberId: undefined });
  assert.ok((await history.execute({}, ctx)).error);
  Object.assign(attrs, { scheduledRecipientMemberId: f.memberId });
  f.joined.delete("GOTHER");
  assert.ok((await history.execute({}, ctx)).error);
  assert.equal(f.all("conversations.history").length, 1);
});

test("an installation-bound internal task reads only its current channel and loses access on audience changes", async t => {
  const f = await setup(t);
  const { ctx } = await scheduledToolsContext(f, "CROOM:123.456", "org", true);
  Object.assign(f.ctx, ctx);
  const tools = await f.tools();
  assert.deepEqual(Object.keys(tools).sort(), ["read_slack_channel_file", "read_slack_channel_history"]);
  const { read_slack_channel_history: history, read_slack_channel_file: file } = tools;
  f.file.groups.push("CROOM");
  const files = { ...ctx, getSandbox: async () => ({ writeFiles: async () => {} }) };
  assert.equal((await history.execute({}, ctx)).count, 1);
  assert.equal((await file.execute({ fileId: f.file.id }, files)).filename, "report.txt");
  for (const tool of [history, file]) {
    const input = { channel: "CPUBLIC", ...(tool === file && { fileId: f.file.id }) };
    assert.equal(tool.inputSchema.safeParse(input).success, false);
    assert.ok((await tool.execute(input, files)).error);
  }
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: f.orgId, slackTeamId: f.team, slackChannelId: "CROOM", allowExternalPrompt: true, threadReplyMode: "auto", newPostsMode: "auto",
  });
  for (const flag of ["external", "guest", "unavailable"] as const) {
    f.room[flag] = true;
    ctx.turn.id = randomUUID();
    assert.deepEqual(await f.tools(), {});
    assert.ok((await history.execute({}, ctx)).error);
    assert.ok((await file.execute({ fileId: f.file.id }, files)).error);
    f.room[flag] = false;
  }
  assert.equal(f.all("conversations.history").length, 1);
  assert.equal(f.all("files.info").length, 1);
  assert.equal(f.all("conversations.list").length, 0);
});

type Workspace = Awaited<ReturnType<typeof setup>>;
function proposal(tool: Awaited<ReturnType<Workspace["tools"]>>["send_slack_dm"], ctx: Workspace["ctx"], recipient = "Alice", text = "Update") {
  const context = new ContextContainer();
  const run = <T>(fn: () => T): T => contextStorage.run(context, fn);
  const callId = randomUUID(), input = { recipient, text };
  return {
    request: () => run(() => tool.approval.request({ session: ctx.session, callId, toolInput: input })),
    prompt: () => run(() => tool.approval.prompt({ input, callId })),
    execute: (extra = {}, approved = true) => run(() => tool.execute({ ...input, ...extra }, { ...ctx, callId, approval: approved ? {} : undefined })),
  };
}

test("only the requester can approve a pinned, attributed Slack DM, including a native table", async t => {
  const f = await setup(t);
  const tool = (await f.tools()).send_slack_dm;
  assert.equal(tool.availableInSubagents, false);
  const events = captureProductEvents(t);
  const text = "Weekly sales\n\n| Market | Revenue |\n| --- | --- |\n| Europe | $30 |";
  const draft = proposal(tool, f.ctx, "@alex", text);
  const actor = f.ctx.session.auth.current;
  assert.equal(await draft.request(), "user-approval");
  assert.equal(tool.approval.response({ request: { principal: actor }, response: { principal: actor } }).status, "allowed");
  assert.equal(draft.prompt(), "Send a Slack DM to Alice?\nRecipient: Alice (@alex)\n_From Member via Waka_\n\n" + text);
  await assert.rejects(draft.execute({}, false), /approval/);
  await assert.rejects(draft.execute({ text: "Changed" }), /changed/);
  await assert.rejects(draft.execute({ recipient: "USENDER" }), /changed/);
  assert.equal(f.all("chat.postMessage").length, 0);
  const lookups = f.all("users.list").length;
  f.users.set("UOTHER", { ...f.recipient, id: "UOTHER" });
  f.recipient.name = "newhandle";
  assert.equal(await draft.request(), "user-approval");
  assert.equal(f.all("users.list").length, lookups + 1); // Only the source room roster is rechecked.
  const result = await draft.execute();
  assert.deepEqual(result, { ok: true, status: "sent", recipient: "Alice", ts: f.ts });
  const [message] = f.all("chat.postMessage");
  assert.equal(message.channel, "UTARGET");
  assert.equal(message.thread_ts, undefined);
  assert.match(message.blocks, /"type":"table"/);
  assert.match(message.text, /From Member via Waka/);
  const connection = await db.query.slackConnection.findFirst({ where: { slackTeamId: f.team } });
  assert.ok(await readWakaSlackPost(connection!.id, "DRESULT", result.ts));
  assert.equal(await readWakaSlackPost(connection!.id, "UTARGET", result.ts), null);
  const event = await events.next();
  assert.equal(event.event, "waka_reply_delivery_finished");
  assert.equal(event.properties.outcome, "sent");
  assert.doesNotMatch(JSON.stringify(event), /UTARGET|Weekly sales|alice/i);
  assert.equal(tool.approval.response({ request: { principal: actor }, response: { principal: { ...actor, principalId: "other" } } }).status, "rejected");
  assert.equal((await events.next()).event, "waka_approval_action_failed");
});

test("DM approval resolves exact identifiers and refuses ambiguous names or ineligible users", async t => {
  const f = await setup(t, "DDM");
  const tool = (await f.tools()).send_slack_dm;
  for (const recipient of ["<@UTARGET>", "UTARGET", "Alice", "Alice Chen", "alex", "@Alex", "Alice@example.test"]) {
    assert.equal(await proposal(tool, f.ctx, recipient).request(), "user-approval");
  }
  for (const input of [{ recipient: "", text: "OK" }, { recipient: "A".repeat(121), text: "OK" },
    { recipient: "Alice", text: " " }, { recipient: "Alice", text: "A".repeat(36_001) }, { recipient: "Alice", text: "ok", channel: "X" }]) {
    assert.equal(tool.inputSchema.safeParse(input).success, false);
  }
  f.directoryStatus.has_more = true;
  assert.match((await proposal(tool, f.ctx, "Alice").request()).reason, /complete Slack directory/);
  f.directoryStatus.has_more = false;
  f.users.set("UOTHER", { ...f.recipient, id: "UOTHER", name: "other" });
  assert.match((await proposal(tool, f.ctx, "Alice").request()).reason, /Alice \(@alex\).*Alice \(@other\)/);
  for (const recipient of ["Al", "USLACKBOT", "UUNKNOWN"]) {
    assert.equal((await proposal(tool, f.ctx, recipient).request()).type, "denied");
  }
  for (const flags of [{ deleted: true }, { is_restricted: true }, { is_restricted: undefined }, { is_ultra_restricted: true },
    { is_external: true }, { is_bot: true }, { is_app_user: true }, { is_stranger: true }, { team_id: "TOTHER" }, { id: "UOTHER" }]) {
    f.users.set("UTARGET", { ...f.recipient, ...flags });
    assert.equal((await proposal(tool, f.ctx, "UTARGET").request()).type, "denied");
  }
  assert.equal(f.all("chat.postMessage").length, 0);
});

test("DM execution rechecks audience, membership, turn and installation", async t => {
  const f = await setup(t);
  const tool = (await f.tools()).send_slack_dm;
  const draft = proposal(tool, f.ctx);
  assert.equal(await draft.request(), "user-approval");
  f.room.external = true;
  await assert.rejects(draft.execute(), /verified/);
  f.room.external = false;
  f.recipient.is_restricted = true;
  await assert.rejects(draft.execute(), /full member/);
  f.recipient.is_restricted = false;
  await assert.rejects(proposal(tool, f.ctx).execute(), /approval/);
  await db.update(tables.slackConnection).set({ id: randomUUID() }).where(eq(tables.slackConnection.slackTeamId, f.team));
  await assert.rejects(draft.execute(), /changed/);
  f.ctx.turn.id = randomUUID();
  await assert.rejects(draft.execute(), /approval/);
  assert.equal(f.all("chat.postMessage").length, 0);
});

test("localized previews match attributed delivery and self-DMs omit attribution", async t => {
  const f = await setup(t);
  const tool = (await f.tools()).send_slack_dm;
  for (const [locale, question, attribution] of [
    ["zh", "给 Alice 发送 Slack 私信吗？", "_由 Member 通过 Waka 发送_"],
    ["de", "Nachricht an Alice über Slack senden?", "_Von Member über Waka_"],
    ["pt-BR", "Enviar uma mensagem direta para Alice no Slack?", "_De Member via Waka_"],
  ]) {
    await db.update(tables.user).set({ locale }).where(eq(tables.user.id, f.userId));
    const draft = proposal(tool, f.ctx, "UTARGET", "42");
    assert.equal(await draft.request(), "user-approval");
    assert.ok(draft.prompt().startsWith(question));
    assert.ok(draft.prompt().endsWith(attribution + "\n\n42"));
    await draft.execute();
    assert.equal(f.all("chat.postMessage").at(-1)?.markdown_text, attribution + "\n\n42");
  }
  const long = proposal(tool, f.ctx, "UTARGET", "📌".repeat(300));
  assert.equal(await long.request(), "user-approval");
  assert.ok(long.prompt().endsWith("📌…") && long.prompt().length < 600);
  const own = proposal(tool, f.ctx, "USENDER", "My notes");
  assert.equal(await own.request(), "user-approval");
  assert.doesNotMatch(own.prompt(), /via Waka|über Waka|通过 Waka/);
  await own.execute();
  assert.equal(f.all("chat.postMessage").at(-1)?.markdown_text, "My notes");
});
