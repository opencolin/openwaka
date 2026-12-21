import { captureProductEvents } from "./analytics/capture-fixture";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { db, tables } from "@waka/db";
import { dropTestOrgs, makeTestOrg } from "@waka/db/testing";
import {
  DEFAULT_SLACK_CHANNEL_POLICY, normalizeSlackChannelPolicy, resolveSlackChannelPolicy, saveSlackChannelPolicies,
} from "./slack-channel-policy";

test("only a matching enabled installation can opt into automatic external replies", async t => {
  const organizationId = await makeTestOrg();
  const slackTeamId = "T" + randomUUID();
  t.after(() => dropTestOrgs([organizationId]));
  t.mock.property(process, "env", { ...process.env, WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: "off" });
  const resolve = () => resolveSlackChannelPolicy(organizationId, slackTeamId, "C1");
  const policy = normalizeSlackChannelPolicy({ ...DEFAULT_SLACK_CHANNEL_POLICY, allowExternalPrompt: true });
  assert.equal(policy.threadReplyMode, "auto");
  await db.insert(tables.slackChannelPolicy).values({ organizationId, slackTeamId, slackChannelId: "C1", ...policy });
  const defaults = { ...DEFAULT_SLACK_CHANNEL_POLICY, enabled: true, workspaceAllowExternal: true };
  assert.deepEqual(await resolve(), { ...defaults, enabled: false });
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = organizationId;
  assert.deepEqual(await resolve(), defaults);
  await db.insert(tables.slackConnection).values({
    organizationId, slackTeamId, slackTeamName: "Test", appId: "A", botUserId: "UBOT", botTokenSealed: "unused",
    allowExternalChannels: false,
  });
  assert.deepEqual(await resolve(), { ...defaults, ...policy, workspaceAllowExternal: false });
  assert.deepEqual(await resolveSlackChannelPolicy(organizationId, slackTeamId, "C2"), { ...defaults, workspaceAllowExternal: false });
  t.mock.method(db.query.slackChannelPolicy, "findFirst", async () => { throw Error("offline"); });
  assert.deepEqual(await resolve(), { ...defaults, workspaceAllowExternal: false });
});

test("saving part of a channel policy keeps the other saved fields and checks the workspace", async t => {
  const organizationId = await makeTestOrg();
  const slackTeamId = "T" + randomUUID();
  t.after(() => dropTestOrgs([organizationId]));
  assert.equal(await saveSlackChannelPolicies(organizationId, null, { updates: [{ channelId: "C1", newPostsMode: "auto" }] }), null);
  await db.insert(tables.slackConnection).values({
    organizationId, slackTeamId, slackTeamName: "Test", appId: "A", botUserId: "UBOT", botTokenSealed: "unused",
  });
  assert.equal(await saveSlackChannelPolicies(organizationId, null, { slackTeamId: "TOTHER", updates: [{ channelId: "C1", newPostsMode: "auto" }] }), null);
  assert.equal(await db.query.slackChannelPolicy.findFirst({ where: { organizationId } }), undefined);
  const events = captureProductEvents(t);
  const first = await saveSlackChannelPolicies(organizationId, null, { slackTeamId, updates: [{ channelId: "C1", newPostsMode: "auto" }] });
  assert.deepEqual(first?.policies.C1, { ...DEFAULT_SLACK_CHANNEL_POLICY, newPostsMode: "auto" });
  await saveSlackChannelPolicies(organizationId, null, { updates: [{ channelId: "C1", allowExternalPrompt: true }] });
  const second = await saveSlackChannelPolicies(organizationId, null, { updates: [{ channelId: "C1", threadReplyMode: "preview" }] });
  // Letting outside people ask Waka always posts its thread replies directly.
  assert.deepEqual(second?.policies.C1, { defaultModel: null, allowExternalPrompt: true, threadReplyMode: "auto", newPostsMode: "auto" });
  assert.equal((await events.next()).event, "waka_channel_policy_changed");
  const changed = await events.next();
  assert.deepEqual([changed.properties.thread_reply, changed.properties.external_prompt], ["auto", true]);
  await events.none();
});
