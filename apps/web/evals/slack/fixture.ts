import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { defaultNamespace } from "eve/memory";
import type { EveEvalSession, EveEvalContext, EveEvalConfigContext } from "eve/evals";
import { equals } from "eve/evals/expect";
import { sealChannelSecret } from "../../../../packages/db/src/channel-secret";
import type config from "../evals.config";
import { bareIds, nodes, visibleText, type Fields } from "./assertions";
import { action, dispatch, envelope, signed } from "./events";
import { barrier, bounded, observeResponse, scripted, until, usage, type Active, type Model, type Script, type Trace } from "./observe";
import { SlackApi, type Actor, type Message } from "./slack-api";

type Context = EveEvalContext<EveEvalConfigContext<typeof config>>;
type Setup = Awaited<ReturnType<typeof import("../../../../scripts/e2e/slack-evals.mjs").startSlackEvals>>;
export type Options = { actor?: Actor; channel?: string; thread?: string; follow?: boolean; files?: Fields[]; ts?: string };
const identity = () => ({ user: randomUUID(), member: randomUUID() });
export const schedule = (title = "Weekly release check") => ({ toolName: "schedule_task", input: {
  title, kind: "interval", everyMinutes: 30, visibility: "org", instruction: "Check release status and post a short summary.",
} });

export class Fixture extends SlackApi {
  readonly org = randomUUID();
  readonly installation = randomUUID();
  readonly alice = identity();
  readonly bob = identity();
  readonly models: Model[] = [];
  readonly gates = new Set<ReturnType<typeof barrier>>();
  readonly observers: Promise<void>[] = [];
  readonly signal: AbortSignal;
  web?: (req: Request) => Promise<Response>;
  scriptedControl = false;
  scheduled?: { marker: string; sessionId: Promise<string>; turnId: string };
  override ownsPrompt(prompt: string) {
    return super.ownsPrompt(prompt) || !!this.scheduled && prompt.includes(this.scheduled.marker);
  }
  script: Script = () => "Confirmed.";
  private pause?: ReturnType<typeof barrier>;
  constructor(readonly t: Context, readonly setup: Setup) {
    super(setup.slack.origin);
    this.signal = t.abortSignal;
  }

  async sql<T = Fields>(query: string, ...values: unknown[]): Promise<T[]> {
    return (await this.setup.pool.query(query, values)).rows;
  }
  async seed() {
    await this.sql(`INSERT INTO organization(id,name,slug,"replyLanguage","timeZone") VALUES ($1,'Paper Kite',$1,'en','UTC')`, this.org);
    for (const key of ["alice", "bob"] as const) {
      const { user, member } = this[key];
      await this.sql(`INSERT INTO "user"(id,name,email,"emailVerified",locale,"updatedAt") VALUES ($1,$2,$3,true,'en',now())`,
        user, this.profiles.get(this.users[key])!.real_name, this.email(key).toUpperCase());
      await this.sql(`INSERT INTO member(id,"organizationId","userId",role) VALUES ($1,$2,$3,$4)`, member, this.org, user, key === "bob" ? "admin" : "member");
    }
    await this.sql(`INSERT INTO slack_connection(id,"organizationId","slackTeamId","slackTeamName","appId","botUserId","botTokenSealed","createdById","updatedAt")
      VALUES ($1,$2,$3,'Paper Kite',$4,$5,$6,$7,now())`, this.installation, this.org, this.team, this.app, this.users.bot,
      sealChannelSecret(this.token), this.bob.user);
    this.setup.slack.cases.set(this.token, this);
  }
  async account(service: string, owner: "alice" | "team", outputs: Fields = {}, external = false) {
    const remote = owner === "alice" ? this.alice.member : this.org;
    const { providerConfigId, connectedAccountId } = this.setup.connector.seedAccount(service, remote, null, outputs);
    await this.sql(`INSERT INTO connection(id,"organizationId",provider,"ownerMemberId","remoteUserId","remoteProjectId",
      "providerConfigId","connectedAccountId","accountLabel",status,"updatedAt","allowExternalChannels")
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'active',now(),$10)`, randomUUID(), this.org, service, owner === "alice" ? remote : null,
      remote, this.setup.connector.env.OOMOL_PROJECT_ID, providerConfigId, connectedAccountId, owner + "-" + service, external);
    return connectedAccountId;
  }
  get receipts() { return this.setup.connector.executions.filter(call => new Set<string>([this.alice.member, this.bob.member, this.org]).has(call.userId)); }
  readonly sessions = new Map<string, EveEvalSession>();
  readonly seeds = new Map<string, string>();
  async doc(title: string, text: string, update?: { docId: string; expectedVersion: number }) {
    const { publishDoc } = await import("../../../../packages/db/src/docs");
    const { LocalDirBlobStore } = await import("../../../../packages/db/src/blob-store");
    const { doc } = await publishDoc({ ...(update ?? { title }), actor: { organizationId: this.org, userId: this.alice.user },
      bytes: Buffer.from("<html><body>" + text + "</body></html>"), source: Buffer.from(text), assets: [],
      blobs: new LocalDirBlobStore(this.setup.blobs) });
    return doc;
  }
  async workspace(path: string, content: string) {
    if (!/^\/(team|member)\/workspace\/[a-z0-9_.-]+$/i.test(path)) throw new Error("Invalid seed path");
    // Personal scope is checked against the real blob and mount policy.
    // Never copy member data into a development sandbox's shared filesystem.
    if (path.startsWith("/team/")) this.seeds.set(path, content);
    const { LocalDirBlobStore } = await import("../../../../packages/db/src/blob-store");
    const key = this.org + path.replace(/^\/member\//, "/member/" + this.alice.user + "/");
    await new LocalDirBlobStore(this.setup.blobs).objects().put(key, Buffer.from(content));
  }
  async memory(slot: "organization" | "personal" | "task" | "channel", content?: string, member: string = this.alice.member, scope?: string[]) {
    // Eve does not export its opaque scope-key builder through the public API.
    const eve = createRequire(createRequire(resolve("package.json")).resolve("eve/evals"));
    const { createMemoryScope } = eve("#memory/state.js");
    const namespace = defaultNamespace({ appRoot: "openwaka", node: "__root__", slot });
    const { key } = createMemoryScope({ slot, namespace, scope: scope ?? (slot === "personal" ? [this.org, member] : [this.org]) });
    const { memoryBackend } = await import("../../agent/lib/memory-store");
    const backend = memoryBackend();
    if (content) await backend.write({ key, expectedVersion: null, signal: this.signal,
      content: "<!-- eve-memory-file-v1 lastAllocatedIndex=0 -->\n0: " + content + "\n" });
    return backend.read({ key, signal: this.signal });
  }

  check(value: unknown, label: string, expected: unknown = true) {
    this.t.check(value, equals(expected)).label(label).gate();
  }
  async roomAuth(channel: string, root: string) {
    const { memberAuth } = await import("../../agent/lib/whatsapp-auth");
    const current = memberAuth("waka-slack", { orgId: this.org, userId: this.alice.user, memberId: this.alice.member },
      { slackTeamId: this.team, slackThreadId: channel + ":" + root, slackUserId: this.users.alice });
    return { current, initiator: current };
  }
  async cache(prefix: string, channel: string, root: string) {
    return (await this.sql<{ value: string }>("SELECT value FROM chat_state_cache WHERE key_prefix=$1 AND cache_key=$2 AND expires_at>now()",
      "openwaka:slack-" + prefix, [this.installation, channel, root].join(":")))[0]?.value;
  }
  async active() {
    return (await this.sql<{ value: string }>(`SELECT value FROM chat_state_cache WHERE key_prefix='openwaka:slack-active'
      AND starts_with(cache_key,$1) AND expires_at>now() ORDER BY updated_at DESC`, this.installation + ":")).map(row => JSON.parse(row.value) as Active);
  }
  async reminders() { return this.sql('SELECT id,title FROM reminder WHERE "organizationId"=$1', this.org); }
  async members() { return this.sql<{ id: string; userId: string }>('SELECT id,"userId" FROM member WHERE "organizationId"=$1', this.org); }
  async chats() { return this.sql<{ channelId: string; threadRootId: string }>('SELECT * FROM chat WHERE "organizationId"=$1', this.org); }

  hold() {
    this.pause = barrier();
    this.gates.add(this.pause);
    return this.pause;
  }
  async model(data: { prompt: Fields[]; tools?: Fields[] }, signal: AbortSignal, forward?: () => Promise<Response>) {
    const start = Date.now();
    const latest = JSON.stringify(data.prompt.filter(item => item.role === "user").at(-1));
    if (this.scriptedControl) forward = undefined;
    const scheduled = this.scheduled && latest.includes(this.scheduled.marker) ? this.scheduled : undefined;
    const active = scheduled ? { sessionId: await bounded(scheduled.sessionId, "schedule dispatch", this.signal),
      turnId: scheduled.turnId, userId: this.users.alice } : await until("active Slack session", async () => {
      const rows = await this.active();
      return rows.find(row => latest.includes(row.userId)) ?? (rows.length === 1 ? rows[0] : undefined);
    }, this.signal, 5000);
    // Local Slack sandboxes have no S3 mounts. Copy the same fixture bytes into
    // the matching Docker session only, before the first tool can start it.
    if (!this.models.some(m => m.active.sessionId === active.sessionId)) {
      for (const [path, content] of this.seeds) {
        const file = join(this.setup.blobs, "seed", active.sessionId, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content);
      }
    }
    const call: Model = { active, latest, input: JSON.stringify(data.prompt), tools: (data.tools ?? []).map(item => String(item.name)),
      live: !!forward, ms: 0, output: [] };
    const index = this.models.push(call) - 1;
    const pause = this.pause;
    this.pause = undefined;
    let res: Response;
    try { res = forward ? await forward() : scripted(this.script(call, index)); }
    finally { call.ms = Date.now() - start; }
    this.observers.push(observeResponse(res, call, start).catch(() => { if (!signal.aborted) this.errors.push("Unreadable provider response"); }));
    if (pause) await pause.hold(AbortSignal.any([signal, this.signal]));
    return res;
  }
  traces(call: Model) {
    return (this.setup.slack.telemetry as Trace[]).filter(row => row.sessionId === call.active.sessionId && row.turnId === call.active.turnId);
  }
  dispatchLabel?: string;
  async send(payload: Fields, retry = false) {
    const result = await dispatch(this.t, this.setup.slack.tasks, signed(payload), retry);
    if (this.dispatchLabel) this.check(result.status, this.dispatchLabel + " signed admission", 200);
    else await this.t.require(result.status, equals(200));
    return result;
  }
  async message(text: string, { actor = "alice", channel = this.rooms.room, thread, follow, files, ts = this.ts() }: Options = {}) {
    const dm = channel.startsWith("D"), mention = !dm && !follow;
    const msg: Message = { type: mention ? "app_mention" : "message", channel, ts, user: this.users[actor],
      channel_type: dm ? "im" : channel === this.rooms.private ? "group" : "channel",
      text: (mention ? "<@" + this.users.bot + "> " : "") + text, ...(thread && { thread_ts: thread }), ...(files && { files }) };
    this.messages.push(msg);
    const result = await this.send(envelope(this, msg));
    return { root: thread ?? ts, msg, tasks: result.tasks };
  }
  async echo(channel: string, root: string, text: string, ts = this.ts()) {
    const msg = { channel, thread_ts: root, text, ts, type: "message", user: this.users.bot, app_id: this.app, bot_id: this.users.bot };
    this.messages.push(msg);
    await this.send(envelope(this, msg));
    return msg;
  }
  async click(msg: Message, value: string, actor: Actor = "alice") {
    const select = nodes(msg.blocks).find(n => n.type === "static_select" || n.type === "radio_buttons");
    const option = (select?.options as Fields[] | undefined)?.find(o => o.value === value);
    const button = select && option ? { ...select, selected_option: option } : nodes(msg.blocks).find(row => row.type === "button" && (row.value === value || row.action_id === value));
    if (!button || ![...this.messages, ...this.ephemeral].includes(msg)) throw new Error("Missing current Slack button " + value);
    return this.send(action(this, msg, this.users[actor], button));
  }
  async settled(call: Model) {
    const trace = await until("turn settlement", () => this.traces(call).find(item => item.event === "waka.agent.turn"), this.signal, 100_000);
    await until("Slack renderer cleanup", async () => !(await this.active()).some(item => item.sessionId === call.active.sessionId && item.turnId === call.active.turnId), this.signal);
    await Promise.all(this.observers);
    return trace;
  }
  async steer(first: string, correction: string, options: Options, follow = true, actor = options.actor) {
    const gate = this.hold(), start = this.models.length, posts = this.accepted.length;
    const ts = this.ts(), root = options.thread ?? ts;
    const pending = this.message(first, { ...options, ts });
    try {
      await bounded(gate.entered, "first generation", this.signal, 60_000);
      this.check(!this.receipts.length && this.accepted.length === posts, "nothing sent before the correction");
      await this.message(correction, { ...options, actor, thread: root, follow });
    } finally { gate.release(); await pending; }
    const latest = await until("admitted correction", () => this.models.slice(start + 1).find(m => m.input.includes(correction)),
      this.signal, 60_000);
    this.check(latest.active.sessionId === this.models[start].active.sessionId &&
      latest.active.turnId === this.models[start].active.turnId, "correction reached the same active turn");
    const trace = await this.settled(latest);
    this.check(trace.outcome, "completed revised work", "completed");
    const session = this.sessions.get(latest.active.sessionId) ?? this.t.target.attach(latest.active.sessionId);
    this.sessions.set(session.id, session);
    const observed = await bounded(session.nextTurn(), "steered turn", this.signal);
    observed.succeeded();
    const answers = this.accepted.slice(posts);
    this.check(answers.every(p => p.thread_ts === root && p.channel === (options.channel ?? this.rooms.room)), "same destination");
    return { observed, answers, reply: visibleText(answers.at(-1)) };
  }
  async pending(tools: import("./observe").Tool[], options: Options = {}) {
    const before = this.models.length, start = this.accepted.length;
    this.script = (_, i) => i === before ? tools : "Request processed.";
    const { root } = await this.message("Please handle the release request.", options);
    const call = await until("initial approval model call", () => this.models[before], this.signal);
    const session = this.t.target.attach(call.active.sessionId);
    const turn = await bounded(session.nextTurn(), "request parked", this.signal, 12_000);
    const cards = await until("visible pending controls", () => {
      const messages = this.accepted.slice(start).filter(p => nodes(p.blocks).some(n => n.type === "button" || n.type === "static_select" || n.type === "radio_buttons"));
      return messages.length ? messages : undefined;
    }, this.signal, 5000);
    this.t.log(JSON.stringify({ status: turn.status, interactions: turn.interactions.map(i => i.request.kind),
      controls: cards.map(p => nodes(p.blocks).filter(n => n.type === "button").map(n => String(n.action_id).split(":")[0])) }));
    await this.t.require(turn.interactions.length > 0 && cards.length > 0 && turn.interactions.every(i => i.status === "open"), equals(true));
    this.check((await this.reminders()).length, "no execution before authorization", 0);
    return { root, call, session, cards };
  }
  async turn(text: string, options: Options = {}) {
    const index = this.models.length, start = this.accepted.length;
    const { root, tasks } = await this.message(text, options);
    await this.t.require(tasks > 0, equals(true));
    const call = await until("model request", () => this.models[index], this.signal);
    const trace = await this.settled(call);
    this.check(trace.outcome, "successful turn", "completed");
    const posts = this.accepted.slice(start);
    const session = this.sessions.get(call.active.sessionId) ?? this.t.target.attach(call.active.sessionId);
    this.sessions.set(session.id, session);
    const observed = await bounded(session.nextTurn(), "attached Slack stream", this.signal);
    observed.succeeded();
    return { call, observed, root, posts, reply: posts.map(visibleText).join("\n"), calls: this.models.slice(index) };
  }
}

export async function fixture(t: Context, mode: "live" | "protocol" | "billing", run: (f: Fixture) => Promise<void>) {
  if (process.env.WAKA_SLACK_EVALS !== "1") return t.skip("Requires WAKA_SLACK_EVALS=1");
  if (!t.context?.slack || t.context.slack.mode !== mode || t.target.kind !== "local")
    throw new Error("Requires local Slack " + mode + " mode");
  const f = new Fixture(t, t.context);
  const start = Date.now();
  await f.seed();
  try {
    await run(f);
    await until("all interactive renderers released", async () => !(await f.active()).length, f.signal, 10_000);
    if (mode === "live") await t.require(f.models.some(call => call.live && call.output.length > 0), equals(true));

    const visibleWrites = f.calls.filter(c => c.ok && /^(?:chat\.(?:post|update|startStream|appendStream|stopStream)|callback)/.test(c.op));
    const exposed = visibleWrites.filter(c => bareIds(c.fields).length);
    if (exposed.length) t.log(JSON.stringify({ bareIds: exposed.map(c => ({ op: c.op,
      text: bareIds(c.fields.text).length, blocks: bareIds(c.fields.blocks).length })) }));
    f.check(bareIds(visibleWrites.map(c => c.fields)), "no bare Slack identifiers", []);
    f.check([...f.errors, ...f.setup.slack.errors], "recognized fake traffic", []);
  } finally {
    for (const gate of f.gates) gate.release();
    await bounded(Promise.all(f.observers), "model observers", t.abortSignal, 10_000);
    t.log(JSON.stringify({ team: f.team, mode, model: process.env.WAKA_MODEL, ms: Date.now() - start, requests: usage(f.models),
      deliveries: f.accepted.map(m => ({ channel: m.channel, root: m.thread_ts, ts: m.ts, ephemeral: f.ephemeral.includes(m) })),
      wire: Object.fromEntries([...new Set(f.calls.map(c => c.op))].map(op => [op, f.count(op)])),
      receipts: f.receipts.map(c => [c.actionId, c.status]), errors: f.errors, traces: [...new Set(f.models.flatMap(call => f.traces(call)))] }));
    // The server may still render a parked card while closing the session.
    f.seeds.clear();
    f.files.clear();
    f.callbacks.clear();
  }
}
