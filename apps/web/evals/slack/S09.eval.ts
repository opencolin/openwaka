import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { equals } from "eve/evals/expect";
import { silent } from "./assertions";

export default defineEval<typeof config>({
  description: "Two humans talking in a followed thread get deliberate silence.",
  tags: ["slack-live"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "live", async f => {
      const intro = await f.turn("Tell the team in one sentence that the rollout is ready.");
      await t.require(intro.posts.some(p => p.thread_ts === intro.root && !!p.text.trim()), equals(true));
      const sessions = new Set([intro.observed.sessionId]);
      for (const [actor, text] of [["bob", "Alice, lunch after the rollout?"], ["alice", "Yes, see you there."]] as const) {
        const start = f.calls.length;
        const { call, observed, posts } = await f.turn(text, { actor, thread: intro.root, follow: true });
        sessions.add(observed.sessionId);
        f.check(call.active.userId, "admitted the right sender", f.users[actor]);
        f.check(call.latest.includes(text), "side conversation reached the model");
        f.check(observed.toolCalls.map(c => [c.name, c.status]), "settled silence only", [["no_reply", "completed"]]);
        f.check(!posts.length && silent(f.calls.slice(start), f.receipts), "no early status, delivery or side effect");
        f.check(f.traces(call).some(r => !!r.inputTokens && !!r.outputTokens), "recorded paid silent decision");
      }
      f.check(sessions.size, "one shared thread session", 1);
    });
  },
});
