import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { db } from "@waka/db";

after(() => db.$client.end());

// Load the deployment-scoped schema in its own test process, as an unlisted app.
test("unlisted Slack tool advertises and enforces 15 and shares the automatic history budget", async t => {
  process.env.WAKA_MULTI_TEAM = "1";
  process.env.SLACK_MARKETPLACE_APPROVED = "";
  const { loadTopLevelSlackChannelContext, readCurrentSlackChannelHistory, slackHistoryInput } = await import("./slack-channel-history");
  const { slackWebhookContext } = await import("./slack-webhook");
  const { slackWorkspace } = await import("./slack-room-fixture");
  const { default: historyTool } = await import("../tools/slack_channel_history");
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
  const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
  const { makeContext, orgId } = await slackWorkspace(t);
  const { session: { auth: { current } }, channel } = makeContext("CTEST");
  const source = { botToken: "test-token", slackTeamId: channel.metadata.teamId, channelId: "CTEST", triggerTs: "1700000000.1" };
  const tools = await dynamicEvaluate(historyTool)({ session: { auth: { current } } });
  assert.match(tools.read_slack_channel_history.description, /default 15, maximum 15/);
  assert.ok(slackHistoryInput.safeParse({ limit: 15 }).success);
  assert.ok(!slackHistoryInput.safeParse({ limit: 16 }).success);

  const calls: unknown[] = [];
  const { botToken, slackTeamId } = source;
  const connection = { botToken, slackTeamId, organizationId: orgId } as NonNullable<ReturnType<typeof slackWebhookContext.getStore>>["connection"];
  const result = await slackWebhookContext.run({ connection }, () => readCurrentSlackChannelHistory(current, {}, source.triggerTs,
    async ({ body }) => { calls.push(body); return { ok: true, messages: [] }; }));
  assert.equal(result.count, 0);
  assert.deepEqual(calls, [{ channel: source.channelId, limit: 15 }]);
  const context = await loadTopLevelSlackChannelContext({ ...source, request: async () => assert.fail("duplicate history read") });
  assert.match(context ?? "", /channel-context-unavailable reason="rate_limited"/);
});
