import type { EveEvalTurn } from "eve/evals";
import { live, opened, type Live } from "../user-cases/live";
import { id, type Web } from "../user-cases/fixture";
import { digest } from "../user-cases/live-files";
import { bareIds, record, type Fields } from "../slack/assertions";
import { signed } from "../slack/events";
import { begin, resume, type Flow } from "../slack/flows";
import { bounded, until } from "../slack/observe";
import { download } from "./files";
import { checkCeiling } from "../../../../scripts/e2e/fake-everyday.mjs";

const effects = new Set(["schedule_task", "update_scheduled_task", "cancel_scheduled_task", "publish_doc",
  "delete_doc", "send_file", "export_doc_pdf", "save_attachment", "connector_disconnect", "aisa_set_budget",
  "aisa_run", "connect_chat_app", "connector_connect", "eve__tool", "save_memory", "remove_memory"]);

export async function everydayLive(t: Parameters<typeof live>[0], run: (f: Live) => Promise<void>,
  workflow?: { core?: boolean; toolFree?: boolean }) {
  const flag = workflow?.core ? "WAKA_CORE_EVALS" : workflow ? "WAKA_WORKFLOWS_EVALS" : "WAKA_EVERYDAY_EVALS";
  if (process.env[flag] !== "1") return t.skip("Requires the everyday live runner");
  await live(t, async f => {
    const { counters, pages, visits, paid } = f.setup.userCases;
    const start = { ...counters }, attempts = f.setup.connector.attempts.length, data = paid.calls.length;
    const model = f.model.bind(f);
    f.model = async (...args) => {
      checkCeiling(f);
      return model(...args);
    };
    const judge = f.judge.bind(f);
    f.judge = async () => {
      const before = Date.now();
      await judge();
      if (!f.judgeUsage) throw new Error("Missing everyday rubric");
      Object.assign(f.judgeUsage, { ms: Date.now() - before });
      const forwarded = counters.liveModels - start.liveModels - (counters.blocked - start.blocked);
      if (forwarded !== f.requests.length + 1 || forwarded !== counters.tracked - start.tracked)
        throw new Error("Unattributed everyday request");
    };
    try {
      await run(f);
      // Signed mobile turns are observed at the streamed model boundary.
      const tools = workflow ? f.requests.flatMap(r => r.output.filter(p => p.type === "tool-call").map(p => String(p.toolName))) : [];
      if (workflow?.toolFree) f.check(f.requests.length > 0, "observed model input");
      else f.check(f.calls.length + tools.length > 0, "observed tool activity");
      f.check([...tools, ...f.calls.map(c => c.name)].filter(tool => {
        const name = tool.replace(/^(personal|organization|channel|task)__/, "");
        return effects.has(name) && !f.permitted.has(name);
      }),
        "only requested effect attempts", []);
      f.check(f.setup.connector.attempts.slice(attempts).every(c => f.subjects.has(c.userId) && f.permitted.has(c.actionId)),
        "account and action allowlist");
      f.check(!paid.calls.slice(data).some(c => c.name === "batch_use") || f.permitted.has("aisa_run"), "authorized paid calls");
      f.check([...f.sessions.values()].every(s => !s.pendingInteractions.length), "no outstanding interactions");
      t.log(f.scrub({ replies: f.answers, attempted: f.attempts.map(c => c.actionId), visits }));
    } finally {
      pages.clear();
      visits.length = 0;
      paid.fixtures.delete("live");
      for (const session of f.sessions.values())
        if (session.pendingInteractions.length) await bounded(session.cancel(), "cancel pending interaction", f.signal);
    }
  });
}

type Slack = Awaited<ReturnType<Live["slack"]>>;
export async function liveRoom(f: Live, run: (s: Slack) => Promise<void>) {
  const s = await f.slack();
  for (const key of [s.org, s.alice.member, s.bob.member]) f.subjects.add(key);
  // Retain Slack's active-turn lookup, session seeds and stream observer.
  // Append the same mutable record exactly once, before forwarding.
  const model = s.model.bind(s);
  s.model = async (data, signal, forward) => {
    if (!forward) throw new Error("Expected a live Slack forward");
    checkCeiling(f);
    return model(data, signal, async () => {
      const call = s.models.at(-1)!;
      f.setup.userCases.counters.tracked++;
      f.requests.push(call);
      f.models.push(call.input);
      return forward();
    });
  };
  // Office generation can outlast the ordinary 45-second Slack dispatch wait.
  s.send = async payload => {
    const request = signed(payload), key = id(), work: Promise<unknown>[] = [];
    s.setup.slack.tasks.set(key, work);
    try {
      const response = await f.t.target.fetch("/eve/v1/slack", { ...request, method: "POST", signal: f.signal,
        headers: { ...request.headers, "x-eval-dispatch": key } });
      const text = await response.text();
      if (response.status !== 200) throw new Error("Slack delivery failed " + response.status);
      await bounded(Promise.all(work), "signed Slack dispatch", f.signal, 170_000);
      return { status: response.status, text, tasks: work.length };
    } finally { s.setup.slack.tasks.delete(key); }
  };
  try {
    await run(s);
    f.check(s.models.length > 0 && s.models.every(m => m.live && f.requests.includes(m)), "attributed Slack inference");
    const writes = s.calls.filter(c => c.ok && /^(chat\.(post|update|startStream|appendStream|stopStream)|callback)/.test(c.op));
    f.check(bareIds(writes.map(c => c.fields)), "no bare Slack identifiers", []);
    if (s.errors.length) throw new Error("Unrecognized Slack request " + s.errors.join(", "));
    f.t.log(f.scrub({ deliveries: s.accepted.map(m => [m.channel, m.thread_ts, m.ts]), files: [...s.files.values()].map(v =>
      [v.info.name, v.bytes.length, digest(v.bytes)]) }));
  } finally {
    try {
      for (const gate of s.gates) gate.release();
      for (const session of s.sessions.values()) if (session.pendingInteractions.length) await session.cancel();
      await until("Slack renderer drain", async () => !(await s.active()).length, s.signal);
      await bounded(Promise.all(s.observers), "Slack observer drain", s.signal);
    } finally {
      s.setup.slack.cases.delete(s.token);
      s.seeds.clear();
      s.files.clear();
      s.callbacks.clear();
    }
  }
}

export async function slackTurn(f: Live, s: Slack, request: string | Flow, thread?: string, follow = true) {
  const flow = typeof request === "string" ? await begin(s, request, thread ? { thread, follow } : {})
    : await resume(s, request, "approve");
  f.observe(flow.turn);
  f.answers.push(flow.reply);
  f.check(flow.posts.length > 0 && flow.posts.every(p => p.channel === s.rooms.room && p.thread_ts === flow.root),
    "delivered to the requesting thread " + f.turns.length);
  return flow;
}

export function slackFile(f: Live, s: Slack, flow: Flow, extension: string) {
  const files = flow.posts.flatMap(p => Array.isArray(p.files) ? p.files.map(item => s.files.get(item.id)) : []);
  const file = files[0];
  f.check(files.length === 1 && file?.info.name.toLowerCase().endsWith(extension) &&
    file.info.channels.includes(s.rooms.room) && !!file.bytes.length, "one accepted thread upload " + extension);
  return file?.bytes;
}

export function done(turn: EveEvalTurn, name: string) {
  return turn.toolCalls.filter(c => c.name === name && c.status === "completed");
}

export async function sent(f: Live, web: Web, turn: EveEvalTurn, extension: string) {
  const files = done(turn, "send_file").map(c => record(c.output))
    .filter(o => String(o.filename).toLowerCase().endsWith(extension));
  const url = files[0]?.url;
  let bytes: Buffer | undefined;
  if (typeof url === "string") {
    const response = await download(web, url);
    if (response.ok) {
      bytes = Buffer.from(await response.arrayBuffer());
      f.urls(url);
      f.t.log(JSON.stringify({ filename: files[0].filename, bytes: bytes.length, hash: digest(bytes) }));
    }
  }
  f.check(files.length === 1 && !!bytes?.length && String(url).includes("/" + digest(bytes) + "/"), "verified download " + extension);
  return bytes;
}

export function parse<T>(f: Live, label: string, bytes: Buffer | undefined, read: (bytes: Buffer) => T) {
  if (!bytes) return;
  try { return read(bytes); }
  catch (error) { f.t.log(label + " " + String(error)); return; }
}

export async function answer(f: Live, web: Web, turn: EveEvalTurn, text: string, choice: RegExp) {
  const request = opened(turn)?.request;
  const label = request?.options?.find(o => choice.test(o.label))?.label;
  return f.post(web, label || text);
}

export const success = (output: Fields) => ({ status: 200, payload: { success: true, message: "OK", data: { output } } });
