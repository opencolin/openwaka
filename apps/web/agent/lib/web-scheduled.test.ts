import {
  createReminder,
  db,
  ensureChat,
  fileScopePrefix,
  readParts,
  scheduledTriggerOf,
  requireRow,
  sha256Hex,
  tables,
  webThreadId,
} from "@waka/db";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import type { DynamicContext, ToolContext } from "eve/tools";

import { turnSentContent } from "../../lib/api/reminders-api";
import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { languageInstruction } from "../instructions/language";
import { reminderTools } from "../tools/reminders";
import reportProblem from "../tools/report_problem";
import { fileSender } from "../tools/send_file";
import { dispatchDueReminders } from "./scheduled-run";
import { requireMember } from "./tool-support";
import { deliveryTurnEvents, settleWebScheduledRun } from "./web-scheduled";
import { memberAuth } from "./whatsapp-auth";

const sendFile = fileSender();

const orgId = randomUUID();
const userId = randomUUID();
const memberId = randomUUID();
const threadId = webThreadId(memberId);
const email = "web-schedule@example.test";
const identity = { orgId, userId, memberId };
const auth = memberAuth("waka-web", identity, { webThreadId: threadId });

before(async () => {
  await db.insert(tables.organization).values({ id: orgId, name: "Web schedule test", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Web creator", email, locale: "pt-BR", timeZone: "UTC" });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "member" });
});

after(async () => {
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
  await db.delete(tables.user).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  await db.$client.end();
});

function languageFor(current: ReturnType<typeof memberAuth>) {
  return languageInstruction({ session: { auth: { current } }, memo: (_key: unknown, run: () => unknown) => run() } as unknown as DynamicContext);
}

test("ambiguous input uses the team reply language, then the account locale", async () => {
  const fallback = "If the user's latest message has no clear language (only a file, image, link, number or emoji), reply in ";
  for (const [replyLanguage, language] of [["zh", "Simplified Chinese"], ["auto", "Brazilian Portuguese"], [null, "Brazilian Portuguese"]]) {
    await db.update(tables.organization).set({ replyLanguage }).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    assert.equal((await languageFor(auth))?.content, fallback + language + ".");
  }
});

test("web chat offers the reminder tools and creates, lists, updates and cancels its own task", async () => {
  const session = { auth: { current: auth } };
  const ctx = { session, now: new Date(), memo: async (_key: unknown, run: () => unknown) => run() } as unknown as DynamicContext;
  const tools = await reminderTools(ctx);
  assert.ok(tools);
  const approval = tools.schedule_task.approval;
  assert.ok(approval && "prompt" in approval && typeof approval.prompt === "function");
  const prompt = approval.prompt({
    callId: "proposal", toolName: "schedule_task",
    input: { kind: "weekly", time: "09:00", weekdays: [4], title: "Estoque", instruction: "Verificar o estoque." },
  });
  assert.match(prompt, /Agendar “Estoque”[?][\s\S]*qui\./);
  assert.doesNotMatch(prompt, /\p{Script=Han}/u);
  const toolCtx = { session } as unknown as ToolContext;
  const approvedCtx = { ...toolCtx, approval: { responder: { type: "user", id: userId } } } as unknown as ToolContext;
  const created = await tools.schedule_task.execute({
    title: "Stock check", instruction: "Check inventory.", kind: "interval", everyMinutes: 60,
  }, approvedCtx);
  assert.ok("task" in created);
  assert.equal(created.task.destination, "creator's Web chat");
  assert.equal(created.task.visibility, "personal");
  const list = async () => {
    const listed = await tools.list_scheduled_tasks.execute({}, toolCtx);
    assert.ok("tasks" in listed);
    return listed.tasks;
  };
  assert.deepEqual((await list()).map((task) => task.id), [created.task.id]);
  await tools.update_scheduled_task.execute({ id: created.task.id, status: "paused" }, toolCtx);
  assert.equal((await list())[0].status, "paused");
  await tools.cancel_scheduled_task.execute({ id: created.task.id }, toolCtx);
  assert.deepEqual(await list(), []);
});

test("a member without a time zone schedules in the team's time zone, then UTC", async () => {
  await db.update(tables.user).set({ timeZone: null }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  try {
    const session = { auth: { current: auth } };
    const ctx = { session, now: new Date(), memo: async (_key: unknown, run: () => unknown) => run() } as unknown as DynamicContext;
    const toolCtx = { session } as unknown as ToolContext;
    const approvedCtx = { ...toolCtx, approval: { responder: { type: "user", id: userId } } } as unknown as ToolContext;
    const schedule = async () => {
      const tools = await reminderTools(ctx);
      assert.ok(tools);
      const created = await tools.schedule_task.execute({ title: "Zone", instruction: "Check.", kind: "weekly", time: "09:00", weekdays: [1] }, approvedCtx);
      assert.ok("task" in created);
      await tools.cancel_scheduled_task.execute({ id: created.task.id }, toolCtx);
      return created.task.timeZone;
    };
    assert.equal(await schedule(), "UTC");
    await db
      .update(tables.organization)
      .set({ timeZone: "America/Sao_Paulo" })
      .where(eq(tables.organization.id, orgId))
      .returning()
      .then(([row]) => requireRow(row));
    assert.equal(await schedule(), "America/Sao_Paulo");
  } finally {
    await db.update(tables.organization).set({ timeZone: null }).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    await db.update(tables.user).set({ timeZone: "UTC" }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  }
});

async function dueRun(visibility: "personal" | "org" = "personal") {
  const chat = await ensureChat({ platform: "web", channelId: threadId, threadRootId: memberId, organizationId: orgId, chatType: "p2p" });
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
  const reminder = await createReminder({
    organizationId: orgId, createdByUserId: userId, chatId: chat.id, title: "Stock <check>", instruction: "Check inventory.",
    visibility, timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) },
    now: new Date(at.getTime() - 60_000),
  });
  const sends: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
  await dispatchDueReminders(async (job) => { sends.push(job); }, undefined, { reminderIds: [reminder.id] });
  assert.equal(sends.length, 1);
  const [sent] = sends;
  const attributes: Record<string, unknown> = sent.auth.attributes;
  const { scheduledSegmentId: id, scheduledOccurrenceId } = attributes;
  assert.doesNotMatch(sent.text, /\p{Script=Han}/u);
  assert.match(sent.text, /Instruction: Check inventory/);
  assert.equal(attributes.scheduledTrigger, "schedule");
  assert.equal(attributes.scheduledKind, "once");
  assert.equal(typeof scheduledOccurrenceId, "string");
  assert.ok(typeof id === "string");
  return {
    sent,
    row: () => db.query.message.findFirst({ where: { id } }).then(requireRow),
  };
}

test("a due task runs with web-only configuration, appends an assistant reply and finishes", async (t) => {
  t.mock.property(process, "env", {
    ...process.env, WHATSAPP_PHONE_NUMBER_ID: "", TELEGRAM_BOT_TOKEN: "", RESEND_API_KEY: "",
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected fetch"); });
  const { sent, row } = await dueRun();
  assert.equal(sent.target.platform, "web");
  assert.equal(sent.target.threadId, threadId);
  assert.equal(sent.auth.authenticator, "waka-web");
  assert.equal(await requireMember({ current: sent.auth }).then((scope) => scope.userId), userId);
  const messages: Array<{ threadId: string; heading?: string; text: string }> = [];
  const append = async (message: typeof messages[number]) => { messages.push(message); };
  await settleWebScheduledRun(sent.auth, null, "Inventory is **ready**.", append);
  await settleWebScheduledRun(sent.auth, null, "Inventory is **ready**.", append);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].threadId, threadId);
  assert.equal(messages[0].heading, "Tarefa agendada “Stock <check>”");
  assert.equal(messages[0].text, "Inventory is **ready**.");
  const segment = await row();
  assert.equal(segment.status, "done");
  assert.equal(segment.error, null);
  assert.equal(readParts(segment.parts)[0].type, "tool-post_message");
  assert.equal(fetch.mock.callCount(), 0);
});

test("Web history stores just the confirmed delivery names and call IDs alongside the post", async t => {
  t.mock.property(process, "env", { ...process.env, RESEND_API_KEY: "" });
  const { sent, row } = await dueRun();
  const files = [{ callId: "send", filename: "data.csv" }, { callId: "export", filename: "summary.pdf" }];
  const text = "[data.csv](<https://example.test/data>) and [summary.pdf](<https://example.test/pdf>)";
  const append = t.mock.fn(async () => {});
  await settleWebScheduledRun(sent.auth, null, text, append, files);
  await settleWebScheduledRun(sent.auth, null, text, append, files);
  assert.equal(append.mock.callCount(), 1);
  const parts = readParts((await row()).parts);
  assert.deepEqual(turnSentContent([{ role: "assistant", parts }]), { messages: [text], files: ["data.csv", "summary.pdf"] });
  assert.deepEqual(parts.slice(1), files.map(({ callId, filename }) => ({
    type: "tool-send_file", toolCallId: callId, state: "output-available", input: {}, output: { filename },
  })));
});

test("a team task uses team credentials and a silent turn finishes without a message", async () => {
  const { sent, row } = await dueRun("org");
  assert.equal(sent.auth.principalType, "service");
  assert.equal((await languageFor(sent.auth))?.content, "Write in Brazilian Portuguese.");
  assert.deepEqual(await requireMember({ current: sent.auth }), { orgId, memberId: null, userId: null });
  await settleWebScheduledRun(sent.auth, null, "", async () => assert.fail("A silent run produced a message"));
  const segment = await row();
  assert.equal(segment.status, "done");
  assert.deepEqual(readParts(segment.parts), []);
});

test("reported task coverage survives delivery, retries and repeated settlement", async (t) => {
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
  const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
  const posted = t.mock.fn(async (_message: { text: string }) => {});
  for (const [outcome, text] of [
    ["partial", "Verifiquei vendas. O estoque estava indisponível."],
    ["blocked", "Não encontrei a pasta. Qual pasta devo verificar?"],
    ["completed", "Verifiquei vendas e estoque."],
    ["blocked", ""],
  ] as const) {
    const { sent, row } = await dueRun();
    const session = { auth: { current: sent.auth } };
    const tool = dynamicEvaluate(reportProblem)({ session });
    const report = (assessment: string) => tool.execute({ problem: "instruction_unclear", what: "Private diagnostic", outcome: assessment }, { session });
    await report("blocked");
    await report(outcome);
    await settleWebScheduledRun(sent.auth, null, text, posted);
    await settleWebScheduledRun(sent.auth, null, text, posted);
    const segment = await row();
    const anchor = await db.query.message.findFirst({ where: { id: segment.turnId } }).then(requireRow);
    assert.equal(scheduledTriggerOf(readParts(anchor.parts))?.taskOutcome, outcome);
    assert.equal(segment.status, "done");
    assert.equal(posted.mock.calls.at(-1)?.arguments[0].text, text || "Não consegui verificar tudo o que a tarefa pediu.");
    assert.doesNotMatch(JSON.stringify([segment.parts, anchor.parts]), /Private diagnostic/);
  }
  assert.equal(posted.mock.callCount(), 4);
});

test("a team scheduled task delivers its web file to the recipient's private workspace", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "waka-scheduled-file-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  t.mock.property(process, "env", { ...process.env, S3_BUCKET_NAME: "", WAKA_S3_BUCKET_NAME: "", WAKA_LOCAL_BLOB_DIR: dir });
  const { sent } = await dueRun("org");
  const bytes = new TextEncoder().encode("Inventory ready");
  const ctx = {
    session: { auth: { current: sent.auth } }, channel: { metadata: { threadId } }, abortSignal: new AbortController().signal,
    getSandbox: async () => ({
        run: async () => ({ exitCode: 0, stdout: "/workspace/outputs/inventory.txt", stderr: "" }),
        readFile: async () => new Response(bytes).body,
      }),
  } as unknown as ToolContext;
  const result = await sendFile.execute({ path: "outputs/inventory.txt" }, ctx);
  assert.ok("url" in result && result.url);
  const prefix = fileScopePrefix({ kind: "user", organizationId: orgId, userId });
  const saved = await workspaceBlobStore().objects().get(prefix + `workspace/outputs/shared/${sha256Hex(bytes)}/inventory.txt`);
  assert.deepEqual(saved?.bytes, bytes);
});

test("web sends one localized failure notice per occurrence, even when the first delivery fails", async (t) => {
  const limited = await dueRun();
  const notices: string[] = [];
  await settleWebScheduledRun(limited.sent.auth, "SESSION_USAGE_LIMIT_REACHED", "", async ({ text }) => { notices.push(text); });
  assert.equal((await limited.row()).error, "turn_limit_reached");
  assert.deepEqual(notices, [
    "A tarefa “Stock <check>” atingiu o limite de uso desta execução. Divida a tarefa em etapas menores ou peça a um administrador para aumentar o limite.",
  ]);

  const failedTurn = await dueRun();
  const id = (await failedTurn.row()).id;
  await db.update(tables.message).set({ error: "credits_exhausted" }).where(eq(tables.message.id, id)).returning().then(([row]) => requireRow(row));
  const append = t.mock.fn(async (_message: { id: string; threadId: string; text: string }) => {});
  const settle = () => settleWebScheduledRun(failedTurn.sent.auth, "eve_turn_cancelled", "partial reply", append);
  await Promise.all([settle(), settle()]);
  assert.deepEqual(append.mock.calls.map((call) => call.arguments[0]), [{
    id, threadId, text: "A tarefa “Stock <check>” não pôde ser executada porque sua equipe está sem créditos. Peça a um administrador para adicionar créditos.",
  }]);
  assert.equal((await failedTurn.row()).status, "failed");
  assert.equal((await failedTurn.row()).error, "credits_exhausted");

  const failedWrite = await dueRun();
  const write = t.mock.fn(async (_message: { text: string }) => { throw new Error("history unavailable"); });
  t.mock.method(console, "warn", () => {});
  await settleWebScheduledRun(failedWrite.sent.auth, null, "Result", write, [{ callId: "send", filename: "data.csv" }]);
  assert.deepEqual(readParts((await failedWrite.row()).parts), []);
  assert.deepEqual(write.mock.calls.map((call) => call.arguments[0].text), [
    "Result", "A Waka não conseguiu enviar o resultado da tarefa “Stock <check>”. Tente novamente ou verifique a tarefa.",
  ]);
  assert.equal((await failedWrite.row()).status, "failed");
  assert.equal((await failedWrite.row()).error, "web_send_failed");
});

test("a configured Resend sender emails a localized notice and link after the result is written", async (t) => {
  t.mock.property(process, "env", {
    ...process.env, RESEND_API_KEY: "test-key", RESEND_EMAIL_DOMAIN: "example.test", BETTER_AUTH_URL: "https://waka.example.test",
  });
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.resend.com/emails");
    const payload = JSON.parse(String(init.body));
    assert.deepEqual(payload.to, [email]);
    assert.equal(payload.subject, "Sua tarefa agendada “Stock <check>” tem um novo resultado");
    assert.match(payload.text, /https:\/\/waka\.example\.test\/chat/);
    assert.match(payload.html, /Stock &lt;check&gt;/);
    return Response.json({ id: "test-email" });
  });
  const { sent, row } = await dueRun();
  const append = t.mock.fn(async () => {});
  await settleWebScheduledRun(sent.auth, null, "Inventory is ready.", append);
  await settleWebScheduledRun(sent.auth, null, "Inventory is ready.", append);
  assert.equal(append.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ifError(fetch.mock.calls[0].error);
  assert.equal((await row()).status, "done");
});

test("a WhatsApp-only account gets the web result without email", async (t) => {
  t.mock.property(process, "env", {
    ...process.env, RESEND_API_KEY: "test-key", RESEND_EMAIL_DOMAIN: "example.test",
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected email"); });
  await db.update(tables.user).set({ email: "wa-schedule@whatsapp.invalid" }).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  const { sent, row } = await dueRun();
  const append = t.mock.fn(async () => {});
  await settleWebScheduledRun(sent.auth, null, "Inventory is ready.", append);
  assert.equal(append.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await row()).status, "done");
});

test("deliveryTurnEvents filters out an overlapping earlier turn's events from a queued web reply", async () => {
  const events = [
    { type: "delivery.admitted", data: { deliveryId: "del-user" } },
    { type: "content.delta", scope: { turnId: "turn_sched" }, data: { kind: "text", partId: "p0", delta: "Scheduled " } },
    { type: "content.delta", data: { partId: "p0", delta: "output" } },
    { type: "content.completed", scope: { turnId: "turn_sched" }, data: { kind: "text", partId: "p0", value: "Scheduled output" } },
    { type: "call.requested", scope: { turnId: "turn_sched" }, data: { callId: "c0", capability: { name: "export_doc_pdf" } } },
    { type: "call.settled", scope: { turnId: "turn_sched" }, data: { callId: "c0", outcome: "completed" } },
    { type: "interaction.opened", scope: { turnId: "turn_sched" }, data: { interactionId: "i0", request: { kind: "approval", prompt: "Approve?" } } },
    { type: "turn.settled", scope: { turnId: "turn_sched" }, data: { turnId: "turn_sched", outcome: "failed", error: { code: "credits_exhausted" } } },
    { type: "delivery.consumed", scope: { turnId: "turn_user" }, data: { deliveryId: "del-user", turnId: "turn_user" } },
    { type: "content.delta", scope: { turnId: "turn_user" }, data: { kind: "text", partId: "p1", delta: "User " } },
    { type: "content.delta", data: { partId: "p1", delta: "reply" } },
    { type: "content.completed", scope: { turnId: "turn_user" }, data: { kind: "text", partId: "p1", value: "User reply" } },
    { type: "turn.settled", scope: { turnId: "turn_user" }, data: { turnId: "turn_user", outcome: "completed" } },
  ];
  const seen: string[] = [];
  for await (const event of deliveryTurnEvents({
    deliveryId: "del-user",
    stream: async function* () {
      for (const event of events) yield event as never;
    },
  })) {
    const part = event.type === "content.delta" ? event.data.delta : "";
    seen.push(`${event.type}:${event.scope?.turnId ?? "follow"}:${part}`);
  }
  assert.deepEqual(seen, [
    "content.delta:turn_user:User ",
    "content.delta:follow:reply",
    "content.completed:turn_user:",
    "turn.settled:turn_user:",
  ]);

  const ended: string[] = [];
  for await (const event of deliveryTurnEvents({
    deliveryId: "del-user",
    stream: async function* () {
      yield { type: "delivery.admitted", data: { deliveryId: "del-user" } } as never;
      yield { type: "session.ended", data: { outcome: "failed" } } as never;
    },
  })) {
    ended.push(event.type);
  }
  assert.deepEqual(ended, ["session.ended"]);
});
