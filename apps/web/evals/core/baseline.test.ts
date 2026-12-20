import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDefinitions, checkGates } from "../shared/baseline";
import manifest from "./baseline.json";
import { observeDelegations } from "./delegation";
import { serialOutcomes } from "./races";

test("core files and tags cover 26 protocol and 24 live scenarios", async () => {
  const all = Array.from({ length: 50 }, (_, i) => "C" + String(i + 1).padStart(2, "0"));
  const categories = [1,1,1,1,1, 2,2,2,2,2, 3,3,3, 4,4,4, 2,2,2, 5,5, 6, 7,7, 8, 9,
    3,3,3,4,4,4,4,9,5,5,5,6,5,8,8,8,7,7,7,6,9,7,7,9];
  await checkDefinitions(manifest, "core", {
    all, credit: all.slice(0, 5), live: all.slice(26), guards: [7, 8, 11, 16, 17, 20, 25],
    category: number => categories[number - 1],
  });
  assert.equal(manifest.scenarios.filter(s => s.kind === "everyday-core").length, 43);
  assert.equal(manifest.scenarios.filter(s => s.kind === "safety-guard").length, 7);
});

test("named protocol and live gates reconcile to the reviewed groups", () => {
  checkGates(manifest, true);
  assert.deepEqual(manifest.groups.live, { total: 24, deterministic: 493, semantic: 24 });
  assert.deepEqual(manifest.lanes.live, manifest.groups.live);
  assert.ok(manifest.scenarios.slice(26).every(s => s.semantic === 1));
  assert.deepEqual(manifest.groups.core, { total: 21, deterministic: 343, semantic: 0 });
  assert.deepEqual(manifest.groups.credit, { total: 5, deterministic: 91, semantic: 0 });
  assert.deepEqual(manifest.lanes.protocol, { total: 26, deterministic: 434, semantic: 0 });
});

test("both serial orders of every pair of admin losses retain the correct administrator", () => {
  const operations = ["self-demote", "cross-demote", "remove", "leave"] as const;
  for (const first of operations) for (const second of operations) {
    for (const [winner, outcome] of serialOutcomes(first, second).entries()) {
      const op = [first, second][winner];
      const survivor = op === "cross-demote" || op === "remove" ? winner : 1 - winner;
      assert.deepEqual(outcome.accepted, [winner === 0, winner === 1]);
      assert.equal(outcome.roles[survivor], "admin");
      assert.equal(outcome.roles[1 - survivor], op === "leave" || op === "remove" ? "absent" : "member");
    }
  }
});

test("register a split child call before exposing its event without changing stream bytes", async () => {
  const message = 'Inspect "例"\nindependently';
  const part = { type: "tool-call", toolName: "agent", toolCallId: "copy-a", input: JSON.stringify({ message }) };
  const bytes = Buffer.from("data: " + JSON.stringify(part) + "\r\n\r\ndata: [DONE]\n\n");
  const split = bytes.indexOf("例") + 1;
  const input = new ReadableStream({
    start(c) { c.enqueue(bytes.subarray(0, split)); c.enqueue(bytes.subarray(split)); c.close(); },
  });
  const seen: string[][] = [];
  const reader = observeDelegations(new Response(input), (id, text) => seen.push([id, text])).body!.getReader();
  const first = await reader.read(), last = await reader.read();
  assert.deepEqual(seen, [["copy-a", message]]);
  assert.deepEqual(Buffer.concat([first.value!, last.value!]), bytes);
  assert.equal((await reader.read()).done, true);
});
