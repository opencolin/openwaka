import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDefinitions, checkGates } from "../shared/baseline";
import manifest from "./baseline.json";

const { lanes, scenarios } = manifest;

const core = "W01 W02 W03 W04 W08 W09 W10 W11 W12 W16 W17 W18 W23 W24 W25 W26 W30 W31 W32 W37 W38 W39 W46".split(" ");
const credit = ["W43", "W44", "W45"];
const live = "W05 W06 W07 W13 W14 W15 W19 W20 W21 W22 W27 W28 W29 W33 W34 W35 W36 W40 W41 W42 W47 W48 W49 W50".split(" ");
const all = [...core, ...credit, ...live].sort();

test("workflow files and manifest cover all 50 reviewed cases in order", async () => {
  assert.deepEqual(all, Array.from({ length: 50 }, (_, i) => "W" + String(i + 1).padStart(2, "0")));
  await checkDefinitions(manifest, "workflows", {
    all, credit, live, guards: [8, 12, 18, 38, 46, 47],
    category: number => 1 + [8, 15, 22, 29, 36, 42, 47].filter(n => n < number).length,
  });
});

test("mandatory named gates determine the per-case, group and lane totals", () => {
  checkGates(manifest, true);
  assert.deepEqual(lanes.protocol, { total: 26, deterministic: 557, semantic: 0 });
  assert.deepEqual(lanes.live, { total: 24, deterministic: 490, semantic: 30 });
  assert.equal(scenarios.filter(row => row.kind === "everyday-core").length, 44);
  assert.equal(scenarios.filter(row => row.kind === "safety-guard").length, 6);
});
