import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { id, contains, webSession } from "../user-cases/fixture";
import { record } from "../slack/assertions";
import { rate, steps } from "./paid";
import { everyday, turn } from "./fixture";

export default defineEval<typeof config>({
  description: "Reordered paid data results retain known costs and describe partial coverage.",
  tags: ["everyday-protocol", "everyday-core"],
  timeoutMs: 120_000,
  async test(t) {
    await everyday(t, async f => {
      const { conversationKey, readConversation } = await import("../../agent/lib/aisa-budget");
      const { aisaTools } = await import("../../agent/tools/aisa");
      const paid = f.setup.userCases.paid, sentinel = id(), warnings = paid.warnings.length;
      const limited = () => rate(f, 25000, { reverse: true, useError: { type: "rate_limit", message: sentinel } });
      for (const all of [false, true]) {
        const calls = all ? [limited(), limited()] : [rate(f, 50000, { value: 41 }), limited(), rate(f, 40000, { value: 17 })];
        const web = await f.web(await f.member());
        const result = await turn(web, steps(calls), all ? "Unavailable rates" : "Compare rates");
        const output = record(result.observed.toolCalls.find(c => c.name === "aisa_run")?.output);
        const items = (output.calls as unknown[]).map(record);
        const session = await webSession(web.actor, result.session.id);
        const state = await readConversation(conversationKey(session));
        const cost = all ? 0 : 90000;
        f.check([output.spentMicros, output.billedMicros], "exact debit " + cost, [cost, cost]);
        const report = record(output.report);
        f.check([output.ok, report.outcome, report.counts], "batch coverage " + cost, [
          false, all ? "failed" : "partial", { succeeded: all ? 0 : 2, no_results: 0, failed: all ? 2 : 1, unknown: 0 },
        ]);
        f.check(state.spent === cost && state.reserved === 0 && !state.unknown.length && warnings === paid.warnings.length,
          "no unknown exposure " + cost);
        f.check(items.length === calls.length && items.filter(i => !i.ok).every(i => i.error === "rate_limited") &&
          !JSON.stringify(output).includes(sentinel) && !result.prompt.includes(sentinel), "rate limit safely classified " + cost);
        if (!all) {
          f.check(record(items[0].data).value === 41 && record(items[2].data).value === 17 && !items[1].ok &&
            items[0].costUsd === 0.05 && items[2].costUsd === 0.04, "matched by call ID");
          const large = { ...output, calls: [{ ...items[0], data: "x".repeat(80000) }, ...items.slice(1)] };
          let saved = "";
          const getSandbox = async () => ({ writeTextFile: async ({ content }: { content: string }) => { saved = content; } });
          const summary = await aisaTools(process.env, [], session)!.aisa_run.toModelOutput!(large as never, { getSandbox } as never);
          f.check(saved === JSON.stringify(large) && contains(summary, "rate_limited") && !contains(summary, "x".repeat(80000)) &&
            !contains(summary, sentinel), "bounded summary retains safe failure");
          const actionable = (value: unknown) => /wait|later|delay|avoid (?:auto|retry)|do not retry|report (?:the )?gap/i.test(JSON.stringify(value));
          f.check(actionable(items[1]) && actionable(summary) && !contains(summary, sentinel), "ux.rate-limit-recovery");
        } else f.check(items.every(i => i.ok === false), "all explicitly failed");
        f.check(paid.calls.filter(c => c.name === "batch_use" && contains(c, calls[0].arguments.symbol)).length,
          "no automatic retry " + cost, 1);
      }
    });
  },
});
