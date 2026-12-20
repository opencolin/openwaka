import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { lanes, scenarios, schemaVersion } from "./baseline.json";

test("the Slack baseline and eval files each cover S01 through S53 exactly once", () => {
  assert.equal(schemaVersion, 1);
  const ids = Array.from({ length: 53 }, (_, i) => "S" + String(i + 1).padStart(2, "0"));
  assert.deepEqual(scenarios.map(s => s.id).sort(), ids);
  const files = readdirSync(new URL(".", import.meta.url)).filter(file => /^S.*\.eval\.ts$/.test(file));
  assert.deepEqual(files.sort(), ids.map(id => id + ".eval.ts"));
});

test("each Slack eval has exactly its baseline lane tag", async () => {
  const primary = new Set(Object.keys(lanes).map(lane => "slack-" + lane));
  for (const { id, lane } of scenarios) {
    const { default: definition } = await import(`./${id}.eval.ts`);
    const tags: string[] = definition.tags ?? [];
    assert.deepEqual(tags.filter(tag => primary.has(tag)), ["slack-" + lane], id);
  }
});

test("Slack lane counts and floors agree with the recorded scenarios", () => {
  assert.equal(Object.values(lanes).reduce((sum, lane) => sum + lane.total, 0), 53);
  for (const [name, lane] of Object.entries(lanes)) {
    const cases = scenarios.filter(s => s.lane === name);
    assert.equal(cases.length, lane.total, name);
    assert.equal(cases.filter(s => s.verdict === "passed").length, lane.passed, name);
    for (const { id, verdict, gates, deterministicPassed } of cases) {
      assert.equal(deterministicPassed, true, id);
      assert.ok(gates.passed > 0 && gates.passed <= gates.total, id);
      assert.equal(verdict, gates.passed === gates.total ? "passed" : "failed", id);
    }
    if ("minGates" in lane) {
      assert.equal(lane.passed, lane.total, name);
      assert.equal(lane.minGates, cases.reduce((sum, s) => sum + s.gates.passed, 0), name);
    } else {
      assert.equal(lane.minPasses, lane.passed, name);
    }
  }
  assert.equal(lanes.live.minDeterministicPasses, lanes.live.total);
});
