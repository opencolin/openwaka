import { db, requireRow, tables, webThreadId } from "@waka/db";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

import type { DynamicContext } from "eve/instructions";

import localTime from "../instructions/local-time";
import reminders from "../instructions/reminders";
import { slackWorkspace } from "./slack-room-fixture";
import { memberAuth } from "./whatsapp-auth";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");

const orgId = randomUUID();
const userId = randomUUID();
const memberId = randomUUID();
type Result = { content: string; role?: string } | null;

before(async () => {
  await db.insert(tables.organization).values({ id: orgId, name: "Reminder instructions test", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Member", email: `${userId}@example.test`, locale: "en", timeZone: "Asia/Shanghai" });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "member" });
});

after(async () => {
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
  await db.delete(tables.user).where(eq(tables.user.id, userId));
  await db.$client.end();
});

/** A web session whose memo keeps results per definition and canonical key, as Eve's does. */
function session(attributes: Record<string, unknown> = {}) {
  const memos = new Map<string, unknown>();
  const auth = memberAuth("waka-web", { orgId, userId, memberId }, { webThreadId: webThreadId(memberId), ...attributes });
  return (definition: unknown, turnId: string, now: Date) => {
    const ctx = {
      session: { auth: { current: auth } }, turn: { id: turnId, status: "running", input: [] }, now,
      memo: async (key: unknown, run: () => unknown) => {
        const id = `${String(definition === localTime)}:${JSON.stringify(key)}`;
        if (!memos.has(id)) memos.set(id, await run());
        return memos.get(id);
      },
    } as unknown as DynamicContext;
    return dynamicEvaluate(definition)(ctx) as Promise<Result>;
  };
}

const t0 = new Date("2026-12-10T01:02:00Z");
const t1 = new Date(t0.getTime() + 60_000);

test("the system reminder block is byte-identical a minute later; the local time is one user line fixed per turn", async () => {
  const run = session();
  const first = await run(reminders, "turn-1", t0);
  const later = await run(reminders, "turn-1", t1);
  const nextTurn = await run(reminders, "turn-2", t1);
  assert.ok(first && later && nextTurn);
  assert.equal(first.role ?? "system", "system");
  assert.equal(later.content, first.content);
  assert.equal(nextTurn.content, first.content);
  assert.match(first.content, /^The user's time zone is Asia\/Shanghai\. /);
  assert.doesNotMatch(first.content, /\d{2}:\d{2}/);

  const clock = await run(localTime, "turn-1", t0);
  assert.ok(clock);
  assert.deepEqual({ role: clock.role, content: clock.content },
    { role: "user", content: "The user's current local time is 2026-12-10T09:02 in Asia/Shanghai." });
  assert.equal((await run(localTime, "turn-1", t1))?.content, clock.content);
  assert.equal((await run(localTime, "turn-2", t1))?.content, "The user's current local time is 2026-12-10T09:03 in Asia/Shanghai.");
});

test("a scheduled run gets neither the reminder block nor the local time", async () => {
  const run = session({ scheduledOccurrenceId: "occ-1" });
  assert.equal(await run(reminders, "turn-1", t0), null);
  assert.equal(await run(localTime, "turn-1", t0), null);
});

test("Slack channel and DM reminder instructions state exact delivery rules, channel name, and quiet confirmation", async (t) => {
  const { makeContext, room } = await slackWorkspace(t);
  room.name = "team-updates";

  const channelResult = await dynamicEvaluate(reminders)(makeContext("C0123456789") as unknown as DynamicContext) as Result;
  assert.ok(channelResult);
  assert.match(channelResult.content, /This is a shared Slack channel \(#team-updates\)/);
  assert.match(channelResult.content, /default to this exact Slack thread/);
  assert.match(channelResult.content, /slackChannel "current" to schedule_task/);
  assert.match(channelResult.content, /another joined Slack channel/);
  assert.match(channelResult.content, /DM delivery.*create a new task in a DM/);
  assert.match(channelResult.content, /update_scheduled_task with slackChannel.*"current".*approval/);
  assert.match(channelResult.content, /do not volunteer that it is a team task or that personal tasks require a direct chat/);
  assert.match(channelResult.content, /Never print bare Slack channel or user IDs/);

  const dmResult = await dynamicEvaluate(reminders)(makeContext("D0123456789") as unknown as DynamicContext) as Result;
  assert.ok(dmResult);
  assert.match(dmResult.content, /Tasks default to this Slack DM/);
  assert.match(dmResult.content, /joined Slack channel.*slackChannel to schedule_task/);
  assert.match(dmResult.content, /update_scheduled_task with slackChannel.*Never move personal tasks, move across platforms or move a task to a DM/);
  assert.doesNotMatch(dmResult.content, /shared Slack channel/);
});
