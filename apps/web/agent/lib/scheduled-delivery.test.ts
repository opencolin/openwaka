import { db, readParts, requireRow, runOf, scheduledTriggerParts, scheduledTriggerOf, summarizeTurn, tables, whatsappThreadId } from "@waka/db";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type { WhatsAppTemplateMessage } from "@chat-adapter/whatsapp";
import { captureProductEvents } from "../../lib/analytics/capture-fixture";
import { deliverPendingScheduledResults, expireWhatsappScheduledResults, notifyWhatsappScheduledFailure, recordScheduledReply, recordWindowClosedStatuses } from "./scheduled-delivery";
import { recordScheduledOutcome } from "./scheduled-result";
import { checkScheduledRecipient, whatsappAuth } from "./whatsapp-auth";

const phoneNumberId = "10000001";
const waUserId = "5511988880017";
const threadId = whatsappThreadId(phoneNumberId, waUserId);
const member = { userId: randomUUID(), organizationId: randomUUID(), memberId: randomUUID() };
const { organizationId, userId, memberId } = member;
const title = "Daily inventory report";
const resultText = "17 orders shipped.\n" + "日本語の詳細。".repeat(360);
let chatId: string;
let WhatsAppApiError: typeof import("@chat-adapter/whatsapp").WhatsAppApiError;

before(async () => {
  ({ WhatsAppApiError } = await import("@chat-adapter/whatsapp"));
  Object.assign(process.env, {
    WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
    WHATSAPP_DISPLAY_NUMBER: "15550001111",
    WHATSAPP_ACCESS_TOKEN: "unused-test-token",
    WHATSAPP_APP_SECRET: "unused-test-secret",
    WHATSAPP_VERIFY_TOKEN: "unused-verify-token",
    WHATSAPP_AI_REGION_RESTRICTION: "false",
  });
  await db.insert(tables.user).values({ id: userId, name: "Member", email: `${userId}@example.test` });
  await db.insert(tables.organization).values({ id: organizationId, name: "Scheduled results", slug: organizationId });
  await db.insert(tables.member).values({ id: memberId, organizationId, userId, role: "member" });
  await db.insert(tables.whatsappBinding).values({ memberId, waUserId, boundAt: new Date() });
  const chat = await db
    .insert(tables.chat)
    .values({
      organizationId,
      platform: "whatsapp",
      channelId: threadId,
      threadRootId: memberId,
      chatType: "p2p",
    })
    .returning()
    .then(([row]) => requireRow(row));
  chatId = chat.id;
});

after(async () => {
  await db.delete(tables.organization).where(eq(tables.organization.id, organizationId)).returning().then(([row]) => requireRow(row));
  await db.delete(tables.user).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  await db.$client.end();
});

async function createRun(taskTitle = title) {
  const turnId = randomUUID();
  const id = randomUUID();
  const parts = scheduledTriggerParts({
    reminderId: randomUUID(), title: taskTitle, instruction: "Check stock.", timeZone: "UTC",
    scheduledAt: new Date(), executionMode: "turn",
  });
  const fields = { organizationId, chatId, turnId };
  await db.insert(tables.message).values({ ...fields, id: turnId, role: "user", createdByUserId: userId, parts: JSON.parse(JSON.stringify(parts)) });
  await db.insert(tables.message).values({ ...fields, id, role: "assistant", status: "unknown", parts: [] });
  return {
    id,
    auth: whatsappAuth({ orgId: organizationId, userId, memberId }, { waUserId, scheduledSegmentId: id }),
  };
}

test("checks the recipient's current team exemption before scheduled delivery", async (t) => {
  t.mock.property(process, "env", { ...process.env, WHATSAPP_AI_REGION_RESTRICTION: "true", WHATSAPP_AI_EXEMPT_ORGS: "" });
  for (const sender of ["14155550134", "6581234589", "8613812345689", "US.ENT.987"]) {
    await db.update(tables.whatsappBinding).set({ waUserId: sender }).where(eq(tables.whatsappBinding.memberId, memberId));
    const check = () => checkScheduledRecipient({ orgId: organizationId, userId, memberId, waUserId: sender, threadId: whatsappThreadId(phoneNumberId, sender) });
    process.env.WHATSAPP_AI_EXEMPT_ORGS = organizationId + "-other";
    await assert.rejects(check, { message: "whatsapp_region_unavailable" });
    process.env.WHATSAPP_AI_EXEMPT_ORGS = organizationId;
    await check();
  }
  await db.update(tables.whatsappBinding).set({ waUserId }).where(eq(tables.whatsappBinding.memberId, memberId));
});

function fakeDelivery(templateName: string | null = "scheduled_task_ready", reject?: (template: WhatsAppTemplateMessage) => void) {
  const receipts = new Map<string, unknown>();
  const notices: Array<{ threadId: string; template: WhatsAppTemplateMessage }> = [];
  return {
    templateName: templateName ?? undefined,
    phoneNumberId,
    state: {
      async get<T>(key: string) { return (receipts.get(key) as T | undefined) ?? null; },
      async set<T>(key: string, value: T) { receipts.set(key, value); },
    },
    notices,
    async sendTemplate(threadId: string, template: WhatsAppTemplateMessage) {
      notices.push({ threadId, template });
      reject?.(template);
      return { id: "notice-" + notices.length };
    },
  };
}

function graphError(code: number) {
  return new WhatsAppApiError("Graph rejected send", 400, JSON.stringify({ error: { code } }));
}

async function rejectText(_text: string, authorize: (recipient: string) => Promise<void>): Promise<never> {
  await authorize(waUserId);
  throw graphError(131047);
}

function failedStatus(id: string, code = 131047) {
  return { entry: [{ changes: [{ value: {
    metadata: { phone_number_id: phoneNumberId }, statuses: [{ id, status: "failed", errors: [{ code }] }],
  } }] }] };
}

async function readRun(id: string) {
  return db.query.message.findFirst({ where: { id }, with: { turn: true } }).then(requireRow);
}

async function assertWindowClosed(id: string) {
  const run = await readRun(id);
  assert.equal(run.status, "failed");
  assert.equal(run.error, "whatsapp_window_closed");
  assert.deepEqual(run.parts, []);
}

test("uses the member's language and title, then releases results in creation order", async () => {
  const delivery = fakeDelivery();
  const runs = [];
  for (const [index, [locale, language]] of [["pt-BR", "pt_BR"], ["zh", "zh_CN"], ["fr", "en"], ["en", "en"]].entries()) {
    await db.update(tables.user).set({ locale }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
    const taskTitle = `${title} ${index + 1}`;
    const run = await createRun(taskTitle);
    runs.push({ ...run, taskTitle });
    await recordScheduledReply(run.auth, threadId, resultText, rejectText, delivery);
    assert.deepEqual(delivery.notices.at(-1), {
      threadId,
      template: { name: "scheduled_task_ready", language, components: [{ type: "body", parameters: [{ type: "text", text: taskTitle }] }] },
    });
    const row = await readRun(run.id);
    assert.equal(row.error, "whatsapp_awaiting_reply");
    assert.deepEqual(runOf({ status: "executed", error: null }, summarizeTurn([
      { ...row.turn, parts: readParts(row.turn.parts) }, { ...row, parts: readParts(row.parts) },
    ])), { status: "awaiting_reply", reason: "whatsapp_awaiting_reply" });
  }
  const sent: string[] = [];
  const post = async (text: string) => {
    sent.push(text);
    return { messageId: "result-" + sent.length };
  };
  await deliverPendingScheduledResults({ ...member, memberId: randomUUID() }, waUserId, threadId, post, delivery.state);
  assert.deepEqual(sent, []);
  await deliverPendingScheduledResults(member, waUserId, threadId, post, delivery.state);
  await post("Normal reply");
  await deliverPendingScheduledResults(member, waUserId, threadId, post, delivery.state);
  assert.deepEqual(sent, [...runs.map((run) => `${run.taskTitle}\n\n${resultText}`), "Normal reply"]);
  for (const { id } of runs) {
    const run = await readRun(id);
    assert.equal(run.status, "done");
    assert.equal(run.error, null);
  }
});

test("partial checks keep their outcome and explanation when WhatsApp defers delivery", async () => {
  const run = await createRun();
  const delivery = fakeDelivery();
  await recordScheduledOutcome(run.id, "partial");
  await recordScheduledReply(run.auth, threadId, "Checked stock. Orders unavailable.", rejectText, delivery);
  const waiting = await readRun(run.id);
  assert.equal(waiting.error, "whatsapp_awaiting_reply");
  assert.equal(scheduledTriggerOf(readParts(waiting.turn.parts))?.taskOutcome, "partial");
  const sent: string[] = [];
  await deliverPendingScheduledResults(member, waUserId, threadId, async text => {
    sent.push(text);
    return { messageId: "partial-result" };
  }, delivery.state);
  const received = await readRun(run.id);
  assert.equal(received.status, "done");
  assert.deepEqual(sent, [title + "\n\nChecked stock. Orders unavailable."]);
  assert.equal(scheduledTriggerOf(readParts(received.turn.parts))?.taskOutcome, "partial");
});

test("handles an early failed-status webhook once and ignores it after deferred delivery", async (t) => {
  const events = captureProductEvents(t);
  const run = await createRun();
  const delivery = fakeDelivery();
  const original = failedStatus("original");
  await recordWindowClosedStatuses(original, delivery);
  await recordScheduledReply(run.auth, threadId, resultText, async (_text, authorize) => {
    await authorize(waUserId);
    return { messageId: "original" };
  }, delivery);
  const pending = await events.next();
  assert.equal(pending.event, "waka_scheduled_delivery_changed");
  assert.deepEqual([pending.properties.from_state, pending.properties.to_state], ["accepted", "awaiting_reply"]);
  await Promise.all([recordWindowClosedStatuses(original, delivery), recordWindowClosedStatuses(original, delivery)]);
  assert.equal(delivery.notices.length, 1);
  assert.equal((await readRun(run.id)).error, "whatsapp_awaiting_reply");
  await deliverPendingScheduledResults(member, waUserId, threadId, async (text) => {
    assert.equal(text, `${title}\n\n${resultText}`);
    return { messageId: "delivered-result" };
  }, delivery.state);
  await recordWindowClosedStatuses(original, delivery);
  await recordWindowClosedStatuses(failedStatus("notice-1", 131026), delivery);
  assert.equal(delivery.notices.length, 1);
  assert.equal((await readRun(run.id)).status, "done");
  const resent = await events.next();
  assert.equal(resent.event, "waka_scheduled_delivery_changed");
  assert.deepEqual([resent.properties.from_state, resent.properties.to_state], ["awaiting_reply", "resent"]);
  await events.none();
});

test("discards expired results on inbound and during a scheduled sweep", async () => {
  const delivery = fakeDelivery();
  const ttl = 7 * 24 * 60 * 60 * 1000;
  const inbound = await createRun();
  await recordScheduledReply(inbound.auth, threadId, resultText, rejectText, delivery);
  await deliverPendingScheduledResults(member, waUserId, threadId, async () => assert.fail("expired result sent"),
    delivery.state, new Date((await readRun(inbound.id)).createdAt.getTime() + ttl + 1));
  await assertWindowClosed(inbound.id);

  const sweep = await createRun();
  await recordScheduledReply(sweep.auth, threadId, resultText, rejectText, delivery);
  await expireWhatsappScheduledResults(new Date((await readRun(sweep.id)).createdAt.getTime() + ttl + 1));
  await assertWindowClosed(sweep.id);
});

test("keeps the window-closed outcome without a template for both rejection paths", async () => {
  const delivery = fakeDelivery(null);
  const immediate = await createRun();
  await recordScheduledReply(immediate.auth, threadId, resultText, rejectText, delivery);
  await assertWindowClosed(immediate.id);
  const delayed = await createRun();
  await recordScheduledReply(delayed.auth, threadId, resultText, async () => ({ messageId: "legacy" }), delivery);
  await recordWindowClosedStatuses(failedStatus("legacy"), delivery);
  await assertWindowClosed(delayed.id);
  assert.deepEqual(delivery.notices, []);
});

test("clears pending results when the notice fails immediately or in a later status", async () => {
  const immediate = await createRun();
  await recordScheduledReply(immediate.auth, threadId, resultText, rejectText, fakeDelivery("scheduled_task_ready", () => {
    throw graphError(131026);
  }));
  await assertWindowClosed(immediate.id);
  const delivery = fakeDelivery();
  const delayed = await createRun();
  await recordScheduledReply(delayed.auth, threadId, resultText, rejectText, delivery);
  await recordWindowClosedStatuses(failedStatus("notice-1", 131026), delivery);
  await assertWindowClosed(delayed.id);
});

test("uses English when Meta rejects a missing localized template", async () => {
  await db.update(tables.user).set({ locale: "pt-BR" }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  const delivery = fakeDelivery("scheduled_task_ready", (template) => {
    if (template.language === "pt_BR") throw graphError(132001);
  });
  const run = await createRun();
  await recordScheduledReply(run.auth, threadId, resultText, rejectText, delivery);
  assert.deepEqual(delivery.notices.map(({ template }) => template.language), ["pt_BR", "en"]);
  assert.equal((await readRun(run.id)).error, "whatsapp_awaiting_reply");
  await recordWindowClosedStatuses(failedStatus("notice-2", 131026), delivery);
});

test("WhatsApp queues one localized failure notice through the existing template and preserves the failure", async () => {
  const delivery = fakeDelivery();
  const run = await createRun("Evening reminder");
  const notify = () => notifyWhatsappScheduledFailure(run.auth, threadId, "credits_exhausted", rejectText, delivery);
  await Promise.all([notify(), notify()]);
  assert.equal(delivery.notices.length, 1);
  assert.equal((await readRun(run.id)).error, "credits_exhausted");

  const messages: string[] = [];
  const deliver = async (text: string) => { messages.push(text); return { messageId: "failure-text" }; };
  await deliverPendingScheduledResults(member, waUserId, threadId, deliver, delivery.state);
  await deliverPendingScheduledResults(member, waUserId, threadId, deliver, delivery.state);
  assert.deepEqual(messages, ["A tarefa “Evening reminder” não pôde ser executada porque sua equipe está sem créditos. Peça a um administrador para adicionar créditos."]);
  assert.equal((await readRun(run.id)).status, "failed");
  assert.equal((await readRun(run.id)).error, "credits_exhausted");
});

test("WhatsApp records a failure with no template and does not retry a failed notice", async () => {
  await db.update(tables.user).set({ locale: "en" }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  const run = await createRun();
  const delivery = fakeDelivery(null);
  const messages: string[] = [];
  await recordScheduledReply(run.auth, threadId, "A result", async (text, authorize) => {
    messages.push(text);
    await authorize(waUserId);
    throw graphError(text === "A result" ? 131026 : 131047);
  }, delivery);
  assert.deepEqual(messages, [
    "A result", `Waka couldn’t deliver the result of “${title}”. Try again or check the task.`,
  ]);
  assert.equal((await readRun(run.id)).error, "whatsapp_send_failed http=400");
  assert.deepEqual(delivery.notices, []);
});

test("WhatsApp reengages on a late closed-window status for a failure notice exactly once", async () => {
  await db.update(tables.user).set({ locale: "zh" }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  const run = await createRun();
  const delivery = fakeDelivery();
  const notify = async (_text: string, authorize: (recipient: string) => Promise<void>) => {
    await authorize(waUserId);
    return { messageId: "late-failure" };
  };
  await notifyWhatsappScheduledFailure(run.auth, threadId, "gateway_error", notify, delivery);
  await recordWindowClosedStatuses(failedStatus("late-failure"), delivery);
  await recordWindowClosedStatuses(failedStatus("late-failure"), delivery);
  const messages: string[] = [];
  await deliverPendingScheduledResults(member, waUserId, threadId, async (text) => {
    messages.push(text);
    return { messageId: "after-reply" };
  }, delivery.state);
  await recordWindowClosedStatuses(failedStatus("late-failure"), delivery);
  assert.equal(delivery.notices.length, 1);
  assert.deepEqual(messages, [`「${title}」运行时出错，未能完成。请重试或查看任务。`]);
  assert.equal((await readRun(run.id)).error, "gateway_error");
});
