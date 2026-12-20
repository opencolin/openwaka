import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

type Counts = { total: number; deterministic: number; semantic: number };
type Manifest = {
  schemaVersion: number;
  scenarios: (Omit<Counts, "total"> & {
    id: string; category: number; kind: string; mode: string; group: string; verdict: string;
  })[];
  gates: Record<string, string[]>;
  groups: Record<string, Counts>;
  lanes: Record<string, Counts>;
};

export async function checkDefinitions({ schemaVersion, scenarios, gates }: Manifest, suite: string, expected: {
  all: string[]; credit: string[]; live: string[]; guards: number[]; category: (n: number) => number;
}) {
  const { all, credit, live } = expected;
  const dir = new URL("../" + suite + "/", import.meta.url);
  assert.equal(schemaVersion, 1);
  const files = readdirSync(dir).filter(file => file.endsWith(".eval.ts")).sort();
  assert.deepEqual(files, all.map(id => id + ".eval.ts"));
  assert.deepEqual(scenarios.map(row => row.id), all);
  assert.deepEqual(Object.keys(gates), all);
  for (const row of scenarios) {
    const { id } = row;
    const group = live.includes(id) ? "live" : credit.includes(id) ? "credit" : "core";
    const { default: definition } = await import(new URL(id + ".eval.ts", dir).href);
    assert.deepEqual([...(definition.tags ?? [])].sort(), group === "live" ? [suite + "-live"] : [suite + "-protocol", suite + "-" + group].sort(), id);
    assert.deepEqual([row.mode, row.group, row.verdict], [group === "live" ? "live" : "protocol", group, "passed"], id);
    const number = Number(id.slice(1));
    assert.equal(row.category, expected.category(number), id);
    assert.equal(row.kind, expected.guards.includes(number) ? "safety-guard" : "everyday-core", id);
  }
}

export function checkGates({ gates, scenarios, groups, lanes }: Manifest, live: boolean) {
  for (const { id, mode, deterministic, semantic } of scenarios) {
    const names = gates[id];
    assert.deepEqual(names, [...new Set(names)].sort(), id);
    assert.ok(names.every(name => name.trim()), id);
    const proofs = mode === "protocol" ?
      ["no transcription", "no external fetch", "no live inference", "only recognized local traffic"] :
      ["real Gateway inference", "inference ceiling", "isolated services", "only requested effect attempts",
        "verified actor and grant per attempt", "no outstanding interactions"];
    for (const proof of ["Eve run succeeded", ...proofs]) assert.ok(names.includes(proof), id + " " + proof);
    assert.equal(semantic, names.filter(name => name.startsWith("judge.")).length, id);
    assert.equal(semantic > 0, mode === "live", id);
    assert.equal(deterministic, names.length - semantic, id);
  }
  const totals = (rows: typeof scenarios) => ({
    total: rows.length, deterministic: rows.reduce((sum, row) => sum + row.deterministic, 0),
    semantic: rows.reduce((sum, row) => sum + row.semantic, 0),
  });
  const extra = live ? ["live"] : [];
  assert.deepEqual(Object.keys(groups), ["core", "credit", ...extra]);
  assert.deepEqual(Object.keys(lanes), ["protocol", ...extra]);
  for (const group of Object.keys(groups))
    assert.deepEqual(groups[group], totals(scenarios.filter(row => row.group === group)));
  for (const mode of Object.keys(lanes))
    assert.deepEqual(lanes[mode], totals(scenarios.filter(row => row.mode === mode)));
}
