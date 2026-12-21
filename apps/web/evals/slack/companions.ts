import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { Fixture } from "./fixture";
import { envelope, signed } from "./events";
import { barrier, bounded, type Tool } from "./observe";
import type { Fields } from "./assertions";

// Deterministic companions exercise production hooks at interleavings that
// cannot reliably be forced through a live provider's timing.
export async function checkInterruptedText(f: Fixture) {
  const { default: slack } = await import("../../agent/channels/slack");
  const adapter = Reflect.get(slack, "adapter");
  const eve = createRequire(createRequire(resolve("package.json")).resolve("eve/channels/slack"));
  const { ContextContainer, contextStorage } = eve("#context/container.js");
  const { SessionKey } = eve("#context/keys.js");
  const { emptySessionView } = eve("#protocol/session-projection/fold.js");
  const channelId = f.rooms.dm, threadTs = f.ts();
  const auth = { authenticator: "waka-slack", principalType: "user", principalId: f.alice.user,
    attributes: { orgId: f.org, userId: f.alice.user, memberId: f.alice.member, slackUserId: f.users.alice,
      slackTeamId: f.team, slackThreadId: channelId + ":" + threadTs } };
  const session = { id: randomUUID(), auth: { current: auth, initiator: auth }, turn: { id: "turn-1" } };
  const context = new ContextContainer();
  context.set(SessionKey, session);
  const posts: unknown[] = [];
  const ctx = { session, view: emptySessionView(),
    state: { channelId, threadTs, installationTeamId: f.team, triggeringUserId: f.users.alice, postedInThread: true },
    slack: { channelId, threadTs, teamId: f.team, request: async () => ({ ok: true }) },
    thread: { async post(input: unknown) { posts.push(input); return { id: "m1" }; }, async startTyping() {} } };
  for (const interrupted of [true, false]) {
    await contextStorage.run(context, () => adapter["content.completed"]({
      type: "content.completed", data: { kind: "text", phase: "reply", runId: "r1", value: "Partial answer", interrupted },
      scope: { turnId: "turn-1" },
    }, ctx));
    f.check(posts.length, interrupted ? "suppressed cut-off text" : "complete text renders", interrupted ? 0 : 1);
  }
}

// Eve resolves file stubs after followThread reads the session and before adapter delivery.
// Pause there until the first generation opens its real card.
export async function checkLateOpen(f: Fixture, tools: Tool[], actor: "alice" | "bob", texts: string[]) {
  const ts = f.ts(), generation = f.hold();
  const pending = f.pending(tools, { actor, ts });
  const replies: Promise<unknown>[] = [];
  const gates = texts.map(() => barrier());
  try {
    await bounded(generation.entered, "generation before the card opens", f.signal);
    for (const [index, text] of texts.entries()) {
      const file = f.file(f.rooms.room, "note.txt", "text/plain", Buffer.from("Draft"));
      const gate = gates[index];
      f.before = async (op, fields) => {
        if (op === "files.info" && fields.file === file.id) await gate.hold(f.signal);
      };
      replies.push(f.message(text, { actor, thread: ts, follow: true, files: [{ id: file.id }] }));
      await bounded(gate.entered, "follow-up passed the webhook before the card opened", f.signal, 5_000);
    }
    generation.release();
    return await pending;
  } finally {
    f.before = undefined;
    generation.release();
    for (const gate of gates) gate.release();
    await Promise.all(replies);
  }
}

export async function checkBeforeFirstPost(f: Fixture) {
  const { default: slack } = await import("../../agent/channels/slack");
  const { recordWakaSlackPost } = await import("../../agent/lib/slack-thread-cache");
  const route = slack.routes.find(r => r.transport !== "websocket" && r.method === "POST");
  if (!route || route.transport === "websocket") throw new Error("No Slack POST route");
  const handler = route.handler;
  const channel = f.rooms.private, thread = f.ts(5000);
  const work: Promise<unknown>[] = [], sends: unknown[] = [];
  let stream: Fields[] | undefined = undefined, landPost = false;
  const args = {
    waitUntil: (promise: Promise<unknown>) => work.push(promise),
    from: () => ({ send: async (message: unknown) => { sends.push(message); } }),
    resolveSession: async () => stream ? { async *stream() {
      yield* stream ?? [];
      if (landPost) await recordWakaSlackPost(f.installation, channel, thread, f.ts());
    } } : undefined,
  } as unknown as Parameters<typeof route.handler>[1];
  async function deliver(mention = false, user = f.users.alice) {
    const payload = envelope(f, { type: mention ? "app_mention" : "message", channel, channel_type: "channel",
      user, text: mention ? "<@" + f.users.bot + "> Prepare brief" : "Extra detail",
      ts: mention ? thread : f.ts(), ...(!mention && { thread_ts: thread }) });
    const response = await handler(new Request(f.origin + "/eve/v1/slack", { method: "POST", ...signed(payload) }), args);
    await Promise.all(work.splice(0));
    f.check(response.status, "signed admission companion", 200);
  }
  await deliver(true);
  await deliver();
  f.check(sends.length, "mention alone does not start a second session", 1);
  stream = [];
  await deliver();
  f.check(sends.length, "existing empty stream accepts a detail", 2);
  stream.push({ type: "turn.started", data: { turnId: "current", cause: { deliveryId: "first" } } });
  await deliver(false, f.users.bob);
  f.check(sends.length, "another member can steer before the first reply", 3);
  stream.push({ type: "turn.settled", data: { turnId: "current" } });
  await deliver();
  f.check(sends.length, "idle session rejects a detail", 3);
  landPost = true;
  await deliver();
  f.check(sends.length, "first post during lookup reopens follow", 4);
}

export async function checkHistoryLimits(f: Fixture) {
  const { slackHistoryInput, historyLimits } = await import("../../agent/lib/slack-channel-history");
  const { slackConnectionForTeam } = await import("../../lib/slack-connection");
  const { requestSlack } = await import("../../agent/lib/slack-webhook");
  const source = await slackConnectionForTeam(f.team);
  if (!source) throw new Error("Missing history connection");
  // The unlisted cohort runs in isolation in agent/lib/slack-unlisted.test.ts.
  f.check(historyLimits.defaultLimit === 20 && slackHistoryInput.safeParse({ limit: 50 }).success &&
    !slackHistoryInput.safeParse({ limit: 51 }).success, "listed history range");
  const channel = f.rooms.private, ts = f.ts(120_000);
  f.messages.push({ channel, ts, user: f.users.bob, text: "Root" });
  for (let i = 0; i < 55; i++) f.messages.push({ channel, ts: f.ts(90_000 - i * 500), thread_ts: ts, user: f.users.bob, text: "Row " + i });
  const gate = barrier();
  f.before = async op => { if (op === "conversations.replies") await gate.hold(f.signal); };
  const read = (limit: number) => requestSlack(source, "conversations.replies", { channel, ts, limit });
  const small = read(20);
  try {
    await bounded(gate.entered, "first cold history request", f.signal, 2500);
    const large = read(50);
    await new Promise<void>(resolve => setImmediate(resolve));
    gate.release();
    const pages = await Promise.all([small, large]);
    f.check(pages.map(page => Array.isArray(page.messages) ? page.messages.length : 0), "N3 cold requests honor independent limits", [20, 50]);
  } finally { gate.release(); f.before = undefined; }
}
