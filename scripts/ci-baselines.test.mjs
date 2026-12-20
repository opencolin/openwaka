import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const suites = { slack: 25, "user-cases": 26, everyday: 26, workflows: 26, core: 26 };

function job(name) {
  const section = workflow.split("\n  " + name + ":\n")[1];
  assert.ok(section, "Missing job " + name);
  return section.split(/\n  [\w-]+:\n/)[0];
}

test("129 distinct offline cases run once across five independent code-only jobs", () => {
  const ids = new Set();
  for (const [suite, count] of Object.entries(suites)) {
    const name = suite + "-baseline";
    const block = job(name);
    assert.match(block, /^    needs: changes$/m);
    assert.match(block, /^    if: needs\.changes\.outputs\.docs_only != 'true'$/m);
    assert.match(block, /image: postgres:16-alpine/);
    assert.match(block, /^    timeout-minutes: 20$/m);
    assert.deepEqual([...block.matchAll(/^      - run: pnpm evals:([\w-]+):baseline$/gm)].map(m => m[1]), [suite]);
    assert.match(block, /pnpm install --frozen-lockfile/);
    assert.match(block, /docker pull ghcr\.io\/vercel\/eve:dockerfile-ab54608e02d2/);
    assert.doesNotMatch(block, /:live|--live|AI_GATEWAY_API_KEY|VERCEL_OIDC_TOKEN/);
    if (suite === "workflows") {
      assert.match(block, /playwright-core install-deps firefox/);
      assert.match(block, /playwright-core install firefox/);
    } else {
      assert.doesNotMatch(block, /playwright|firefox/i);
    }
    assert.equal(workflow.split("pnpm evals:" + suite + ":baseline").length, 2);
    const manifest = new URL(`../apps/web/evals/${suite}/baseline.json`, import.meta.url);
    const { scenarios } = JSON.parse(readFileSync(manifest, "utf8"));
    const before = ids.size;
    for (const { id, lane, mode } of scenarios) {
      if (!["protocol", "billing"].includes(lane ?? mode)) continue;
      assert.ok(!ids.has(id), "Duplicate offline case " + id);
      ids.add(id);
    }
    assert.equal(ids.size - before, count, name);
  }
  assert.equal(ids.size, 129);
});

test("ci-pass checks all siblings even after a skip or failure", () => {
  const gate = job("ci-pass");
  const baselines = Object.keys(suites).map(suite => suite + "-baseline");
  const needs = ["changes", "static", "test", ...baselines, "gitleaks"];
  assert.ok(gate.includes("needs: [" + needs.join(", ") + "]"));
  assert.match(gate, /if: always\(\)/);
  const script = gate.split("run: |\n")[1];
  assert.ok(script);
  const jobs = needs.map(name => name.toUpperCase().replaceAll("-", "_"));
  for (const [i, key] of jobs.entries()) {
    assert.ok(gate.includes(key + ": ${{ needs." + needs[i] + ".result }}"));
  }
  assert.ok(gate.includes("DOCS_ONLY: ${{ needs.changes.outputs.docs_only }}"));
  const run = env => spawnSync("bash", ["-eu", "-c", script], { env }).status;
  for (const docsOnly of [true, false]) {
    const expected = Object.fromEntries(jobs.map(key => [key,
      docsOnly && (key === "TEST" || key.endsWith("_BASELINE")) ? "skipped" : "success"]));
    expected.DOCS_ONLY = String(docsOnly);
    assert.equal(run(expected), 0);
    for (const key of jobs) {
      for (const status of ["failure", "cancelled", "skipped", "success", ""]) {
        if (expected[key] !== status) assert.equal(run({ ...expected, [key]: status }), 1, key + " " + status);
      }
    }
  }
});
