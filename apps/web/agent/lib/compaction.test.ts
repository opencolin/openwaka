import assert from "node:assert/strict";
import { test } from "node:test";

import { compactionThreshold } from "./compaction";

test("converts a token budget to a fraction of the assumed one-million-token window", () => {
  assert.equal(compactionThreshold(" 80000 "), 0.08);
  assert.equal(compactionThreshold("1000000"), 1);
});

test("divides by the window WAKA_MODEL_CONTEXT_TOKENS states, so the budget applies as written", () => {
  assert.equal(compactionThreshold("150000", 200_000), 0.75);
  assert.equal(compactionThreshold("200000", 200_000), 1);
  assert.equal(compactionThreshold("200001", 200_000), undefined);
  assert.equal(compactionThreshold("80000", undefined), 0.08);
});

test("defaults to 200,000 tokens on larger windows and leaves smaller windows to Eve", () => {
  for (const value of [undefined, "", "  ", "abc", "12k", "-1", "60000.5", "1e5", "Infinity", "1000001"]) {
    assert.equal(compactionThreshold(value), 0.2, JSON.stringify(value));
    assert.equal(compactionThreshold(value, 400_000), 0.5);
    assert.equal(compactionThreshold(value, 200_000), undefined);
    assert.equal(compactionThreshold(value, 128_000), undefined);
  }
  assert.equal(compactionThreshold("400001", 400_000), 0.5);
  assert.equal(compactionThreshold(undefined, 200_001), 200_000 / 200_001);
});

test("explicit zero restores Eve's threshold even on a large window", () => {
  assert.equal(compactionThreshold("0"), undefined);
  assert.equal(compactionThreshold(" 0 ", 400_000), undefined);
});
