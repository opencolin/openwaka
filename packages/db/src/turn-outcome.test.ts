import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MessagePart } from "./message-parts.ts";
import { RUN_STATUSES, runInProgress, runNotSent, runOf, summarizeTurn, type TurnRow } from "./turn-outcome.ts";

function tool(name: string, state: string, extra: Record<string, unknown> = {}): MessagePart {
  return { type: `tool-${name}`, toolCallId: `${name}-${state}-${Math.random()}`, state, input: {}, ...extra } as MessagePart;
}

const anchor: TurnRow = { role: "user", status: null, parts: [{ type: "text", text: "hi" }] };

function segment(status: string, parts: MessagePart[] = [], error: string | null = null): TurnRow {
  return { role: "assistant", status, error, parts };
}

describe("summarizeTurn", () => {
  it("is running while a segment runs, even after a reply", () => {
    const summary = summarizeTurn([anchor, segment("running", [tool("post_message", "output-available")])]);
    assert.equal(summary.outcome, "running");
    assert.equal(summary.reason, null);
  });

  it("is delivered when a reply, a file or a reaction reached the chat", () => {
    assert.equal(summarizeTurn([anchor, segment("done", [tool("post_message", "output-available")])]).outcome, "delivered");
    assert.equal(summarizeTurn([anchor, segment("done", [tool("send_file", "output-available")])]).outcome, "delivered");
    const reacted = summarizeTurn([anchor, segment("done", [tool("add_reaction", "output-available")])]);
    assert.equal(reacted.outcome, "delivered");
    assert.equal(reacted.replies, 0);
    assert.equal(reacted.reactions, 1);
  });

  it("is delivered when a reply went out before the process stopped", () => {
    const summary = summarizeTurn([anchor, segment("unknown", [tool("post_message", "output-available")], "worker_lost_mid_run")]);
    assert.equal(summary.outcome, "delivered");
    assert.equal(summary.interrupted, true);
    assert.equal(summary.unfinished, true);
  });

  it("is unknown when the process stopped and nothing is confirmed", () => {
    const summary = summarizeTurn([anchor, segment("unknown", [tool("post_message", "input-available")], "worker_lost_mid_run")]);
    assert.equal(summary.outcome, "unknown");
    assert.equal(summary.reason, "worker_lost_mid_run");
    assert.equal(summary.sendAttempts, 1);
  });

  it("is failed when every send failed, with the first send's reason", () => {
    const summary = summarizeTurn([
      anchor,
      segment("done", [tool("post_message", "output-error", { errorText: "whatsapp_send_failed" }), tool("post_message", "output-error", { errorText: "other" })]),
    ]);
    assert.equal(summary.outcome, "failed");
    assert.equal(summary.reason, "whatsapp_send_failed");
  });

  it("prefers the failed last segment's error", () => {
    const summary = summarizeTurn([
      anchor,
      segment("done", [tool("post_message", "output-error", { errorText: "whatsapp_send_failed" })]),
      segment("failed", [], "model_timeout"),
    ]);
    assert.equal(summary.reason, "model_timeout");
  });

  it("ignores tools that send nothing and user rows", () => {
    const summary = summarizeTurn([anchor, segment("done", [tool("bash", "output-available")], null)]);
    assert.equal(summary.outcome, "failed");
    assert.equal(summary.sendAttempts, 0);
    assert.equal(summary.reason, null);
  });

  it("keeps task assessment separate from delivery and hides it while work is unfinished", () => {
    for (const taskOutcome of ["blocked", "partial", "completed"] as const) {
      const trigger: TurnRow = { ...anchor, parts: [{ type: "data-scheduled-trigger", data: {
        reminderId: "r", title: "Check", instruction: "Check files", scheduledAt: "2026-11-19T08:00:00Z", timeZone: "UTC", taskOutcome,
      } }] };
      const run = (row: TurnRow) => runOf({ status: "executed", error: null }, summarizeTurn([trigger, row]));
      assert.deepEqual(run(segment("done", [tool("post_message", "output-available")])), { status: "delivered", reason: null, taskOutcome });
      assert.equal(run(segment("running")).taskOutcome, undefined);
      assert.equal(run(segment("unknown")).taskOutcome, undefined);
      assert.equal(run(segment("failed")).status, "failed");
    }
  });

  it("completes a silent scheduled turn and preserves failed sends", () => {
    const trigger: TurnRow = { ...anchor, parts: [{ type: "data-scheduled-trigger", data: {
      reminderId: "r", title: "Check", instruction: "Only notify on feedback", scheduledAt: "2026-11-19T08:00:00Z", timeZone: "UTC",
    } }] };
    assert.equal(summarizeTurn([trigger, segment("done")]).outcome, "completed");
    assert.equal(summarizeTurn([trigger, segment("done", [tool("post_message", "output-error")])]).outcome, "failed");
  });
});

describe("runOf", () => {
  const delivered = summarizeTurn([anchor, segment("done", [tool("post_message", "output-available")])]);

  it("follows the turn once the occurrence started one", () => {
    assert.deepEqual(runOf({ status: "executed", error: null }, delivered), { status: "delivered", reason: null });
  });

  it("follows the occurrence before the turn starts", () => {
    assert.deepEqual(runOf({ status: "pending", error: null }, null), { status: "pending", reason: null });
    assert.deepEqual(runOf({ status: "missed", error: null }, null), { status: "missed", reason: null });
    assert.deepEqual(runOf({ status: "skipped", error: null }, null), { status: "skipped", reason: null });
    assert.deepEqual(runOf({ status: "failed", error: "whatsapp_send_failed" }, null), { status: "failed", reason: "whatsapp_send_failed" });
  });

  it("is unknown for a started run whose messages are gone, and for values this code never writes", () => {
    assert.deepEqual(runOf({ status: "executed", error: null }, null), { status: "unknown", reason: null });
    assert.deepEqual(runOf({ status: "claimed", error: null }, null), { status: "unknown", reason: null });
  });

  it("classifies every run status", () => {
    assert.deepEqual(RUN_STATUSES.filter(runNotSent), ["failed", "missed"]);
    assert.deepEqual(RUN_STATUSES.filter(runInProgress), ["pending", "running"]);
  });
});

it("completes silent memory runs only when every segment succeeded", () => {
  const occurrence = { status: "executed", error: null };
  const done = summarizeTurn([anchor, segment("done")]);
  assert.equal(runOf(occurrence, done, "memory").status, "completed");
  assert.equal(runOf(occurrence, done).status, "failed");
  for (const status of ["running", "failed", "unknown"]) {
    assert.equal(runOf(occurrence, summarizeTurn([anchor, segment(status), segment("done")]), "memory").status, status);
  }
  assert.equal(runOf(occurrence, summarizeTurn([anchor]), "memory").status, "failed");
});
