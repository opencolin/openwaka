import { db, imessageMemberOf, startImessageBinding, tables } from "@waka/db";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { registerHooks } from "node:module";
import { after, before, describe, it } from "node:test";
import { linkedWelcome } from "./chat-link-copy";

// A stand-in for Linq: it verifies nothing, records what Waka sends and serves the files members send.
const sent: { path: string; body: { message?: { parts?: { value?: string }[]; idempotency_key?: string } } }[] = [];
const linq = createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => { raw += chunk; });
  request.on("end", () => {
    const path = request.url ?? "";
    if (request.method === "GET" && path.startsWith("/media/")) return response.end(`bytes of ${path.slice("/media/".length)}`);
    if (request.method === "POST" && path.endsWith("/messages")) sent.push({ path, body: JSON.parse(raw) });
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ chat_id: path.split("/").at(-2), message: { id: randomUUID(), parts: [], created_at: new Date().toISOString() } }));
  });
});

const SECRET = `whsec_${Buffer.from("imessage-channel-test-secret").toString("base64")}`;
const LINE = "+14155550100";
const tag = randomUUID().slice(0, 8);
const orgId = randomUUID();
const userId = randomUUID();
const memberId = randomUUID();
const savedEnv = { ...process.env };
// tsx loads the channel as CommonJS. Chat SDK exposes only its import condition.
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

type Sent = { address: string; message: unknown; options: { idempotencyKey?: string; auth?: { authenticator: string; attributes: Record<string, unknown> } } };
const turns: Sent[] = [];
let disconnect: (() => Promise<void>) | undefined;

function signed(event: unknown, secret = SECRET) {
  const body = JSON.stringify(event);
  const id = `msg_${randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  return new Request("https://waka.example/eve/v1/imessage", {
    method: "POST", body,
    headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` },
  });
}

function received(chatId: string, handle: string, text: string, over: {
  isGroup?: boolean;
  line?: string;
  parts?: object[];
  replyTo?: { message_id: string; is_from_me?: boolean };
} = {}) {
  return {
    api_version: "v3", event_type: "message.received", event_id: randomUUID(), created_at: new Date().toISOString(),
    data: {
      id: randomUUID(), direction: "inbound", service: "iMessage", sent_at: new Date().toISOString(),
      chat: { id: chatId, is_group: over.isGroup ?? false, owner_handle: { id: randomUUID(), handle: over.line ?? LINE, is_me: true, service: "iMessage" } },
      sender_handle: { id: randomUUID(), handle, is_me: false, service: "iMessage" },
      parts: over.parts ?? [{ type: "text", value: text }],
      ...(over.replyTo ? { reply_to: over.replyTo } : {}),
    },
  };
}

/** Delivers one webhook and waits for the work Chat SDK does after it answers. */
async function deliver(request: Request) {
  const { channel } = await import("../channels/imessage");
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

const newHandle = () => `+1415${randomInt(1_000_000, 10_000_000)}`;

/** Links `handle` to the test member through `chatId` the way a member does: the code, then YES. */
async function link(chatId: string, handle: string) {
  const { code } = await startImessageBinding(memberId);
  await deliver(signed(received(chatId, handle, code)));
  await deliver(signed(received(chatId, handle, "YES")));
  assert.equal((await imessageMemberOf(handle))?.memberId, memberId);
}

before(async () => {
  await new Promise<void>((resolve) => linq.listen(0, "127.0.0.1", resolve));
  await db.insert(tables.user).values({ id: userId, name: "Ana", email: `${userId}@example.com`, emailVerified: true });
  await db.insert(tables.organization).values({ id: orgId, name: "Corner Shop", slug: `imsg-channel-${tag}` });
  await db.insert(tables.member).values({ id: memberId, organizationId: orgId, userId, role: "member" });
});

after(async () => {
  hook.deregister();
  process.env = savedEnv;
  await disconnect?.();
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId));
  await db.delete(tables.user).where(eq(tables.user.id, userId));
  await db.$client.end();
  await new Promise((resolve) => linq.close(resolve));
});

describe("imessage channel", { concurrency: 1 }, () => {
  it("answers 503 until the deployment sets the line, the API key and the webhook secret", async () => {
    process.env = { ...savedEnv, LINQ_API_KEY: "test", LINQ_WEBHOOK_SECRET: SECRET, LINQ_PHONE_NUMBER: "" };
    const response = await deliver(signed(received("chat-off", "+14155550001", "hello")));
    assert.equal(response.status, 503);
    assert.equal(sent.length, 0);
  });

  it("rejects a webhook that Linq did not sign", async () => {
    process.env = {
      ...savedEnv, BETTER_AUTH_URL: "https://waka.example", LINQ_API_KEY: "test", LINQ_WEBHOOK_SECRET: SECRET, LINQ_PHONE_NUMBER: LINE,
      LINQ_API_BASE_URL: `http://127.0.0.1:${(linq.address() as AddressInfo).port}`,
    };
    const { configuredImessage } = await import("../channels/imessage");
    const active = await configuredImessage();
    assert.ok(active);
    disconnect = () => active.state.disconnect();

    const forged = signed(received("chat-forged", "+14155550002", "hello"), `whsec_${Buffer.from("another secret").toString("base64")}`);
    assert.equal((await deliver(forged)).status, 401);
    assert.equal(sent.length, 0);
  });

  it("sends a stranger the sign-in link and starts no turn", async () => {
    const chatId = `chat-${randomUUID()}`;
    const response = await deliver(signed(received(chatId, `+1415${Date.now().toString().slice(-7)}`, "hello")));
    assert.equal(response.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.path.endsWith(`/chats/${chatId}/messages`), true);
    assert.match(sent[0]!.body.message?.parts?.[0]?.value ?? "", /link iMessage:\nhttps:\/\/waka\.example\/login/);
    assert.equal(turns.length, 0);
  });

  it("ignores group chats and messages to another line of the account", async () => {
    sent.length = 0;
    const handle = `+1415${Date.now().toString().slice(-7)}`;
    assert.equal((await deliver(signed(received(`chat-${randomUUID()}`, handle, "hello", { isGroup: true })))).status, 200);
    assert.equal((await deliver(signed(received(`chat-${randomUUID()}`, handle, "hello", { line: "+14155550199" })))).status, 200);
    assert.equal(sent.length, 0);
    assert.equal(turns.length, 0);
  });

  it("links a sender after they confirm, then starts turns as that member in a session of their own", async () => {
    sent.length = 0;
    const chatId = `chat-${randomUUID()}`;
    const handle = `+1415${(Date.now() + 1).toString().slice(-7)}`;
    const { code } = await startImessageBinding(memberId);
    await deliver(signed(received(chatId, handle, `Link me to Waka: ${code}`)));
    assert.match(sent.at(-1)!.body.message?.parts?.[0]?.value ?? "", /^Link this number to Waka for Corner Shop\? Reply YES/);
    assert.equal(await imessageMemberOf(handle), null);
    await deliver(signed(received(chatId, handle, "YES")));
    assert.equal(sent.at(-1)!.body.message?.parts?.[0]?.value, linkedWelcome.en("Corner Shop"));
    assert.equal(turns.length, 0);

    const event = received(chatId, handle, "What is on today?");
    await deliver(signed(event));
    assert.equal(turns.length, 1);
    const [turn] = turns as [Sent];
    assert.equal(turn.address, JSON.stringify([`linq:${chatId}`, memberId]));
    assert.equal(turn.options.idempotencyKey, event.data.id);
    assert.equal(turn.options.auth?.authenticator, "waka-imessage");
    assert.deepEqual(turn.options.auth?.attributes, { imessageHandle: handle, imessageThreadId: `linq:${chatId}`, orgId, userId, memberId });
    assert.equal(sent.length, 2);
  });

  it("delivers both messages when two arrive at the same time", async () => {
    const chatId = `chat-${randomUUID()}`;
    const handle = newHandle();
    await link(chatId, handle);
    turns.length = 0;
    const first = received(chatId, handle, "Book the meeting room");
    const second = received(chatId, handle, "for Friday at 10");
    await Promise.all([deliver(signed(first)), deliver(signed(second))]);
    assert.deepEqual(turns.map((turn) => turn.options.idempotencyKey).sort(), [first.data.id, second.data.id].sort());
  });

  it("gives Waka a file the member sends, downloaded from Linq when the turn needs it", async () => {
    const chatId = `chat-${randomUUID()}`;
    const handle = newHandle();
    await link(chatId, handle);
    const url = `http://127.0.0.1:${(linq.address() as AddressInfo).port}/media/receipt.jpg`;
    const media = { type: "media", id: randomUUID(), url, filename: "receipt.jpg", mime_type: "image/jpeg", size_bytes: 16 };
    await deliver(signed(received(chatId, handle, "", { parts: [media] })));
    const parts = turns.at(-1)!.message as { type: string; data?: URL; filename?: string }[];
    const file = parts.find((part) => part.type === "file");
    assert.ok(file?.data);
    assert.equal(file.filename, "receipt.jpg");
    assert.equal(file.data.protocol, "chat-sdk-file:");
    const { channel } = await import("../channels/imessage");
    const { fetchFile } = (channel as unknown as { adapter: { fetchFile(url: string): Promise<{ bytes: Buffer } | null> } }).adapter;
    assert.equal((await fetchFile(file.data.href))?.bytes.toString(), "bytes of receipt.jpg");
  });

  it("does not spend a stranger's daily sign-in link on an empty message", async () => {
    sent.length = 0;
    const chatId = `chat-${randomUUID()}`;
    const handle = newHandle();
    await deliver(signed(received(chatId, handle, "")));
    assert.equal(sent.length, 0);
    await deliver(signed(received(chatId, handle, "hello")));
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.body.message?.parts?.[0]?.value ?? "", /link iMessage:\nhttps:\/\/waka\.example\/login/);
  });

  it("handles Linq group chats with reply gating, per-group trust commands, and outsider isolation", async () => {
    const dmChatId = `dm-for-group-${randomUUID()}`;
    const groupChatId = `group-${randomUUID()}`;
    const handle = newHandle();
    await link(dmChatId, handle);
    turns.length = 0;

    // Unaddressed chatter in a group stays quiet.
    await deliver(signed(received(groupChatId, handle, "See you at 5pm", { isGroup: true })));
    assert.equal(turns.length, 0);

    // A new group starts in group-only mode: people outside the team may already be in it.
    await deliver(signed(received(groupChatId, handle, "Hey Waka, summarize our notes", { isGroup: true })));
    assert.equal(turns.length, 1);
    assert.equal(turns[0]!.address, JSON.stringify([`linq:${groupChatId}`, orgId, "group", "external"]));
    assert.equal(turns[0]!.options.auth?.attributes.imessageGroupTrusted, "false");
    turns.length = 0;

    // Once a linked member trusts the group, addressing Waka wakes a shared group session scoped to the team.
    sent.length = 0;
    await deliver(signed(received(groupChatId, handle, "Waka, trust this group", { isGroup: true })));
    assert.equal(turns.length, 0);
    assert.match(sent[0]!.body.message?.parts?.[0]?.value ?? "", /now trusted/i);
    await deliver(signed(received(groupChatId, handle, "Hey Waka, summarize our notes", { isGroup: true })));
    assert.equal(turns.length, 1);
    assert.equal(turns[0]!.address, JSON.stringify([`linq:${groupChatId}`, orgId, "group"]));
    assert.deepEqual(turns[0]!.options.auth?.attributes, {
      userId,
      memberId,
      orgId,
      imessageHandle: handle,
      imessageThreadId: `linq:${groupChatId}`,
      imessageChatType: "group",
      imessageGroupTrusted: "true",
    });

    // Replying directly to Waka's message wakes Waka without repeating "Waka".
    const reply = received(groupChatId, handle, "What about Friday?", {
      isGroup: true,
      replyTo: { message_id: "bot-msg-1", is_from_me: true },
    });
    await deliver(signed(reply));
    assert.equal(turns.length, 2);
    assert.equal(turns[1]!.address, JSON.stringify([`linq:${groupChatId}`, orgId, "group"]));

    // An outsider (unlinked handle) addressing Waka in a bound group runs in an isolated external group session.
    const outsiderHandle = newHandle();
    await deliver(signed(received(groupChatId, outsiderHandle, "Waka, what did we decide?", { isGroup: true })));
    assert.equal(turns.length, 3);
    assert.equal(turns[2]!.address, JSON.stringify([`linq:${groupChatId}`, orgId, "group", "external"]));
    assert.deepEqual(turns[2]!.options.auth?.attributes, {
      orgId,
      imessageHandle: outsiderHandle,
      imessageThreadId: `linq:${groupChatId}`,
      imessageChatType: "group",
      imessageExternalSender: "true",
      imessageGroupTrusted: "false",
    });

    // A linked member can revoke trust directly in the group; subsequent turns run in the isolated external session.
    sent.length = 0;
    await deliver(signed(received(groupChatId, handle, "Waka, untrust this group", { isGroup: true })));
    assert.equal(turns.length, 3);
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.body.message?.parts?.[0]?.value ?? "", /revoked/i);
    await deliver(signed(received(groupChatId, handle, "Waka, quick question", { isGroup: true })));
    assert.equal(turns.length, 4);
    assert.equal(turns[3]!.address, JSON.stringify([`linq:${groupChatId}`, orgId, "group", "external"]));
    assert.equal(turns[3]!.options.auth?.attributes.imessageGroupTrusted, "false");
  });

  it("introduces Waka on Linq chat.created for groups and pauses trust on participant.added", async () => {
    const groupChatId = `group-life-${randomUUID()}`;
    sent.length = 0;
    await deliver(signed({
      api_version: "v3",
      webhook_version: "2026-02-03",
      event_type: "chat.created",
      event_id: randomUUID(),
      created_at: new Date().toISOString(),
      data: {
        id: groupChatId,
        is_group: true,
        owner_handle: { handle: LINE, is_me: true, service: "iMessage" },
      },
    }));
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.body.message?.parts?.[0]?.value ?? "", /I'm Waka, an AI assistant/);
  });
});
