import type { EveEvalTurn } from "eve/evals";
import { everydayLive } from "../everyday/live";
import type { Web } from "../user-cases/fixture";
import { opened, type Live } from "../user-cases/live";
import { digest } from "../user-cases/live-files";
import { clearWorkspace } from "./workspace";

export async function workflowLive(t: Parameters<typeof everydayLive>[0], run: (f: Live) => Promise<void>,
  options: { core?: boolean; audio?: boolean; toolFree?: boolean } = {}) {
  await everydayLive(t, async f => {
    if (!/^\/waka_test_eval_[a-f0-9]+$/.test(new URL(process.env.DATABASE_URL!).pathname) ||
        process.env.WAKA_MODEL !== "anthropic/claude-sonnet-5.5") throw new Error("Wrong workflow target");
    const { counters, recordings } = f.setup.userCases;
    const before = { ...counters };
    const grants = f.grants;
    const account = f.account.bind(f);
    f.account = async (...args) => {
      const result = await account(...args);
      grants.set(result.connectedAccountId, { subject: args[4] ? args[0].orgId : args[0].memberId, provider: args[1], config: "pc_" + args[1] });
      return result;
    };
    f.webAdmissions = [];
    try {
      await run(f);
      await Promise.all(f.observers);
      const local = counters.matchedAudio - before.matchedAudio;
      if (local !== Number(!!options.audio) || counters.transcriptions - before.transcriptions !== local ||
          recordings.size !== local || [...recordings.values()].some(note => note.received !== 1))
        throw new Error("Unexpected or missing local recording");
      f.check(f.webAdmissions.every(code => code === 200), "all Web admissions accepted");
      f.check(f.attempts.every(a => {
        const grant = grants.get(a.connectedAccountId);
        return grant?.subject === a.userId && grant?.provider === a.actionId.split(".")[0] &&
          a.providerConfigId === grant?.config;
      }), "verified actor and grant per attempt");
      const tools = streamed(f);
      f.t.log(f.scrub({ localAudio: local, toolNames: tools.map(c => c.name),
        grants: f.attempts.map(a => [a.actionId, a.userId, a.connectedAccountId]),
        sourceDigest: digest(Buffer.from(f.rubric?.facts ?? "")), imageDigest: f.judgeImage && digest(f.judgeImage) }));
    } finally {
      recordings.clear();
      await clearWorkspace(f);
    }
  }, options);
}

export function streamed(f: Live, from = 0) {
  return f.requests.slice(from).flatMap(r => r.output.filter(p => p.type === "tool-call").map(p => ({
    name: String(p.toolName), input: String(p.input),
  })));
}

export async function approve(f: Live, web: Web, turn: EveEvalTurn) {
  return opened(turn)?.request.kind === "approval" ? f.post(web, "Approve") : turn;
}

export const mobile = (s: string) => !!s.trim() && !/(?:^|\n)\s*(?:#{1,6}\s|\|)|\x60{3}|\/(?:team|member|workspace)\//.test(s);
export const rejected = () => ({ status: 400, payload: { success: false, errorCode: "invalid_input", errorMessage: "Unknown resource or mismatched fields" } });

export function loaded(turn: EveEvalTurn, name: string) {
  return turn.events.some(e => e.type === "call.requested" && e.data.capability.kind === "skill" &&
    e.data.capability.name === name && turn.events.some(end => end.type === "call.settled" &&
      e.type === "call.requested" && end.data.callId === e.data.callId && end.data.outcome === "completed"));
}
