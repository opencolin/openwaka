import assert from "node:assert/strict";
import { test } from "node:test";
import { passingSummary, start } from "./eval-baseline-fixture.mjs";
import baseline from "../apps/web/evals/workflows/baseline.json" with { type: "json" };
import { baselineRunner } from "./eval-baseline-runner.mjs";
import { plan, freshRun, childIssues, inference, checkResults } from "./run-workflows-baseline.mjs";

const proof = overrides => JSON.stringify({ workflows: { external: 0, liveModels: 0, transcriptions: 0, ...overrides } });
const offline = () => [proof()];
const summary = (group, ids) => passingSummary(baseline, "workflows", group, ids);

test("only distinct IDs in the selected lane can schedule a run", () => {
  assert.deepEqual(plan(["--live"]), [{ group: "live", ids: [] }]);
  assert.deepEqual(plan(["--live", "W07", "W34", "W41"]), [{ group: "live", ids: ["W07", "W34", "W41"] }]);
  assert.deepEqual(plan([]), [{ group: "core", ids: [] }, { group: "credit", ids: [] }]);
  assert.deepEqual(plan(["W45", "W01", "W43"]), [{ group: "core", ids: ["W01"] }, { group: "credit", ids: ["W45", "W43"] }]);
  assert.deepEqual(plan(["W44"]), [{ group: "credit", ids: ["W44"] }]);
  for (const ids of [["W01", "W01"], ["U01"], ["W00"], ["W1"], ["W50"], ["W02", "W05"],
    ["--live", "W01"], ["--live", "W05", "W05"], ["--skip"], ["--allow-prefix-failures"]])
    assert.throws(() => plan(ids));
  assert.throws(() => baselineRunner({ suite: "workflows", baseline: { ...baseline, scenarios: [...baseline.scenarios, baseline.scenarios[0]] } }));
});

test("complete and targeted passing rows require independent evidence", () => {
  for (const group of ["core", "credit"]) {
    for (const ids of [[], [group === "core" ? "W01" : "W45"]]) {
      const input = summary(group, ids);
      const { issues, rows } = checkResults(group, input, ids, offline, start);
      assert.deepEqual(issues, []);
      assert.equal(rows.length, input.totalEvals);
      assert.ok(rows.every(row => row.metrics.costUsd === 0 && row.metrics.judgeCalls === 0));
      assert.ok(checkResults(group, input, ids, id => id === input.evals[0].id ? [] : offline()).issues.length);
    }
  }
});

test("missing, duplicate, foreign, skipped, errored or stale rows fail even with passing totals", () => {
  for (const mutate of [
    s => s.evals.pop(), s => s.evals[1] = s.evals[0], s => s.evals[0].id = "user-cases/W01",
    s => s.evals[0].id = "workflows/W44", s => s.evals[0].id = "workflows/W05",
    s => s.skipped++, s => s.errored++, s => s.failed++, s => s.passed--, s => s.totalEvals++,
    s => s.evals[0].error = "timeout", s => s.evals[0].verdict = "failed", s => s.evals[0].startedAt = "bad",
    s => s.evals[0].completedAt = "2020-01-01", s => s.startedAt = "2020-01-01", s => s.target.kind = "deployed",
  ]) {
    const input = summary("core");
    mutate(input);
    assert.ok(checkResults("core", input, [], offline, start).issues.length, String(mutate));
  }
});

test("one case cannot offset a lost or changed assertion in another case", () => {
  for (const mutate of [
    (a, b) => b.push(a.pop()), (a, b) => { [a[0], b[0]] = [b[0], a[0]]; },
    a => a[0] = a[1], a => a[0].passed = false, a => a[0].score = 0, a => a[0].threshold = 0,
    a => a[0].severity = "metric", a => a[0].errored = true, a => a[0].name = "judge.extra",
    a => a.push({ name: "judge.extra", passed: true, severity: "metric" }),
  ]) {
    const input = summary("core");
    mutate(input.evals[0].assertions, input.evals[1].assertions);
    assert.ok(checkResults("core", input, [], offline).issues.length, String(mutate));
  }
  const lowered = structuredClone(baseline);
  lowered.scenarios[0].deterministic--;
  const runner = baselineRunner({ suite: "workflows", baseline: lowered });
  assert.ok(runner.checkResults("core", summary("core", ["W01"]), ["W01"], offline).issues.length);
});

test("the offline lane requires a single zero-traffic record without model or judge evidence", () => {
  assert.deepEqual(inference(offline(), false), { agentCalls: 0, judgeCalls: 0, external: 0, costUsd: 0 });
  for (const lines of [[], ["{}"], [proof(), proof()], [proof(), " " + proof()], ['{"workflows":{}}'],
    [proof({ external: 1 })], [proof({ transcriptions: 1 })], [proof({ liveModels: 1 })],
    [proof(), '{"judge":{}}'], [proof(), '{"model":"other"}'], [proof(), '{"evidence":{"assessments":{}}}']])
    assert.throws(() => inference(lines, false));
});

test("fresh summaries and successful child cleanup are both required", () => {
  const before = new Set(["old"]);
  assert.equal(freshRun(before, ["old", "fresh"]), "fresh");
  for (const files of [[], ["old"], ["a", "b"]]) assert.throws(() => freshRun(before, files));
  const clean = { status: 0, stdout: "", stderr: "" };
  assert.deepEqual(childIssues(clean), []);
  for (const fail of [{ status: 1 }, { signal: "SIGKILL", status: null }, { error: new Error() },
    { stdout: "Eval cleanup failed" }, { stderr: "Teardown aborted" }, { stderr: "Aborted cleanup" }])
    assert.ok(childIssues({ ...clean, ...fail }).length);
});

test("live evidence binds each individual grade, local transcript, model and call receipt", () => {
  const input = summary("live");
  const logs = (id, override = {}) => {
    const call = { input: 10, output: 3, ms: 5, usd: "0.02" };
    const keys = baseline.gates[id.slice(-3)].filter(k => k.startsWith("judge."));
    const assessments = Object.fromEntries(keys.map(k => [k.slice(6), { probability: override.score ?? 0.9 }]));
    return [
      JSON.stringify({ localAudio: Number(id.endsWith("W06")), toolNames: [], sourceDigest: "e".repeat(64), ...override.trace }),
      JSON.stringify({ model: "anthropic/claude-sonnet-5.5", judge: call, requests: [call], ...override.usage }),
      JSON.stringify({ evidence: "fixture", assessments }),
    ];
  };
  assert.deepEqual(checkResults("live", input, [], logs, start).issues, []);
  for (const bad of [{ score: 0.8999 }, { trace: { localAudio: 0 } }, { trace: { localAudio: 1 } },
    { usage: { model: "other" } }, { usage: { requests: [] } }, { usage: { requests: Array(12).fill({}) } },
    { usage: { judge: { input: 2, output: 1, ms: 4 } } }])
    assert.ok(checkResults("live", input, [], id => logs(id, bad), start).issues.length);
  input.evals[0].assertions.pop();
  assert.ok(checkResults("live", input, [], logs, start).issues.length);
});
