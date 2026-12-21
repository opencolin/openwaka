import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { EveEvalConfigContext, EveEvalContext } from "eve/evals";
import { equals } from "eve/evals/expect";
import type config from "../evals.config";
import { Fixture } from "../slack/fixture";
import { barrier, bounded, scripted, type Tool } from "../slack/observe";
import type { Fields } from "../slack/assertions";

type Setup = Awaited<ReturnType<typeof import("../../../../scripts/e2e/user-case-evals.mjs").startUserCaseEvals>>;
type Context = EveEvalContext<EveEvalConfigContext<typeof config>>;
export type Actor = { orgId: string; userId: string; memberId: string };
export type Session = Awaited<ReturnType<typeof webSession>>;
export const id = () => String(randomUUID());
export const contains = (output: unknown, marker: string) => JSON.stringify(output)?.includes(marker) === true;

export async function webSession(actor: Actor, sessionId = id()) {
  const { memberAuth } = await import("../../agent/lib/whatsapp-auth");
  const { webThreadId } = await import("@waka/db");
  const current = memberAuth("waka-web", actor, { webThreadId: webThreadId(actor.memberId) });
  return { id: sessionId, auth: { current, initiator: current } };
}

export function companion<T>(path: string): T {
  const root = resolve("package.json");
  return createRequire(root)("tsx/cjs/api").require(path, root);
}

export async function cookieFor(actor: Pick<Actor, "userId"> & Partial<Pick<Actor, "orgId">>) {
  const { getAuth } = companion<typeof import("../../lib/auth/auth")>("./lib/auth/auth.ts");
  const ctx = await (await getAuth()).$context;
  const session = await ctx.internalAdapter.createSession(actor.userId);
  if (actor.orgId) await ctx.internalAdapter.updateSession(session.token, { activeOrganizationId: actor.orgId });
  const { serializeSignedCookie } = createRequire(createRequire(resolve("package.json")).resolve("better-auth"))("better-call");
  return await serializeSignedCookie(ctx.authCookies.sessionToken.name, session.token, ctx.secret) as string;
}

export class Case {
  readonly signal: AbortSignal;
  readonly gates = new Set<ReturnType<typeof barrier>>();
  readonly sessions = new Map<string, ReturnType<Context["target"]["attach"]>>();
  readonly models: string[] = [];
  readonly markers = new Set<string>();
  readonly key = id();
  readonly token = id();
  readonly files = new Map();
  readonly ownsPath = () => false;
  readonly ownsPrompt = (prompt: string) => [...this.markers].some(key => prompt.includes(key));
  script: (prompt: string, index: number, data: Fields) => string | Tool[] | Promise<string | Tool[]> = () => "Done.";
  constructor(readonly t: Context, readonly setup: Setup) {
    this.signal = t.abortSignal;
    this.markers.add(this.key);
    setup.slack.cases.set(this.token, this);
  }
  async model(data: Fields, signal: AbortSignal, live?: () => Promise<Response>) {
    const prompt = JSON.stringify(data.prompt);
    const index = this.models.push(prompt) - 1;
    if (live) return live();
    const reply = await this.script(prompt, index, data);
    signal.throwIfAborted();
    return scripted(reply);
  }
  gate() {
    const gate = barrier();
    this.gates.add(gate);
    return gate;
  }
  check(value: unknown, label: string, expected: unknown = true) {
    this.t.check(value, equals(expected)).label(label).gate();
  }
  async sql<T = Fields>(query: string, ...values: unknown[]): Promise<T[]> {
    return (await this.setup.pool.query(query, values)).rows;
  }
  async member() {
    const { headers } = await this.setup.member({}, { locale: "en" });
    const [actor] = await this.sql<Actor>('SELECT id AS "memberId","organizationId" AS "orgId","userId" FROM member WHERE id=$1',
      headers["x-waka-eval-member"]);
    await this.sql('UPDATE "user" SET "emailVerified"=true WHERE id=$1', actor.userId);
    return actor;
  }
  async teammate(orgId: string, role = "member", user?: string) {
    const userId = user ?? id(), memberId = id();
    if (!user) await this.sql(`INSERT INTO "user"(id,name,email,"emailVerified",locale,"updatedAt") VALUES ($1,'Peer',$2,true,'en',now())`,
      userId, userId + "@example.test");
    await this.sql('INSERT INTO member(id,"organizationId","userId",role) VALUES ($1,$2,$3,$4)', memberId, orgId, userId, role);
    return { orgId, userId, memberId };
  }
  async slack() {
    const f = new Fixture(this.t, this.setup);
    await f.seed();
    return f;
  }
  async web(actor: Actor) {
    return new Web(this, actor, await cookieFor(actor));
  }
  async webhook(path: string, body: string, headers: Record<string, string>) {
    const nonce = id(), tasks: Promise<unknown>[] = [];
    this.setup.slack.tasks.set(nonce, tasks);
    try {
      const r = await this.t.target.fetch("/eve/v1/" + path, { method: "POST", signal: this.signal, body,
        headers: { "content-type": "application/json", "x-eval-dispatch": nonce, ...headers } });
      await r.text();
      await bounded(Promise.all(tasks), path + " dispatch", this.signal, this.setup.userCases.mode === "live" ? 170_000 : 45_000);
      return r.status;
    } finally { this.setup.slack.tasks.delete(nonce); }
  }
}

export class Web {
  constructor(readonly f: Case, readonly actor: Actor, readonly cookie: string) {}
  request(path: string, init: RequestInit = {}, cookie = this.cookie) {
    return this.f.t.target.fetch("/eve/v1/web" + path, {
      ...init, signal: this.f.signal, headers: { cookie, origin: this.f.setup.slack.origin, ...init.headers },
    });
  }
  async history(message = "") {
    const r = await this.request("?watch=" + message);
    if (!r.ok) throw new Error("History HTTP " + r.status);
    return await r.json() as { messages: Fields[]; pending: string[]; handled: string[] };
  }
  send(text: string, metadata: Fields = {}, files: Fields[] = [], messageId = id(), cookie = this.cookie) {
    const messages = [{ id: messageId, role: "user", metadata, parts: [{ type: "text", text }, ...files] }];
    return bounded(this.request("", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "chat", messages }) }, cookie).then(async r => ({ status: r.status, text: await r.text(), messageId })),
      "Web SSE to EOF", this.f.signal, this.f.setup.userCases.mode === "live" ? 170_000 : 45_000);
  }
  async active() {
    const { webThreadId } = await import("@waka/db");
    const [r] = await this.f.sql<{ value: string }>("SELECT value FROM chat_state_cache WHERE key_prefix='web' AND cache_key=$1",
      "active:" + webThreadId(this.actor.memberId));
    if (!r) throw new Error("Missing consumed Web delivery");
    return JSON.parse(r.value) as { sessionId: string; turnId: string; receipts: string[] };
  }
  async park(tools: Tool[], label: string) {
    const start = this.f.models.length;
    this.f.script = (_, index) => index === start ? tools : "Done.";
    const result = await this.send(label + " " + this.f.key);
    this.f.check(result.status, label + " Web accepted", 200);
    const { sessionId } = await this.active();
    const session = this.f.sessions.get(sessionId) ?? this.f.t.target.attach(sessionId);
    this.f.sessions.set(sessionId, session);
    const turn = await bounded(session.nextTurn(), label + " pending interaction", this.f.signal);
    const pending = turn.interactions.find(i => i.status === "open");
    if (!pending) throw new Error("Missing approval at " + label + " (" + turn.toolCalls.map(c => c.status) + ")");
    return { session, turn, pending, request: { prompt: pending.request.prompt ?? "", interactionId: pending.interactionId } };
  }
}

export async function protocol(t: Context, run: (f: Case) => Promise<void>, credit = false) {
  if (process.env.WAKA_USER_CASE_EVALS !== "1") return t.skip("Requires local user cases");
  if (t.target.kind !== "local" || !t.context || !t.context.userCases ||
      t.context.userCases.mode !== "protocol" || t.context.userCases.credit !== credit)
    throw new Error("Wrong local user-case target, mode or billing group");
  const f = new Case(t, { ...t.context, userCases: t.context.userCases });
  try {
    await run(f);
    f.check(f.setup.userCases.counters.external, "no external fetch", 0);
    f.check(f.setup.userCases.counters.liveModels, "no live inference", 0);
    f.check(f.setup.slack.errors, "only recognized local traffic", []);
    t.succeeded().label("Eve run succeeded");
  } finally {
    for (const gate of f.gates) gate.release();
    f.setup.slack.cases.delete(f.token);
  }
}

type DirectSession = Session & { turn: { id: string; sequence: number } };

function directTurn(session: Session) {
  const eve = createRequire(createRequire(resolve("package.json")).resolve("eve/channels/slack"));
  const { ContextContainer, contextStorage } = eve("#context/container.js");
  const { SessionKey } = eve("#context/keys.js");
  const { emptySessionView } = eve("#protocol/session-projection/fold.js");
  const current = { ...session, turn: { id: id(), sequence: 1 } };
  const context = new ContextContainer();
  context.set(SessionKey, current);
  return <T>(run: (view: unknown, current: DirectSession) => T): T =>
    contextStorage.run(context, () => run(emptySessionView(), current));
}

// One fixture session represents one simulated turn. Its direct calls share Eve's tool state.
const directTurns = new WeakMap<Session, ReturnType<typeof directTurn>>();

export function inSession<T>(session: Session, run: (view: unknown, current: DirectSession) => T): T {
  let enter = directTurns.get(session);
  if (!enter) {
    enter = directTurn(session);
    directTurns.set(session, enter);
  }
  return enter(run);
}
