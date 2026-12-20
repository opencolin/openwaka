import { db, imessageMemberOf, startImessageBinding, tables } from "@waka/db";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { createHash, createHmac, randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { setImmediate as nextTick } from "node:timers/promises";

import { captureEvents } from "../../lib/event-log-fixture";
import { linkedWelcome } from "./chat-link-copy";

const PROJECT = "pho_prj_0000000000000000000000c0de";
const KEY = "pho_sk_photon-channel-test";
const SECRET = `whsec_${Buffer.from("photon-channel-test-secret").toString("base64")}`;
// The Agent User that receives the project's messages, and that Waka replies as.
const AGENT = "pho_usr_0000000000000000000000agnt";
// A dedicated line of this test's own, so the other iMessage tests' chat state stays apart.
const LINE = "+14155550142";
// The number Photon lends a project on a shared line.
const SHARED = "+14155550188";

// A stand-in for Photon's API. It records every request, checks the API key and serves the files members send.
type Recorded = { method: string; path: string; authorization?: string; version?: string; idempotencyKey?: string; body?: unknown };
const requests: Recorded[] = [];
const api = { readStatus: 204, project: null as { status: number; body: unknown } | null };
const served = new Map<string, { contentType: string; filename: string; bytes: string }>();
const uploads: { id: string; contentType?: string; filename?: string; bytes: string }[] = [];

/** The JSON part and the bytes of a file upload (multipart/related: the file's description, then its bytes). */
function uploaded(raw: Buffer, contentType: string) {
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1] ?? "";
  const [, description = "", bytes = ""] = raw.toString("latin1").split(`--${boundary}`).map((part) => part.slice(part.indexOf("\r\n\r\n") + 4, -2));
  return { ...(JSON.parse(description) as { contentType?: string; filename?: string }), bytes: Buffer.from(bytes, "latin1").toString() };
}

const photon = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks);
  const path = request.url ?? "";
  const contentType = request.headers["content-type"] ?? "";
  requests.push({
    method: request.method ?? "", path, authorization: request.headers.authorization,
    version: request.headers["photon-version"] as string | undefined, idempotencyKey: request.headers["idempotency-key"] as string | undefined,
    body: contentType.startsWith("application/json") && raw.length ? JSON.parse(raw.toString()) : undefined,
  });
  const reply = (status: number, body?: unknown) => {
    response.statusCode = status;
    if (body === undefined) return response.end();
    response.setHeader("content-type", status >= 400 ? "application/problem+json" : "application/json");
    response.end(JSON.stringify(body));
  };
  const problem = (status: number, code: string) => reply(status, { type: "about:blank", title: code, status, code });
  if (request.headers.authorization !== `Bearer ${KEY}`) return problem(401, "UNAUTHENTICATED");
  const project = `/v1/projects/${PROJECT}`;
  const stamps = { projectId: PROJECT, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  if (request.method === "GET" && path === project) {
    return reply(api.project?.status ?? 200, api.project?.body ?? { ...stamps, name: "Waka", slug: "waka", organizationId: "pho_org_1", deletedAt: null, managedBy: null });
  }
  const rest = path.startsWith(`${project}/`) ? path.slice(project.length) : "";
  if (request.method === "POST" && rest === "/messages") {
    const { spaceId, senderId, content } = requests.at(-1)!.body as { spaceId: string; senderId: string; content: object };
    return reply(202, {
      ...stamps, id: photonId("msg"), platform: "imessage", status: "accepted", content, deletedAt: null, timestamps: {}, metadata: {},
      sentBy: { id: senderId, kind: "agent", platform: "imessage", projectId: PROJECT, details: {}, metadata: {} },
      space: { id: spaceId, kind: "direct", platform: "imessage", participantIds: [], projectId: PROJECT, details: {}, metadata: {} },
    });
  }
  if (request.method === "POST" && /^\/spaces\/[^/]+\/read$/.test(rest)) return api.readStatus < 300 ? reply(api.readStatus) : problem(api.readStatus, "INTERNAL");
  if (request.method === "POST" && rest === "/attachments") {
    const file = { id: photonId("att"), ...uploaded(raw, contentType) };
    uploads.push(file);
    return reply(201, { ...stamps, id: file.id, contentType: file.contentType, filename: file.filename, sizeBytes: Buffer.byteLength(file.bytes) });
  }
  const [, attachmentId = "", content] = /^\/attachments\/([^/]+)(\/content)?$/.exec(rest) ?? [];
  const file = request.method === "GET" ? served.get(attachmentId) : undefined;
  if (!file) return problem(404, "NOT_FOUND");
  if (content) return response.writeHead(200, { "content-type": file.contentType }).end(file.bytes);
  return reply(200, { ...stamps, id: attachmentId, contentType: file.contentType, filename: file.filename, sizeBytes: Buffer.byteLength(file.bytes) });
});

// tsx loads the channel as CommonJS. Chat SDK and the Photon adapter expose only their import condition.
const hook = registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
      return next(specifier, { ...context, conditions: [...context.conditions, "import"] });
    }
  },
});

const tag = randomUUID().slice(0, 8);
const orgId = randomUUID();
const userId = randomUUID();
const memberId = randomUUID();
const savedEnv = { ...process.env };
const apiUrl = () => `http://127.0.0.1:${(photon.address() as AddressInfo).port}`;

function photonEnv(over: Record<string, string> = {}) {
  process.env = {
    ...savedEnv, BETTER_AUTH_URL: "https://waka.example",
    LINQ_API_KEY: "", LINQ_WEBHOOK_SECRET: "", LINQ_PHONE_NUMBER: "",
    PHOTON_PROJECT_ID: PROJECT, PHOTON_API_KEY: KEY, PHOTON_WEBHOOK_SECRET: SECRET, PHOTON_PHONE_NUMBER: LINE, PHOTON_API_BASE_URL: apiUrl(),
    // What the adapter falls back to for an option Waka leaves out: nothing listens there.
    PHOTON_API_URL: "http://127.0.0.1:9",
    ...over,
  };
}

const photonId = (kind: string) => `pho_${kind}_${randomUUID().replaceAll("-", "")}`;
/** A Photon ID that stays the same for the same parts, as a sender's User and Space do. */
const stableId = (kind: string, ...parts: string[]) => `pho_${kind}_${createHash("sha256").update(parts.join(" ")).digest("hex").slice(0, 26)}`;
const spaceOf = (handle: string, platform = "imessage") => stableId("spc", platform, handle);
const threadOf = (handle: string) => `photon:${spaceOf(handle)}:${AGENT}:direct`;
const newHandle = () => `+1415${randomInt(1_000_000, 10_000_000)}`;

/** `transport` is how the message travelled; null leaves it out. */
type Received = {
  platform?: string;
  transport?: string | null;
  projectId?: string;
  kind?: string;
  line?: string;
  spaceId?: string;
  content?: object;
  participantIds?: string[];
  parentMessageId?: string;
};

/** A signed webhook's event, shaped as Photon sends a received message (see photon2-sample.json in the PR notes). */
function received(handle: string, text: string, over: Received = {}) {
  const platform = over.platform ?? "imessage";
  const at = new Date().toISOString();
  const sender = { id: stableId("usr", platform, handle), kind: "human", handle, platform, details: {}, metadata: {}, projectId: PROJECT };
  const agent = { id: AGENT, kind: "agent", handle: over.line ?? LINE, platform, details: { type: over.line === SHARED ? "shared" : "dedicated" }, metadata: {}, projectId: PROJECT };
  const object = {
    id: photonId("msg"), platform, projectId: over.projectId ?? PROJECT, status: "received", content: over.content ?? { type: "text", format: "plain", text },
    ...(over.parentMessageId ? { parentMessageId: over.parentMessageId } : {}),
    createdAt: at, updatedAt: at, deletedAt: null, timestamps: { receivedAt: at }, metadata: over.transport === null ? {} : { transport: over.transport ?? platform },
    sentBy: sender, receivedBy: agent,
    space: {
      id: over.spaceId ?? spaceOf(handle, platform),
      kind: over.kind ?? "direct",
      platform,
      details: {},
      metadata: {},
      participantIds: over.participantIds ?? [sender.id, AGENT],
      projectId: PROJECT,
    },
  };
  return { id: photonId("evt"), type: "message.received", apiVersion: "2026-07-01", source: `${platform}.photon`, timestamp: at, data: { projectId: PROJECT, object } };
}

function spaceUpdated(spaceId: string, participantIds: string[]) {
  const at = new Date().toISOString();
  return {
    id: photonId("evt"),
    type: "space.updated",
    apiVersion: "2026-07-01",
    source: "imessage.photon",
    timestamp: at,
    data: {
      projectId: PROJECT,
      object: { id: spaceId, projectId: PROJECT, platform: "imessage", kind: "group", participantIds, details: {}, metadata: {} },
    },
  };
}

/** A send that Photon reports as failed: the Agent User sent it, and nobody received it. */
function failed(platform = "imessage") {
  const event = received(newHandle(), "Your report is ready.", { platform });
  const { receivedBy, ...message } = event.data.object;
  const failure = { type: "https://photon.codes/docs/problems/recipient-unreachable", title: "Recipient Unreachable", status: 422, code: "RECIPIENT_UNREACHABLE" };
  return { ...event, type: "message.failed", data: { ...event.data, object: { ...message, status: "failed", sentBy: receivedBy, failure } } };
}

/** Standard Webhooks, as Photon signs: `id` other than the event's makes a signature that holds for another event. */
function signed(event: { id: string }, options: { secret?: string; timestamp?: number; id?: string; unsigned?: boolean; body?: string } = {}) {
  const body = options.body ?? JSON.stringify(event);
  const id = options.id ?? event.id;
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const key = Buffer.from((options.secret ?? SECRET).slice("whsec_".length), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (!options.unsigned) Object.assign(headers, { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` });
  return new Request("https://waka.example/eve/v1/imessage", { method: "POST", body, headers });
}

type Sent = { address: string; message: unknown; options: { idempotencyKey?: string; state?: unknown; auth?: { authenticator: string; attributes: Record<string, unknown> } } };
const turns: Sent[] = [];
const bridges = new Set<{ state: { disconnect(): Promise<void> } }>();

/** Delivers one webhook and waits for the work Chat SDK does after it answers. */
async function deliver(request: Request) {
  const { channel, configuredImessage } = await import("../channels/imessage");
  const active = await configuredImessage();
  if (active) bridges.add(active);
  const route = channel.routes.find((candidate) => candidate.method === "POST");
  assert.ok(route && route.transport !== "websocket");
  const tasks: Promise<unknown>[] = [];
  const from = (address: string) => ({
    send: async (message: unknown, options: Sent["options"]) => { turns.push({ address, message, options }); },
    respond: async () => undefined,
  });
  const response = await route.handler(request, { from, waitUntil: (task: Promise<unknown>) => { tasks.push(task); } } as never);
  await Promise.all(tasks);
  return response;
}

/** The messages Waka sent through the stand-in since request `start`, typing indicators left out. */
function sentSince(start: number) {
  return requests.slice(start)
    .filter((request) => request.method === "POST" && request.path === `/v1/projects/${PROJECT}/messages`)
    .map((request) => request.body as { spaceId: string; senderId: string; content: { type: string; text?: string; attachmentId?: string } })
    .filter((message) => message.content.type !== "typing");
}
const textsSince = (start: number) => sentSince(start).map(({ spaceId, senderId, content }) => ({ spaceId, senderId, text: content.text }));

/** Links `handle` to the test member over iMessage the way a member does: the code, then YES. */
async function link(handle: string, line = LINE) {
  const { code } = await startImessageBinding(memberId);
  await deliver(signed(received(handle, code, { line })));
  await deliver(signed(received(handle, "YES", { line })));
  assert.equal((await imessageMemberOf(handle))?.memberId, memberId);
}

/** Channel health over the iMessage variables only, so no other configured channel is probed. */
async function channelHealth() {
  const { checkChannelHealth } = await import("./channel-health");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(LINQ|PHOTON)_/.test(name))) as NodeJS.ProcessEnv;
  const events: Record<string, unknown>[] = [];
  await checkChannelHealth({ env, slackConnections: async () => [], log: (attributes) => events.push(attributes) });
  return events;
}

before(async () => {
  await new Promise<void>((resolve) => photon.listen(0, "127.0.0.1", resolve));
  await db.insert(tables.user).values({ id: userId, name: "Ana", email: `${userId}@example.com`, emailVerified: true });
  await db.insert(tables.organization).values({ id: orgId, name: "Corner Shop", slug: `photon2-channel-${tag}` });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "member" });
});

after(async () => {
  hook.deregister();
  process.env = savedEnv;
  for (const bridge of bridges) await bridge.state.disconnect().catch(() => undefined);
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId));
  await db.delete(tables.user).where(eq(tables.user.id, userId));
  for (const prefix of [`imessage:${LINE}`, `imessage:${PROJECT}`]) {
    await db.execute(sql`DELETE FROM chat_state_lists WHERE key_prefix = ${prefix}`);
    await db.execute(sql`DELETE FROM chat_state_cache WHERE key_prefix = ${prefix}`);
    await db.execute(sql`DELETE FROM chat_state_subscriptions WHERE key_prefix = ${prefix}`);
  }
  await db.$client.end();
  await new Promise((resolve) => photon.close(resolve));
});

describe("imessage channel through Photon", { concurrency: 1 }, () => {
  it("answers 503 and reports provider_conflict while Linq and Photon are both configured", async () => {
    photonEnv({ LINQ_API_KEY: "linq-key" });
    assert.equal((await deliver(signed(received(newHandle(), "hello")))).status, 503);
    assert.deepEqual(await channelHealth(), [{ platform: "imessage", ok: false, reason: "provider_conflict" }]);
    assert.equal(requests.length, 0);
  });

  it("rejects unsigned, forged and stale webhooks and a signature for another event, without calling Photon", async () => {
    photonEnv();
    const event = received(newHandle(), "hello");
    assert.equal((await deliver(signed(event, { unsigned: true }))).status, 401);
    assert.equal((await deliver(signed(event, { secret: `whsec_${Buffer.from("another secret").toString("base64")}` }))).status, 401);
    assert.equal((await deliver(signed(event, { timestamp: Math.floor(Date.now() / 1000) - 301 }))).status, 401);
    assert.equal((await deliver(signed(event, { id: photonId("evt") }))).status, 401);
    assert.deepEqual({ requests: requests.length, turns: turns.length }, { requests: 0, turns: 0 });
  });

  it("asks a code's sender to confirm, then links their iMessage chat under the project ID on a shared line", async () => {
    photonEnv({ PHOTON_PHONE_NUMBER: "" });
    const handle = newHandle();
    const start = requests.length;
    const { code } = await startImessageBinding(memberId);
    await deliver(signed(received(handle, `Link me to Waka: ${code}`, { line: SHARED })));
    assert.equal(await imessageMemberOf(handle), null);
    await deliver(signed(received(handle, "YES", { line: SHARED })));
    const row = await db.query.imessageBinding.findFirst({ where: { memberId } });
    assert.deepEqual(row && { handle: row.handle, threadId: row.threadId, line: row.line }, { handle, threadId: threadOf(handle), line: PROJECT });
    // Both replies went to the sender's Space, from the Agent User that received the messages.
    assert.deepEqual(textsSince(start), [
      { spaceId: spaceOf(handle), senderId: AGENT, text: "Link this number to Waka for Corner Shop? Reply YES to link it, or NO to cancel." },
      { spaceId: spaceOf(handle), senderId: AGENT, text: linkedWelcome.en("Corner Shop") },
    ]);
    assert.equal(turns.length, 0);
  });

  it("links under the number with PHOTON_PHONE_NUMBER, then starts turns as the member", async () => {
    photonEnv();
    const handle = newHandle();
    const start = requests.length;
    await link(handle);
    const row = await db.query.imessageBinding.findFirst({ where: { memberId } });
    assert.deepEqual(row && { handle: row.handle, threadId: row.threadId, line: row.line }, { handle, threadId: threadOf(handle), line: LINE });
    assert.equal(textsSince(start).length, 2);

    const event = received(handle, "What is on today?");
    await deliver(signed(event));
    assert.equal(turns.length, 1);
    const [turn] = turns as [Sent];
    assert.equal(turn.address, JSON.stringify([threadOf(handle), memberId]));
    assert.equal(turn.options.idempotencyKey, event.data.object.id);
    assert.equal(turn.options.auth?.authenticator, "waka-imessage");
    assert.deepEqual(turn.options.auth?.attributes, { imessageHandle: handle, imessageThreadId: threadOf(handle), orgId, userId, memberId });
    // Every call used the project's key and API version; each send carried an idempotency key of its own.
    const calls = requests.slice(start);
    assert.ok(calls.every((call) => call.authorization === `Bearer ${KEY}` && call.version === "2026-07-01"));
    const keys = calls.filter((call) => call.method === "POST").map((call) => call.idempotencyKey);
    assert.ok(keys.every(Boolean));
    assert.equal(new Set(keys).size, keys.length);
  });

  it("never lets a group message, or one over SMS, RCS or WhatsApp, from a linked member's number act as the member", async (t) => {
    photonEnv();
    const warn = t.mock.method(console, "warn", () => undefined);
    const handle = newHandle();
    await link(handle);
    const linked = await db.query.imessageBinding.findFirst({ where: { memberId } });
    const start = { requests: requests.length, turns: turns.length };
    const group = stableId("spc", "imessage", "group", tag);
    assert.equal((await deliver(signed(received(handle, "What is on today?", { kind: "group", spaceId: group })))).status, 200);
    // SMS is a platform of its own, or reaches the iMessage number itself, where only the transport tells it apart.
    const others: Received[] = [{ platform: "sms" }, { platform: "whatsapp" }, { transport: "sms" }, { transport: "rcs" }, { transport: null }];
    for (const over of others) {
      assert.equal((await deliver(signed(received(handle, "What is on today?", over)))).status, 200);
    }
    // A new code and YES over SMS do not link the SMS chat either.
    const { code } = await startImessageBinding(memberId);
    for (const over of [{ platform: "sms" }, { transport: "sms" }] as Received[]) {
      assert.equal((await deliver(signed(received(handle, code, over)))).status, 200);
      assert.equal((await deliver(signed(received(handle, "YES", over)))).status, 200);
    }
    assert.deepEqual({ requests: requests.length, turns: turns.length }, start);
    const row = await db.query.imessageBinding.findFirst({ where: { memberId } });
    assert.deepEqual(row && { handle: row.handle, threadId: row.threadId, line: row.line }, { handle, threadId: linked?.threadId, line: LINE });
    assert.ok(row?.codeHash, "the code was not used");
    // Only a text to the iMessage number itself is logged: an admin would otherwise not know why it got no reply.
    const ignored = warn.mock.calls.map(({ arguments: [text, detail] }) => text === "Ignored a Photon message that did not come over iMessage" && (detail as { transport: string }).transport);
    assert.deepEqual(ignored, ["sms", "rcs", "unknown", "sms", "sms"]);
  });

  it("handles addressed iMessage group chats on Photon, blocks SMS/RCS group turns, and enforces space.updated join holds", async (t) => {
    photonEnv();
    t.mock.method(console, "warn", () => undefined);
    const handle = newHandle();
    await link(handle);
    const senderId = stableId("usr", "imessage", handle);
    const groupSpace = stableId("spc", "imessage", "group-active", tag);
    const groupThread = `photon:${groupSpace}:${AGENT}:group`;
    const startTurns = turns.length;

    // SMS/RCS group messages are still ignored even when addressing Waka.
    assert.equal((await deliver(signed(received(handle, "Waka, hello", { kind: "group", spaceId: groupSpace, transport: "sms" })))).status, 200);
    assert.equal(turns.length, startTurns);

    // A new group starts in group-only mode: the first addressed message runs in the isolated external session.
    const ids = { kind: "group", spaceId: groupSpace, participantIds: [senderId, AGENT] };
    assert.equal((await deliver(signed(received(handle, "Waka, check sales", ids)))).status, 200);
    assert.equal(turns.length, startTurns + 1);
    assert.equal(turns.at(-1)!.address, JSON.stringify([groupThread, orgId, "group", "external"]));
    assert.equal(turns.at(-1)!.options.auth?.attributes.imessageGroupTrusted, "false");

    // A linked member trusts the group; the command itself starts no turn.
    assert.equal((await deliver(signed(received(handle, "Waka, trust this group", ids)))).status, 200);
    assert.equal(turns.length, startTurns + 1);

    // The next addressed message starts a trusted group turn.
    assert.equal((await deliver(signed(received(handle, "Waka, check sales again", ids)))).status, 200);
    assert.equal(turns.length, startTurns + 2);
    const turn = turns.at(-1)!;
    assert.equal(turn.address, JSON.stringify([groupThread, orgId, "group"]));
    assert.equal(turn.options.auth?.attributes.imessageChatType, "group");
    assert.equal(turn.options.auth?.attributes.imessageGroupTrusted, "true");

    // Adding a new participant via space.updated posts the join-hold warning and pauses trust.
    const beforeHoldRequests = requests.length;
    assert.equal((await deliver(signed(spaceUpdated(groupSpace, [senderId, "pho_usr_newcomer", AGENT])))).status, 200);
    const holdSend = requests.slice(beforeHoldRequests).find((req) => req.method === "POST" && req.path.endsWith("/messages"));
    assert.ok(holdSend, "expected join-hold warning to be sent to Photon group");
    assert.match(String((holdSend.body as { content?: { text?: string } })?.content?.text ?? ""), /new participant joined/i);

    // While held, the next addressed turn runs in untrusted group-only mode.
    assert.equal((await deliver(signed(received(handle, "Waka, summarize", { kind: "group", spaceId: groupSpace, participantIds: [senderId, "pho_usr_newcomer", AGENT] })))).status, 200);
    assert.equal(turns.length, startTurns + 3);
    assert.equal(turns.at(-1)?.options.auth?.attributes.imessageGroupTrusted, "false");
  });

  it("drops a message received by another number of the project when PHOTON_PHONE_NUMBER is set", async () => {
    photonEnv();
    const handle = newHandle();
    await link(handle);
    const start = { requests: requests.length, turns: turns.length };
    assert.equal((await deliver(signed(received(handle, "What is on today?", { line: "+14155550199" })))).status, 200);
    assert.equal((await deliver(signed(received(newHandle(), "hello", { line: "+14155550199" })))).status, 200);
    assert.deepEqual({ requests: requests.length, turns: turns.length }, start);
  });

  it("drops a message of another project on a shared line", async () => {
    photonEnv({ PHOTON_PHONE_NUMBER: "" });
    const handle = newHandle();
    await link(handle, SHARED);
    const start = { requests: requests.length, turns: turns.length };
    assert.equal((await deliver(signed(received(handle, "What is on today?", { line: SHARED, projectId: "pho_prj_another" })))).status, 200);
    assert.deepEqual({ requests: requests.length, turns: turns.length }, start);
    await deliver(signed(received(handle, "What is on today?", { line: SHARED })));
    assert.equal(turns.length, start.turns + 1);
  });

  it("delivers both messages when two arrive at the same time", async () => {
    photonEnv();
    const handle = newHandle();
    await link(handle);
    const start = turns.length;
    const first = received(handle, "Book the meeting room");
    const second = received(handle, "for Friday at 10");
    await Promise.all([deliver(signed(first)), deliver(signed(second))]);
    assert.deepEqual(turns.slice(start).map((turn) => turn.options.idempotencyKey).sort(), [first.data.object.id, second.data.object.id].sort());
  });

  it("gives Waka a file the member sends, read from Photon when the turn needs it, and sends a file back", async () => {
    photonEnv();
    const handle = newHandle();
    await link(handle);
    const attachmentId = photonId("att");
    served.set(attachmentId, { contentType: "image/jpeg", filename: "receipt.jpg", bytes: "bytes of receipt.jpg" });
    await deliver(signed(received(handle, "", { content: { type: "attachment", attachmentId } })));
    const turn = turns.at(-1)!;
    const parts = turn.message as { type: string; data?: URL; filename?: string; mediaType?: string }[];
    assert.equal(parts.length, 1);
    const [file] = parts as [{ type: string; data?: URL; filename?: string; mediaType?: string }];
    assert.deepEqual({ type: file.type, filename: file.filename, mediaType: file.mediaType, protocol: file.data?.protocol },
      { type: "file", filename: "receipt.jpg", mediaType: "image/jpeg", protocol: "chat-sdk-file:" });
    const { channel, deliverImessageFile } = await import("../channels/imessage");
    const { fetchFile } = (channel as unknown as { adapter: { fetchFile(url: string): Promise<{ bytes: Buffer } | null> } }).adapter;
    const start = requests.length;
    assert.equal((await fetchFile(file.data!.href))?.bytes.toString(), "bytes of receipt.jpg");
    assert.deepEqual(requests.slice(start).map(({ method, path }) => `${method} ${path}`), [`GET /v1/projects/${PROJECT}/attachments/${attachmentId}/content`]);

    const csv = { data: Buffer.from("produto,total\ncafé,12"), filename: "vendas.csv", mimeType: "text/csv" };
    const sending = requests.length;
    await deliverImessageFile(threadOf(handle), csv, turn.options.auth, new AbortController().signal);
    const upload = uploads.at(-1)!;
    assert.deepEqual({ filename: upload.filename, contentType: upload.contentType, bytes: upload.bytes }, { filename: "vendas.csv", contentType: "text/csv", bytes: "produto,total\ncafé,12" });
    assert.deepEqual(sentSince(sending), [{ spaceId: spaceOf(handle), senderId: AGENT, content: { type: "attachment", attachmentId: upload.id } }]);
  });

  it("posts a reply and a scheduled task to a stored thread ID under the photon adapter", async () => {
    photonEnv();
    const { channel, deliverImessage, imessageAdapterName } = await import("../channels/imessage");
    const space = photonId("spc");
    const threadId = `photon:${space}:${AGENT}:direct`;
    const start = requests.length;
    await deliverImessage(threadId, { markdown: "Reminder: *standup*" });
    assert.deepEqual(sentSince(start), [{ spaceId: space, senderId: AGENT, content: { type: "text", format: "markdown", text: "Reminder: *standup*" } }]);

    assert.equal(imessageAdapterName(), "photon");
    const scheduled: Sent[] = [];
    await channel.receive!(
      { message: "Check inventory.", target: { adapterName: imessageAdapterName(), threadId } } as never,
      { from: (address: string) => ({ send: async (message: unknown, options: Sent["options"]) => { scheduled.push({ address, message, options }); } }) } as never,
    );
    assert.equal(scheduled.length, 1);
    const thread = (scheduled[0]!.options.state as { thread: { adapterName: string; id: string; isDM: boolean } }).thread;
    assert.deepEqual({ adapterName: thread.adapterName, id: thread.id, isDM: thread.isDM }, { adapterName: "photon", id: threadId, isDM: true });
  });

  it("logs a failed iMessage send that Photon reports, once, and nothing for unsigned, unreadable or other events", async (t) => {
    photonEnv();
    const events = captureEvents(t);
    assert.equal((await deliver(signed(failed()))).status, 200);
    await nextTick();
    assert.deepEqual(events.map(({ eventName, severityText, attributes }) => ({ eventName, severityText, attributes })), [{
      eventName: "channel.send_failed", severityText: "ERROR",
      attributes: { event: "channel.send_failed", platform: "imessage", reason: "photon_recipient_unreachable" },
    }]);
    assert.equal((await deliver(signed(failed(), { unsigned: true }))).status, 401);
    assert.equal((await deliver(signed(failed("sms")))).status, 200);
    const unreadable = failed();
    assert.equal((await deliver(signed(unreadable, { body: "{ not json" }))).status, 400);
    await nextTick();
    assert.equal(events.length, 1);
  });

  it("starts the turn when Photon fails to mark the chat read", async () => {
    photonEnv();
    const handle = newHandle();
    await link(handle);
    const start = { requests: requests.length, turns: turns.length };
    api.readStatus = 500;
    try {
      await deliver(signed(received(handle, "What is on today?")));
    } finally {
      api.readStatus = 204;
    }
    assert.ok(requests.slice(start.requests).some((request) => request.path === `/v1/projects/${PROJECT}/spaces/${spaceOf(handle)}/read`));
    assert.equal(turns.length, start.turns + 1);
  });
});

describe("Photon channel health", { concurrency: 1 }, () => {
  async function probe(env: Record<string, string> = {}) {
    photonEnv(env);
    const start = requests.length;
    const events = await channelHealth();
    return { events, calls: requests.slice(start) };
  }

  it("reads the project with the API key and the API version", async () => {
    const healthy = await probe();
    assert.deepEqual(healthy.events, [{ platform: "imessage", ok: true }]);
    assert.deepEqual(healthy.calls.map(({ method, path, authorization, version }) => ({ method, path, authorization, version })), [
      { method: "GET", path: `/v1/projects/${PROJECT}`, authorization: `Bearer ${KEY}`, version: "2026-07-01" },
    ]);
  });

  it("reports a rejected key, a missing project, an unknown reply and an unreachable API without throwing", async () => {
    const rejected = await probe({ PHOTON_API_KEY: "pho_sk_wrong" });
    assert.deepEqual(rejected.events, [{ platform: "imessage", ok: false, reason: "token_invalid" }]);
    assert.doesNotMatch(JSON.stringify(rejected.events), /pho_sk/);
    assert.deepEqual((await probe({ PHOTON_PROJECT_ID: "pho_prj_missing" })).events, [{ platform: "imessage", ok: false, reason: "http_404" }]);
    api.project = { status: 200, body: { projectId: "pho_prj_another" } };
    try {
      assert.deepEqual((await probe()).events, [{ platform: "imessage", ok: false, reason: "unexpected_response" }]);
    } finally {
      api.project = null;
    }
    assert.deepEqual((await probe({ PHOTON_API_BASE_URL: "http://127.0.0.1:9" })).events, [{ platform: "imessage", ok: false, reason: "exception" }]);
  });
});
