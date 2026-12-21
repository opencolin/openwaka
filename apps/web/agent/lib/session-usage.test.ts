import assert from "node:assert/strict";
import { test } from "node:test";

import { readSessionUsdLimit, sessionUsageReached } from "./session-usage";

const at = (total: number, window = total) => ({ total: { costUsd: total }, window: { costUsd: window } });

test("an explicit session limit doubles from $20 to $40 and $80", () => {
  const limit = readSessionUsdLimit({ WAKA_SESSION_USD_LIMIT: "20" });
  assert.equal(limit, 20);
  assert.equal(sessionUsageReached(limit, at(19.99)), false);
  assert.equal(sessionUsageReached(limit, at(20)), true);
  assert.equal(sessionUsageReached(limit, at(39, 19)), false);
  assert.equal(sessionUsageReached(limit, at(40, 20)), true);
  assert.equal(sessionUsageReached(limit, at(79, 39)), false);
  assert.equal(sessionUsageReached(limit, at(80, 40)), true);
});

test("session spend checks are off by default and for zero or invalid limits", () => {
  for (const value of [undefined, "", " ", "0", "-1", "bad", "Infinity"]) {
    const limit = readSessionUsdLimit({ WAKA_SESSION_USD_LIMIT: value });
    assert.equal(limit, 0);
    assert.equal(sessionUsageReached(limit, at(100, 60)), false);
  }
});

test("accepts fractional session limits", () => {
  const limit = readSessionUsdLimit({ WAKA_SESSION_USD_LIMIT: "0.25" });
  assert.equal(limit, 0.25);
  assert.equal(sessionUsageReached(limit, at(0.25)), true);
});

test("after an approval the next prompt waits until the doubled threshold", () => {
  // Approved at $5.20: the next ask is at $10, not on the very next turn.
  assert.equal(sessionUsageReached(5, at(5.2, 0)), false);
  assert.equal(sessionUsageReached(5, at(9.99, 4.79)), false);
  assert.equal(sessionUsageReached(5, at(10, 4.8)), true);
  // Approved at $10.40: next ask at $20.
  assert.equal(sessionUsageReached(5, at(19, 8.6)), false);
  assert.equal(sessionUsageReached(5, at(20, 9.6)), true);
});

test("no reported cost never pauses", () => {
  assert.equal(sessionUsageReached(5, { total: {}, window: {} }), false);
});
