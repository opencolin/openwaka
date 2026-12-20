import { bounded, until, type Tool } from "../slack/observe";
import { bareIds } from "../slack/assertions";
import { protocol, type Case, type Web } from "../user-cases/fixture";
import { route } from "../user-cases/storage";

export async function everyday(t: Parameters<typeof protocol>[0], run: (f: Case) => Promise<void>, credit = false) {
  if (process.env.WAKA_EVERYDAY_EVALS !== "1") return t.skip("Requires the everyday runner");
  await protocol(t, async f => {
    try {
      await run(f);
      const { external, liveModels, transcriptions } = f.setup.userCases.counters;
      f.check(transcriptions, "no transcription", 0);
      t.log(JSON.stringify({ everyday: { external, liveModels, transcriptions } }));
    } finally {
      for (const session of f.sessions.values()) {
        if (session.pendingInteractions.length) await bounded(session.cancel(), "cancel open interaction", f.signal);
      }
    }
  }, credit);
}

type Slack = Awaited<ReturnType<Case["slack"]>>;
export async function room(f: Case, run: (s: Slack) => Promise<void>, prefix = "") {
  const s = await f.slack();
  try {
    await run(s);
    await until("Slack renderer drain", async () => !(await s.active()).length, s.signal);
    const writes = s.calls.filter(c => c.ok && /^(chat\.(post|update|startStream|appendStream|stopStream)|callback)/.test(c.op));
    f.check(bareIds(writes.map(c => c.fields)), prefix + "no bare Slack identifiers", []);
    f.check(s.errors, prefix + "recognized Slack responses", []);
    f.check(s.models.some(m => m.live), prefix + "scripted Slack only", false);
  } finally {
    for (const gate of s.gates) gate.release();
    try {
      for (const session of s.sessions.values()) if (session.pendingInteractions.length) await session.cancel();
      await bounded(Promise.all(s.observers), "Slack observer drain", s.signal);
    } finally {
      s.setup.slack.cases.delete(s.token);
      s.seeds.clear();
      s.files.clear();
      s.callbacks.clear();
    }
  }
}

// Unlike Web.park, a refusal or schema rejection is also a valid boundary.
export async function turn(web: Web, tools: Tool[][] | Case["script"], label: string, files: Record<string, unknown>[] = []) {
  const f = web.f, start = f.models.length;
  f.script = typeof tools === "function" ? tools : (_, i) => tools[i - start] ?? "Done.";
  const result = await web.send(label + " " + f.key, {}, files);
  f.check(result.status, label + " accepted", 200);
  const { webThreadId } = await import("@waka/db");
  const [receipt] = await f.sql<{ value: string }>(
    "SELECT value FROM chat_state_cache WHERE key_prefix='web' AND cache_key=$1",
    "receipt:" + webThreadId(web.actor.memberId) + ":" + result.messageId);
  if (!receipt) throw new Error("Missing Web receipt");
  const [sessionId] = (JSON.parse(receipt.value) as string).split(":");
  const session = f.sessions.get(sessionId) ?? f.t.target.attach(sessionId);
  f.sessions.set(sessionId, session);
  const observed = await bounded(session.nextTurn(), label, f.signal);
  const open = observed.interactions.filter(i => i.status === "open");
  return { observed, session, open, prompt: f.models.slice(start + 1).join("\n"), response: result.text };
}

export function api(web: Web, path: string, method = "GET", data?: unknown, params: Record<string, string> = {}, query = "") {
  return route("orgs/[orgId]/" + path, { orgId: web.actor.orgId, ...params }, web.cookie, {
    method, query, ...(data !== undefined && { body: JSON.stringify(data), headers: { "content-type": "application/json" } }),
  });
}
