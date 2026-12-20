import { cancelReminder, createReminder, db, requireRow, tables } from "@waka/db";
import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { setSessionResolverForTests } from "../auth/session-user";
import { GET as listReminders, POST as postReminder } from "../../app/api/orgs/[orgId]/reminders/route";
import {
  DELETE as deleteReminder,
  GET as getReminder,
  PATCH as patchReminder,
} from "../../app/api/orgs/[orgId]/reminders/[reminderId]/route";
import { POST as runReminder } from "../../app/api/orgs/[orgId]/reminders/[reminderId]/run/route";
import { captureProductEvents } from "../analytics/capture-fixture";
import { aisaTurnLimitMicros } from "../aisa-limit";
import { cancelReminderForOrg, defaultVisibility, turnDurationMs, updateReminderForOrg, visibleReminderIds } from "./reminders-api";

// Visibility is independent of delivery target. Everyone sees team tasks, but only the creator and admins can manage them. Personal tasks are private to their creator.
const orgId = randomUUID();
const otherOrgId = randomUUID();
const admin = randomUUID();
const bob = randomUUID();
const carol = randomUUID();
let group = "";
let dm = "";
let foreignGroup = "";

function as(userId: string) {
  setSessionResolverForTests(async () => userId);
}

function req(method: string, body?: unknown) {
  return new Request("http://localhost/api/orgs/x", {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

type Person = { id: string; name: string; image: string | null };
type Run = { id: string; number: number; trigger: string; triggeredBy: Person | null; durationMs: number | null; status: string };
type Item = {
  id: string;
  title: string;
  visibility: string;
  contextMode: string;
  aisaBudgetMicros: number | null;
  channel: string;
  chatId: string | null;
  createdBy: Person | null;
  mine: boolean;
  canManage: boolean;
  runCount: number;
  runs: Run[];
};

const daily = { kind: "weekly", time: "09:00", weekdays: [1, 2, 3, 4, 5, 6, 7] };

async function create(body: Record<string, unknown>) {
  const res = await postReminder(req("POST", { title: "t", instruction: "do it", schedule: daily, ...body }), {
    params: Promise.resolve({ orgId }),
  });
  return { status: res.status, body: (await res.json()) as { error?: string; reminder?: Item } };
}

async function patch(reminderId: string, body: unknown) {
  const res = await patchReminder(req("PATCH", body), { params: Promise.resolve({ orgId, reminderId }) });
  return { status: res.status, body: (await res.json()) as { error?: string; reminder?: Item } };
}

async function run(reminderId: string) {
  const res = await runReminder(req("POST"), { params: Promise.resolve({ orgId, reminderId }) });
  return { status: res.status, body: (await res.json()) as { error?: string } };
}

async function cancel(reminderId: string) {
  const res = await deleteReminder(req("DELETE"), { params: Promise.resolve({ orgId, reminderId }) });
  return res.status;
}

async function list() {
  const res = await listReminders(req("GET"), { params: Promise.resolve({ orgId }) });
  return (await res.json()) as { items: Item[]; aisaEnabled?: boolean; aisaTurnLimitMicros?: number };
}

async function detail(reminderId: string, runId?: string) {
  const url = new URL("http://localhost/api/orgs/x");
  if (runId) url.searchParams.set("run", runId);
  const res = await getReminder(new Request(url), { params: Promise.resolve({ orgId, reminderId }) });
  return { status: res.status, body: (await res.json()) as { reminder?: Item } };
}

/** Links the member's own WhatsApp account, which is what lets them create tasks for their own conversation. */
async function connectWhatsapp(userId: string) {
  const member = await db.query.member.findFirst({ where: { organizationId: orgId, userId }, columns: { id: true } }).then(requireRow);
  await db.insert(tables.whatsappBinding).values({ memberId: member.id, waUserId: `wa-${userId}`, boundAt: new Date() });
}

/** A task sent to a chat. The web cannot create one (it only sends to the creator's own conversation), so the tests write it. */
async function createChatTask(input: { createdByUserId: string | null; chatId: string; visibility: "org" | "personal"; title: string }) {
  return createReminder({
    organizationId: orgId,
    createdByUserId: input.createdByUserId,
    chatId: input.chatId,
    visibility: input.visibility,
    title: input.title,
    instruction: "x",
    timeZone: "Asia/Shanghai",
    schedule: { kind: "weekly", minuteOfDay: 540, weekdays: [1] },
  });
}

before(async () => {
  for (const [id, name] of [
    [admin, "Ada Admin"],
    [bob, "Bob Member"],
    [carol, "Carol Member"],
  ] as const) {
    await db.insert(tables.user).values({ id, name, email: `${id}@example.com` });
  }
  for (const id of [orgId, otherOrgId]) {
    await db.insert(tables.organization).values({ id, name: "Ownership Org", slug: `own-${id.slice(0, 8)}` });
  }
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: admin, role: "admin" });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: bob, role: "member" });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: carol, role: "member" });
  await connectWhatsapp(admin);
  await connectWhatsapp(bob);
  group = (await db
    .insert(tables.chat)
    .values({
      organizationId: orgId,
      platform: "whatsapp",
      channelId: `whatsapp:test:g-${randomUUID()}`,
      chatType: "group",
    })
    .returning()
    .then(([row]) => requireRow(row))).id;
  dm = (await db
    .insert(tables.chat)
    .values({
      organizationId: orgId,
      platform: "whatsapp",
      channelId: `whatsapp:test:${randomUUID()}`,
      chatType: "p2p",
    })
    .returning()
    .then(([row]) => requireRow(row))).id;
  foreignGroup = (await db
    .insert(tables.chat)
    .values({
      organizationId: otherOrgId,
      platform: "whatsapp",
      channelId: `whatsapp:test:g-${randomUUID()}`,
      chatType: "group",
    })
    .returning()
    .then(([row]) => requireRow(row))).id;
});

after(async () => {
  setSessionResolverForTests();
  for (const id of [orgId, otherOrgId]) {
    await db.delete(tables.reminder).where(eq(tables.reminder.organizationId, id));
    await db.delete(tables.message).where(eq(tables.message.organizationId, id));
    await db.delete(tables.chat).where(eq(tables.chat.organizationId, id));
    await db.delete(tables.member).where(eq(tables.member.organizationId, id));
    await db.delete(tables.organization).where(eq(tables.organization.id, id));
  }
  await db.delete(tables.user).where(inArray(tables.user.id, [admin, bob, carol]));
  await db.$client.end();
});

it("records committed changes and new manual runs, excluding unchanged, rejected and reused requests", async (t) => {
  const events = captureProductEvents(t);
  as(bob);
  const result = await create({ platform: "web", title: "Private title" });
  const id = result.body.reminder!.id;
  const created = await events.next();
  assert.equal(created.event, "waka_scheduled_task_created");
  assert.deepEqual([created.properties.channel, created.properties.frequency_band], ["web", "daily"]);
  assert.doesNotMatch(JSON.stringify(created), /Private title/);
  assert.equal((await patch(id, { title: "Private title", schedule: daily })).status, 200);
  assert.equal((await patch(id, { title: "" })).status, 400);
  for (const [status, action] of [["paused", "pause"], ["active", "resume"]]) {
    assert.equal((await patch(id, { status })).status, 200);
    const changed = await events.next();
    assert.deepEqual([changed.event, changed.properties.action, changed.properties.change_group], ["waka_scheduled_task_changed", action, "status"]);
  }
  assert.equal((await run(id)).status, 201);
  assert.equal((await run(id)).status, 200);
  const requested = await events.next();
  assert.deepEqual([requested.event, requested.properties.trigger], ["waka_scheduled_run_requested", "manual"]);
  assert.deepEqual(await Promise.all([cancel(id), cancel(id)]), [200, 200]);
  const cancelled = await events.next();
  assert.deepEqual([cancelled.event, cancelled.properties.action], ["waka_scheduled_task_changed", "cancel"]);
  await events.none();
});

it("rechecks a stale manager role on edit and cancellation while allowing a peer to pause", async () => {
  const task = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "Review" });
  const stale = { organizationId: orgId, userId: carol, role: "admin" };
  const denied = { ok: false, error: "forbidden" };
  assert.deepEqual(await updateReminderForOrg(stale, task.id, { title: "Changed" }), denied);
  assert.deepEqual(await cancelReminderForOrg(stale, task.id), denied);
  assert.ok((await updateReminderForOrg(stale, task.id, { status: "paused" })).ok);
  const row = await db.query.reminder.findFirst({ where: { id: task.id } }).then(requireRow);
  assert.deepEqual([row.title, row.status], [task.title, "paused"]);
});

it("a stale admin cancellation cannot clear a newly personal task's schedule", async () => {
  const task = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "Review" });
  await db.update(tables.reminder).set({ visibility: "personal", instruction: "Private" }).where(eq(tables.reminder.id, task.id));
  assert.equal(await cancelReminder(task.id, task.visibility), null);
  const row = await db.query.reminder.findFirst({ where: { id: task.id } }).then(requireRow);
  assert.equal(row.status, "active");
  assert.deepEqual(row.nextRunAt, task.nextRunAt);
  as(admin);
  assert.equal((await detail(task.id)).status, 404);
});

for (const method of ["PATCH", "DELETE"]) {
  it(`${method} rechecks visibility when loading the admin response`, async t => {
    const task = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "Shared" });
    const find = db.query.reminder.findFirst.bind(db.query.reminder);
    let reads = 0;
    t.mock.method(db.query.reminder, "findFirst", async (query: Parameters<typeof find>[0]) => {
      if (++reads === 2) {
        await db.update(tables.reminder).set({ visibility: "personal", instruction: "Private" }).where(eq(tables.reminder.id, task.id));
      }
      return find(query);
    });
    as(admin);
    const route = method === "PATCH" ? patchReminder : deleteReminder;
    const response = await route(req(method, method === "PATCH" ? { title: "Renamed" } : undefined),
      { params: Promise.resolve({ orgId, reminderId: task.id }) });
    assert.equal(reads, 2);
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /Private/);
  });
}

describe("ownership defaults", () => {
  it("defaults by target: own WhatsApp is personal, a chat is org", () => {
    assert.equal(defaultVisibility(null), "personal");
    assert.equal(defaultVisibility("chat"), "org");
  });

  it("creates a personal task for the creator's own WhatsApp by default, and an org task when asked", async () => {
    as(bob);
    const mine = await create({ title: "mine" });
    assert.equal(mine.status, 201);
    assert.equal(mine.body.reminder?.visibility, "personal");
    assert.equal(mine.body.reminder?.channel, "whatsapp");
    assert.equal(mine.body.reminder?.createdBy?.name, "Bob Member");
    assert.equal(mine.body.reminder?.mine, true);

    // A task sent to a chat keeps its creator too (the old reminder_target_check did not allow it).
    const toChat = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "to chat" });
    const stored = await db.query.reminder.findFirst({ where: { id: toChat.id } }).then(requireRow);
    assert.equal(stored.createdByUserId, bob);
    assert.equal(stored.chatId, group);

    const shared = await create({ title: "shared", visibility: "org" });
    assert.equal(shared.body.reminder?.visibility, "org");
    assert.equal(shared.body.reminder?.channel, "whatsapp");
  });

  it("only sends to the creator's own conversation, and rejects unknown visibilities", async () => {
    as(bob);
    for (const chatId of [dm, group, foreignGroup, 42]) {
      assert.equal((await create({ chatId })).body.error, "target_invalid");
    }
    assert.equal((await create({ visibility: "team" })).body.error, "visibility_invalid");
    // Someone who has not linked WhatsApp cannot create a task for it.
    as(carol);
    assert.equal((await create({})).body.error, "channel_not_connected");
  });
});

describe("who sees and manages a task", () => {
  it("shows org tasks to every member and personal ones only to their creator, admins included", async () => {
    as(bob);
    const org = (await create({ title: "bob org", visibility: "org" })).body.reminder!;
    const personal = (await create({ title: "bob personal" })).body.reminder!;

    as(carol);
    const carolSees = (await list()).items;
    const seenOrg = carolSees.find((item) => item.id === org.id);
    assert.equal(seenOrg?.canManage, false);
    assert.equal(seenOrg?.mine, false);
    assert.equal(seenOrg?.createdBy?.id, bob);
    assert.equal(carolSees.some((item) => item.id === personal.id), false);
    assert.equal((await detail(org.id)).status, 200);
    assert.equal((await detail(personal.id)).status, 404);

    as(admin);
    const adminSees = (await list()).items;
    assert.equal(adminSees.find((item) => item.id === org.id)?.canManage, true);
    assert.equal(adminSees.some((item) => item.id === personal.id), false);
    assert.equal((await patch(personal.id, { title: "x" })).status, 404);
  });

  it("lets team members pause, while only the creator and admins edit, resume, run or cancel", async () => {
    as(bob);
    const org = (await create({ title: "managed", visibility: "org" })).body.reminder!;

    as(carol);
    assert.deepEqual([(await patch(org.id, { title: "carol" })).status, (await patch(org.id, { status: "paused" })).status], [403, 200]);
    assert.equal((await patch(org.id, { status: "paused", title: "mixed" })).status, 403);
    assert.equal((await patch(org.id, { status: "active" })).status, 403);
    assert.equal((await patch(org.id, { title: "carol" })).body.error, "forbidden");
    assert.equal((await run(org.id)).status, 403);
    assert.equal(await cancel(org.id), 403);
    assert.equal(await db.$count(tables.reminderOccurrence, eq(tables.reminderOccurrence.reminderId, org.id)), 0);

    as(bob);
    assert.equal((await patch(org.id, { title: "bob renamed" })).status, 200);
    assert.equal((await patch(org.id, { status: "paused" })).status, 200);
    assert.equal((await patch(org.id, { status: "active" })).status, 200);

    as(admin);
    assert.equal((await patch(org.id, { title: "admin renamed" })).status, 200);
    assert.equal((await run(org.id)).status, 201);
    assert.equal(await cancel(org.id), 200);
  });

  it("lets only the creator change the visibility", async () => {
    as(bob);
    const task = (await create({ title: "flip" })).body.reminder!;
    const shared = await patch(task.id, { visibility: "org" });
    assert.equal(shared.status, 200);
    assert.equal(shared.body.reminder?.visibility, "org");

    as(carol);
    assert.equal((await list()).items.some((item) => item.id === task.id), true);

    // Admins can manage team tasks and resubmit the current visibility, but cannot make another member's task personal for them.
    as(admin);
    assert.equal((await patch(task.id, { visibility: "personal" })).status, 403);
    assert.equal((await patch(task.id, { visibility: "org", title: "admin kept it" })).status, 200);
    assert.equal((await patch(task.id, { visibility: "everyone" })).body.error, "visibility_invalid");

    // Switching an org task back to personal requires the creator to explicitly confirm/supply the instruction
    // so an admin's earlier instruction edit cannot run under the creator's private principal unreviewed.
    as(admin);
    assert.equal((await patch(task.id, { instruction: "admin edited instruction" })).status, 200);
    as(bob);
    const missingInstr = await patch(task.id, { visibility: "personal" });
    assert.equal(missingInstr.status, 400);
    assert.equal(missingInstr.body.error, "instruction_required");
    assert.equal((await patch(task.id, { visibility: "personal", instruction: "bob confirmed instruction" })).status, 200);
    const afterSwitch = await db.query.reminder.findFirst({ where: { id: task.id } }).then(requireRow);
    assert.equal(afterSwitch.visibility, "personal");
    assert.equal(afterSwitch.instruction, "bob confirmed instruction");
    as(carol);
    assert.equal((await list()).items.some((item) => item.id === task.id), false);
  });

  it("shows admins the tasks that have no creator (private chats), with the private chat limits", async () => {
    const ownerless = await createReminder({
      organizationId: orgId,
      visibility: "personal",
      chatId: dm,
      title: "dm task",
      instruction: "their private instruction",
      timeZone: "Asia/Shanghai",
      schedule: { kind: "weekly", minuteOfDay: 540, weekdays: [1] },
    });
    as(bob);
    assert.equal((await list()).items.some((item) => item.id === ownerless.id), false);
    as(admin);
    const seen = (await list()).items.find((item) => item.id === ownerless.id);
    assert.equal(seen?.canManage, true);
    assert.equal(seen?.createdBy, null);
    assert.equal((await patch(ownerless.id, { chatId: group })).body.error, "private_chat_task");
    assert.equal((await patch(ownerless.id, { visibility: "org" })).status, 403);
    assert.equal((await run(ownerless.id)).body.error, "private_chat_task");
    assert.equal((await patch(ownerless.id, { status: "paused" })).status, 200);
  });
});

describe("changing where a task is sent", () => {
  it("keeps a task on the creator's own conversation: no other target can be chosen", async () => {
    as(bob);
    const task = (await create({ title: "mover" })).body.reminder!;
    for (const chatId of [group, dm]) assert.equal((await patch(task.id, { chatId })).body.error, "target_invalid");
    // Sending it to the same target again changes nothing.
    assert.equal((await patch(task.id, { chatId: null })).body.reminder?.channel, "whatsapp");

    // The conversation is the creator's: a task with no creator cannot be moved to it.
    const ownerlessGroup = await createChatTask({ createdByUserId: null, chatId: group, visibility: "org", title: "from the group" });
    as(admin);
    assert.equal((await patch(ownerlessGroup.id, { chatId: null })).body.error, "target_invalid");

    // The new target's channel must be connected: carol has not linked WhatsApp.
    const carolGroup = await createChatTask({ createdByUserId: carol, chatId: group, visibility: "org", title: "carol mover" });
    as(carol);
    assert.equal((await patch(carolGroup.id, { chatId: null })).body.error, "channel_not_connected");
    const stored = await db.query.reminder.findFirst({ where: { id: carolGroup.id } }).then(requireRow);
    assert.equal(stored.chatId, group);
  });
});

describe("run records on the detail page", () => {
  it("numbers runs, says who ran one by hand, and how long it took", async () => {
    as(bob);
    const task = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "numbered" });
    const reminderId = task.id;
    // First run completed on schedule with a measurable duration.
    const turnId = randomUUID();
    const segmentId = randomUUID();
    const started = new Date(Date.now() - 60_000);
    await db.insert(tables.message).values({ id: turnId, turnId, organizationId: orgId, chatId: group, role: "user", parts: [], createdAt: started });
    await db.insert(tables.message).values({
        id: segmentId, turnId, organizationId: orgId, chatId: group, role: "assistant", status: "done", finishedAt: new Date(),
        parts: [{ type: "tool-post_message", toolCallId: "a", state: "output-available", input: { message: "done" }, output: {} }],
      });
    await db
      .insert(tables.reminderOccurrence)
      .values({
        reminderId,
        scheduledAt: started,
        executedAt: started,
        status: "executed",
        messageId: turnId,
        createdAt: new Date(Date.now() - 50_000),
      });
    // Second run missed because the scheduler was paused.
    await db
      .insert(tables.reminderOccurrence)
      .values({
        reminderId,
        scheduledAt: new Date(Date.now() - 40_000),
        status: "missed",
        createdAt: new Date(Date.now() - 40_000),
      });
    // An admin triggered the third run with Run now.
    as(admin);
    assert.equal((await run(reminderId)).status, 201);

    as(carol);
    const shown = (await detail(reminderId)).body.reminder!;
    assert.equal(shown.runCount, 3);
    const [manual, missed, scheduled] = shown.runs;
    assert.deepEqual([manual?.number, missed?.number, scheduled?.number], [3, 2, 1]);
    assert.equal(manual?.trigger, "manual");
    assert.equal(manual?.triggeredBy?.name, "Ada Admin");
    assert.equal(manual?.status, "pending");
    assert.equal(manual?.durationMs, null);
    assert.equal(missed?.trigger, "schedule");
    assert.equal(scheduled?.status, "delivered");
    assert.equal(scheduled?.triggeredBy, null);
    assert.ok(scheduled?.durationMs !== null && scheduled!.durationMs! >= 55_000, String(scheduled?.durationMs));

    const occurrence = await db.query.reminderOccurrence.findFirst({ where: { reminderId, trigger: "manual" } }).then(requireRow);
    assert.equal(occurrence.triggeredByUserId, admin);
  });

  it("returns the same manual run with its current status and keeps the selected run visible beyond the latest 50", async () => {
    as(bob);
    const task = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "Manual status" });
    const created = await run(task.id);
    const manual = await db.query.reminderOccurrence.findFirst({ where: { reminderId: task.id } }).then(requireRow);
    assert.deepEqual(created, { status: 201, body: { ok: true, occurrenceId: manual.id, reused: false, deferred: true, status: "pending" } });
    const expected = { ok: true, occurrenceId: manual.id, reused: true, deferred: true, status: "pending" };
    assert.deepEqual(await run(task.id), { status: 200, body: expected });
    await db.update(tables.reminderOccurrence).set({ status: "failed" }).where(eq(tables.reminderOccurrence.id, manual.id));
    assert.deepEqual(await run(task.id), { status: 200, body: { ...expected, deferred: false, status: "failed" } });

    const turnId = randomUUID();
    await db.insert(tables.message).values({
      id: turnId, turnId, organizationId: orgId, chatId: group, role: "user",
      parts: [{ type: "data-scheduled-trigger", data: { reminderId: task.id, title: task.title, instruction: "Check", scheduledAt: manual.scheduledAt.toISOString(), timeZone: "UTC" } }],
    });
    await db.insert(tables.message).values({
      id: randomUUID(), turnId, organizationId: orgId, chatId: group, role: "assistant", status: "done", parts: [],
    });
    await db.update(tables.reminderOccurrence).set({ status: "executed", messageId: turnId }).where(eq(tables.reminderOccurrence.id, manual.id));
    assert.deepEqual(await run(task.id), { status: 200, body: { ...expected, deferred: false, status: "completed" } });

    await db.insert(tables.reminderOccurrence).values(Array.from({ length: 50 }, (_, i) => ({
      reminderId: task.id, scheduledAt: new Date(manual.scheduledAt.getTime() + i + 1), status: "missed",
    })));
    assert.equal((await detail(task.id)).body.reminder!.runs.length, 50);
    const selected = (await detail(task.id, manual.id)).body.reminder!;
    assert.equal(selected.runs.length, 51);
    assert.equal(selected.runs.at(-1)?.id, manual.id);

    const other = await createChatTask({ createdByUserId: bob, chatId: group, visibility: "org", title: "Other" });
    assert.deepEqual((await detail(other.id, manual.id)).body.reminder!.runs, []);
  });

  it("has no duration until the last segment has finished", () => {
    const at = new Date("2026-11-04T10:00:00Z");
    const later = new Date("2026-11-04T10:00:42Z");
    assert.equal(turnDurationMs([]), null);
    assert.equal(turnDurationMs([{ role: "user", createdAt: at, finishedAt: null }, { role: "assistant", createdAt: at, finishedAt: null }]), null);
    assert.equal(
      turnDurationMs([
        { role: "user", createdAt: at, finishedAt: null },
        { role: "assistant", createdAt: at, finishedAt: new Date("2026-11-04T10:00:10Z") },
        { role: "assistant", createdAt: at, finishedAt: later },
      ]),
      42_000,
    );
  });
});


it("hides internal memory tasks from every role and rejects direct task operations", async () => {
  const target = await db
    .insert(tables.chat)
    .values({
      organizationId: orgId,
      platform: "whatsapp",
      chatType: "group",
      channelId: `whatsapp:test:g-${randomUUID()}`,
    })
    .returning()
    .then(([row]) => requireRow(row));
  const now = new Date();
  const task = await createReminder({
    organizationId: orgId, chatId: target.id, executionMode: "memory", visibility: "org", createdByUserId: null,
    title: "Internal knowledge", instruction: "Consolidate the group's long-term knowledge; do not send messages.", timeZone: "UTC", now,
    schedule: { kind: "interval", everyMinutes: 360, start: new Date(now.getTime() + 360 * 60_000).toISOString().slice(0, 16).replace("T", " ") },
  });
  const turnId = randomUUID();
  const secret = `RESTRICTED-${randomUUID()}`;
  await db.insert(tables.message).values({ id: turnId, turnId, organizationId: orgId, chatId: target.id, role: "user", parts: [] });
  await db
    .insert(tables.message)
    .values({
      id: randomUUID(),
      turnId,
      organizationId: orgId,
      chatId: target.id,
      role: "assistant",
      status: "done",
      finishedAt: new Date(),
      parts: [
        {
          type: "tool-fetch_messages",
          toolCallId: "history",
          state: "output-available",
          input: { cursor: secret },
          output: { text: secret },
        },
      ],
    });
  await db.insert(tables.reminderOccurrence).values({ reminderId: task.id, scheduledAt: new Date(), status: "executed", messageId: turnId });
  for (const viewer of [bob, admin]) {
    as(viewer);
    const items = (await list()).items;
    assert.ok(!items.some((item) => item.id === task.id));
    assert.ok(!JSON.stringify(items).includes(secret));
    assert.equal((await detail(task.id)).status, 404);
    assert.equal((await patch(task.id, { status: "paused" })).status, 404);
    assert.equal((await patch(task.id, { instruction: "send a report" })).status, 404);
    assert.equal(await cancel(task.id), 404);
    assert.deepEqual(await run(task.id), { status: 404, body: { error: "not_found" } });
    assert.deepEqual([...await visibleReminderIds({ organizationId: orgId, userId: viewer, role: viewer === admin ? "admin" : "member" }, [task.id])], []);
  }
  assert.equal((await db.query.reminder.findFirst({ where: { id: task.id } }).then(requireRow)).status, "active");
  assert.equal(await db.$count(tables.reminderOccurrence, eq(tables.reminderOccurrence.reminderId, task.id)), 1);
});

describe("how a task runs (context mode)", () => {
  it("defaults personal tasks to the conversation, keeps team tasks separate, and rejects a team task in the conversation", async () => {
    as(bob);
    assert.equal((await create({ title: "chat" })).body.reminder?.contextMode, "conversation");
    const separate = await create({ title: "separate", contextMode: "task" });
    assert.equal(separate.body.reminder?.contextMode, "task");
    assert.equal((await create({ title: "team", visibility: "org" })).body.reminder?.contextMode, "task");
    assert.equal((await create({ title: "team", visibility: "org", contextMode: "conversation" })).body.error, "context_mode_invalid");
    assert.equal((await create({ title: "bad", contextMode: "thread" })).body.error, "context_mode_invalid");
  });

  it("switches a personal task, moves a task that becomes a team task to task mode, and shows a task without a stored mode by its visibility", async () => {
    as(bob);
    const task = requireRow((await create({ title: "switch" })).body.reminder);
    assert.equal((await patch(task.id, { contextMode: "task" })).body.reminder?.contextMode, "task");
    assert.equal((await patch(task.id, { contextMode: "conversation" })).body.reminder?.contextMode, "conversation");
    const team = await patch(task.id, { visibility: "org" });
    assert.equal(team.body.reminder?.contextMode, "task");
    assert.equal((await db.query.reminder.findFirst({ where: { id: task.id } }).then(requireRow)).contextMode, "task");
    assert.equal((await patch(task.id, { contextMode: "conversation" })).body.error, "context_mode_invalid");
    // Carol can see the team task but cannot change how it runs.
    as(carol);
    assert.equal((await patch(task.id, { contextMode: "task" })).status, 403);

    as(bob);
    const legacy = requireRow((await create({ title: "legacy" })).body.reminder);
    await db.update(tables.reminder).set({ contextMode: null }).where(eq(tables.reminder.id, legacy.id));
    assert.equal((await detail(legacy.id)).body.reminder?.contextMode, "conversation");
    // The database refuses a team task that continues a conversation.
    await assert.rejects(db.update(tables.reminder).set({ visibility: "org", contextMode: "conversation" }).where(eq(tables.reminder.id, legacy.id)));
  });
});

describe("per-run AIsa data budget", () => {
  it("validates, persists, clears, enforces ownership, and checks DB constraints for aisaBudgetMicros", async () => {
    as(bob);
    const created = await create({ title: "competitor watch", visibility: "org", aisaBudgetMicros: 500_000 });
    assert.equal(created.status, 201);
    assert.equal(created.body.reminder?.aisaBudgetMicros, 500_000);
    const taskId = created.body.reminder!.id;
    assert.equal((await detail(taskId)).body.reminder?.aisaBudgetMicros, 500_000);

    // Invalid budget values are rejected on both create and update.
    for (const bad of [-1, Number.MAX_SAFE_INTEGER + 1, 1.5, "500000", true]) {
      assert.equal((await create({ title: "bad", aisaBudgetMicros: bad })).body.error, "aisa_budget_invalid");
      assert.equal((await patch(taskId, { aisaBudgetMicros: bad })).body.error, "aisa_budget_invalid");
    }

    // Boundary and large values: 0, $25.00, $5,000.00 (above 32-bit int), plus null to clear back to default.
    assert.equal((await patch(taskId, { aisaBudgetMicros: 0 })).body.reminder?.aisaBudgetMicros, 0);
    assert.equal((await patch(taskId, { aisaBudgetMicros: 25_000_000 })).body.reminder?.aisaBudgetMicros, 25_000_000);
    assert.equal((await patch(taskId, { aisaBudgetMicros: 5_000_000_000 })).body.reminder?.aisaBudgetMicros, 5_000_000_000);
    assert.equal((await patch(taskId, { aisaBudgetMicros: null })).body.reminder?.aisaBudgetMicros, null);

    // Non-managing member cannot change the budget; admin can.
    as(carol);
    assert.equal((await patch(taskId, { aisaBudgetMicros: 500_000 })).status, 403);
    as(admin);
    assert.equal((await patch(taskId, { aisaBudgetMicros: 750_000 })).body.reminder?.aisaBudgetMicros, 750_000);

    // Database CHECK constraint enforces non-negative budgets and refuses budgets on memory tasks.
    await assert.rejects(db.update(tables.reminder).set({ aisaBudgetMicros: -1 }).where(eq(tables.reminder.id, taskId)));
    await assert.rejects(
      db.insert(tables.reminder).values({
        organizationId: orgId,
        chatId: group,
        visibility: "org",
        executionMode: "memory",
        contextMode: "task",
        aisaBudgetMicros: 500_000,
        title: "memory with budget",
        instruction: "memory",
        timeZone: "UTC",
        kind: "interval",
        localStart: new Date("2026-12-10T00:00:00Z"),
        everyMinutes: 360,
      }),
    );

    // listReminders reports whether AISA_API_KEY is configured.
    const previousKey = process.env.AISA_API_KEY;
    try {
      process.env.AISA_API_KEY = "";
      assert.equal((await list()).aisaEnabled, false);
      process.env.AISA_API_KEY = "test-aisa-key";
      assert.equal((await list()).aisaEnabled, true);
      assert.equal((await list()).aisaTurnLimitMicros, aisaTurnLimitMicros());
    } finally {
      if (previousKey === undefined) delete process.env.AISA_API_KEY;
      else process.env.AISA_API_KEY = previousKey;
    }
  });
});
