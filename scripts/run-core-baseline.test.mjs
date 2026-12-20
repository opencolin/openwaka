import assert from "node:assert/strict";
import { test } from "node:test";
import baseline from "../apps/web/evals/core/baseline.json" with { type: "json" };
import { paidResponse } from "./e2e/fake-everyday.mjs";
import { passingSummary, start } from "./eval-baseline-fixture.mjs";
import { plan, partition, checkResults, inference, childIssues, freshRun } from "./run-core-baseline.mjs";

const summary = (group, ids) => passingSummary(baseline, "core", group, ids);
const proof = (overrides = {}) => JSON.stringify({ core: { external: 0, liveModels: 0, transcriptions: 0, ...overrides } });
const offline = () => [proof()];

test("one virgin deployment and two shared databases cover the protocol lane exactly once", () => {
  const runs = partition(plan([]));
  assert.deepEqual(runs.map(r => [r.group, r.ids.length]), [["core", 20], ["core", 1], ["credit", 0]]);
  assert.deepEqual(runs[1].ids, ["C10"]);
  const all = runs.flatMap(({ group, ids }) => {
    const { issues, rows } = checkResults(group, summary(group, ids), ids, offline, start);
    assert.deepEqual(issues, []);
    return rows;
  });
  assert.deepEqual(all.map(r => r.id).sort(), baseline.scenarios.filter(s => s.mode === "protocol").map(s => "core/" + s.id));
  assert.equal(all.reduce((sum, row) => sum + row.passedGates, 0), baseline.lanes.protocol.deterministic);
  assert.ok(all.every(r => !r.semantic && !r.metrics.agentCalls && !r.metrics.judgeCalls && !r.metrics.costUsd));
});

test("filters never expand C10 or run an empty slice as the full suite", () => {
  const alone = { group: "core", ids: ["C10"] };
  assert.deepEqual(partition(plan(["C10"])), [alone]);
  assert.deepEqual(partition(plan(["C02", "C26", "C10", "C01", "C08"])), [
    { group: "core", ids: ["C26", "C08"] }, alone, { group: "credit", ids: ["C02", "C01"] },
  ]);
  assert.deepEqual(partition(plan(["C05"])), [{ group: "credit", ids: ["C05"] }]);
  for (const args of [["C10", "C10"], ["C01", "W01"], ["C1"], ["C27"], ["--live", "C10"], ["--live", "C34", "C34"], ["--skip"]])
    assert.throws(() => plan(args));
  assert.throws(() => freshRun(new Set(["stale"]), ["stale"]));
  assert.throws(() => freshRun(new Set(), ["one", "two"]));
  assert.deepEqual(childIssues({ status: 1, stdout: "", stderr: "cleanup failed" }), ["Eve exit 1", "cleanup failed"]);
});

test("a missing slice, stale run, wrong group or shifted gate invalidates the evidence", () => {
  for (const mutate of [
    s => s.evals.pop(), s => s.evals[1] = s.evals[0], s => s.evals[0].id = "core/C10",
    s => s.evals[0].id = "core/C02", s => s.evals[0].id = "workflows/W01", s => s.skipped++, s => s.errored++,
    s => s.startedAt = new Date(start - 1).toISOString(), s => s.target.kind = "remote",
    s => s.evals[0].error = "timeout", s => s.evals[0].verdict = "failed",
    s => s.evals[1].assertions.push(s.evals[0].assertions.pop()), s => s.evals[0].assertions[0].threshold = 0,
    s => s.evals[0].assertions[0].score = 0, s => s.evals[0].assertions[0].errored = true,
  ]) {
    const ids = ["C08", "C20"], input = summary("core", ids);
    mutate(input);
    assert.ok(checkResults("core", input, ids, offline, start).issues.length, String(mutate));
  }
  assert.ok(checkResults("core", summary("core"), ["C10"], offline, start).issues.length);
  assert.ok(checkResults("core", summary("core", ["C10"]), ["C10"], () => [], start).issues.length);
});

test("one offline receipt without any additional caller or judge", () => {
  for (const logs of [[], [proof(), proof()], [proof({ external: 1 })], [proof({ liveModels: 1 })], [proof({ transcriptions: 1 })],
    ...["model", "judge", "requests", "assessments", "evidence"].map(key => [proof(), JSON.stringify({ [key]: {} })])])
    assert.throws(() => inference(logs, false));
});

test("the disjoint pilot and remaining live selections reconcile to a full run", () => {
  const pilot = ["C31", "C34", "C45"];
  const all = baseline.scenarios.filter(s => s.mode === "live").map(s => s.id);
  const remaining = all.filter(id => !pilot.includes(id));
  assert.deepEqual(partition(plan(["--live"])), [{ group: "live", ids: [] }]);
  for (const ids of [pilot, remaining]) {
    assert.deepEqual(partition(plan(["--live", ...ids])), [{ group: "live", ids }]);
    const result = checkResults("live", summary("live", ids), ids, liveLogs, start);
    assert.deepEqual(result.issues, []);
    assert.equal(result.rows.length, ids.length);
  }
  assert.equal(remaining.length, 21);
  assert.throws(() => plan(["--live", ...pilot, ...remaining, "C31"]));
});

const receipt = { input: 5, output: 2, ms: 4, usd: 0.01 };
function liveLogs(id, change = {}) {
  const key = baseline.gates[id.split("/")[1]].find(name => name.startsWith("judge.")).slice(6);
  return [
    JSON.stringify({ localAudio: 0, toolNames: [], sourceDigest: "a".repeat(64) }),
    JSON.stringify({ model: "anthropic/claude-sonnet-5.5", judge: receipt, requests: [receipt, receipt], ...change }),
    JSON.stringify({ evidence: "sample", assessments: { [key]: { probability: 0.95 } } }),
  ];
}

test("delegated inference rejects an unknown model, unpriced child, extra caller or open interaction", () => {
  const run = (change, open = false) => {
    const ids = ["C34"], input = summary("live", ids);
    if (open) Object.assign(input.evals[0].assertions.find(a => a.key === "no outstanding interactions"), { passed: false, score: 0 });
    return checkResults("live", input, ids, id => liveLogs(id, change), start).issues;
  };
  assert.deepEqual(run({}), []);
  assert.ok(run({ model: "unknown" }).length);
  assert.ok(run({ requests: [receipt, { ...receipt, usd: undefined }] }).length);
  assert.ok(run({ requests: Array(12).fill(receipt) }).length);
  assert.ok(run({}, true).length);
});

test("quote validation revises the enum before use and a missing batch item carries no charge", () => {
  const period = { enum: ["old"] }, tool = "example.price";
  const fixture = {
    schema: { name: tool, arguments_schema: { properties: { period } } }, price: 40000,
    validateQuote(input) {
      if (input.period === "old") {
        period.enum = ["new"];
        return { type: "validation", field: "period" };
      }
    },
    read: input => input.symbol === "missing" ? { error: { code: "not_found" } } : { price: 12 },
  };
  const call = (call_id, period, symbol) => ({ call_id, tool, arguments: { period, symbol } });
  const quote = paidResponse(fixture, "batch_quote", { calls: [call("stale", "old", "known")] });
  assert.deepEqual(quote.results, [{ call_id: "stale", successful: false, error: { type: "validation", field: "period" } }]);
  const updated = paidResponse(fixture, "batch_get_schema", { tools: [tool] });
  assert.deepEqual(updated.tools[tool].arguments_schema.properties.period.enum, ["new"]);
  const calls = [call("a", "new", "known"), call("b", "new", "missing")];
  assert.ok(paidResponse(fixture, "batch_quote", { calls }).results.every(r => r.successful));
  assert.deepEqual(paidResponse(fixture, "batch_use", { calls }).results, [
    { call_id: "a", successful: true, customer_cost_micros_usd: 40000, data: { price: 12 } },
    { call_id: "b", successful: false, error: { code: "not_found" } },
  ]);
});
