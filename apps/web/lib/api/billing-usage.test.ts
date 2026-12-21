import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, grantManualCredits, readCreditBalance, tables, webThreadId } from "@waka/db";
import { dropTestOrgs, dropTestUsers, makeTestMember, makeTestOrg, makeTestUser } from "@waka/db/testing";
import { eq } from "drizzle-orm";

import { scheduledToolsContext } from "../../agent/lib/scheduled-tools-fixture";
import { slackWorkspace } from "../../agent/lib/slack-room-fixture";
import { recordAisaCallCharge, recordTurnCharge } from "../../agent/lib/turn-credits";
import { memberAuth } from "../../agent/lib/whatsapp-auth";
import { GET } from "../../app/api/orgs/[orgId]/billing/usage/route";
import { captureProductEvents, ownProperties } from "../analytics/capture-fixture";
import { setSessionResolverForTests } from "../auth/session-user";
import { type UsageBreakdown, readRunway } from "./billing-usage";

after(() => db.$client.end());

test("usage matches real model and data deductions and scopes all groups before aggregation", async t => {
  const team = await slackWorkspace(t);
  const { orgId, userId, memberId } = team;
  Object.assign(process.env, { WAKA_BILLING: "1", WAKA_CREDIT_MARKUP: "1.25" });
  const admin = randomUUID();
  await makeTestUser(admin);
  t.after(() => dropTestUsers([admin]));
  await makeTestMember(orgId, admin);
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.userId, admin));
  const owner = { ...team, userId: admin, memberId: `m-${orgId}-${admin}` };
  const get = async (caller: string | null, query = "", organizationId = orgId) => {
    setSessionResolverForTests(async () => caller);
    return GET(new Request("http://localhost/usage" + query), { params: Promise.resolve({ orgId: organizationId }) });
  };
  t.after(() => setSessionResolverForTests());
  const read = async (caller: string, range?: string): Promise<UsageBreakdown> => {
    const res = await get(caller, range ? "?range=" + range : "");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    return res.json();
  };

  assert.equal((await get(null)).status, 401);
  assert.equal((await get(randomUUID())).status, 404); // requireOrgMember hides the team's existence.
  for (const query of ["?range=", "?range=week", "?range=7d&range=90d"]) {
    const invalid = await get(admin, query);
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: "invalid_range" });
  }
  process.env.WAKA_BILLING = "0";
  const disabled = await get(admin);
  assert.equal(disabled.status, 404);
  assert.deepEqual(await disabled.json(), { error: "not_found" });
  process.env.WAKA_BILLING = "1";
  const sink = captureProductEvents(t);
  const empty = await read(userId);
  assert.equal(empty.daily.length, 30);
  assert.deepEqual(empty.totals, { totalMicros: "0", turnCount: 0 });
  const event = await sink.next();
  assert.equal(event.event, "waka_usage_read");
  assert.equal(event.distinct_id, userId);
  assert.deepEqual(ownProperties(event), { product: "waka", org_id: orgId, source: "web", range: "30d", scope: "self", outcome: "empty" });
  const secondTeam = await makeTestOrg();
  t.after(() => dropTestOrgs([secondTeam]));
  await makeTestMember(secondTeam, userId);
  for (const id of [orgId, secondTeam]) {
    assert.equal((await get(userId, "?range=7d", id)).status, 200);
    const repeat = await sink.next();
    assert.equal(repeat.properties.org_id, id);
    assert.equal(repeat.properties.range, "7d");
    assert.deepEqual(repeat.properties.$groups, { team: id });
  }
  assert.equal((await get(userId, "?range=bad")).status, 400);
  await sink.none();
  process.env.POSTHOG_KEY = "";

  await grantManualCredits(orgId, BigInt(1_000_000));
  const auth = { current: memberAuth("waka-web", team, { webThreadId: webThreadId(memberId) }) };
  const turn = { auth, sessionId: randomUUID(), turnId: "turn_0" };
  for (let i = 0; i < 2; i++) {
    await recordTurnCharge({ ...turn, chargeId: "model:first", costMicrosUsd: 82 });
    await recordAisaCallCharge({ ...turn, callId: "lookup", billedMicros: 3 });
  }
  async function schedule(workspace: typeof team, title: string, visibility: "org" | "personal", cost: number) {
    const { ctx, task } = await scheduledToolsContext(workspace, "web", visibility);
    await db.update(tables.reminder).set({ title }).where(eq(tables.reminder.id, task.id));
    const input = { auth: ctx.session.auth, sessionId: randomUUID(), turnId: "turn_0" };
    await recordTurnCharge({ ...input, chargeId: "model:scheduled", costMicrosUsd: cost });
    await recordAisaCallCharge({ ...input, callId: "scheduled", billedMicros: 4 });
    return task.id;
  }
  const privateId = await schedule(team, "Personal budget", "personal", 400);
  await schedule(team, "Private leads", "personal", 200);
  await schedule(owner, "Admin agenda", "personal", 100);
  await schedule(owner, "Team updates", "org", 800);
  assert.equal(await readCreditBalance(orgId), BigInt(1_000_000 - 2002));
  assert.equal((await readRunway(db, orgId, BigInt(1), new Date())).dailyMicros, "286");

  for (const range of ["7d", "30d", "90d", "cycle"]) {
    const report = await read(admin, range);
    assert.equal(report.scope, "team");
    assert.equal(report.effectiveRange, range === "cycle" ? "30d" : range);
    assert.equal(report.daily.length, parseInt(report.effectiveRange));
    assert.equal(report.daily.at(-1)?.date, report.to.slice(0, 10));
    assert.equal(report.daily[0].totalMicros, "0");
    assert.equal(report.daily.reduce((sum, day) => sum + Number(day.totalMicros), 0), 2002);
    assert.deepEqual(report.totals, { totalMicros: "2002", turnCount: 5 });
    assert.deepEqual(report.byMember.map(m => [m.userId, m.totalMicros, m.turnCount]), [
      [null, "1005", 1], [userId, "867", 3], [admin, "130", 1],
    ]);
    assert.deepEqual(report.byChannel, [
      { channel: "scheduled", totalMicros: "1895", turnCount: 4 }, { channel: "web", totalMicros: "107", turnCount: 1 },
    ]);
    assert.deepEqual(report.byTask.map(r => [r.title, r.runCount, r.totalMicros]), [
      ["Team updates", 1, "1005"], ["Private scheduled tasks", 2, "760"], ["Admin agenda", 1, "130"],
    ]);
    assert.equal(report.byTask[1].reminderId, null);
    assert.ok(!JSON.stringify(report).includes(privateId));
    assert.doesNotMatch(JSON.stringify(report), /Personal budget|Private leads/);

    const self = await read(userId, range);
    assert.equal(self.scope, "self");
    assert.ok(!("byMember" in self));
    assert.deepEqual(self.totals, { totalMicros: "867", turnCount: 3 });
    assert.equal(self.daily.reduce((sum, day) => sum + Number(day.totalMicros), 0), 867);
    assert.deepEqual(self.byTask.map(task => task.title), ["Personal budget", "Private leads"]);
    assert.deepEqual(self.byChannel.map(row => row.totalMicros), ["760", "107"]);
    assert.doesNotMatch(JSON.stringify(self), /Admin agenda|Team updates/);
    assert.ok(!JSON.stringify(self).includes(admin));
  }
  // A single turn can have several charges, even on different calendar days.
  const older = await db.query.message.findFirst({ where: { organizationId: orgId, role: "assistant", costMicrosUsd: 82 } });
  assert.ok(older);
  await db.insert(tables.message).values([10, 45, 100].map(days => ({
    id: randomUUID(), organizationId: orgId, role: "assistant", status: "done", parts: [],
    chatId: older.chatId, turnId: older.turnId, costMicrosUsd: 100, createdAt: new Date(Date.now() - days * 86_400_000),
  })));
  assert.equal((await read(userId, "7d")).totals.totalMicros, "867");
  assert.equal((await read(userId, "30d")).totals.totalMicros, "992");
  assert.deepEqual((await read(userId, "90d")).totals, { totalMicros: "1117", turnCount: 3 });
  const start = new Date(Date.now() - 3600_000);
  await db.insert(tables.subscription).values({
    id: randomUUID(), referenceId: orgId, status: "active", plan: "Team", stripeSubscriptionId: randomUUID(),
    periodStart: start, periodEnd: new Date(Date.now() + 3600_000),
  });
  const cycle = await read(admin, "cycle");
  assert.equal(cycle.effectiveRange, "cycle");
  assert.equal(cycle.from, start.toISOString());
  assert.equal(cycle.totals.totalMicros, "2002");
  await sink.none();
});
