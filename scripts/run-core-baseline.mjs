#!/usr/bin/env node
import { baselineRunner } from "./eval-baseline-runner.mjs";
import baseline from "../apps/web/evals/core/baseline.json" with { type: "json" };

export { childIssues, freshRun } from "./eval-baseline-runner.mjs";
export const { main, plan, partition, inference, checkResults } = baselineRunner({
  suite: "core", baseline, flag: "WAKA_CORE_EVALS", example: "C06 C02", isolated: ["C10"],
});
if (import.meta.main) await main();
