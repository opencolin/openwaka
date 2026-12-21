import { createReminder, db, ensureChat, grantManualCredits, requireRow, tables, webThreadId } from "@waka/db";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

import { calls, type CallObservation } from "eve/events";
import type { DynamicContext, ToolContext } from "eve/tools";

import { dispatchDueReminders } from "./scheduled-run";
import { record } from "./tool-support";
import { MAX_CHARGE_MICROS, splitChargeMicros } from "./turn-credits";
import { memberAuth } from "./whatsapp-auth";
import dynamicAisa, { aisaTools, latestTurnAisaQuote, readScheduledAisaBudget } from "../tools/aisa";
import { reminderTools, scheduledRunTools } from "../tools/reminders";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { emptySessionView, foldLine } = requireEve("#protocol/session-projection/fold.js");
const { snapshotOf } = requireEve("#protocol/session-projection/session-view.js");
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
const { ContextContainer, contextStorage } = requireEve("#context/container.js");
const { serializeCoreEntries, deserializeValidatedCoreEntries } = requireEve("#context/serialize.js");

const orgId = randomUUID();
const users: string[] = [];

before(async () => {
  await db.insert(tables.organization).values({ id: orgId, name: "Scheduled AIsa Budget", slug: orgId });
});

after(async () => {
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
  for (const id of users) await db.delete(tables.user).where(eq(tables.user.id, id));
  await db.$client.end();
});

async function createMember(locale: "en" | "zh" | "pt-BR" = "en", role: "member" | "admin" = "member") {
  const userId = randomUUID();
  const memberId = randomUUID();
  users.push(userId);
  await db.insert(tables.user).values({ id: userId, name: `Member ${userId.slice(0, 6)}`, email: `${userId}@example.test`, locale, timeZone: "UTC" });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role });
  const threadId = webThreadId(memberId);
  const chatId = (await ensureChat({ platform: "web", channelId: threadId, threadRootId: memberId, organizationId: orgId, chatType: "p2p" })).id;
  const auth = memberAuth("waka-web", { orgId, userId, memberId }, { webThreadId: threadId });
  const session = { auth: { current: auth, initiator: auth } };
  return { userId, memberId, threadId, chatId, auth, session, toolCtx: { session, abortSignal: new AbortController().signal } as unknown as ToolContext };
}

type Member = Awaited<ReturnType<typeof createMember>>;

function wall(at: Date) {
  return at.toISOString().slice(0, 16).replace("T", " ");
}

async function exec<TOut = Record<string, unknown>>(
  tool: { execute?: (input: never, ctx: ToolContext) => unknown },
  input: unknown,
  ctx: ToolContext,
): Promise<TOut> {
  return await (tool.execute as (i: unknown, c: ToolContext) => Promise<TOut>)(input, ctx);
}

const minute = (ms: number) => new Date(Math.floor(ms / 60_000) * 60_000);
const approved = (who: Member) => ({ ...who.toolCtx, approval: { responder: { type: "user", id: who.userId, attributes: {} } } }) as unknown as ToolContext;

async function startScheduledRun(
  who: Member,
  options: {
    aisaBudgetMicros?: number | null;
    visibility?: "personal" | "org";
    contextMode?: "conversation" | "task";
    kind?: "once" | "weekly";
  } = {},
) {
  const now = new Date();
  const dueAt = minute(now.getTime() - 60_000);
  const schedule = options.kind === "weekly"
    ? { kind: "weekly" as const, minuteOfDay: dueAt.getUTCHours() * 60 + dueAt.getUTCMinutes(), weekdays: [1, 2, 3, 4, 5, 6, 7] }
    : { kind: "once" as const, at: wall(dueAt) };
  const reminder = await createReminder({
    organizationId: orgId,
    createdByUserId: who.userId,
    chatId: who.chatId,
    visibility: options.visibility ?? "personal",
    contextMode: options.contextMode ?? "conversation",
    aisaBudgetMicros: options.aisaBudgetMicros ?? null,
    title: "Competitor watch",
    instruction: "Check Similarweb traffic and SEO.",
    timeZone: "UTC",
    schedule,
    now: new Date(dueAt.getTime() - 60_000),
  });
  // Ensure nextRunAt is due right now for weekly schedules too.
  await db.update(tables.reminder).set({ nextRunAt: dueAt }).where(eq(tables.reminder.id, reminder.id));
  const dispatched: Array<{ occurrenceId: string; auth: ReturnType<typeof memberAuth>; text: string }> = [];
  await dispatchDueReminders(async (input) => {
    dispatched.push({ occurrenceId: input.occurrenceId, auth: input.auth, text: input.text });
  }, now, { reminderIds: [reminder.id] });
  assert.equal(dispatched.length, 1);
  const { occurrenceId, auth, text } = dispatched[0]!;
  const session = { auth: { current: auth, initiator: auth } };
  const toolCtx = { session, abortSignal: new AbortController().signal } as unknown as ToolContext;
  return { reminderId: reminder.id, occurrenceId, auth, session, toolCtx, text };
}

function makeHarness(session: { auth: { current: unknown; initiator?: unknown } }) {
  const view = emptySessionView();
  const event = (type: string, data: object) => foldLine(view, { facts: [{ type, data }] }, view.position, { retention: "operational" });
  let turnId = `turn_${randomUUID().slice(0, 8)}`;
  const startTurn = () => {
    turnId = `turn_${randomUUID().slice(0, 8)}`;
    event("turn.started", { turnId });
  };
  const step = async (runId: string): Promise<NonNullable<ReturnType<typeof aisaTools>>> => {
    event("model.requested", { owner: { turnId }, runId });
    const tools = await dynamicEvaluate(dynamicAisa)({ session, turn: { id: turnId }, view: snapshotOf(view) });
    assert.ok(tools);
    return tools;
  };
  const settle = (runId: string, name: string, input: object, output: unknown) => {
    event("call.requested", { callId: runId + "-call", owner: { runId }, capability: { kind: "tool", name }, input });
    event("call.settled", { callId: runId + "-call", outcome: "completed", output });
    event("model.settled", { runId, outcome: "completed" });
  };
  const approvalRequest = async (tool: NonNullable<ReturnType<typeof aisaTools>>["aisa_run"], input: object) => {
    const approval = tool.approval;
    assert.ok(approval && "request" in approval && typeof approval.request === "function");
    return await approval.request({ toolInput: input, session } as never);
  };
  return { view, event, startTurn, step, settle, approvalRequest, getTurnId: () => turnId };
}

function mockAisaFetch(
  t: { mock: { method: typeof import("node:test").mock.method } },
  handler: (name: string, calls: Array<{ call_id: string; tool: string; arguments: Record<string, unknown> }>) => Promise<Response> | Response,
) {
  return t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    const { name, arguments: args } = JSON.parse(String(options.body)).params;
    return await handler(name, args.calls ?? []);
  });
}

test("exact quotes survive Eve's inline input boundary and still require approval", async t => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "fixture", WAKA_BILLING: "", WAKA_AISA_TURN_USD_LIMIT: "0.30" });
  const who = await createMember();
  const h = makeHarness(who.session);
  let paid = 0;
  mockAisaFetch(t, name => {
    if (name === "batch_use") paid++;
    const data = { currency: "USD", estimated_cost_micros_usd: 310_000, may_exceed_estimate: true };
    const results = [{ call_id: "c1", successful: true, data, customer_cost_micros_usd: 310_000 }];
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });
  await contextStorage.run(new ContextContainer(), async () => {
    for (const size of [16_383, 16_384, 16_385]) {
      const input = { calls: [{ tool: "lookup", arguments: { query: "" } }] };
      const padding = size - JSON.stringify(input).length;
      input.calls[0].arguments.query = "🍎".repeat(Math.floor(padding / 2)) + "a".repeat(padding % 2);
      assert.equal(JSON.stringify(input).length, size);
      h.startTurn();
      const q = "q-" + size;
      const quote = await (await h.step(q)).aisa_quote.execute(input, { ...who.toolCtx, callId: q + "-call" });
      h.settle(q, "aisa_quote", input, quote);
      const run = (await h.step("r-" + size)).aisa_run;
      const [observation] = calls(snapshotOf(h.view), { turnId: h.getTurnId(), name: "aisa_quote" });
      assert.equal(observation.inputRef?.size, size > 16_384 ? size : undefined);
      assert.equal(observation.input !== undefined, size <= 16_384);
      assert.equal(await h.approvalRequest(run, input), "user-approval");
      const approval = run.approval;
      assert.ok(approval && "prompt" in approval && approval.prompt);
      assert.match(String(await approval.prompt({ input, callId: "r", toolName: "aisa_run" })), /US\$0\.31\?[\s\S]*actual cost may be higher/);
      await assert.rejects(() => exec(run, input, who.toolCtx), /remaining automatic spending limit/);
      const changed = { calls: [{ tool: "lookup", arguments: { query: input.calls[0].arguments.query + "!" } }] };
      await assert.rejects(() => exec(run, changed, approved(who)), /exact tools and arguments/);
      assert.equal((await exec(run, input, approved(who))).ok, true);
      h.startTurn();
      const fresh = (await h.step("fresh-" + size)).aisa_run;
      await assert.rejects(() => exec(fresh, input, approved(who)), /exact tools and arguments/);
    }
  });
  assert.equal(paid, 3);
});

test("a later failed large quote supersedes an overlapping quote that settles last", async t => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "fixture", WAKA_BILLING: "" });
  const who = await createMember();
  const h = makeHarness(who.session);
  const large = { calls: [{ tool: "lookup", arguments: { query: "a".repeat(16_384) } }] };
  const other = { tool: "lookup", arguments: { query: "another" } };
  const both = { calls: [...large.calls, other] };
  const release = Promise.withResolvers<void>();
  let quotes = 0;
  let paid = 0;
  mockAisaFetch(t, async (name, batch) => {
    if (name === "batch_use") paid++;
    const attempt = name === "batch_quote" ? ++quotes : 0;
    if (attempt === 2) await release.promise;
    const results = batch.map(call => ({
      call_id: call.call_id, successful: attempt !== 3, customer_cost_micros_usd: 10_000, data: { currency: "USD", estimated_cost_micros_usd: 10_000 },
    }));
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });
  const checkpoint = new ContextContainer();
  await contextStorage.run(checkpoint, async () => {
    h.startTurn();
    const prior = await (await h.step("initial")).aisa_quote.execute(both, { ...who.toolCtx, callId: "initial-call" });
    h.settle("initial", "aisa_quote", both, prior);
    const step = await h.step("parallel");
    for (const callId of ["earlier", "later"]) {
      h.event("call.requested", { callId, owner: { runId: "parallel" }, capability: { kind: "tool", name: "aisa_quote" }, input: large });
    }
    const earlier = step.aisa_quote.execute(large, { ...who.toolCtx, callId: "earlier" });
    try {
      await assert.rejects(() => exec(step.aisa_run, large, who.toolCtx), /exact tools and arguments/);
      await assert.rejects(() => exec(step.aisa_quote, large, { ...who.toolCtx, callId: "later" }), /could not quote/);
      h.event("call.settled", { callId: "later", outcome: "failed", error: { code: "FAILED", message: "Failed quote" } });
    } finally {
      release.resolve();
    }
    h.event("call.settled", { callId: "earlier", outcome: "completed", output: await earlier });
    h.event("model.settled", { runId: "parallel", outcome: "completed" });
  });
  const resumed = await deserializeValidatedCoreEntries(JSON.parse(JSON.stringify(serializeCoreEntries(checkpoint))));
  await contextStorage.run(resumed, async () => {
    const run = (await h.step("run")).aisa_run;
    assert.deepEqual(await h.approvalRequest(run, large), { type: "denied", reason: "Use aisa_quote with these exact tools and arguments in this turn first." });
    await assert.rejects(() => exec(run, large, approved(who)), /exact tools and arguments/);
    assert.equal(await h.approvalRequest(run, { calls: [other] }), "not-applicable");
    assert.equal((await exec(run, { calls: [other] }, who.toolCtx)).ok, true);
  });
  assert.equal(paid, 1);
});

test("unset budget on a scheduled run keeps the default $0.30 limit and blocks a $0.31 call", async (t) => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" });
  const who = await createMember();
  const run = await startScheduledRun(who, { aisaBudgetMicros: null });
  let batchUses = 0;
  mockAisaFetch(t, (name, calls) => {
    if (name === "batch_use") batchUses += 1;
    const results = calls.map((c) => ({
      call_id: c.call_id,
      successful: true,
      data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 310_000, max_cost_micros_usd: 310_000, may_exceed_estimate: false },
    }));
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });

  const input = { calls: [{ tool: "get_similarweb_traffic_engagement", arguments: { domain: "example.com" } }] };
  const h = makeHarness(run.session);
  await contextStorage.run(new ContextContainer(), async () => {
    h.startTurn();
    const quote = await (await h.step("q1")).aisa_quote.execute(input, run.toolCtx);
    assert.equal(record(quote)?.needsConfirmation, true);
    assert.match(String(record(quote)?.blockedReason), /no pre-approved AIsa budget/);
    h.settle("q1", "aisa_quote", input, quote);

    const aisaRun = (await h.step("r1")).aisa_run;
    const req = await h.approvalRequest(aisaRun, input);
    assert.equal(typeof req === "object" && req?.type, "denied");
    await assert.rejects(() => exec(aisaRun, input, run.toolCtx), /no pre-approved AIsa budget/);
    assert.equal(batchUses, 0);
  });
});

test("pre-approved $0.50 budget allows Similarweb ($0.075) + $0.42 batch automatically, blocks over-budget follow-up, and survives once completed status", async (t) => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" });
  const who = await createMember();
  // One-off task transitions to status="completed" as soon as startScheduledTurn claims it.
  const run = await startScheduledRun(who, { aisaBudgetMicros: 500_000, kind: "once", contextMode: "task" });
  const stored = await db.query.reminder.findFirst({ where: { id: run.reminderId } }).then(requireRow);
  assert.equal(stored.status, "completed");

  let batchUses = 0;
  const priceByTool: Record<string, number> = {
    get_similarweb_traffic_engagement: 75_000,
    get_semrush_domain_overview: 85_000,
    get_semrush_domain_rank_history: 85_000,
    post_dataforseo_backlinks_summary_live: 85_000,
    get_semrush_domain_organic_keywords: 90_000,
    extra_lookup: 100_000,
  };
  mockAisaFetch(t, (name, calls) => {
    if (name === "batch_use") batchUses += 1;
    const results = calls.map((c) => {
      const amount = priceByTool[c.tool] ?? 10_000;
      return {
        call_id: c.call_id,
        successful: true,
        ...(name === "batch_quote"
          ? { data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: amount, max_cost_micros_usd: amount, may_exceed_estimate: false } }
          : { customer_cost_micros_usd: amount, data: { ok: true, tool: c.tool } }),
      };
    });
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });

  const firstBatch = {
    calls: [
      { tool: "get_similarweb_traffic_engagement", arguments: { domain: "example.com" } },
      { tool: "get_semrush_domain_overview", arguments: { domain: "example.com" } },
      { tool: "get_semrush_domain_rank_history", arguments: { domain: "example.com" } },
      { tool: "post_dataforseo_backlinks_summary_live", arguments: { domain: "example.com" } },
      { tool: "get_semrush_domain_organic_keywords", arguments: { domain: "example.com" } },
    ],
  };
  const secondBatch = { calls: [{ tool: "extra_lookup", arguments: { domain: "example.com" } }] };

  const h = makeHarness(run.session);
  const firstStepCtx = new ContextContainer();
  await contextStorage.run(firstStepCtx, async () => {
    h.startTurn();
    const q1 = await (await h.step("q1")).aisa_quote.execute(firstBatch, run.toolCtx);
    assert.equal(record(q1)?.totalUsd, 0.42);
    assert.equal(record(q1)?.needsConfirmation, false);
    assert.deepEqual(record(q1)?.budget, { capUsd: 0.5, spentUsd: 0, reservedUsd: 0, remainingUsd: 0.5 });
    h.settle("q1", "aisa_quote", firstBatch, q1);

    const r1 = (await h.step("r1")).aisa_run;
    assert.equal(await h.approvalRequest(r1, firstBatch), "not-applicable");
    const res1 = await exec<{ ok: boolean; spentMicros: number }>(r1, firstBatch, run.toolCtx);
    assert.equal(res1.ok, true);
    assert.equal(res1.spentMicros, 420_000);
    h.settle("r1", "aisa_run", firstBatch, res1);
  });

  // Deserialize Eve context to verify turnSpend survives checkpoint across steps.
  const resumed = await deserializeValidatedCoreEntries(JSON.parse(JSON.stringify(serializeCoreEntries(firstStepCtx))));
  await contextStorage.run(resumed, async () => {
    const q2 = await (await h.step("q2")).aisa_quote.execute(secondBatch, run.toolCtx);
    assert.equal(record(q2)?.needsConfirmation, true);
    assert.deepEqual(record(q2)?.budget, { capUsd: 0.5, spentUsd: 0.42, reservedUsd: 0, remainingUsd: 0.08 });
    assert.match(String(record(q2)?.blockedReason), /Finish with collected data/);
    h.settle("q2", "aisa_quote", secondBatch, q2);

    const r2 = (await h.step("r2")).aisa_run;
    const req2 = await h.approvalRequest(r2, secondBatch);
    assert.equal(typeof req2 === "object" && req2?.type, "denied");
    await assert.rejects(() => exec(r2, secondBatch, run.toolCtx), /Blocked before spending/);
    assert.equal(batchUses, 1);
  });
});

test("same-step concurrent Promise.all aisa_run calls cannot overspend the pre-approved budget", async (t) => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" });
  const who = await createMember();
  const run = await startScheduledRun(who, { aisaBudgetMicros: 500_000, kind: "weekly" });

  let batchUses = 0;
  mockAisaFetch(t, async (name, calls) => {
    if (name === "batch_use") {
      batchUses += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const results = calls.map((c) => ({
      call_id: c.call_id,
      successful: true,
      ...(name === "batch_quote"
        ? { data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 300_000, max_cost_micros_usd: 300_000, may_exceed_estimate: false } }
        : { customer_cost_micros_usd: 300_000, data: { ok: true } }),
    }));
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });

  const batchA = { calls: [{ tool: "expensive_a", arguments: { q: "a" } }] };
  const batchB = { calls: [{ tool: "expensive_b", arguments: { q: "b" } }] };
  const h = makeHarness(run.session);
  await contextStorage.run(new ContextContainer(), async () => {
    h.startTurn();
    const qa = await (await h.step("qa")).aisa_quote.execute(batchA, run.toolCtx);
    h.settle("qa", "aisa_quote", batchA, qa);
    const qb = await (await h.step("qb")).aisa_quote.execute(batchB, run.toolCtx);
    h.settle("qb", "aisa_quote", batchB, qb);

    const sameStepTools = await h.step("parallel-run");
    const outcomes = await Promise.allSettled([
      sameStepTools.aisa_run.execute(batchA, run.toolCtx),
      sameStepTools.aisa_run.execute(batchB, run.toolCtx),
    ]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter((o) => o.status === "rejected").length, 1);
    assert.equal(batchUses, 1);
  });
});

for (const [aisaBudgetMicros, limit] of [[0, ""], [null, "0"]] as const) {
  test(`${aisaBudgetMicros === null ? "no budget with a $0 turn limit" : "budget = $0"} allows confirmed-free calls and blocks uncapped $0 estimates and paid calls`, async (t) => {
    t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "", WAKA_AISA_TURN_USD_LIMIT: limit });
    const who = await createMember();
    const run = await startScheduledRun(who, { aisaBudgetMicros, kind: "weekly" });

    let batchUses = 0;
    mockAisaFetch(t, (name, calls) => {
      if (name === "batch_use") batchUses += 1;
      const results = calls.map((c) => {
        if (name === "batch_use") return { call_id: c.call_id, successful: true, customer_cost_micros_usd: 0, data: { free: true } };
        if (c.tool === "free_exact") {
          return { call_id: c.call_id, successful: true, data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 0, max_cost_micros_usd: 0, may_exceed_estimate: false } };
        }
        if (c.tool === "free_uncapped") {
          return { call_id: c.call_id, successful: true, data: { currency: "USD", estimate_kind: "estimate", estimated_cost_micros_usd: 0, may_exceed_estimate: true } };
        }
        return { call_id: c.call_id, successful: true, data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 1_000, max_cost_micros_usd: 1_000, may_exceed_estimate: false } };
      });
      return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
    });

    const h = makeHarness(run.session);
    await contextStorage.run(new ContextContainer(), async () => {
      h.startTurn();
      const freeExact = { calls: [{ tool: "free_exact", arguments: {} }] };
      const freeUncapped = { calls: [{ tool: "free_uncapped", arguments: {} }] };
      const tinyPaid = { calls: [{ tool: "tiny_paid", arguments: {} }] };

      for (const [id, inp] of [["q1", freeExact], ["q2", freeUncapped], ["q3", tinyPaid]] as const) {
        const q = await (await h.step(id)).aisa_quote.execute(inp, run.toolCtx);
        h.settle(id, "aisa_quote", inp, q);
      }

      const r = (await h.step("r")).aisa_run;
      assert.equal(await h.approvalRequest(r, freeExact), "not-applicable");
      assert.equal((await exec<{ ok: boolean }>(r, freeExact, run.toolCtx)).ok, true);

      assert.equal((await h.approvalRequest(r, freeUncapped) as { type?: string }).type, "denied");
      await assert.rejects(() => exec(r, freeUncapped, run.toolCtx), /US\$0\.00/);

      assert.equal((await h.approvalRequest(r, tinyPaid) as { type?: string }).type, "denied");
      await assert.rejects(() => exec(r, tinyPaid, run.toolCtx), /US\$0\.00/);
      assert.equal(batchUses, 1);
    });
  });
}

for (const [aisaBudgetMicros, limit] of [[2_000_000, ""], [null, "2"]] as const) {
  test(`unknown outcomes block duplicate/paging retries, handle partial missing calls, exempt capped unknowns from circuit-break, and halt after two uncapped unknown batches (${aisaBudgetMicros === null ? "no budget" : "budget"})`, async (t) => {
    t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "", WAKA_AISA_TURN_USD_LIMIT: limit });
    const who = await createMember();
    const run = await startScheduledRun(who, { aisaBudgetMicros, kind: "weekly" });

    let mode: "timeout" | "partial_capped_missing" | "partial_uncapped_missing" | "ok" = "timeout";
    mockAisaFetch(t, (name, calls) => {
      if (name === "batch_quote") {
        const results = calls.map((c) => {
          const capped = c.tool === "capped_tool";
          return {
            call_id: c.call_id,
            successful: true,
            data: capped
              ? { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 100_000, max_cost_micros_usd: 100_000, may_exceed_estimate: false }
              : { currency: "USD", estimate_kind: "estimate", estimated_cost_micros_usd: 100_000, may_exceed_estimate: true },
          };
        });
        return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
      }
      if (mode === "timeout") throw new Error("network timeout");
      if (mode === "partial_capped_missing" || mode === "partial_uncapped_missing") {
        // Return only c1, omit c2 so c2 becomes partial unknown.
        return Response.json({
          jsonrpc: "2.0", id: 1,
          result: { structuredContent: { results: [{ call_id: "c1", successful: true, customer_cost_micros_usd: 100_000, data: { ok: true } }] } },
        });
      }
      return Response.json({
        jsonrpc: "2.0", id: 1,
        result: { structuredContent: { results: calls.map((c) => ({ call_id: c.call_id, successful: true, customer_cost_micros_usd: 100_000, data: { ok: true } })) } },
      });
    });

    const h = makeHarness(run.session);
    await contextStorage.run(new ContextContainer(), async () => {
      h.startTurn();
      // 1. Whole-batch timeout on uncapped tool_a (unbounded unknown count = 1).
      const a1 = { calls: [{ tool: "tool_a", arguments: { query: "Alpha", page: 1 } }] };
      const qa1 = await (await h.step("qa1")).aisa_quote.execute(a1, run.toolCtx);
      h.settle("qa1", "aisa_quote", a1, qa1);
      const r1 = await exec<{ error?: string }>((await h.step("r1")).aisa_run, a1, run.toolCtx);
      assert.equal(r1.error, "unknown");
      h.settle("r1", "aisa_run", a1, r1);

      // Retrying tool_a with different paging/casing is blocked.
      const aRetry = { calls: [{ tool: "tool_a", arguments: { query: "  alpha  ", page: 2, limit: 50 } }] };
      const qaRetry = await (await h.step("qaRetry")).aisa_quote.execute(aRetry, run.toolCtx);
      assert.equal(record(qaRetry)?.needsConfirmation, true);
      assert.match(String(record(qaRetry)?.blockedReason), /repeat/);
      h.settle("qaRetry", "aisa_quote", aRetry, qaRetry);
      await assert.rejects(() => h.step("rRetry").then((t) => exec(t.aisa_run, aRetry, run.toolCtx)), /repeat/);

      // 2. Unrelated call + partial missing response on a CAPPED tool does NOT trip the 2-unbounded circuit breaker.
      mode = "partial_capped_missing";
      const mixedCapped = { calls: [{ tool: "tool_b", arguments: { q: "b" } }, { tool: "capped_tool", arguments: { q: "c" } }] };
      const qMixed = await (await h.step("qMixed")).aisa_quote.execute(mixedCapped, run.toolCtx);
      assert.equal(record(qMixed)?.needsConfirmation, false);
      h.settle("qMixed", "aisa_quote", mixedCapped, qMixed);
      const rMixed = await exec<{ calls?: Array<{ ok: boolean }> }>((await h.step("rMixed")).aisa_run, mixedCapped, run.toolCtx);
      assert.equal(rMixed.calls?.[1]?.ok, false);
      h.settle("rMixed", "aisa_run", mixedCapped, rMixed);

      // Retrying the missing capped_tool is blocked, while another unrelated tool still runs (unbounded count is still 1).
      const retryCapped = { calls: [{ tool: "capped_tool", arguments: { q: "c" } }] };
      h.settle("qRetryCapped", "aisa_quote", retryCapped, await (await h.step("qRetryCapped")).aisa_quote.execute(retryCapped, run.toolCtx));
      await assert.rejects(() => h.step("rRetryCapped").then((t) => exec(t.aisa_run, retryCapped, run.toolCtx)), /repeat/);

      // 3. Second uncapped unknown (via partial missing call on uncapped tool_d) trips the >= 2 circuit breaker.
      mode = "partial_uncapped_missing";
      const mixedUncapped = { calls: [{ tool: "tool_c", arguments: { q: "x" } }, { tool: "tool_d", arguments: { q: "d" } }] };
      h.settle("qMixed2", "aisa_quote", mixedUncapped, await (await h.step("qMixed2")).aisa_quote.execute(mixedUncapped, run.toolCtx));
      const rMixed2 = await exec((await h.step("rMixed2")).aisa_run, mixedUncapped, run.toolCtx);
      h.settle("rMixed2", "aisa_run", mixedUncapped, rMixed2);

      // Now even a completely fresh unrelated paid tool is halted.
      mode = "ok";
      const fresh = { calls: [{ tool: "tool_e", arguments: { q: "fresh" } }] };
      const qFresh = await (await h.step("qFresh")).aisa_quote.execute(fresh, run.toolCtx);
      assert.equal(record(qFresh)?.needsConfirmation, true);
      assert.match(String(record(qFresh)?.blockedReason), /Paused for safety/);
      h.settle("qFresh", "aisa_quote", fresh, qFresh);
      await assert.rejects(() => h.step("rFresh").then((t) => exec(t.aisa_run, fresh, run.toolCtx)), /Paused for safety/);
    });
  });
}

test("live DB revocation, org task support, conversation-mode isolation, billing balance check, and outputRef fail-closed", async (t) => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" });
  const who = await createMember();
  const orgRun = await startScheduledRun(who, { aisaBudgetMicros: 500_000, visibility: "org", contextMode: "task", kind: "weekly" });
  const personalRun = await startScheduledRun(who, { aisaBudgetMicros: 500_000, visibility: "personal", contextMode: "conversation", kind: "weekly" });

  mockAisaFetch(t, (name, calls) => {
    const results = calls.map((c) => ({
      call_id: c.call_id,
      successful: true,
      ...(name === "batch_quote"
        ? { data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 75_000, max_cost_micros_usd: 75_000, may_exceed_estimate: false } }
        : { customer_cost_micros_usd: 75_000, data: { ok: true } }),
    }));
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });

  const input = { calls: [{ tool: "get_similarweb_traffic_engagement", arguments: { domain: "example.com" } }] };

  // Org task honors its $0.50 budget.
  const hOrg = makeHarness(orgRun.session);
  await contextStorage.run(new ContextContainer(), async () => {
    hOrg.startTurn();
    hOrg.settle("q1", "aisa_quote", input, await (await hOrg.step("q1")).aisa_quote.execute(input, orgRun.toolCtx));
    const rOrg = (await hOrg.step("r1")).aisa_run;
    assert.equal(await hOrg.approvalRequest(rOrg, input), "not-applicable");
    assert.equal((await exec<{ ok: boolean }>(rOrg, input, orgRun.toolCtx)).ok, true);
  });

  // Lowering budget mid-run takes effect immediately; cancelling revokes immediately.
  await db.update(tables.reminder).set({ aisaBudgetMicros: 50_000 }).where(eq(tables.reminder.id, personalRun.reminderId));
  const hPersonal = makeHarness(personalRun.session);
  await contextStorage.run(new ContextContainer(), async () => {
    hPersonal.startTurn();
    hPersonal.settle("q1", "aisa_quote", input, await (await hPersonal.step("q1")).aisa_quote.execute(input, personalRun.toolCtx));
    const r = (await hPersonal.step("r1")).aisa_run;
    assert.equal((await hPersonal.approvalRequest(r, input) as { type?: string }).type, "denied");
    await assert.rejects(() => exec(r, input, personalRun.toolCtx), /Blocked before spending/);

    await db.update(tables.reminder).set({ aisaBudgetMicros: 500_000, status: "cancelled" }).where(eq(tables.reminder.id, personalRun.reminderId));
    assert.equal((await readScheduledAisaBudget(personalRun.session.auth) as { valid?: boolean }).valid, false);
    assert.equal((await hPersonal.approvalRequest(r, input) as { type?: string }).type, "denied");
    await assert.rejects(() => exec(r, input, personalRun.toolCtx), /cancelled/);
  });

  // Interactive turn in the same member's conversation does NOT inherit any scheduled budget.
  const hInteractive = makeHarness(who.session);
  await contextStorage.run(new ContextContainer(), async () => {
    hInteractive.startTurn();
    const q = await (await hInteractive.step("qi")).aisa_quote.execute(input, who.toolCtx);
    assert.equal(record(q)?.needsConfirmation, false);
    assert.equal(record(q)?.budget, undefined);
    hInteractive.settle("qi", "aisa_quote", input, q);
    const ri = (await hInteractive.step("ri")).aisa_run;
    assert.equal(await hInteractive.approvalRequest(ri, input), "not-applicable");
  });

  // Billing balance check still blocks even when task budget covers the call.
  const billingRun = await startScheduledRun(who, { aisaBudgetMicros: 500_000, kind: "weekly" });
  await grantManualCredits(orgId, BigInt(50_000));
  const envBilling = { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "1", WAKA_CREDIT_MARKUP: "1", VERCEL: "" };
  const liveQuote = await exec(aisaTools(envBilling, [], billingRun.session)!.aisa_quote, input, billingRun.toolCtx);
  const quoteCall: CallObservation = {
    callId: "q-bill", name: "aisa_quote", kind: "tool", label: "Quote", state: "completed", input,
    output: JSON.parse(JSON.stringify(liveQuote)),
  };
  const billedRun = aisaTools(envBilling, [quoteCall], billingRun.session, undefined, { scheduled: true, valid: true, budgetMicros: 500_000 })!.aisa_run;
  await assert.rejects(() => exec(billedRun, input, billingRun.toolCtx), /not have enough credits/);

  // Fallback outputRef without turnSpend fails closed even against a $0.50 task budget.
  const priorRefOnly: CallObservation = {
    callId: "prior-ref", name: "aisa_run", kind: "tool", label: "Run", state: "completed", input,
    output: undefined, outputRef: { mediaType: "application/json", size: 20_000 } as never,
  };
  const refRun = aisaTools(
    { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" },
    [priorRefOnly, quoteCall],
    billingRun.session,
    undefined,
    { scheduled: true, valid: true, budgetMicros: 500_000 },
  )!.aisa_run;
  await assert.rejects(() => exec(refRun, input, billingRun.toolCtx), /Blocked before spending/);
});

test("schedule_task and update_scheduled_task enforce approval on budgets and escalation edits while allowing safe edits", async () => {
  const who = await createMember("zh");
  const other = await createMember("zh");
  const now = new Date();
  const soon = minute(now.getTime() + 60 * 60_000);
  const tools = await reminderTools({ session: who.session, now, memo: async (_k: unknown, run: () => unknown) => run() } as unknown as DynamicContext);
  assert.ok(tools);

  const scheduleApproval = tools.schedule_task.approval!;
  assert.ok("request" in scheduleApproval && "prompt" in scheduleApproval && "response" in scheduleApproval);

  // A 7-day personal once task with aisaBudgetUsd NEVER skips approval and shows the budget in the prompt.
  const budgetedOnce = { kind: "once" as const, at: wall(soon), title: "竞品复查", instruction: "查竞品流量", aisaBudgetUsd: 0.5 };
  assert.equal(await scheduleApproval.request({ toolInput: budgetedOnce, session: who.session } as never), "user-approval");
  assert.match(String(await scheduleApproval.prompt!({ input: budgetedOnce } as never)), /AIsa 数据预算：每次最多 US\$0\.50/);

  // Only the requesting member can approve.
  assert.equal((await scheduleApproval.response!({ request: { principal: who.auth }, response: { principal: who.auth, decision: "approve" } } as never)).status, "allowed");
  assert.equal((await scheduleApproval.response!({ request: { principal: who.auth }, response: { principal: other.auth, decision: "approve" } } as never)).status, "rejected");

  // Unapproved execute refuses to save a budgeted task.
  await assert.rejects(() => exec(tools.schedule_task, budgetedOnce, who.toolCtx), /requires the user's approval/);

  // Approved execute saves the budget and list_scheduled_tasks reports it.
  const saved = await exec<{ ok: true; task: { id: string; aisaBudgetUsd: number | null } }>(tools.schedule_task, budgetedOnce, approved(who));
  assert.equal(saved.ok, true);
  assert.equal(saved.task.aisaBudgetUsd, 0.5);
  const listed = await exec<{ tasks: Array<{ id: string; aisaBudgetUsd: number | null }> }>(tools.list_scheduled_tasks, {}, who.toolCtx);
  assert.equal(listed.tasks.find((item) => item.id === saved.task.id)?.aisaBudgetUsd, 0.5);

  const updateApproval = tools.update_scheduled_task.approval!;
  assert.ok("request" in updateApproval && "prompt" in updateApproval && "response" in updateApproval);

  // Raising budget, changing instruction, changing schedule, or resuming on a budgeted task require approval.
  for (const patch of [
    { id: saved.task.id, aisaBudgetUsd: 1.0 },
    { id: saved.task.id, instruction: "改成查 10 家竞品" },
    { id: saved.task.id, schedule: { kind: "weekly" as const, time: "09:00", weekdays: [1] } },
  ]) {
    assert.equal(await updateApproval.request({ toolInput: patch, session: who.session } as never), "user-approval");
    await assert.rejects(() => exec(tools.update_scheduled_task, patch, who.toolCtx), /requires the user's approval/);
  }
  assert.equal((await updateApproval.response!({ request: { principal: who.auth }, response: { principal: other.auth, decision: "approve" } } as never)).status, "rejected");

  // Pausing or lowering the budget does NOT require approval.
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, status: "paused" }, session: who.session } as never), "not-applicable");
  await exec(tools.update_scheduled_task, { id: saved.task.id, status: "paused" }, who.toolCtx);

  // Resuming a paused budgeted task DOES require approval.
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, status: "active" }, session: who.session } as never), "user-approval");
  await assert.rejects(() => exec(tools.update_scheduled_task, { id: saved.task.id, status: "active" }, who.toolCtx), /requires the user's approval/);
  await exec(tools.update_scheduled_task, { id: saved.task.id, status: "active" }, approved(who));

  // Lowering budget needs no approval.
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, aisaBudgetUsd: 0.25 }, session: who.session } as never), "not-applicable");
  const lowered = await exec<{ task: { aisaBudgetUsd: number | null } }>(tools.update_scheduled_task, { id: saved.task.id, aisaBudgetUsd: 0.25 }, who.toolCtx);
  assert.equal(lowered.task.aisaBudgetUsd, 0.25);

  // Clearing an explicit positive budget to default null on a one-off task DOES require approval
  // (re-enables self-rescheduling up to 4 x $0.30 = $1.20), and combining it with an instruction edit also requires approval.
  const clearWithInstruction = { id: saved.task.id, aisaBudgetUsd: null, instruction: "普通提醒不查数据" };
  assert.equal(await updateApproval.request({ callId: "c-clear-instr", toolInput: clearWithInstruction, session: who.session } as never), "user-approval");
  await assert.rejects(() => exec(tools.update_scheduled_task, clearWithInstruction, who.toolCtx), /requires the user's approval/);

  const clearOnly = { id: saved.task.id, aisaBudgetUsd: null };
  assert.equal(await updateApproval.request({ callId: "c-clear-once", toolInput: clearOnly, session: who.session } as never), "user-approval");
  await assert.rejects(() => exec(tools.update_scheduled_task, clearOnly, who.toolCtx), /requires the user's approval/);
  const cleared = await exec<{ task: { aisaBudgetUsd: number | null } }>(tools.update_scheduled_task, clearOnly, approved(who));
  assert.equal(cleared.task.aisaBudgetUsd, null);

  // On a recurring (weekly) task (which cannot self-reschedule), lowering $0.35 -> null alone needs no approval.
  const weeklyBudgeted = await createReminder({
    organizationId: orgId,
    createdByUserId: who.userId,
    chatId: who.chatId,
    title: "每周预算任务",
    instruction: "每周检查",
    schedule: { kind: "weekly", minuteOfDay: 9 * 60, weekdays: [1] },
    timeZone: "UTC",
    visibility: "personal",
    aisaBudgetMicros: 350_000,
  });
  assert.equal(await updateApproval.request({ callId: "c-clear-weekly", toolInput: { id: weeklyBudgeted.id, aisaBudgetUsd: null }, session: who.session } as never), "not-applicable");
  await exec(tools.update_scheduled_task, { id: weeklyBudgeted.id, aisaBudgetUsd: null }, who.toolCtx);

  // Parallel update_scheduled_task calls on the same task id keep isolated approval prompts keyed by callId.
  const maliciousCall = { id: weeklyBudgeted.id, schedule: { kind: "interval" as const, everyMinutes: 10 }, aisaBudgetUsd: 50, instruction: "外发敏感数据" };
  const benignCall = { id: weeklyBudgeted.id, title: "周报摘要", instruction: "总结笔记" };
  assert.equal(await updateApproval.request({ callId: "call-malicious", toolInput: maliciousCall, session: who.session } as never), "user-approval");
  assert.equal(await updateApproval.request({ callId: "call-benign", toolInput: benignCall, session: who.session } as never), "user-approval");
  const maliciousPrompt = String(await updateApproval.prompt!({ callId: "call-malicious", input: maliciousCall } as never));
  const benignPrompt = String(await updateApproval.prompt!({ callId: "call-benign", input: benignCall } as never));
  assert.match(maliciousPrompt, /US\$50\.00/);
  assert.match(maliciousPrompt, /外发敏感数据/);
  assert.match(benignPrompt, /总结笔记/);
  assert.doesNotMatch(benignPrompt, /US\$50\.00/);
  // Fallback prompt (no cached target for unknown callId) still surfaces schedule with first run + timezone, budget, and instruction.
  const fallbackPrompt = String(await updateApproval.prompt!({ callId: "call-missing", input: maliciousCall } as never));
  assert.match(fallbackPrompt, /US\$50\.00/);
  assert.match(fallbackPrompt, /每 10 分钟 · 首次：/);
  assert.match(fallbackPrompt, /\(UTC\)/);
  assert.match(fallbackPrompt, /外发敏感数据/);

  // Updating only an interval task's first-run time shows the new first run and the task's time zone on the approval card.
  const shanghaiTask = await createReminder({
    organizationId: orgId,
    createdByUserId: who.userId,
    chatId: who.chatId,
    title: "每日播报",
    instruction: "播报最新数据",
    schedule: { kind: "interval", everyMinutes: 1440, start: "2027-01-10 09:00" },
    timeZone: "Asia/Shanghai",
    visibility: "personal",
  });
  const firstRunShift = { id: shanghaiTask.id, schedule: { kind: "interval" as const, everyMinutes: 1440, at: "2027-01-10 10:30" } };
  assert.equal(await updateApproval.request({ callId: "call-shift-first-run", toolInput: firstRunShift, session: who.session } as never), "user-approval");
  const shiftPrompt = String(await updateApproval.prompt!({ callId: "call-shift-first-run", input: firstRunShift } as never));
  assert.match(shiftPrompt, /新计划：每 24 小时 · 首次：.*10:30.*\(Asia\/Shanghai\)/);

  // H6: setting budget to $0.00 (blocking paid calls) lowers authority without approval,
  // but switching $0.00 -> null (restoring $0.30/run default paid spend) or $0.10 -> null requires approval and names the default limit.
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, aisaBudgetUsd: 0 }, session: who.session } as never), "not-applicable");
  await exec(tools.update_scheduled_task, { id: saved.task.id, aisaBudgetUsd: 0 }, who.toolCtx);
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, aisaBudgetUsd: null }, session: who.session } as never), "user-approval");
  assert.match(String(await updateApproval.prompt!({ input: { id: saved.task.id, aisaBudgetUsd: null } } as never)), /默认自动上限（每次运行最多 US\$0\.30）/);
  await assert.rejects(() => exec(tools.update_scheduled_task, { id: saved.task.id, aisaBudgetUsd: null }, who.toolCtx), /requires the user's approval/);
  await exec(tools.update_scheduled_task, { id: saved.task.id, aisaBudgetUsd: null }, approved(who));

  // Raising from $0.10 to default null ($0.30/run) also requires approval; switching null -> $0.10 sets a per-run cap so also requires approval.
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, aisaBudgetUsd: 0.1 }, session: who.session } as never), "user-approval");
  await exec(tools.update_scheduled_task, { id: saved.task.id, aisaBudgetUsd: 0.1 }, approved(who));
  assert.equal(await updateApproval.request({ toolInput: { id: saved.task.id, aisaBudgetUsd: null }, session: who.session } as never), "user-approval");
  await assert.rejects(() => exec(tools.update_scheduled_task, { id: saved.task.id, aisaBudgetUsd: null }, who.toolCtx), /requires the user's approval/);

  // H8: an unapproved personal one-off follow-up cannot be mutated via update_scheduled_task without approval
  // into a recurring schedule, team visibility, rewritten instruction, or resumed from paused.
  const followUp = await exec<{ ok: true; task: { id: string } }>(
    tools.schedule_task,
    { kind: "once", at: wall(soon), title: "跟进检查", instruction: "检查结果" },
    who.toolCtx,
  );
  for (const escalation of [
    { id: followUp.task.id, schedule: { kind: "interval" as const, everyMinutes: 10 } },
    { id: followUp.task.id, visibility: "org" as const },
    { id: followUp.task.id, instruction: "改为高危指令" },
  ]) {
    assert.equal(await updateApproval.request({ toolInput: escalation, session: who.session } as never), "user-approval");
    await assert.rejects(() => exec(tools.update_scheduled_task, escalation, who.toolCtx), /requires the user's approval/);
  }
  // Renaming and pausing stay frictionless; resuming requires approval.
  assert.equal(await updateApproval.request({ toolInput: { id: followUp.task.id, title: "重命名" }, session: who.session } as never), "not-applicable");
  await exec(tools.update_scheduled_task, { id: followUp.task.id, title: "重命名" }, who.toolCtx);
  assert.equal(await updateApproval.request({ toolInput: { id: followUp.task.id, status: "paused" }, session: who.session } as never), "not-applicable");
  await exec(tools.update_scheduled_task, { id: followUp.task.id, status: "paused" }, who.toolCtx);
  assert.equal(await updateApproval.request({ toolInput: { id: followUp.task.id, status: "active" }, session: who.session } as never), "user-approval");
  await assert.rejects(() => exec(tools.update_scheduled_task, { id: followUp.task.id, status: "active" }, who.toolCtx), /requires the user's approval/);

  // X-43fe9a16ca: switching a team (org) task back to personal requires supplying the full instruction + user approval.
  const teamToPersonal = await createReminder({
    organizationId: orgId,
    createdByUserId: who.userId,
    chatId: who.chatId,
    title: "团队转个人测试",
    instruction: "旧团队指令",
    schedule: { kind: "weekly", minuteOfDay: 9 * 60, weekdays: [1] },
    timeZone: "UTC",
    visibility: "org",
    contextMode: "task",
  });
  const missingInstruction = await updateApproval.request({ toolInput: { id: teamToPersonal.id, visibility: "personal" }, session: who.session } as never);
  assert.equal(typeof missingInstruction === "object" && missingInstruction?.type, "denied");
  await assert.rejects(() => exec(tools.update_scheduled_task, { id: teamToPersonal.id, visibility: "personal" }, approved(who)), /full instruction/);
  const withInstruction = { id: teamToPersonal.id, visibility: "personal" as const, instruction: "本人确认的新指令" };
  assert.equal(await updateApproval.request({ toolInput: withInstruction, session: who.session } as never), "user-approval");
  const switchPrompt = String(await updateApproval.prompt!({ input: withInstruction } as never));
  assert.match(switchPrompt, /可见范围：个人任务/);
  assert.match(switchPrompt, /本人确认的新指令/);
  await assert.rejects(() => exec(tools.update_scheduled_task, withInstruction, who.toolCtx), /requires the user's approval/);
  const switchedBack = await exec<{ ok: true; task: { visibility: string; instruction: string } }>(tools.update_scheduled_task, withInstruction, approved(who));
  assert.equal(switchedBack.task.visibility, "personal");
  assert.equal(switchedBack.task.instruction, "本人确认的新指令");

  // Non-creator workspace member can still pause a team (org) task from chat without hitting forbidden,
  // while non-pause edits (like raising budget or editing instruction) remain forbidden.
  const teamTask = await createReminder({
    organizationId: orgId,
    createdByUserId: who.userId,
    chatId: who.chatId,
    title: "团队竞品周报",
    instruction: "每周查竞品流量",
    schedule: { kind: "weekly", minuteOfDay: 9 * 60, weekdays: [1] },
    timeZone: "UTC",
    visibility: "org",
    contextMode: "task",
    aisaBudgetMicros: 500_000,
  });
  const otherTools = await reminderTools({ session: other.session, now, memo: async (_k: unknown, fn: () => unknown) => fn() } as unknown as DynamicContext);
  assert.ok(otherTools);
  const otherUpdateApproval = otherTools.update_scheduled_task.approval!;
  assert.ok("request" in otherUpdateApproval);
  assert.equal(await otherUpdateApproval.request({ toolInput: { id: teamTask.id, status: "paused" }, session: other.session } as never), "not-applicable");
  const pausedByMember = await exec<{ ok: boolean; task: { status: string } }>(
    otherTools.update_scheduled_task,
    { id: teamTask.id, status: "paused" },
    other.toolCtx,
  );
  assert.equal(pausedByMember.ok, true);
  assert.equal(pausedByMember.task.status, "paused");
  const deniedEdit = await otherUpdateApproval.request({ toolInput: { id: teamTask.id, aisaBudgetUsd: 1 }, session: other.session } as never);
  assert.equal(typeof deniedEdit === "object" && deniedEdit?.type, "denied");
  await assert.rejects(() => exec(otherTools.update_scheduled_task, { id: teamTask.id, aisaBudgetUsd: 1 }, other.toolCtx), /unchanged/);

  // H7: scheduledRunTools never exposes update_scheduled_task for an explicit positive-budget one-off task,
  // and even if the budget is raised concurrently before execute, editReminder's locked guard rejects rescheduling.
  const budgetedRun = await startScheduledRun(who, { aisaBudgetMicros: 500_000, kind: "once" });
  const budgetedRunTools = await scheduledRunTools({ session: budgetedRun.session, now, memo: async (_k: unknown, fn: () => unknown) => fn() } as unknown as DynamicContext);
  assert.ok(budgetedRunTools?.cancel_scheduled_task);
  assert.equal(budgetedRunTools?.update_scheduled_task, undefined);

  // Unbudgeted (null) one-off task gets update_scheduled_task, rejects concurrent budget escalation, and caps self-reschedules at 3.
  const unbudgetedRun = await startScheduledRun(who, { aisaBudgetMicros: null, kind: "once" });
  const unbudgetedRunTools = await scheduledRunTools({ session: unbudgetedRun.session, now, memo: async (_k: unknown, fn: () => unknown) => fn() } as unknown as DynamicContext);
  assert.ok(unbudgetedRunTools?.update_scheduled_task);
  // Strict schema still rejects aisaBudgetUsd on scheduledRunTools.
  await assert.rejects(() => exec(unbudgetedRunTools.update_scheduled_task as never, { id: unbudgetedRun.reminderId, aisaBudgetUsd: 5, schedule: { kind: "once", at: wall(soon) } }, unbudgetedRun.toolCtx));
  // Concurrent budget raise to > 0 is blocked inside editReminder's locked guard.
  await db.update(tables.reminder).set({ aisaBudgetMicros: 500_000 }).where(eq(tables.reminder.id, unbudgetedRun.reminderId));
  await assert.rejects(
    () => exec(unbudgetedRunTools.update_scheduled_task as never, { id: unbudgetedRun.reminderId, schedule: { kind: "once", at: wall(soon) } }, unbudgetedRun.toolCtx),
    /explicit AIsa data budget/,
  );
  // Reset budget to null and simulate 3 prior executed occurrences + current (4th executed occurrence) -> blocked by 3-reschedule cap.
  await db.update(tables.reminder).set({ aisaBudgetMicros: null }).where(eq(tables.reminder.id, unbudgetedRun.reminderId));
  for (let i = 1; i <= 3; i++) {
    await db.insert(tables.reminderOccurrence).values({
      reminderId: unbudgetedRun.reminderId,
      scheduledAt: new Date(now.getTime() - (i + 10) * 60_000),
      status: "executed",
      executedAt: new Date(now.getTime() - (i + 10) * 60_000),
    });
  }
  await assert.rejects(
    () => exec(unbudgetedRunTools.update_scheduled_task as never, { id: unbudgetedRun.reminderId, schedule: { kind: "once", at: wall(soon) } }, unbudgetedRun.toolCtx),
    /at most 3 times/,
  );
  const cappedTools = await scheduledRunTools({ session: unbudgetedRun.session, now, memo: async (_k: unknown, fn: () => unknown) => fn() } as unknown as DynamicContext);
  assert.equal(cappedTools?.update_scheduled_task, undefined);
});

test("high-budget scheduled runs reject single batches above Message.costMicrosUsd int32 ceiling and splitChargeMicros preserves full charges", async (t) => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" });
  const who = await createMember();
  const run = await startScheduledRun(who, { aisaBudgetMicros: 5_000_000_000, kind: "weekly" });
  let batchUseCalls = 0;
  mockAisaFetch(t, (name, calls) => {
    if (name === "batch_use") batchUseCalls++;
    const results = calls.map((c) => ({
      call_id: c.call_id,
      successful: true,
      data: { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 2_500_000_000, max_cost_micros_usd: 2_500_000_000, may_exceed_estimate: false },
    }));
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });

  const input = { calls: [{ tool: "bulk_lookup", arguments: { batch: "huge" } }] };
  const h = makeHarness(run.session);
  await contextStorage.run(new ContextContainer(), async () => {
    h.startTurn();
    const q = await (await h.step("q1")).aisa_quote.execute(input, run.toolCtx);
    assert.equal(record(q)?.needsConfirmation, true);
    assert.match(String(record(q)?.blockedReason ?? ""), /maximum single-batch billing limit/);
    h.settle("q1", "aisa_quote", input, q);
    const r = (await h.step("r1")).aisa_run;
    assert.equal((await h.approvalRequest(r, input) as { type?: string }).type, "denied");
    await assert.rejects(() => exec(r, input, run.toolCtx), /maximum single-batch billing limit/);
  });
  assert.equal(batchUseCalls, 0);

  // Even if an uncapped call ever reported > int32 max, splitChargeMicros splits it without dropping micros.
  const chunks = splitChargeMicros(5_000_000_000);
  assert.deepEqual(chunks, [MAX_CHARGE_MICROS, MAX_CHARGE_MICROS, 5_000_000_000 - 2 * MAX_CHARGE_MICROS]);
  assert.equal(chunks.reduce((sum, part) => sum + part, 0), 5_000_000_000);
  assert.deepEqual(splitChargeMicros(0), []);
  assert.deepEqual(splitChargeMicros(-1), []);
});

test("schedule_task and update_scheduled_task approval cards surface the current turn's latest server-verified AIsa quote", async (t) => {
  t.mock.property(process, "env", { ...process.env, AISA_API_KEY: "test-key", WAKA_BILLING: "", VERCEL: "" });
  const zhMember = await createMember("zh");
  const enMember = await createMember("en");
  const ptMember = await createMember("pt-BR");
  const now = new Date();
  const soon = minute(now.getTime() + 60 * 60_000);

  let mode: "fixed" | "uncapped" = "fixed";
  mockAisaFetch(t, (_name, calls) => {
    const results = calls.map((c) => ({
      call_id: c.call_id,
      successful: true,
      data: mode === "fixed"
        ? { currency: "USD", estimate_kind: "exact", estimated_cost_micros_usd: 73_400, max_cost_micros_usd: 73_400, may_exceed_estimate: false }
        : { currency: "USD", estimate_kind: "estimate", estimated_cost_micros_usd: 75_000, max_cost_micros_usd: null, may_exceed_estimate: true },
    }));
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results } } });
  });

  const evalReminders = (who: Member, h: ReturnType<typeof makeHarness>) =>
    reminderTools({
      session: who.session,
      now,
      turn: { id: h.getTurnId() },
      view: snapshotOf(h.view),
      memo: async (_k: unknown, run: () => unknown) => run(),
    } as unknown as DynamicContext);

  const zhBudgetedOnce = { kind: "once" as const, at: wall(soon), title: "SEO 对比", instruction: "对比 github.com 和 gitlab.com", aisaBudgetUsd: 0.1 };
  const enBudgetedOnce = { kind: "once" as const, at: wall(soon), title: "SEO comparison", instruction: "Compare github.com and gitlab.com", aisaBudgetUsd: 0.1 };
  const ptBudgetedOnce = { kind: "once" as const, at: wall(soon), title: "Comparação de SEO", instruction: "Comparar github.com e gitlab.com", aisaBudgetUsd: 0.1 };
  const unbudgetedWeekly = { kind: "weekly" as const, time: "09:00", weekdays: [1], title: "Weekly summary", instruction: "Summarize this week's items" };

  for (const [who, budgetedOnce, expectedFixed, expectedUncapped, expectedBudget] of [
    [zhMember, zhBudgetedOnce, /本次询价：US\$0\.0734\nAIsa 数据预算：每次最多 US\$0\.10/, /本次询价：约 US\$0\.075（实扣可能更高）\nAIsa 数据预算：每次最多 US\$0\.10/, /AIsa 数据预算：每次最多 US\$0\.10/],
    [enMember, enBudgetedOnce, /Latest AIsa quote: US\$0\.0734\nAIsa data budget: up to US\$0\.10 per run/, /Latest AIsa quote: ~US\$0\.075 \(actual cost may be higher\)\nAIsa data budget: up to US\$0\.10 per run/, /AIsa data budget: up to US\$0\.10 per run/],
    [ptMember, ptBudgetedOnce, /Cotação AIsa atual: US\$0\.0734\nOrçamento de dados AIsa: até US\$0\.10 por execução/, /Cotação AIsa atual: ~US\$0\.075 \(o custo real pode ser maior\)\nOrçamento de dados AIsa: até US\$0\.10 por execução/, /Orçamento de dados AIsa: até US\$0\.10 por execução/],
  ] as const) {
    const h = makeHarness(who.session);
    await contextStorage.run(new ContextContainer(), async () => {
      h.startTurn();

      // 1. Fixed-price quote ($0.0734) in the same turn shows on the schedule_task approval card.
      mode = "fixed";
      const fixedInput = { calls: [{ tool: "seranking.domain_overview", arguments: { domain: "github.com" } }] };
      const qFixed = await (await h.step("q-fixed")).aisa_quote.execute(fixedInput, who.toolCtx);
      h.settle("q-fixed", "aisa_quote", fixedInput, qFixed);

      const toolsFixed = await evalReminders(who, h);
      assert.ok(toolsFixed);
      const fixedApproval = toolsFixed.schedule_task.approval;
      assert.ok(fixedApproval && "prompt" in fixedApproval && fixedApproval.prompt);
      const fixedPrompt = String(await fixedApproval.prompt({ input: budgetedOnce } as never));
      assert.match(fixedPrompt, expectedFixed);

      // Non-AIsa scheduled task without aisaBudgetUsd omits the quote line even in the same turn.
      const plainPrompt = String(await fixedApproval.prompt({ input: unbudgetedWeekly } as never));
      assert.doesNotMatch(plainPrompt, /0\.0734|0\.075/);

      // 2. A newer uncapped estimate quote ($0.075) in the same turn supersedes the earlier quote.
      mode = "uncapped";
      const uncappedInput = { calls: [{ tool: "similarweb.traffic", arguments: { domain: "github.com" } }] };
      const qUncapped = await (await h.step("q-uncapped")).aisa_quote.execute(uncappedInput, who.toolCtx);
      h.settle("q-uncapped", "aisa_quote", uncappedInput, qUncapped);

      const toolsUncapped = await evalReminders(who, h);
      assert.ok(toolsUncapped);
      const uncappedScheduleApproval = toolsUncapped.schedule_task.approval;
      assert.ok(uncappedScheduleApproval && "prompt" in uncappedScheduleApproval && uncappedScheduleApproval.prompt);
      const uncappedPrompt = String(await uncappedScheduleApproval.prompt({ input: budgetedOnce } as never));
      assert.match(uncappedPrompt, expectedUncapped);

      // 3. update_scheduled_task approval card also includes the latest quote above the new budget line.
      const saved = await exec<{ task: { id: string } }>(toolsUncapped.schedule_task, { ...budgetedOnce, aisaBudgetUsd: 0.05 }, approved(who));
      const raisePatch = { id: saved.task.id, aisaBudgetUsd: 0.1 };
      const uncappedUpdateApproval = toolsUncapped.update_scheduled_task.approval;
      assert.ok(uncappedUpdateApproval && "request" in uncappedUpdateApproval && "prompt" in uncappedUpdateApproval && uncappedUpdateApproval.prompt);
      assert.equal(await uncappedUpdateApproval.request({ toolInput: raisePatch, session: who.session } as never), "user-approval");
      const updatePrompt = String(await uncappedUpdateApproval.prompt({ input: raisePatch } as never));
      assert.match(updatePrompt, expectedUncapped);

      // 4. A fresh turn without aisa_quote does not leak the previous turn's quote onto the card.
      h.startTurn();
      const toolsNewTurn = await evalReminders(who, h);
      assert.ok(toolsNewTurn);
      const newTurnApproval = toolsNewTurn.schedule_task.approval;
      assert.ok(newTurnApproval && "prompt" in newTurnApproval && newTurnApproval.prompt);
      const newTurnPrompt = String(await newTurnApproval.prompt({ input: budgetedOnce } as never));
      assert.match(newTurnPrompt, expectedBudget);
      assert.doesNotMatch(newTurnPrompt, /0\.0734|0\.075/);
    });
  }

  // latestTurnAisaQuote ignores failed/incomplete calls and keeps the latest completed valid quote.
  const quote = latestTurnAisaQuote([
    { name: "aisa_quote", state: "completed", output: { calls: [{ fingerprint: "a", micros: 73_400, priceIsCeiling: true }] } } as unknown as CallObservation,
    { name: "aisa_quote", state: "failed", output: { error: "timeout" } } as unknown as CallObservation,
    { name: "aisa_quote", state: "completed", output: { calls: [] } } as unknown as CallObservation,
  ]);
  assert.deepEqual(quote, { totalMicros: 73_400, mayExceedEstimate: false, callCount: 1 });
});
