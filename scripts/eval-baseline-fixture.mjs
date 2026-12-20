export const start = Date.parse("2026-01-01T00:00:00Z");
export function passingSummary(baseline, suite, group, ids = []) {
  const startedAt = new Date(start).toISOString(), completedAt = new Date(start + 1000).toISOString();
  const evals = baseline.scenarios.filter(s => s.group === group && (!ids.length || ids.includes(s.id))).map(s => ({
    id: suite + "/" + s.id, verdict: "passed", startedAt, completedAt,
    assertions: baseline.gates[s.id].map(key => ({ key, name: "equals [" + key + "]", severity: "gate",
      threshold: 1, score: 1, passed: true, errored: false })),
  }));
  return { target: { kind: "local" }, startedAt, completedAt, totalEvals: evals.length, passed: evals.length,
    failed: 0, skipped: 0, errored: 0, evals };
}
