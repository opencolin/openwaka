import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { db, tables } from "@waka/db";
import { eq } from "drizzle-orm";

import { slackChannelSettingsPrompt, slackChannelSettingsTools } from "../tools/slack_channel_settings";
import { DEFAULT_SLACK_CHANNEL_POLICY } from "../../lib/slack-channel-policy";
import { slackWorkspace } from "./slack-room-fixture";
import { memberAuth } from "./whatsapp-auth";

after(() => db.$client.end());

type Approval = { request: (arg: unknown) => Promise<unknown>; prompt: (arg: unknown) => string };
type Run = (input: unknown, ctx: unknown) => Promise<Record<string, unknown>>;

async function setup(t: TestContext, role = "admin") {
  const workspace = await slackWorkspace(t);
  const { orgId, userId, memberId } = workspace;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  await db.update(tables.member).set({ role }).where(eq(tables.member.id, memberId));
  const previous = globalThis.fetch;
  const external = [{ id: "CACME", name: "acme-partners", is_member: true, is_shared: true, is_ext_shared: true }];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/conversations.list")) {
      return Response.json({ ok: true, channels: [
        { id: "CGENERAL", name: "general", is_member: true },
        ...external,
        { id: "CNOTJOINED", name: "random", is_member: false },
      ], response_metadata: { next_cursor: "" } });
    }
    return previous(input, init);
  });
  const current = memberAuth("waka-web", { orgId, userId, memberId });
  const session = { id: "session", turn: { id: "turn" }, auth: { current, initiator: current } };
  const tools = slackChannelSettingsTools();
  const list = tools.slack_channel_settings.execute as unknown as Run;
  const { ContextContainer, contextStorage } = createRequire(createRequire(import.meta.url).resolve("eve/tools"))("#context/container.js");
  const context = new ContextContainer();
  const raw = tools.update_slack_channel_settings.approval as unknown as Approval;
  const approval: Approval = {
    request: input => contextStorage.run(context, () => raw.request(input)),
    prompt: input => contextStorage.run(context, () => raw.prompt(input)),
  };
  const execute = tools.update_slack_channel_settings.execute as unknown as Run;
  const update: Run = (input, ctx) => contextStorage.run(context, () => execute(input, ctx));
  return { ...workspace, session, list, update, approval, external };
}

test("the approval card shows each setting's change in the admin's language", () => {
  const room = { id: "CACME", name: "acme", isPrivate: false, isExternal: true, policy: DEFAULT_SLACK_CHANNEL_POLICY };
  assert.equal(slackChannelSettingsPrompt(room, { channel: "acme", threadReplyMode: "auto" }, "zh"),
    "修改 Waka 在 #acme 的发送方式？\n线程里的回复: 先确认 → 直接发送\n新发的消息: 先确认\n这个频道有团队外的人，能看到 Waka 发的内容。");
  assert.equal(slackChannelSettingsPrompt({ ...room, isExternal: false }, { channel: "acme", threadReplyMode: "auto", newPostsMode: "auto" }, "en"),
    "Change how Waka posts in #acme?\nReplies in threads: Review first → Post directly\nNew messages: Review first → Post directly");
});

test("an admin lists joined channels and changes one after approval", async t => {
  const f = await setup(t);
  const listed = await f.list({}, { session: f.session });
  const channels = listed.externalChannels as { id: string; threadReplyMode: string }[];
  assert.deepEqual(channels.map(c => [c.id, c.threadReplyMode]), [["CACME", "preview"]]);
  assert.deepEqual(listed.otherChannels, [{ id: "CGENERAL", name: "general", defaultModel: null }]);
  const internal = await f.approval.request({ session: f.session, callId: "internal", toolInput: { channel: "general", threadReplyMode: "auto" } });
  assert.match(String((internal as { reason: string }).reason), /no people from outside the team, so the setting does not apply/);
  await assert.rejects(f.update({ channel: "CGENERAL", threadReplyMode: "auto" }, { session: f.session, callId: "i2", approval: {} }), /does not apply/);

  const denied = await f.approval.request({ session: f.session, callId: "missing", toolInput: { channel: "random", threadReplyMode: "auto" } });
  assert.match(String((denied as { reason: string }).reason), /has not joined a Slack channel matching "random"/);

  const input = { channel: "#acme-partners", threadReplyMode: "auto", language: "en" };
  assert.equal(await f.approval.request({ session: f.session, callId: "call", toolInput: input }), "user-approval");
  assert.match(f.approval.prompt({ input, callId: "call" }), /^Change how Waka posts in #acme-partners\?\nReplies in threads: Review first → Post directly\nNew messages: Review first\n/);
  await assert.rejects(f.update(input, { session: f.session, callId: "call" }), /requires the admin's approval/);
  const result = await f.update(input, { session: f.session, callId: "call", approval: {} });
  assert.deepEqual([result.threadReplyMode, result.newPostsMode], ["auto", "preview"]);
  const saved = await db.query.slackChannelPolicy.findFirst({ where: { organizationId: f.orgId, slackChannelId: "CACME" } });
  assert.deepEqual([saved?.threadReplyMode, saved?.newPostsMode, saved?.updatedByUserId], ["auto", "preview", f.userId]);

  await assert.rejects(f.update(input, { session: f.session, callId: "missing", approval: {} }), /fresh review/);
  assert.equal(await f.approval.request({ session: f.session, callId: "c2", toolInput:
    { channel: "CACME", newPostsMode: "auto", threadReplyMode: "preview" } }), "user-approval");
  const back = await f.update({ channel: "CACME", newPostsMode: "auto", threadReplyMode: "preview" }, { session: f.session, callId: "c2", approval: {} });
  assert.deepEqual([back.threadReplyMode, back.newPostsMode], ["preview", "auto"]);
});

test("a renamed channel keeps its approval when another channel takes its name", async t => {
  const f = await setup(t);
  const input = { channel: "acme-partners", newPostsMode: "auto" };
  const ctx = { session: f.session, callId: "rename", toolInput: input };
  assert.equal(await f.approval.request(ctx), "user-approval");
  f.external.push({ ...f.external[0], id: "COTHER" });
  f.external[0].name = "suppliers";
  assert.equal(await f.approval.request(ctx), "user-approval");
  await assert.rejects(f.update({ ...input, channel: "COTHER" }, { ...ctx, approval: {} }), /fresh review/);
  const result = await f.update(input, { ...ctx, approval: {} });
  assert.deepEqual(result.channel, { id: "CACME", name: "suppliers", isExternal: true });
  assert.equal(await db.query.slackChannelPolicy.findFirst({ where: { organizationId: f.orgId, slackChannelId: "COTHER" } }), undefined);
});

test("replies cannot go back to review while outside people may ask Waka in the channel", async t => {
  const f = await setup(t);
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: f.orgId, slackTeamId: (await db.query.slackConnection.findFirst({ where: { organizationId: f.orgId } }))!.slackTeamId,
    slackChannelId: "CACME", allowExternalPrompt: true, threadReplyMode: "auto",
  });
  const input = { channel: "CACME", threadReplyMode: "preview" };
  const denied = await f.approval.request({ session: f.session, callId: "x", toolInput: input });
  assert.match(String((denied as { reason: string }).reason), /turn that off in Chat apps/);
  await assert.rejects(f.update(input, { session: f.session, callId: "x", approval: {} }), /turn that off in Chat apps/);
  assert.equal(await f.approval.request({ session: f.session, callId: "y", toolInput:
    { channel: "CACME", newPostsMode: "auto" } }), "user-approval");
  const posts = await f.update({ channel: "CACME", newPostsMode: "auto" }, { session: f.session, callId: "y", approval: {} });
  assert.deepEqual([posts.threadReplyMode, posts.newPostsMode], ["auto", "auto"]);
});

test("only admins in direct chats can configure Slack, and posting controls require the rollout", async t => {
  const f = await setup(t, "member");
  await assert.rejects(f.list({}, { session: f.session }), /Only team admins/);
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = "off";
  const modelsOnly = await f.list({}, { session: f.session });
  assert.equal(modelsOnly.externalChannelsAllowed, undefined);
  assert.equal(JSON.stringify(modelsOnly).includes("threadReplyMode"), false);
  const disabled = await f.approval.request({ session: f.session, callId: "posting", toolInput: { channel: "CACME", newPostsMode: "auto" } });
  assert.match((disabled as { reason: string }).reason, /not available for this team/);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  const scheduled = { ...f.session.auth.current, attributes: { ...f.session.auth.current.attributes, scheduledOccurrenceId: "run" } };
  await assert.rejects(f.list({}, { session: { ...f.session, auth: { current: scheduled } } }), /only be changed in a direct chat/);
  await assert.rejects(f.update({ channel: "CACME" }, { session: f.session, approval: {} }), /threadReplyMode, newPostsMode or both/);
});

test("approved channel model changes work in internal and external rooms even with posting controls off", async t => {
  const f = await setup(t);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = "off";
  for (const channel of ["CGENERAL", "CACME"]) {
    const input = { channel, defaultModel: "google/gemini-4-neon", language: "en" };
    const ctx = { session: f.session, callId: channel, toolInput: input };
    assert.equal(await f.approval.request(ctx), "user-approval");
    assert.match(f.approval.prompt(ctx), /Default model: Inherit default → Gemini 4 Neon/);
    await assert.rejects(f.update({ ...input, defaultModel: null }, { ...ctx, approval: {} }), /fresh review/);
    assert.equal((await f.update(input, { ...ctx, approval: {} })).defaultModel, input.defaultModel);
    const bad = await f.approval.request({ ...ctx, callId: channel + "bad", toolInput: { channel, defaultModel: "bad" } });
    assert.match((bad as { reason: string }).reason, /available model/);
  }
});
