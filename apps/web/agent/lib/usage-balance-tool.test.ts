import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { db, grantManualCredits, grantStripeCredits, tables, webThreadId } from "@waka/db";
import { dropTestUsers, makeTestMember, makeTestUser } from "@waka/db/testing";
import { eq } from "drizzle-orm";

import usageBalance from "../tools/usage_balance";
import { scheduledToolsContext } from "./scheduled-tools-fixture";
import { slackWorkspace } from "./slack-room-fixture";
import { recordTurnCharge } from "./turn-credits";
import { memberAuth } from "./whatsapp-auth";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
const evaluate = dynamicEvaluate(usageBalance);
after(() => db.$client.end());

test("balance and plan are shared, usage follows the live role, and shared rooms hide private titles", async t => {
  const workspace = await slackWorkspace(t);
  const { orgId, memberId, userId } = workspace;
  Object.assign(process.env, { WAKA_BILLING: "1", WAKA_CREDIT_MARKUP: "1", WAKA_CREDIT_USD: "0.0025" });
  const periodEnd = new Date(Date.now() + 86_400_000);
  await db.insert(tables.subscription).values({
    id: randomUUID(), referenceId: orgId, stripeSubscriptionId: randomUUID(), plan: "Team", status: "active",
    periodStart: new Date(Date.now() - 86_400_000), periodEnd,
  });
  await grantManualCredits(orgId, BigInt(500_000));
  await grantStripeCredits(orgId, randomUUID(), BigInt(500_000), { source: "subscription", expiresAt: periodEnd });
  const other = await makeTestUser();
  t.after(() => dropTestUsers([other]));
  await makeTestMember(orgId, other);
  await db.update(tables.user).set({ name: "Someone else" }).where(eq(tables.user.id, other));
  const otherId = `m-${orgId}-${other}`;
  const otherAuth = memberAuth("waka-web", { orgId, userId: other, memberId: otherId }, { webThreadId: webThreadId(otherId) });
  const { ctx: run } = await scheduledToolsContext(workspace, "web", "personal");
  const input = { turnId: "turn_0", chargeId: "model:run" };
  await recordTurnCharge({ ...input, auth: { current: otherAuth }, sessionId: randomUUID(), costMicrosUsd: 100_000 });
  await recordTurnCharge({ ...input, auth: run.session.auth, sessionId: randomUUID(), costMicrosUsd: 75_000 });
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, memberId));
  const ctx = { session: { auth: { current: memberAuth("waka-web", { orgId, memberId, userId }) } } };
  const { usage_balance: tool } = await evaluate(ctx);
  assert.equal(tool.inputSchema.parse({}).range, "30d");
  assert.equal(tool.inputSchema.safeParse({ range: "today" }).success, false);
  assert.equal(tool.inputSchema.safeParse({ userId: other }).success, false);
  const admin = await tool.execute({ range: "cycle" }, ctx);
  assert.equal(admin.balanceCredits, "330");
  assert.equal("balanceMicros" in admin, false);
  assert.deepEqual(admin.plan, { name: "Team", status: "active", periodEnd: periodEnd.toISOString() });
  assert.equal(admin.dailyAverageCredits, "10");
  assert.equal(admin.periodSpentCredits, "70");
  assert.ok(Date.parse(admin.estimatedRunoutDate) > Date.now());
  assert.equal(admin.range.totalCredits, "70");
  assert.equal(admin.range.turnCount, 2);
  assert.equal(admin.byMember[0].name, "Someone else");
  assert.deepEqual(admin.byTask, [{ title: "Digest", totalCredits: "30", runCount: 1 }]);
  assert.equal(admin.byChannel.length, 2);
  const room = workspace.makeContext("CPUBLIC");
  assert.doesNotMatch(JSON.stringify(await tool.execute({}, room)), /Digest/);

  await db.update(tables.member).set({ role: "member" }).where(eq(tables.member.id, memberId));
  const self = await tool.execute({}, ctx);
  assert.deepEqual(Object.keys(self).sort(), ["balanceCredits", "billingEnabled", "plan", "selfUsage"]);
  assert.equal(self.balanceCredits, admin.balanceCredits);
  assert.deepEqual(self.plan, admin.plan);
  assert.equal(self.selfUsage.range, "30d");
  assert.equal(self.selfUsage.totalCredits, "30");
  assert.equal(self.selfUsage.turnCount, 1);
  assert.deepEqual(self.selfUsage.byChannel, [{ channel: "scheduled", totalCredits: "30", turnCount: 1 }]);
  assert.deepEqual(self.selfUsage.byTask, admin.byTask);
  assert.doesNotMatch(JSON.stringify(self), /Someone else|byMember|dailyAverageCredits/);

  process.env.WAKA_BILLING = "0";
  assert.deepEqual(await tool.execute({}, ctx), { billingEnabled: false, message: "Workspace usage is unmetered and does not use credits." });
});

test("discovery and execution both reject scheduled, external, guest and unverified contexts", async t => {
  const workspace = await slackWorkspace(t);
  const { room, makeContext, orgId, userId } = workspace;
  const ctx = makeContext("CPUBLIC");
  const { usage_balance: tool } = await evaluate(ctx);
  for (const flag of ["guest", "senderGuest", "external", "unavailable"] as const) {
    room[flag] = true;
    assert.equal(await evaluate(makeContext("CPUBLIC")), null);
    await assert.rejects(tool.execute({}, ctx), /verified internal chat/);
    room[flag] = false;
  }
  for (const current of [
    memberAuth("waka-web", { orgId, userId, memberId: null }),
    memberAuth("waka-slack", { orgId, memberId: null, userId: null }, { slackExternalSender: "true" }),
    memberAuth("waka-web", workspace, { scheduledOccurrenceId: randomUUID() }),
    memberAuth("waka-web", workspace, { scheduledSegmentId: randomUUID() }),
  ]) {
    const denied = { session: { auth: { current } } };
    assert.equal(await evaluate(denied), null);
    await assert.rejects(tool.execute({}, denied), /verified internal chat/);
  }
});
