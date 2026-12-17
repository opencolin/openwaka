import { db, requireRow, scheduledTriggerParts, tables, whatsappThreadId } from "@waka/db";
import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { recordScheduledReply } from "./scheduled-delivery";
import { whatsappAuth } from "./whatsapp-auth";

const phoneNumberId = "10000002";
const displayNumber = "15550001111";
const appSecret = "test-app-secret";
const organizationId = randomUUID();
const userIds: string[] = [];
// What the channel posts to the Graph API stand-in, and the messages it hands to Eve.
const posted: { to?: string; type?: string; text?: { body: string } }[] = [];
const turns: { address: string; key?: string }[] = [];
const graph = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  posted.push(JSON.parse(Buffer.concat(chunks).toString() || "{}"));
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ messages: [{ id: `wamid.out.${posted.length}` }] }));
});
let hook: ReturnType<typeof registerHooks>;

before(async () => {
  // tsx loads the channel as CommonJS. Chat SDK exposes only its import condition.
  hook = registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
        return next(specifier, { ...context, conditions: [...context.conditions, "import"] });
      }
    },
  });
  await new Promise<void>((resolve) => graph.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, {
    WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
    WHATSAPP_DISPLAY_NUMBER: displayNumber,
    WHATSAPP_ACCESS_TOKEN: "test-token",
    WHATSAPP_APP_SECRET: appSecret,
    WHATSAPP_VERIFY_TOKEN: "test-verify-token",
    WHATSAPP_SCHEDULED_TEMPLATE: "scheduled_task_ready",
    WHATSAPP_AI_REGION_RESTRICTION: "false",
    WHATSAPP_API_URL: `http://127.0.0.1:${(graph.address() as AddressInfo).port}`,
  });
  await db.insert(tables.organization).values({ id: organizationId, name: "Shop", slug: organizationId });
});

after(async () => {
  const { configuredWhatsapp } = await import("../channels/whatsapp");
  await (await configuredWhatsapp())?.state.disconnect();
  hook.deregister();
  graph.close();
  await db.delete(tables.organization).where(eq(tables.organization.id, organizationId)).returning().then(([row]) => requireRow(row));
  await db.delete(tables.user).where(inArray(tables.user.id, userIds));
  await db.$client.end();
});

async function linkedMember() {
  const userId = randomUUID();
  const memberId = randomUUID();
  const waUserId = `5511${randomInt(100_000_000, 1_000_000_000)}`;
  userIds.push(userId);
  await db.insert(tables.user).values({ id: userId, name: "Ana", email: `${userId}@example.test` });
  await db.insert(tables.member).values({ id: memberId, organizationId, userId, role: "member" });
  await db.insert(tables.whatsappBinding).values({ memberId, waUserId, boundAt: new Date(), teamNumber: displayNumber });
  return { userId, memberId, waUserId, threadId: whatsappThreadId(phoneNumberId, waUserId) };
}

type Member = Awaited<ReturnType<typeof linkedMember>>;

const text = (body: string) => ({ type: "text", text: { body } });
const photo = (id: string) => ({ type: "image", image: { id, mime_type: "image/jpeg" } });

function inbound(member: Member, content: ReturnType<typeof text> | ReturnType<typeof photo>) {
  return { from: member.waUserId, id: `wamid.${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), ...content };
}

/** A Cloud API webhook that carries `messages`, signed as Meta signs it. */
function webhook(...messages: ReturnType<typeof inbound>[]) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp",
    metadata: { phone_number_id: phoneNumberId, display_phone_number: displayNumber },
    contacts: [{ wa_id: messages[0]!.from, profile: { name: "Ana" } }],
    messages,
  } }] }] });
  return new Request("https://waka.example/eve/v1/whatsapp", {
    method: "POST",
    body,
    headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", appSecret).update(body).digest("hex")}` },
  });
}

/** Posts a webhook to the channel's route and waits for the work it started. Eve only records each message it is given. */
async function deliver(request: Request) {
  const { default: channel } = await import("../channels/whatsapp");
  const route = channel.routes.find((candidate) => candidate.method === "POST");
  assert.ok(route && route.transport !== "websocket");
  const work: Promise<unknown>[] = [];
  const response = await route.handler(request, {
    from: (address: string) => ({
      send: async (_message: unknown, options: { idempotencyKey?: string }) => {
        turns.push({ address, key: options.idempotencyKey });
      },
    }),
    waitUntil: (task: Promise<unknown>) => {
      work.push(task);
    },
  } as never);
  await Promise.all(work);
  assert.equal(response.status, 200);
}

/** The message IDs Eve was given for the member's chat: one per turn started. */
function turnsOf(member: Member) {
  const address = JSON.stringify([member.threadId, member.memberId]);
  return turns.filter((turn) => turn.address === address).map((turn) => turn.key).sort();
}

function ids(...messages: { id: string }[]) {
  return messages.map((message) => message.id).sort();
}

test("a photo and a text that arrive together in a known chat start one turn each", async () => {
  const member = await linkedMember();
  const hello = inbound(member, text("Hello"));
  await deliver(webhook(hello));
  const together = [inbound(member, photo("MEDIA-1")), inbound(member, text("What is in this photo?"))];
  await Promise.all(together.map((message) => deliver(webhook(message))));
  assert.deepEqual(turnsOf(member), ids(hello, ...together));
});

test("the first two messages of a new chat start one turn each", async () => {
  const member = await linkedMember();
  const together = [inbound(member, text("Hi")), inbound(member, text("Are you there?"))];
  await Promise.all(together.map((message) => deliver(webhook(message))));
  assert.deepEqual(turnsOf(member), ids(...together));
});

test("a webhook that carries two photos starts one turn for each", async () => {
  const member = await linkedMember();
  const photos = [inbound(member, photo("MEDIA-2")), inbound(member, photo("MEDIA-3"))];
  await deliver(webhook(...photos));
  assert.deepEqual(turnsOf(member), ids(...photos));
});

test("the same message delivered twice at the same time starts one turn", async () => {
  const member = await linkedMember();
  const message = inbound(member, text("Hello"));
  await Promise.all([deliver(webhook(message)), deliver(webhook(message))]);
  assert.deepEqual(turnsOf(member), ids(message));
});

test("a held scheduled result is sent once when two messages arrive together, and both start turns", async () => {
  const member = await linkedMember();
  const title = "Daily inventory report";
  const result = "17 orders shipped.";
  const chat = await db.insert(tables.chat).values({
    organizationId, platform: "whatsapp", channelId: member.threadId, threadRootId: member.memberId, chatType: "p2p",
  }).returning().then(([row]) => requireRow(row));
  const turnId = randomUUID();
  const runId = randomUUID();
  const trigger = scheduledTriggerParts({
    reminderId: randomUUID(), title, instruction: "Check stock.", timeZone: "UTC", scheduledAt: new Date(), executionMode: "turn",
  });
  const fields = { organizationId, chatId: chat.id, turnId };
  await db.insert(tables.message).values({ ...fields, id: turnId, role: "user", createdByUserId: member.userId, parts: JSON.parse(JSON.stringify(trigger)) });
  await db.insert(tables.message).values({ ...fields, id: runId, role: "assistant", status: "unknown", parts: [] });
  // Meta refuses the result because the member's 24-hour window is closed: Waka holds it until they write again.
  const { WhatsAppApiError } = await import("@chat-adapter/whatsapp");
  const { configuredWhatsapp } = await import("../channels/whatsapp");
  const active = await configuredWhatsapp();
  assert.ok(active);
  const auth = whatsappAuth({ orgId: organizationId, userId: member.userId, memberId: member.memberId }, { waUserId: member.waUserId, scheduledSegmentId: runId });
  await recordScheduledReply(auth, member.threadId, result, async (_text, authorize) => {
    await authorize(member.waUserId);
    throw new WhatsAppApiError("Graph rejected send", 400, JSON.stringify({ error: { code: 131047 } }));
  }, active.scheduledDelivery);

  const together = [inbound(member, text("Thanks")), inbound(member, text("Anything else?"))];
  await Promise.all(together.map((message) => deliver(webhook(message))));
  const texts = posted.filter((body) => body.to === member.waUserId && body.type === "text").map((body) => body.text?.body);
  assert.deepEqual(texts, [`${title}\n\n${result}`]);
  assert.deepEqual(turnsOf(member), ids(...together));
});
