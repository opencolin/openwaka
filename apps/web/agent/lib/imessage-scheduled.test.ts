import { consumeImessageBindCode, createReminder, db, deleteImessageBinding, ensureChat, hashImessageBindCode, requireRow, startImessageBinding, tables } from "@waka/db";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type { DynamicContext, ToolContext } from "eve/tools";

import { reminderTools } from "../tools/reminders";
import { reminderChatOf } from "./identity";
import { imessageAuth, imessageExternalAuth, verifyImessageScheduledRun } from "./imessage-auth";
import { dispatchDueReminders } from "./scheduled-run";
import { requireMember } from "./tool-support";

const LINE = "+14155550100";
const orgId = randomUUID();
const userId = randomUUID();
const memberId = randomUUID();
const member = { organizationId: orgId, userId, memberId };
const handle = `+1415${Date.now().toString().slice(-7)}`;
const threadId = `linq:${randomUUID()}`;
const groupThreadId = `linq:group-${randomUUID()}`;
const auth = imessageAuth(member, { handle, threadId });
const groupAuth = imessageAuth(member, { handle, threadId: groupThreadId, chatType: "group", trusted: true });
const untrustedGroupAuth = imessageAuth(member, { handle, threadId: groupThreadId, chatType: "group", trusted: false });
const externalGroupAuth = imessageExternalAuth(orgId, { handle: "+14155559999", threadId: groupThreadId });
const savedEnv = { ...process.env };

async function link(thread = threadId) {
  const { code } = await startImessageBinding(memberId);
  const outcome = await consumeImessageBindCode({ codeHash: hashImessageBindCode(code), handle, threadId: thread, line: LINE, confirmed: true });
  assert.equal(outcome.status, "linked");
}

before(async () => {
  process.env = { ...savedEnv, LINQ_API_KEY: "test", LINQ_WEBHOOK_SECRET: `whsec_${Buffer.from("test").toString("base64")}`, LINQ_PHONE_NUMBER: LINE };
  await db.insert(tables.organization).values({ id: orgId, name: "iMessage schedule test", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Creator", email: `${userId}@example.test`, emailVerified: true, timeZone: "UTC" });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "member" });
  await link();
  // A linked member's first message binds the group to the team; group turns are refused once that binding is gone.
  await db.execute(sql`INSERT INTO chat_state_cache (key_prefix, cache_key, value) VALUES ('imessage:scheduled-test', ${`imessage-group-org:${groupThreadId}`}, ${JSON.stringify(orgId)})`);
});

after(async () => {
  process.env = savedEnv;
  await db.execute(sql`DELETE FROM chat_state_cache WHERE key_prefix = 'imessage:scheduled-test'`);
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
  await db.delete(tables.user).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  await db.$client.end();
});

async function dueTask() {
  const chat = await ensureChat({ ...reminderChatOf(auth)!, organizationId: orgId, threadRootId: memberId });
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
  const reminder = await createReminder({
    organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Stock check", instruction: "Check inventory.",
    visibility: "personal", timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) },
    now: new Date(at.getTime() - 60_000),
  });
  const sends: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
  await dispatchDueReminders(async (job) => { sends.push(job); }, undefined, { reminderIds: [reminder.id] });
  const occurrence = () => db.query.message.findFirst({ where: { chatId: chat.id, role: "assistant" }, orderBy: { createdAt: "desc" } }).then((row) => row ?? null);
  return { sends, occurrence };
}

test("an iMessage chat offers the reminder tools and schedules into that chat", async () => {
  const session = { auth: { current: auth } };
  const tools = await reminderTools({ session, now: new Date(), memo: async (_key: unknown, run: () => unknown) => run() } as unknown as DynamicContext);
  assert.ok(tools);
  const created = await tools.schedule_task.execute(
    { title: "Stock check", instruction: "Check inventory.", kind: "interval", everyMinutes: 60 },
    { session, approval: { responder: { type: "user", id: userId } } } as unknown as ToolContext);
  assert.ok("task" in created);
  assert.equal(created.task.destination, "creator's iMessage chat");
  await tools.cancel_scheduled_task.execute({ id: created.task.id }, { session } as unknown as ToolContext);
});

test("a due task runs in the chat it was made in, as the linked member", async () => {
  const { sends } = await dueTask();
  assert.equal(sends.length, 1);
  const [sent] = sends as [typeof sends[number]];
  assert.deepEqual({ platform: sent.target.platform, threadId: sent.target.threadId }, { platform: "imessage", threadId });
  assert.equal(sent.auth.authenticator, "waka-imessage");
  const attrs: Record<string, unknown> = sent.auth.attributes;
  assert.equal(attrs.imessageHandle, handle);
  assert.equal(await verifyImessageScheduledRun(sent.auth, attrs.scheduledSegmentId), true);
  assert.deepEqual(await requireMember({ current: sent.auth }), { orgId, userId, memberId });

  // A run that started before the number was unlinked may not post or call tools afterwards.
  await deleteImessageBinding(memberId);
  assert.equal(await verifyImessageScheduledRun(sent.auth, attrs.scheduledSegmentId), false);
  await assert.rejects(requireMember({ current: sent.auth }), /no verified iMessage recipient/);
});

test("a due task sends nothing once the number is unlinked or writes from another chat", async () => {
  const unlinked = await dueTask();
  assert.equal(unlinked.sends.length, 0);
  await link(`linq:${randomUUID()}`);
  const moved = await dueTask();
  assert.equal(moved.sends.length, 0);
});

test("a trusted iMessage group schedules org tasks and rejects personal visibility", async () => {
  await link(threadId);
  const trustedSession = { auth: { current: groupAuth } };
  const tools = await reminderTools({ session: trustedSession, now: new Date(), memo: async (_key: unknown, run: () => unknown) => run() } as unknown as DynamicContext);
  assert.ok(tools);

  const approval = tools.schedule_task.approval;
  assert.ok(approval && typeof approval === "object" && "request" in approval && typeof approval.request === "function");
  const personalRejected = await approval.request({
    callId: "call-personal",
    toolInput: { title: "Personal", instruction: "Private note.", kind: "interval", everyMinutes: 60, visibility: "personal" },
    session: trustedSession,
  } as never);
  assert.equal(typeof personalRejected, "object");
  assert.equal((personalRejected as { type: string }).type, "denied");

  const created = await tools.schedule_task.execute(
    { title: "Daily joke", instruction: "Share a neuroscience dad joke.", kind: "interval", everyMinutes: 60 },
    { session: trustedSession, approval: { responder: { type: "user", id: userId } } } as unknown as ToolContext,
  );
  assert.ok("task" in created);
  assert.equal(created.task.visibility, "org");
  assert.equal(created.task.destination, "iMessage group chat");
  await tools.cancel_scheduled_task.execute({ id: created.task.id }, { session: trustedSession } as unknown as ToolContext);

  const untrustedTools = await reminderTools({
    session: { auth: { current: untrustedGroupAuth } }, now: new Date(), memo: async (_key: unknown, run: () => unknown) => run(),
  } as unknown as DynamicContext);
  assert.equal(untrustedTools, null);

  const externalTools = await reminderTools({
    session: { auth: { current: externalGroupAuth } }, now: new Date(), memo: async (_key: unknown, run: () => unknown) => run(),
  } as unknown as DynamicContext);
  assert.equal(externalTools, null);
});

test("a due iMessage group task dispatches with group auth and stops if the creator unlinks", async () => {
  await link(threadId);
  const chat = await ensureChat({ ...reminderChatOf(groupAuth)!, organizationId: orgId, threadRootId: memberId });
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
  const reminder = await createReminder({
    organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Daily joke", instruction: "Share a neuroscience dad joke.",
    visibility: "org", timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) },
    now: new Date(at.getTime() - 60_000),
  });
  const sends: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
  await dispatchDueReminders(async (job) => { sends.push(job); }, undefined, { reminderIds: [reminder.id] });
  assert.equal(sends.length, 1);
  const [sent] = sends as [typeof sends[number]];
  assert.deepEqual({ platform: sent.target.platform, threadId: sent.target.threadId }, { platform: "imessage", threadId: groupThreadId });
  const attrs: Record<string, unknown> = sent.auth.attributes;
  assert.equal(attrs.imessageHandle, handle);
  assert.equal(attrs.imessageThreadId, groupThreadId);
  assert.equal(attrs.imessageChatType, "group");
  assert.equal(attrs.imessageGroupTrusted, "true");
  assert.equal(await verifyImessageScheduledRun(sent.auth, attrs.scheduledSegmentId), true);

  await deleteImessageBinding(memberId);
  assert.equal(await verifyImessageScheduledRun(sent.auth, attrs.scheduledSegmentId), false);
});
