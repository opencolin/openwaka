import { bounded } from "../slack/observe";
import { protocol, type Case } from "../user-cases/fixture";

export async function workflow(t: Parameters<typeof protocol>[0], run: (f: Case) => Promise<void>, credit = false, suite: "workflows" | "core" = "workflows") {
  if (process.env[`WAKA_${suite.toUpperCase()}_EVALS`] !== "1") return t.skip(`Requires the ${suite} runner`);
  await protocol(t, async f => {
    if (!/^\/waka_test_eval_[a-f0-9]+$/.test(new URL(process.env.DATABASE_URL!).pathname)) {
      throw new Error("Workflows require a disposable evaluation database");
    }
    try {
      await run(f);
      const { external, liveModels, transcriptions } = f.setup.userCases.counters;
      f.check(transcriptions, "no transcription", 0);
      t.log(JSON.stringify({ [suite]: { external, liveModels, transcriptions } }));
    } finally {
      for (const gate of f.gates) gate.release();
      for (const session of f.sessions.values()) {
        if (session.pendingInteractions.length) await bounded(session.cancel(), "cancel pending interaction", f.signal);
      }
    }
  }, credit);
}

export async function admin(f: Case) {
  const actor = await f.member();
  await f.sql("UPDATE member SET role='admin' WHERE id=$1", actor.memberId);
  return actor;
}
