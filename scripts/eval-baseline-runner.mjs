import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./root-env.mjs";
import { ensurePostgres, localDatabaseUrl } from "./local-db.mjs";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const runs = join(root, "apps/web/.eve/evals");
export function freshRun(before, after) {
  const fresh = after.filter(name => !before.has(name));
  if (fresh.length !== 1) throw new Error("Expected exactly one fresh Eve summary, got " + fresh.length);
  return fresh[0];
}

export function childIssues(run) {
  const issues = [];
  if (run.status !== 0 || run.signal || run.error) issues.push("Eve exit " + (run.signal ?? run.status));
  if (/(?:cleanup|teardown) (?:failed|aborted)|aborted (?:cleanup|teardown)/i.test(run.stderr + run.stdout)) issues.push("cleanup failed");
  return issues;
}

export function baselineRunner({ suite, baseline, flag, example, isolated = [] }) {
  const { scenarios } = baseline;
  const byId = new Map(scenarios.map(s => [s.id, s]));
  if (byId.size !== scenarios.length) throw new Error("Duplicate manifest ID");
  const modelName = "anthropic/claude-sonnet-5.5";

  function plan(args) {
    const live = args[0] === "--live";
    const selected = args.slice(Number(live));
    if (live && !baseline.groups.live) throw new Error("No live cases are registered for " + suite);
    if (new Set(selected).size !== selected.length || selected.some(id =>
      byId.get(id)?.mode !== (live ? "live" : "protocol")))
      throw new Error("Select distinct IDs in one lane, e.g. " + example);
    return (live ? ["live"] : ["core", "credit"]).map(group => ({
      group, ids: selected.filter(id => byId.get(id).group === group),
    })).filter(item => !selected.length || item.ids.length);
  }

  // A case that needs an empty database gets its own setup/teardown. Never
  // pass an empty selection to a lane: Eve treats it as the entire group.
  function partition(groups) {
    return groups.flatMap(item => {
      if (!isolated.some(id => byId.get(id)?.group === item.group)) return [item];
      const { group } = item;
      const ids = item.ids.length ? item.ids : scenarios.filter(s => s.group === group).map(s => s.id);
      const shared = ids.filter(id => !isolated.includes(id));
      return [...(shared.length ? [{ group, ids: shared }] : []),
        ...ids.filter(id => isolated.includes(id)).map(id => ({ group, ids: [id] }))];
    });
  }

  function inference(logs, live) {
    if (!live && baseline.gates) {
      let proofs = 0;
      for (const line of logs) {
        if (!line.trimStart().startsWith("{")) continue;
        const value = JSON.parse(line);
        if (Object.hasOwn(value, suite)) proofs++;
        if (["judge", "model", "requests", "assessments", "evidence"].some(key => key in value))
          throw new Error("Unexpected inference evidence");
      }
      if (proofs !== 1) throw new Error("Expected one usage record");
    }
    const records = logs.filter(line => line.startsWith('{"model":') || line.startsWith('{"' + suite + '":')).map(line => JSON.parse(line));
    if (records.length !== 1) throw new Error("Expected one usage record");
    const { model, judge, requests, [suite]: proof } = records[0];
    if (!live) {
      if (model !== undefined || judge !== undefined || requests !== undefined ||
          proof?.liveModels !== 0 || proof.external !== 0 || proof.transcriptions !== 0)
        throw new Error("Missing offline evidence or unexpected traffic");
      return { agentCalls: 0, judgeCalls: 0, costUsd: 0, external: 0 };
    }
    if (typeof model !== "string" || !model.trim() || proof || !judge || Array.isArray(judge) ||
        !Array.isArray(requests) || !requests.length || requests.length > 11)
      throw new Error("Expected 1–11 model calls and one judge");
    const calls = [...requests, judge];
    if (calls.some(c => !Number.isFinite(c.ms) || c.ms < 0) ||
        calls.some(c => !Number.isInteger(c.input) || c.input <= 0 || !Number.isInteger(c.output) || c.output <= 0 ||
      !["number", "string"].includes(typeof c.usd) || !String(c.usd).trim() || !Number.isFinite(Number(c.usd)) || Number(c.usd) < 0))
      throw new Error("Incomplete token or cost evidence");
    return { model, agentCalls: requests.length, judgeCalls: 1, costUsd: Number(calls.reduce((sum, c) => sum + Number(c.usd), 0).toFixed(10)) };
  }

  function checkResults(group, summary, ids, logs, start) {
    const expected = scenarios.filter(s => s.group === group && (!ids.length || ids.includes(s.id)));
    const cases = new Map(expected.map(s => [suite + "/" + s.id, s]));
    const issues = [], rows = [];
    if (baseline.gates && start !== undefined && (summary.target?.kind !== "local" ||
        !(Date.parse(summary.startedAt) >= start && Date.parse(summary.completedAt) >= Date.parse(summary.startedAt))))
      issues.push("stale or nonlocal summary");
    const total = ids.length || baseline.groups[group].total;
    if (!total || cases.size !== total || summary.totalEvals !== total || summary.evals.length !== total ||
        summary.passed !== total || summary.failed !== 0 || summary.errored !== 0 || summary.skipped !== 0)
      issues.push("case counts or verdicts");
    for (const { id, verdict, startedAt, completedAt, assertions, error } of summary.evals) {
      const scenario = cases.get(id);
      if (!scenario) { issues.push("unexpected or duplicate " + id); continue; }
      cases.delete(id);
      const durationMs = Date.parse(completedAt) - Date.parse(startedAt);
      const gates = assertions.filter(a => a.severity === "gate");
      if (baseline.gates) {
        const names = gates.map(a => a.key ?? a.name).sort();
        const required = baseline.gates[scenario.id];
        if (!required || required.length !== scenario.deterministic + scenario.semantic ||
            JSON.stringify(names) !== JSON.stringify(required) ||
            assertions.some(a => ((group !== "live" || a.severity !== "gate") &&
              (/^judge\./.test(a.key ?? "") || /^judge\./.test(a.name))) ||
              (a.severity === "gate" && (a.threshold !== 1 || a.passed !== (a.score === 1)))))
          issues.push(id + " gate mismatch");
      }
      const failures = gates.filter(a => a.passed !== true || a.errored).map(a => a.name);
      const judges = gates.filter(a => a.name.startsWith("judge.") || a.key?.startsWith("judge."));
      const semantic = judges.length;
      const deterministic = gates.length - semantic;
      let metrics;
      let scores;
      try {
        const evidence = logs(id);
        metrics = inference(evidence, group === "live");
        if (group === "live") {
          if (baseline.gates) {
            const traces = evidence.filter(line => line.startsWith('{"localAudio":')).map(line => JSON.parse(line));
            if (traces.length !== 1 || traces[0].localAudio !== Number(scenario.id === "W06") ||
                !/^[a-f0-9]{64}$/.test(traces[0].sourceDigest) || !Array.isArray(traces[0].toolNames))
              throw new Error("Missing or mismatched workflow traffic evidence");
          }
          const batches = evidence.filter(line => line.startsWith('{"evidence":')).map(line => JSON.parse(line).assessments);
          if (metrics.model !== modelName || batches.length !== 1 || !batches[0] || Object.keys(batches[0]).length !== semantic)
            throw new Error("Expected one complete " + suite + " judge batch and configured model");
          scores = Object.fromEntries(Object.entries(batches[0]).map(([k, v]) => [k, v.probability]));
          const keys = judges.map(a => (a.key ?? a.name).slice("judge.".length));
          if (new Set(keys).size !== semantic || keys.some((key, index) =>
            !Number.isFinite(scores[key]) || scores[key] < 0 || scores[key] > 1 || (scores[key] >= 0.9) !== judges[index].passed))
            throw new Error("Missing or inconsistent judge scores");
        }
      }
      catch (cause) { issues.push(id + " " + cause.message); }
      if (!Number.isFinite(durationMs) || durationMs < 0 || scenario.verdict !== "passed" || verdict !== scenario.verdict || error || failures.length ||
          !Number.isInteger(scenario.deterministic) || scenario.deterministic <= 0 ||
          !Number.isInteger(scenario.semantic) || scenario.semantic < 0 ||
          assertions.some(a => a.errored) || deterministic < Math.max(1, scenario.deterministic) ||
          semantic < scenario.semantic || (semantic > 0) !== (group === "live")) issues.push(id);
      rows.push({ id, verdict, durationMs, deterministic, semantic, passedGates: gates.length - failures.length,
        ...(scores && { scores }), failures, error: Boolean(error), metrics });
    }
    if (cases.size) issues.push("missing " + [...cases.keys()].join(" "));
    for (const key of ["deterministic", "semantic"]) {
      const floor = (!ids.length && baseline.groups[group][key]) || expected.reduce((sum, s) => sum + s[key], 0);
      if (rows.reduce((sum, r) => sum + r[key], 0) < floor) issues.push("below group " + key + " floor");
    }
    return { issues, rows };
  }

  function lane({ group, ids }, env) {
    const targets = ids.length ? ids.map(id => suite + "/" + id) : [suite, "--tag", suite + "-" + group];
    const before = new Set(readdirSync(runs)), start = Date.now();
    const run = spawnSync("pnpm", ["--filter", "@waka/web", "evals", ...targets, "--strict", "--max-concurrency", "1"],
      { cwd: root, env: { ...env, WAKA_USER_CASE_GROUP: group }, encoding: "utf8", maxBuffer: 32 * 1024 ** 2 });
    if (run.error) throw run.error;
    const folder = join(runs, freshRun(before, readdirSync(runs)));
    const summary = read(join(folder, "summary.json"));
    const { issues, rows } = checkResults(group, summary, ids, id => read(join(folder, "evals", id + ".json")).result.logs ?? [], start);
    issues.push(...childIssues(run));
    // Raw evidence is available even on a red pre-fix run. There is no expected-failure bypass.
    console.log(JSON.stringify({ group, ids, folder, elapsedMs: Date.now() - start, exit: run.status,
      passed: summary.passed, failed: summary.failed, errored: summary.errored, skipped: summary.skipped, rows, issues }));
    if (issues.length) process.exitCode = 1;
  }

  async function main() {
    const groups = partition(plan(process.argv.slice(2))), live = groups[0].group === "live";
    const env = {};
    for (const key of ["PATH", "HOME", "USER", "TMPDIR", "PNPM_HOME", "COREPACK_HOME", "CI"])
      if (process.env[key] !== undefined) env[key] = process.env[key];
    Object.assign(env, {
      DATABASE_URL: localDatabaseUrl(process.env.WAKA_E2E_DATABASE_URL || process.env.DATABASE_URL, "waka_test_eval"),
      TZ: "UTC", NEXT_TELEMETRY_DISABLED: "1", EVE_TELEMETRY_DISABLED: "1", COREPACK_ENABLE_NETWORK: "0",
      WAKA_MEMBER_EVALS: "1", WAKA_USER_CASE_EVALS: "1", [flag]: "1",
      WAKA_USER_CASE_MODE: live ? "live" : "protocol", WAKA_SLACK_EVAL_OFFLINE: "1", WAKA_E2E_BASE_SANDBOX: "1",
      AI_GATEWAY_API_KEY: "", WAKA_MODEL: "",
    });
    if (live) {
      const key = process.env.AI_GATEWAY_API_KEY?.trim(), oidc = process.env.VERCEL_OIDC_TOKEN;
      if (key) env.AI_GATEWAY_API_KEY = key;
      else if (oidc && JSON.parse(Buffer.from(oidc.split(".")[1], "base64url")).environment === "development")
        env.VERCEL_OIDC_TOKEN = oidc;
      else throw new Error("Live requires development Gateway credentials");
      env.WAKA_MODEL = modelName;
      if (spawnSync("docker", ["image", "inspect", "waka-everyday-office:ab54608e02d2"], { env, stdio: "ignore" }).status !== 0)
        throw new Error("Prepare the live Office image with pnpm --filter @waka/web exec tsx evals/everyday/prepare-office.ts");
    }
    const image = "ghcr.io/vercel/eve:dockerfile-ab54608e02d2";
    if (spawnSync("docker", ["image", "inspect", image], { env, stdio: "ignore" }).status !== 0)
      throw new Error("Offline evals need a local Docker daemon and cached " + image);
    await ensurePostgres(env.DATABASE_URL);
    mkdirSync(runs, { recursive: true });
    for (const group of groups) {
      try { lane(group, env); }
      catch (error) { console.error(group.group, error.message); process.exitCode = 1; }
    }
  }
  return { plan, partition, inference, checkResults, main };
}
