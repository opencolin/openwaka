import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { after, test, type TestContext } from "node:test";
import { createReminder, db, ensureChat, LocalDirBlobStore, readDoc, tables } from "@waka/db";
import { dropTestUsers, makeTestMember, makeTestUser } from "@waka/db/testing";
import { eq } from "drizzle-orm";
import type { RouteHandlerArgs } from "eve/channels";
import type { SlackChannelState } from "eve/channels/slack";
import type { ToolContext } from "eve/tools";

import { deleteAccountForUser, setDeletionDepsForTests } from "../../lib/api/deletion";
import { APPROVAL_COPY } from "../../lib/approval-copy";
import slack from "../channels/slack";
import { publishDocTool } from "../tools/docs";
import {
  clearOrgSlackReviews, isExternalSlackTurn, SLACK_EXT_REVIEW_POST_ACTION_ID as post,
  SLACK_EXT_REVIEW_POST_AUTO_ACTION_ID as postAuto, SLACK_EXT_REVIEW_REJECT_ACTION_ID as reject, stageSlackFile,
} from "./slack-external-review";
import { dispatchDueReminders } from "./scheduled-run";
import { memoryGrant } from "./memory-scope";
import { memberAuth } from "./whatsapp-auth";
import { readSlackRoom } from "./slack-channel-meta";
import { slackWorkspace } from "./slack-room-fixture";
import { readWakaSlackPost } from "./slack-thread-cache";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels"));
const { ContextContainer, contextStorage } = requireEve("#context/container.js");
const { SessionKey } = requireEve("#context/keys.js");
const { emptySessionView, foldLine } = requireEve("#protocol/session-projection/fold.js");
const adapter = Reflect.get(slack, "adapter");
const route = slack.routes.find(entry => entry.method === "POST");
assert.ok(route && route.transport !== "websocket");
const webhook = route.handler;
const secret = "fixture-secret";
const permalink = "https://example.slack.com/archives/CROOM/p123456";
after(() => db.$client.end());

type Button = { action_id: string; value: string; style: string; text: { text: string }; confirm?: { text: { text: string } } };
type Block = { type: string; text?: string; elements?: Button[] };

async function fixture(t: TestContext, locale = "en", external = true, channel = "CROOM", unavailable = false, deferStart = false) {
  const { makeContext, room, directory, orgId, memberId, userId } = await slackWorkspace(t);
  await db.update(tables.user).set({ locale }).where(eq(tables.user.id, userId));
  process.env.SLACK_SIGNING_SECRET = secret;
  process.env.WAKA_BILLING = "0";
  process.env.FLAGS = "";
  process.env.WAKA_FLAG_SLACK_EXTERNAL_UX = orgId;
  room.external = external;
  room.unavailable = unavailable;
  const tool = makeContext(channel);
  const { session, turn, channel: { metadata }, abortSignal } = tool;
  const blobs = new LocalDirBlobStore(directory);
  const publish = publishDocTool(() => blobs, "https://example.test");
  async function doc(title = "Report") {
    const result = await publish.execute({ title, markdown: "# Findings" }, tool as unknown as ToolContext);
    assert.ok("url" in result);
    const docId = new URL(result.url).pathname.split("/").at(-1)!;
    const found = await readDoc({ userId, docId });
    assert.equal(found.doc.visibility, "team");
    await assert.rejects(readDoc({ docId }), /not_found/);
    const prefix = orgId + "/docs/" + docId + "/";
    assert.equal((await Array.fromAsync(blobs.objects().list(prefix))).length, 2);
    return {
      docId, url: result.url,
      async removed() {
        await assert.rejects(readDoc({ userId, docId }), /not_found/);
        assert.equal(await db.query.doc.findFirst({ where: { id: docId } }), undefined);
        assert.deepEqual(await Array.fromAsync(blobs.objects().list(prefix)), []);
      },
    };
  }
  const { channelId, threadTs, teamId } = metadata;
  const turnId = turn.id;
  const calls: { operation: string; fields: Record<string, string> }[] = [];
  const uploads: string[] = [];
  const publicAtPost: string[] = [];
  const fallback = globalThis.fetch;
  let serial = 0;
  let fail = "";
  let verification: Promise<void> | undefined;
  t.mock.method(globalThis, "fetch", async (input: Request | URL | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const operation = url.pathname.split("/").at(-1)!;
    const fields: Record<string, string> = new Headers(init?.headers).get("content-type")?.includes("application/json")
      ? JSON.parse(String(init?.body)) : Object.fromEntries(new URLSearchParams(String(init?.body)));
    calls.push({ operation, fields });
    if (operation === "users.info") await verification;
    if (operation === "users.info" && fields.user === "UPARTNER") {
      return Response.json({ ok: true, user: { id: fields.user, team_id: "TPARTNER", is_restricted: false } });
    }
    if (operation.startsWith("users.") || operation.startsWith("conversations.")) return fallback(input, init);
    if (fail === operation || (fail === "external" && fields.channel === channelId)) {
      fail = "";
      if (operation === "chat.getPermalink") throw new Error("Network unavailable");
      return Response.json({ ok: false, error: "channel_not_found" });
    }
    switch (operation) {
      case "chat.getPermalink": return Response.json({ ok: true, permalink });
      case "chat.postMessage":
        if (fields.channel === channelId && channelId !== "DPREVIEW") {
          for (const [, docId] of (fields.markdown_text ?? "").matchAll(/\/p\/([a-f0-9-]+)/g)) {
            publicAtPost.push((await readDoc({ docId })).doc.id);
          }
        }
        return Response.json({ ok: true, channel: fields.channel === "USENDER" ? "DPREVIEW" : fields.channel,
          ts: Math.floor(Date.now() / 1000) + "." + String(++serial).padStart(6, "0") });
      case "files.getUploadURLExternal":
        return Response.json({ ok: true, upload_url: "https://files.slack.com/upload", file_id: "F" + ++serial });
      case "upload":
        uploads.push(Buffer.from(init?.body as Uint8Array).toString());
        return new Response("OK");
      case "files.completeUploadExternal": return Response.json({ ok: true, files: JSON.parse(fields.files) });
      case "chat.update": return Response.json({ ok: true, channel: fields.channel, ts: fields.ts });
      case "files.delete":
      case "chat.delete": return Response.json({ ok: true });
      default: throw new Error("Unexpected Slack request " + operation);
    }
  });
  const posts: unknown[] = [];
  const notices: { user: string; text: string }[] = [];
  const status: (string | undefined)[] = [];
  const context = new ContextContainer();
  context.set(SessionKey, { sessionId: session.id, ...session });
  const view = emptySessionView();
  const ctx = {
    session, view, state: { ...structuredClone(adapter.state), channelId, threadTs, installationTeamId: teamId, triggeringUserId: "USENDER" },
    slack: { ...metadata, request: async () => ({ ok: true }) },
    thread: {
      async post(input: unknown) { posts.push(input); return { id: "message" }; },
      async postEphemeral(user: string, input: { text: string }) { notices.push({ user, text: input.text }); return { id: "private" }; },
      async startTyping(text?: string) { status.push(text); },
    },
  };
  async function emit(type: string, data: object = {}) {
    const baseData = type === "turn.started" ? { turnId, cause: { deliveryId: "d1" }, ...data } : { turnId, ...data };
    const event = { type, data: baseData, scope: { turnId } };
    if (type === "interaction.opened" || type === "interaction.settled") {
      foldLine(view, { facts: [event] }, view.position, { retention: "operational" });
    }
    await contextStorage.run(context, () => adapter[type](event, ctx));
  }
  if (!deferStart) await emit("turn.started");
  const all = (name: string) => calls.filter(c => c.operation === name).map(c => c.fields);
  const blocks = (): Block[] => all("chat.postMessage").flatMap(call => JSON.parse(call.blocks ?? "[]"));
  const buttons = () => all("chat.update").flatMap<Block>(call => JSON.parse(call.blocks ?? "[]")).filter(b => b.type === "actions").flatMap(b => b.elements ?? []);
  const writes = () => calls.filter(c => (c.operation === "chat.postMessage" && c.fields.channel === channelId) ||
    (c.operation === "files.completeUploadExternal" && c.fields.channel_id === channelId));
  function privateOnly() {
    assert.deepEqual(posts, []);
    assert.deepEqual(writes(), []);
    assert.deepEqual(all("conversations.open"), []);
    assert.ok(notices.every(n => n.user === "USENDER"));
  }
  async function click(action: string, opts: { user?: string; team?: string; sign?: string; app?: string } = {}) {
    const value = buttons().find(b => b.action_id === action)?.value;
    assert.ok(value, "review controls are available");
    const body = new URLSearchParams({ payload: JSON.stringify({
      type: "block_actions", api_app_id: opts.app ?? "AAPP", team: { id: opts.team ?? teamId },
      user: { id: opts.user ?? "USENDER" }, actions: [{ action_id: action, value }],
    }) }).toString();
    const timestamp = String(Math.floor(Date.now() / 1000));
    const request = new Request("http://localhost/eve/v1/slack", { method: "POST", body, headers: {
      "content-type": "application/x-www-form-urlencoded", "x-slack-request-timestamp": timestamp,
      "x-slack-signature": "v0=" + createHmac("sha256", opts.sign ?? secret).update(`v0:${timestamp}:${body}`).digest("hex"),
    } });
    const tasks: Promise<unknown>[] = [];
    const response = await webhook(request, { waitUntil: (p: Promise<unknown>) => tasks.push(p) } as unknown as RouteHandlerArgs<SlackChannelState>);
    assert.equal(response.status, opts.sign ? 401 : 200);
    if (!opts.sign && !opts.app && !opts.team) {
      assert.equal(await response.text(), "ok");
      assert.equal(tasks.length, 1);
    } else assert.equal(tasks.length, 0);
    return { finished: Promise.all(tasks) };
  }
  return {
    emit, posts, status, notices, all, buttons, blocks, writes, uploads, privateOnly, click, orgId, memberId, room,
    stage: (filename = "report.pdf", sessionId: string = session.id) => stageSlackFile(orgId, sessionId, turnId, { filename, data: Buffer.from(filename) }, abortSignal, userId),
    reply: (value: string) => emit("content.completed", { kind: "text", phase: "reply", value }),
    settle: (outcome = "completed") => emit("turn.settled", { outcome }),
    files: async () => (await readdir(directory)).filter(name => name !== "objects"),
    doc, userId, tool, publicAtPost, ctx,
    pending: () => db.query.chatStateCache.findFirst({ where: { cacheKey: buttons()[0].value } }),
    failNext: (operation: string) => { fail = operation; },
    delayVerification: (gate: Promise<void>) => { verification = gate; },
  };
}

test("untargeted Slack reviews keep the original notice and button without destination lookups", async t => {
  const f = await fixture(t);
  delete process.env.WAKA_FLAG_SLACK_EXTERNAL_UX;
  const initialLookups = f.all("conversations.info").length;
  await f.reply("Check this draft");
  await f.settle();
  f.privateOnly();
  const [dm] = f.all("chat.postMessage");
  assert.equal(dm.text, "The thread in <#CROOM> may include external people. Review before posting.");
  assert.equal(f.buttons()[0].text.text, "Post here");
  assert.equal(f.all("conversations.info").length, initialLookups);
  assert.deepEqual(f.all("chat.getPermalink"), []);
  await (await f.click(post)).finished;
  assert.equal(f.writes()[0].fields.thread_ts, "123.456");
});

test("a non-matching team keeps the original public Doc warning and review controls", async t => {
  const f = await fixture(t);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_UX = "org_other";
  const draft = await f.doc();
  await f.reply("Check this Doc");
  await f.settle();
  f.privateOnly();
  const [dm] = f.all("chat.postMessage");
  assert.equal(dm.text, "Approval makes these Docs public. Anyone with the link can view them. Waka will post the links in <#CROOM>.");
  assert.equal(f.buttons()[0].text.text, "Post here");
  assert.deepEqual(f.all("chat.getPermalink"), []);
  await (await f.click(reject)).finished;
  await draft.removed();
});

test("external Slack reviews show the entire draft and both previews, acknowledge before verification and post once", async t => {
  const f = await fixture(t);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_UX = f.userId;
  await f.emit("content.completed", { kind: "text", phase: "narration", value: "Working on it" });
  await f.emit("content.completed", { kind: "text", phase: "reply", value: "partial", interrupted: true });
  await f.emit("call.progress", { label: "confidential tool details" });
  assert.deepEqual(f.status, ["Thinking..."]);
  assert.equal(f.all("chat.postMessage").length, 0);
  await Promise.all([f.stage(), f.stage("metrics.xlsx")]);
  const draft = "**Report**\n" + "x".repeat(11988) + "🚀" + "More results.\n".repeat(1200) + "The end.";
  await f.reply(draft);
  await f.settle();
  f.privateOnly();
  const messages = f.all("chat.postMessage");
  assert.ok(messages.length >= 3 && messages.every(m => m.channel === "USENDER" && !m.thread_ts));
  assert.deepEqual(f.all("chat.getPermalink"), [{ channel: "CROOM", message_ts: "123.456" }]);
  assert.equal(messages[0].text, `Posts in <#CROOM> as a reply in <${permalink}|this thread> once you approve.`);
  assert.deepEqual(f.blocks().filter(b => b.type === "context").map(b => JSON.stringify(b)),
    [JSON.stringify({ type: "context", elements: [{ type: "mrkdwn", text: "External channels need a review by default, so internal info isn't shared by mistake." }] })]);
  assert.ok(messages.at(-1)!.blocks.includes(`<${permalink}|this thread>`));
  const markdown = f.blocks().filter(b => b.type === "markdown").map(b => b.text!);
  assert.equal(markdown.join(""), draft);
  assert.ok(markdown.every(text => text.length <= 12_000 && text.isWellFormed()));
  assert.deepEqual(f.buttons().map(b => [b.action_id, b.style, b.text.text]), [[post, "primary", "Post to #partners"], [reject, "danger", "Reject"]]);
  const previews = f.all("files.completeUploadExternal");
  assert.equal(previews.length, 2);
  assert.ok(previews.every(p => p.channel_id === "DPREVIEW" && !p.thread_ts));
  assert.deepEqual(f.uploads.slice().sort(), ["metrics.xlsx", "report.pdf"]);
  assert.equal((await f.files()).length, 2);
  const connection = await db.query.slackConnection.findFirst({ where: { organizationId: f.orgId } });
  assert.equal(await readWakaSlackPost(connection!.id, "CROOM", "123.456"), null);
  const gate = Promise.withResolvers<void>();
  f.delayVerification(gate.promise);
  const prior = f.all("users.info").length;
  const clicks = await Promise.all([f.click(post), f.click(post)]);
  f.privateOnly();
  gate.resolve();
  await Promise.all(clicks.map(c => c.finished));
  assert.ok(f.all("users.info").length > prior);
  assert.equal(f.writes().length, markdown.length + 2);
  assert.ok(f.writes().every(w => w.fields.thread_ts === "123.456"));
  assert.equal(f.writes().map(w => w.fields.markdown_text).join(""), draft);
  assert.deepEqual(f.uploads.slice(2), f.uploads.slice(0, 2));
  assert.ok(await readWakaSlackPost(connection!.id, "CROOM", "123.456"));
  assert.deepEqual(f.all("files.delete").map(d => d.file), previews.map(p => JSON.parse(p.files)[0].id));
  assert.equal(f.all("chat.delete").length, messages.length);
  assert.ok(f.all("chat.delete").every(m => m.channel === "DPREVIEW" && m.ts));
  assert.deepEqual(await f.files(), []);
  assert.equal(await f.pending(), undefined);
});

for (const [locale, warning, approve, decline] of [
  ["zh", "外部", "发送到 #partners", "拒绝"], ["pt-BR", "Canais externos", "Publicar em #partners", "Rejeitar"],
]) {
  test(`file-only Slack reviews localize controls and reject without posting (${locale})`, async t => {
    const f = await fixture(t, locale);
    await f.stage();
    await f.settle();
    assert.ok(JSON.stringify(f.blocks().filter(b => b.type === "context")).includes(warning));
    assert.deepEqual(f.buttons().map(b => b.text.text), [approve, decline]);
    await (await f.click(reject)).finished;
    await (await f.click(post)).finished;
    f.privateOnly();
    assert.equal(f.all("files.delete").length, 1);
    assert.equal(f.all("chat.delete").length, f.all("chat.postMessage").length);
    assert.deepEqual(await f.files(), []);
    assert.equal(await f.pending(), undefined);
  });
}

for (const [locale, fallback] of [
  ["en", "Post to thread"], ["zh", "发送到群里"], ["pt-BR", "Publicar no canal"],
]) {
  test(`Slack still sends the review when both destination lookups fail (${locale})`, async t => {
    const f = await fixture(t, locale, true, "CROOM", true);
    f.failNext("chat.getPermalink");
    await f.reply("Review this");
    await f.settle();
    f.privateOnly();
    assert.equal(f.buttons()[0].text.text, fallback);
    const [dm] = f.all("chat.postMessage");
    assert.ok(dm.blocks.includes("<#CROOM>") && dm.blocks.includes('"type":"context"'));
    assert.doesNotMatch(dm.blocks, /undefined|null|archives/);
    if (locale === "en") assert.match(dm.text, /^Posts in <#CROOM> once you approve\./);
    await (await f.click(reject)).finished;
  });
}

test("a missing channel name leaves the thread link available", async t => {
  const f = await fixture(t, "en", true, "CROOM", true);
  await f.reply("Review this");
  await f.settle();
  assert.equal(f.buttons()[0].text.text, "Post to thread");
  assert.ok(f.all("chat.postMessage")[0].blocks.includes(`<${permalink}|this thread>`));
  await (await f.click(reject)).finished;
});

test("a missing permalink keeps the channel label within Slack's limit without splitting a character", async t => {
  const f = await fixture(t);
  f.room.name = "a".repeat(64) + "🚀" + "b".repeat(10);
  f.failNext("chat.getPermalink");
  await f.reply("Review this");
  await f.settle();
  f.privateOnly();
  const label = f.buttons()[0].text.text;
  assert.match(label, /^Post to #a+…$/);
  assert.ok(label.length <= 75 && label.isWellFormed());
  assert.match(f.all("chat.postMessage")[0].text, /^Posts in <#CROOM> once you approve\./);
  await (await f.click(reject)).finished;
});

test("Slack button signatures, installation, requester and live membership must all match before consuming a draft", async t => {
  const f = await fixture(t);
  const draft = await f.doc();
  await f.reply("Sensitive draft");
  await (await f.click(post, { sign: "invalid" })).finished;
  await (await f.click(post, { app: "AOTHER" })).finished;
  await (await f.click(post, { team: "TOTHER" })).finished;
  await (await f.click(post, { user: "UOTHER" })).finished;
  await (await f.click(reject, { user: "UOTHER" })).finished;
  await db.delete(tables.member).where(eq(tables.member.id, f.memberId));
  await (await f.click(post)).finished;
  f.privateOnly();
  assert.ok(await f.pending());
  await assert.rejects(readDoc({ docId: draft.docId }), /not_found/);
  assert.equal(f.all("chat.delete").length, 0);
});

for (const change of ["title", "visibility", "legacy"]) {
  test("a stale Doc snapshot never publishes its companions: " + change, async t => {
    const f = await fixture(t);
    const first = await f.doc("First");
    const second = await f.doc("Second");
    await f.reply("Review both");
    const pending = (await f.pending())!;
    const review = JSON.parse(pending.value);
    assert.equal(review.docs[0].version, 1);
    assert.equal(review.docs[0].visibility, "team");
    assert.equal(review.docs[0].title, "First");
    if (change === "legacy") {
      delete review.docs[1].version;
      await db.update(tables.chatStateCache).set({ value: JSON.stringify(review) })
        .where(eq(tables.chatStateCache.cacheKey, pending.cacheKey));
    } else {
      await db.update(tables.doc).set(change === "title" ? { title: "Revised" } : { visibility: "public" })
        .where(eq(tables.doc.id, second.docId));
    }
    await (await f.click(post)).finished;
    f.privateOnly();
    assert.equal(await f.pending(), undefined);
    assert.equal((await readDoc({ userId: f.userId, docId: first.docId })).doc.visibility, "team");
    const { doc } = await readDoc({ userId: f.userId, docId: second.docId });
    assert.equal(doc.title, change === "title" ? "Revised" : "Second");
    assert.equal(doc.visibility, change === "visibility" ? "public" : "team");
    assert.match(f.all("chat.postMessage").at(-1)!.text, /fresh review/);
  });
}

test("a failure enabling review buttons reclaims the saved review and private preview", async t => {
  const f = await fixture(t);
  const draft = await f.doc();
  f.failNext("chat.update");
  await f.reply("Check this");
  f.privateOnly();
  assert.doesNotMatch(f.all("chat.postMessage")[0].blocks, /"actions"/);
  assert.equal(f.all("chat.delete").length, 1);
  assert.equal(await f.pending(), undefined);
  await draft.removed();
});

test("a failed first post keeps the same review expiry and previews for an explicit retry", async t => {
  const f = await fixture(t);
  await f.stage();
  const draft = await f.doc();
  process.env.WAKA_DOCS_PUBLIC_ORIGIN = "https://share.example.test";
  await f.reply(`Please review ${draft.url}`);
  const before = await f.pending();
  f.failNext("external");
  await (await f.click(post)).finished;
  assert.deepEqual((await f.pending())?.expiresAt, before?.expiresAt);
  const retry = JSON.parse((await f.pending())!.value);
  assert.equal(retry.docs[0].url, draft.url);
  assert.equal(retry.text, `Please review ${draft.url}`);
  assert.equal((await f.files()).length, 1);
  assert.equal(f.all("chat.delete").length, 0);
  await assert.rejects(readDoc({ docId: draft.docId }), /not_found/);
  assert.match(f.all("chat.postMessage").at(-1)!.text, /retry/);
  await (await f.click(post)).finished;
  assert.equal(f.writes().length, 3);
  assert.equal(await f.pending(), undefined);
  assert.deepEqual(await f.files(), []);
});

test("partial delivery never replays a successful message", async t => {
  const f = await fixture(t);
  await f.stage();
  const draft = await f.doc();
  await f.reply("Once");
  f.failNext("files.getUploadURLExternal");
  await (await f.click(post)).finished;
  await (await f.click(post)).finished;
  assert.equal(f.writes().length, 1);
  assert.equal((await readDoc({ docId: draft.docId })).doc.visibility, "public");
  assert.equal(await f.pending(), undefined);
  assert.deepEqual(await f.files(), []);
});

test("failed or cancelled Slack turns and session errors keep notices private and remove files", async t => {
  const f = await fixture(t, "en", false);
  f.room.unavailable = true;
  await f.stage();
  const doc0 = await f.doc();
  await f.settle("failed");
  await doc0.removed();
  assert.deepEqual(await f.files(), []);
  assert.match(f.notices[0].text, /error/);
  process.env.WAKA_BILLING = "1";
  await f.stage();
  const doc1 = await f.doc();
  await f.settle("cancelled");
  await doc1.removed();
  assert.deepEqual(await f.files(), []);
  assert.match(f.notices[1].text, /credits/);
  await f.stage();
  const doc2 = await f.doc();
  await f.emit("session.ended", { outcome: "failed" });
  await doc2.removed();
  assert.match(f.notices[2].text, /session/);
  f.privateOnly();
  assert.deepEqual(await f.files(), []);
});

for (const operation of ["chat.postMessage", "files.completeUploadExternal"]) {
  test(`a failed review DM (${operation}) rolls back and only warns the requester`, async t => {
    const f = await fixture(t);
    await f.stage();
    const draft = await f.doc();
    f.failNext(operation);
    await f.reply("Private draft");
    await f.settle();
    f.privateOnly();
    await draft.removed();
    assert.equal(f.notices.length, 1);
    assert.match(f.notices[0].text, /Nothing was posted/);
    assert.equal(f.buttons().length, 0);
    assert.deepEqual(await f.files(), []);
    if (operation.startsWith("files")) assert.equal(f.all("chat.delete").length, 1);
  });
}

test("verified internal Slack replies still use Eve's thread renderer", async t => {
  const f = await fixture(t, "en", false);
  await f.reply("Internal");
  await f.settle();
  assert.deepEqual(f.posts, ["Internal"]);
  assert.equal(f.all("chat.postMessage").length, 0);
});

const approval = {
  interactionId: "confirmation", subject: { turnId: "turn" }, request: {
    kind: "approval", prompt: "Approve this lookup?", options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }],
  },
};

test("Slack uses the team language for Eve's budget controls and keeps it through settlement", async t => {
  const f = await fixture(t, "de", false);
  await db.update(tables.organization).set({ replyLanguage: "zh" }).where(eq(tables.organization.id, f.orgId));
  const { createSessionLimitContinuationRequest } = requireEve("#harness/hitl/budget-request.js");
  const budget = createSessionLimitContinuationRequest({ sessionId: "test", turnSequence: 1, windowIndex: 0 });
  await f.emit("interaction.opened", { ...budget, subject: { turnId: "turn" } });
  const card = f.posts[0] as { text: string; blocks: { elements: { options: { value: string; text: { text: string } }[] }[] }[] };
  assert.equal(card.text, APPROVAL_COPY.zh.usageLimitPrompt);
  assert.doesNotMatch(JSON.stringify(card), /usage limit|usage window|Stop now/);
  assert.deepEqual(card.blocks[1].elements[0].options.map(o => [o.value, o.text.text]), [["approve", "批准"], ["deny", "停止"]]);
  for (const [message, optionId] of [["批准", "approve"], ["继续", "approve"], ["停止", "deny"]]) {
    const result = await adapter.deliver({ message, state: { wakaTypedText: message } }, f.ctx);
    assert.deepEqual(result.answers, [{ interactionId: budget.interactionId, optionId }]);
  }
  const updates: unknown[] = [];
  t.mock.method(f.ctx.slack, "request", async (operation: string, body: unknown) => {
    if (operation === "chat.update") updates.push(body);
    return { ok: true };
  });
  await f.emit("interaction.settled", { interactionId: budget.interactionId, outcome: "declined" });
  assert.match(JSON.stringify(updates), /已停止/);
  assert.doesNotMatch(JSON.stringify(updates), /eve_input:|usage limit/);
});

test("an internal approval stays in the thread", async t => {
  const f = await fixture(t, "en", false);
  await f.emit("interaction.opened", approval);
  assert.equal(f.posts.length, 1);
  assert.equal(f.ctx.state.interactionCards[0].destination, "thread");
  assert.equal(f.notices.length, 0);
});

test("Slack does not ask to continue a scheduled run at its usage limit", async t => {
  const f = await fixture(t, "en", false, "CROOM", false, true);
  Object.assign(f.tool.session.auth.current.attributes, { scheduledOccurrenceId: "occurrence" });
  await f.emit("interaction.opened", { ...approval, request: { ...approval.request, kind: "budget" } });
  assert.equal(f.posts.length + f.all("chat.postMessage").length + f.notices.length, 0);
});

for (const native of [false, true]) {
  test(`external approvals open and settle only in the DM ${native ? "with" : "without"} im:write`, async t => {
    const f = await fixture(t);
    const calls: [string, Record<string, unknown>][] = [];
    t.mock.method(f.ctx.slack, "request", async (op: string, body: Record<string, unknown>) => {
      calls.push([op, body]);
      if (op === "conversations.open") return native ? { ok: true, channel: { id: "DDM" } } : { ok: false, error: "missing_scope" };
      if (op === "chat.getPermalink") return { ok: true, permalink };
      return { ok: true, channel: "DDM", ts: body.blocks ? "2.0" : "1.0" };
    });
    await f.emit("interaction.opened", approval);
    assert.deepEqual(calls.map(([op, body]) => [op, body.channel ?? body.users]), [
      ["conversations.open", "USENDER"], ["chat.getPermalink", "CROOM"],
      ["chat.postMessage", native ? "DDM" : "USENDER"], ["chat.postMessage", "DDM"],
    ]);
    const [card] = f.ctx.state.interactionCards;
    assert.equal(card.destination, "direct-message");
    assert.equal(card.channelId, "DDM");
    assert.equal(card.ts, "2.0");
    assert.ok(JSON.stringify(calls.at(-1)).includes("eve_input:route:CROOM:123.456:tool-approval:confirmation:button:0"));
    await f.emit("interaction.settled", { interactionId: approval.interactionId, outcome: "accepted" });
    assert.deepEqual(calls.slice(4).map(([op, body]) => [op, body.channel, body.ts]), [["chat.update", "DDM", "2.0"]]);
    assert.deepEqual(f.ctx.state.interactionCards, []);
    assert.deepEqual(f.notices, []);
    f.privateOnly();
  });
}

for (const [reviewer, error] of [["USENDER,UOTHER", "missing_scope"], ["USENDER", "invalid_auth"]] as const) {
  test(`the DM fallback rejects ${error} for ${reviewer}`, async t => {
    const f = await fixture(t);
    f.ctx.state.triggeringUserId = reviewer;
    const operations: string[] = [];
    t.mock.method(f.ctx.slack, "request", async (op: string) => {
      operations.push(op);
      return { ok: false, error };
    });
    await assert.rejects(f.emit("interaction.opened", approval), new RegExp(error));
    assert.deepEqual(operations, ["conversations.open"]);
    f.privateOnly();
  });
}

test("a partial external approval delivery rolls back the permalink using Slack's resolved DM ID", async t => {
  const f = await fixture(t);
  const deletes: unknown[] = [];
  t.mock.method(f.ctx.slack, "request", async (op: string, body: Record<string, unknown>) => {
    if (op === "conversations.open") return { ok: false, error: "missing_scope" };
    if (op === "chat.getPermalink") return { ok: true, permalink };
    if (op === "chat.postMessage") return body.blocks ? { ok: false, error: "channel_not_found" } : { ok: true, channel: "DDM", ts: "1.0" };
    if (op === "chat.delete") deletes.push(body);
    return { ok: true };
  });
  await assert.rejects(f.emit("interaction.opened", approval), /channel_not_found/);
  assert.deepEqual(deletes, [{ channel: "DDM", ts: "1.0" }]);
  assert.deepEqual(f.ctx.state.interactionCards ?? [], []);
  f.privateOnly();
});

for (const external of [true, false]) {
  test(`Slack sign-in in a channel ${external ? "opens and settles in a DM" : "stays ephemeral internally"}`, async t => {
    const f = await fixture(t, "en", external);
    const signIn = { name: "connector:github:team:new:0123456789abcdef", displayName: "GitHub", url: "https://example.test/connect" };
    await f.emit("interaction.opened", { interactionId: "signin", subject: { turnId: "turn" }, request: { kind: "sign-in", prompt: "", signIn } });
    const card = f.ctx.state.wakaSignIns.signin;
    assert.equal(card.mode, external ? "dm" : "ephemeral");
    f.privateOnly();
    if (!external) {
      assert.equal(f.notices.length, 1);
      assert.deepEqual(f.all("chat.postMessage"), []);
      return;
    }
    assert.deepEqual(f.notices, []);
    const [message] = f.all("chat.postMessage");
    assert.equal(message.channel, "USENDER");
    assert.ok(!("thread_ts" in message));
    assert.equal(card.channelId, "DPREVIEW");
    assert.ok(card.ts);
    const updates: [string, unknown, unknown][] = [];
    t.mock.method(f.ctx.slack, "request", async (op: string, body: Record<string, unknown>) => {
      updates.push([op, body.channel, body.ts]);
      return { ok: true };
    });
    await f.emit("interaction.settled", { interactionId: "signin", outcome: "declined" });
    assert.deepEqual(updates, [["chat.update", "DPREVIEW", card.ts]]);
    assert.equal(f.ctx.state.wakaSignIns, undefined);
  });
}

test("a cancelled turn withdraws its draft and invalidates an already displayed button", async t => {
  const f = await fixture(t);
  await f.stage();
  const draft = await f.doc();
  await f.reply("Discard this");
  await f.settle("cancelled");
  await draft.removed();
  await (await f.click(post)).finished;
  f.privateOnly();
  assert.equal(await f.pending(), undefined);
  assert.deepEqual(await f.files(), []);
  assert.equal(f.all("files.delete").length, 1);
  assert.equal(f.all("chat.delete").length, f.all("chat.postMessage").length);
});

test("an expired review cleans up previews without publishing", async t => {
  const f = await fixture(t);
  await f.stage();
  const draft = await f.doc();
  await f.settle();
  const abandoned = await f.doc();
  await db.update(tables.chatStateCache).set({ expiresAt: new Date(0) }).where(eq(tables.chatStateCache.keyPrefix, "openwaka:slack-review-docs:" + f.orgId));
  await db.update(tables.chatStateCache).set({ expiresAt: new Date(0) }).where(eq(tables.chatStateCache.cacheKey, f.buttons()[0].value));
  await (await f.click(post)).finished;
  f.privateOnly();
  await draft.removed();
  await abandoned.removed();
  assert.equal(await f.pending(), undefined);
  assert.deepEqual(await f.files(), []);
  assert.equal(f.all("files.delete").length, 1);
});

test("parallel sessions with the same turn ID cannot consume each other's files", async t => {
  const f = await fixture(t);
  await f.stage("private.pdf", "other-session");
  await f.stage("mine.pdf");
  await f.settle();
  assert.deepEqual(f.uploads, ["mine.pdf"]);
  await (await f.click(reject)).finished;
  assert.equal((await f.files()).length, 1);
  f.privateOnly();
});

test("organization deletion cleanup clears pending Slack reviews and staged file blobs", async t => {
  const f = await fixture(t);
  await f.stage("org-file.pdf");
  assert.equal((await f.files()).length, 1);
  const draft = await f.doc();
  await f.reply("Pending org draft");
  const staged = await f.doc();
  assert.ok(await f.pending());
  await clearOrgSlackReviews(f.orgId);
  await draft.removed();
  await staged.removed();
  assert.equal(await f.pending(), undefined);
  assert.deepEqual(await f.files(), []);
});

test("a turn marked external at turn.started stays marked for file staging until settled", async t => {
  const f = await fixture(t);
  assert.equal(await isExternalSlackTurn(f.orgId, "other-session", "other-turn"), false);
  const rows = await db.query.chatStateCache.findMany({ where: { keyPrefix: `openwaka:slack-review-turn:${f.orgId}` } });
  assert.equal(rows.length, 1);
  const [sessionId, turnId] = JSON.parse(rows[0].cacheKey) as [string, string];
  assert.equal(await isExternalSlackTurn(f.orgId, sessionId, turnId), true);
  await f.settle();
  assert.equal(await isExternalSlackTurn(f.orgId, sessionId, turnId), false);
});

test("Slack guests whose verified email matches a team member can approve and reject their own review", async t => {
  const f = await fixture(t);
  f.room.senderGuest = true;
  await f.reply("Guest member draft");
  await f.settle();
  await (await f.click(post)).finished;
  assert.equal(f.writes().length, 1);
  assert.equal(f.writes()[0].fields.markdown_text, "Guest member draft");
  assert.equal(await f.pending(), undefined);
});

for (const [locale, warning, thread] of [
  ["en", /public.*Anyone with the link.*<#CROOM>/, "this thread"],
  ["zh", /公开.*任何有链接的人.*<#CROOM>/, "原消息串"],
  ["pt-BR", /públicos.*Qualquer pessoa com o link.*<#CROOM>/, "nesta conversa"],
] as const) {
  test(`Slack Doc previews warn about public access and reject removes the Doc and DM (${locale})`, async t => {
    const f = await fixture(t, locale);
    const draft = await f.doc();
    await f.reply("Review my report");
    await f.settle();
    f.privateOnly();
    const [dm] = f.all("chat.postMessage");
    assert.equal(dm.channel, "USENDER");
    assert.match(dm.text, warning);
    assert.match(dm.blocks, warning);
    assert.ok(dm.blocks.includes(`<${permalink}|${thread}>`));
    assert.ok(dm.blocks.includes(`[Report](${draft.url})`));
    assert.equal(JSON.parse((await f.pending())!.value).docs[0].id, draft.docId);
    await (await f.click(reject)).finished;
    await (await f.click(post)).finished;
    f.privateOnly();
    await draft.removed();
    assert.equal(f.all("chat.delete").length, 1);
    assert.equal(await f.pending(), undefined);
  });
}

test("Slack publishes every Doc before one thread post, adding only missing links and preserving the Docs", async t => {
  const f = await fixture(t);
  f.room.external = false; // An external turn stays private even after a successful room lookup.
  const [one, two] = await Promise.all([f.doc("First"), f.doc("Second"), f.stage()]);
  await f.reply(`Read [First](${one.url})`);
  await f.settle();
  f.privateOnly();
  const expected = `Read [First](${one.url})\n\n[Second](${two.url})`;
  assert.equal(f.blocks().find(b => b.type === "markdown")?.text, expected);
  const clicks = await Promise.all([f.click(post), f.click(post)]);
  await Promise.all(clicks.map(c => c.finished));
  assert.deepEqual(f.publicAtPost, [one.docId, two.docId]);
  assert.equal(f.writes().length, 2);
  assert.equal(f.writes()[0].fields.markdown_text, expected);
  assert.ok(f.writes().every(w => w.fields.thread_ts === "123.456"));
  assert.equal(f.all("chat.delete").length, 2);
  assert.equal(f.all("files.delete").length, 1);
  assert.deepEqual(await f.files(), []);
  for (const { docId } of [one, two]) assert.equal((await readDoc({ docId })).doc.visibility, "public");
});

test("Slack keeps DM preview links on the app and switches inline and appended links only on approval", async t => {
  const f = await fixture(t);
  process.env.WAKA_DOCS_PUBLIC_ORIGIN = "https://share.example.test/";
  const first = await f.doc("First");
  const second = await f.doc("Second");
  assert.equal(first.url, `https://example.test/p/${first.docId}`);
  await f.reply(`[First](${first.url}) and ${first.url}`);
  await f.settle();
  f.privateOnly();
  const preview = `[First](${first.url}) and [${first.url}](${first.url})\n\n[Second](${second.url})`;
  assert.equal(f.blocks().find(b => b.type === "markdown")?.text, preview);
  await (await f.click(post)).finished;
  assert.equal(f.writes()[0].fields.markdown_text, preview.replaceAll("https://example.test/", "https://share.example.test/"));
});

test("a Doc-only turn in an unverified Slack room is reviewed and posts the link on approval", async t => {
  const f = await fixture(t, "en", false);
  f.room.unavailable = true;
  const draft = await f.doc();
  await f.settle();
  f.privateOnly();
  const link = `[Report](${draft.url})`;
  assert.equal(f.blocks().find(b => b.type === "markdown")?.text, link);
  await (await f.click(post)).finished;
  assert.deepEqual(f.publicAtPost, [draft.docId]);
  assert.equal(f.writes()[0].fields.markdown_text, link);
  assert.equal(f.all("chat.delete").length, 1);
});

test("Slack reviews the entire reply when only the Doc tool saw the room as unverified", async t => {
  const f = await fixture(t, "en", false);
  f.room.unavailable = true;
  const draft = await f.doc();
  f.room.unavailable = false;
  await f.reply(draft.url);
  await f.settle();
  f.privateOnly();
  assert.equal(f.blocks().find(b => b.type === "markdown")?.text, `[${draft.url}](${draft.url})`);
  await (await f.click(reject)).finished;
  await draft.removed();
});

test("a failed second visibility change rolls back the first Doc and keeps the same review for retry", async t => {
  const f = await fixture(t);
  const first = await f.doc("First");
  const second = await f.doc("Second");
  await f.settle();
  const before = await f.pending();
  // A Doc whose author no longer matches the member cannot be published.
  await db.update(tables.doc).set({ createdByUserId: null }).where(eq(tables.doc.id, second.docId));
  await (await f.click(post)).finished;
  f.privateOnly();
  assert.equal((await readDoc({ userId: f.userId, docId: first.docId })).doc.visibility, "team");
  await assert.rejects(readDoc({ docId: first.docId }), /not_found/);
  assert.deepEqual((await f.pending())?.expiresAt, before?.expiresAt);
  assert.match(f.all("chat.postMessage").at(-1)!.text, /retry/);
  assert.equal(f.all("chat.delete").length, 0);
  await db.update(tables.doc).set({ createdByUserId: f.userId }).where(eq(tables.doc.id, second.docId));
  await (await f.click(post)).finished;
  assert.deepEqual(f.publicAtPost, [first.docId, second.docId]);
  assert.equal(await f.pending(), undefined);
});

test("deleting an account discards only its pending and staged Slack work in a kept team", async t => {
  const f = await fixture(t);
  const peer = await makeTestUser();
  t.after(() => dropTestUsers([peer]));
  await makeTestMember(f.orgId, peer);
  const draft = await f.doc();
  await f.stage();
  await f.reply("Pending");
  const staged = await f.doc();
  await f.stage("staged.pdf");
  await stageSlackFile(f.orgId, "peer", "turn", { filename: "peer.pdf", data: Buffer.from("peer") }, f.tool.abortSignal, peer);
  setDeletionDepsForTests({ emailSender: null });
  t.after(() => setDeletionDepsForTests(null));
  const result = await deleteAccountForUser({
    session: { userId: f.userId, sessionCreatedAt: new Date() }, acknowledgeOrgsToDelete: [], confirmText: "DELETE",
  });
  assert.ok(result.ok);
  await draft.removed();
  await staged.removed();
  assert.equal(await f.pending(), undefined);
  assert.equal((await f.files()).length, 1);
  assert.equal(f.all("files.delete").length, 1);
  assert.equal(f.all("chat.delete").length, 2);
  assert.ok(await db.query.member.findFirst({ where: { organizationId: f.orgId, userId: peer } }));
  f.privateOnly();
});

test("expired Slack review still removes staged team Docs after the requester is removed from the team", async t => {
  const f = await fixture(t);
  const draft = await f.doc();
  await f.reply("Expired member draft");
  const reviewKey = f.buttons()[0].value;
  await db.delete(tables.member).where(eq(tables.member.id, f.memberId));
  await db.update(tables.chatStateCache).set({ expiresAt: new Date(0) }).where(eq(tables.chatStateCache.cacheKey, reviewKey));
  await (await f.click(post)).finished;
  await draft.removed();
  assert.equal(await f.pending(), undefined);
  f.privateOnly();
});

test("readSlackRoom logs a sanitized error code when conversation metadata is unavailable", async t => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (msg: unknown) => warnings.push(String(msg)));
  let mode: "scope" | "dirty" | "throw" = "scope";
  t.mock.method(globalThis, "fetch", async () => {
    if (mode === "throw") throw new Error("network down");
    return Response.json({ ok: false, error: mode === "scope" ? "missing_scope" : "bad secret=xoxb" });
  });
  assert.deepEqual(await readSlackRoom("xoxb-test", "D123"), { audience: "unknown" });
  mode = "dirty";
  assert.deepEqual(await readSlackRoom("xoxb-test", "D123"), { audience: "unknown" });
  mode = "throw";
  assert.deepEqual(await readSlackRoom("xoxb-test", "D123"), { audience: "unknown" });
  assert.deepEqual(warnings, [
    "Slack conversation metadata unavailable (missing_scope)",
    "Slack conversation metadata unavailable (invalid_response)",
    "Slack conversation metadata unavailable (request_failed)",
  ]);
});

test("unverified self-DM replies deliver directly to the DM thread without an external review card", async t => {
  const f = await fixture(t, "en", false, "DPREVIEW", true);
  await f.stage("notes.pdf");
  const draft = await f.doc();
  await f.reply("Direct DM answer");
  await f.settle();
  assert.deepEqual(f.buttons(), []);
  assert.equal(f.all("chat.postMessage").length, 1);
  assert.equal(f.all("chat.postMessage")[0].channel, "USENDER");
  assert.equal(f.all("chat.postMessage")[0].thread_ts, "123.456");
  assert.equal(f.all("chat.postMessage")[0].markdown_text, `Direct DM answer\n\n[Report](${draft.url})`);
  assert.equal(f.all("files.completeUploadExternal").length, 1);
  assert.equal(f.all("files.completeUploadExternal")[0].channel_id, "DPREVIEW");
  assert.equal(f.all("files.completeUploadExternal")[0].thread_ts, "123.456");
  assert.deepEqual(await f.files(), []);
  assert.equal(await db.query.chatStateCache.findFirst({ where: { keyPrefix: `openwaka:slack-review:${f.orgId}` } }), undefined);
  assert.equal((await readDoc({ userId: f.userId, docId: draft.docId })).doc.visibility, "team");
  await assert.rejects(readDoc({ docId: draft.docId }), /not_found/);
});

test("unverified self-DM file-only turns upload to the DM thread and clean up the probe message", async t => {
  const f = await fixture(t, "en", false, "DPREVIEW", true);
  await f.stage("summary.pdf");
  await f.settle();
  assert.deepEqual(f.buttons(), []);
  assert.equal(f.all("chat.delete").length, 1);
  assert.equal(f.all("files.completeUploadExternal").length, 1);
  assert.equal(f.all("files.completeUploadExternal")[0].channel_id, "DPREVIEW");
  assert.equal(f.all("files.completeUploadExternal")[0].thread_ts, "123.456");
  assert.deepEqual(await f.files(), []);
  assert.equal(await db.query.chatStateCache.findFirst({ where: { keyPrefix: `openwaka:slack-review:${f.orgId}` } }), undefined);
});

test("an unverified D-channel that is not the requester's own DM still requires preview approval", async t => {
  const f = await fixture(t, "en", false, "DOTHER", true);
  await f.stage("report.pdf");
  const draft = await f.doc();
  await f.reply("Other DM draft");
  await f.settle();
  f.privateOnly();
  assert.deepEqual(f.buttons().map(b => b.action_id), [post, reject]);
  assert.ok(await f.pending());
  await assert.rejects(readDoc({ docId: draft.docId }), /not_found/);
  await (await f.click(post)).finished;
  assert.deepEqual(f.publicAtPost, [draft.docId]);
  assert.equal(f.writes().length, 2);
  assert.equal(f.all("chat.delete").length, 2);
  assert.equal(f.all("files.delete").length, 1);
});

test("verified internal Slack replies wrap bare URLs next to Chinese punctuation as Markdown links", async t => {
  const url = "https://openwaka.ai/p/c9c087f6-f578-4bed-9a59-3de7e051a5ba";
  const raw = `报告做好了：${url}，Excel 明细也发给你了。`;
  const expected = `报告做好了：[${url}](${url})，Excel 明细也发给你了。`;

  const f = await fixture(t, "zh", false);
  await f.reply(raw);
  await f.settle();
  assert.deepEqual(f.posts, [expected]);
});

test("reviewed external Slack replies wrap bare URLs next to Chinese punctuation in preview and final post", async t => {
  const url = "https://openwaka.ai/p/c9c087f6-f578-4bed-9a59-3de7e051a5ba";
  const raw = `报告做好了：${url}，Excel 明细也发给你了。`;
  const expected = `报告做好了：[${url}](${url})，Excel 明细也发给你了。`;

  const f = await fixture(t, "zh", true);
  await f.reply(raw);
  await f.settle();
  assert.equal(f.blocks().find(b => b.type === "markdown")?.text, expected);
  await (await f.click(post)).finished;
  assert.equal(f.writes()[0]?.fields.markdown_text, expected);
});

test("Slack Connect previews allow only the internal requester, and a workspace pause blocks pending posts", async t => {
  const f = await fixture(t, "en", true, "CROOM", false, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_UX = "off";
  await f.emit("turn.started");
  await f.reply("Draft");
  f.privateOnly();
  assert.equal(f.buttons()[0].text.text, "Post to #partners");
  await (await f.click(post, { user: "UPARTNER" })).finished;
  await (await f.click(reject, { user: "UPARTNER" })).finished;
  assert.ok(await f.pending());
  await db.update(tables.slackConnection).set({ allowExternalChannels: false })
    .where(eq(tables.slackConnection.organizationId, f.orgId));
  await (await f.click(post)).finished;
  f.privateOnly();
  assert.ok(await f.pending());
  await (await f.click(reject)).finished;
  assert.equal(await f.pending(), undefined);
});

test("an admin can post a Slack Connect draft and switch the channel to direct posting from the review card", async t => {
  const f = await fixture(t, "en", true, "CROOM", false, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  process.env.BETTER_AUTH_URL = "https://waka.example.test/";
  await f.emit("turn.started");
  await f.reply("Draft");
  f.privateOnly();
  assert.deepEqual(f.buttons().map(b => b.action_id), [post, postAuto, reject]);
  assert.match(f.buttons()[1].confirm!.text.text, /in #partners without asking you first\. Email, scheduled tasks and paid lookups still need approval/);
  await (await f.click(postAuto, { user: "UPARTNER" })).finished;
  assert.deepEqual(f.writes(), []);
  await (await f.click(postAuto)).finished;
  assert.equal(f.writes().length, 1);
  const saved = await db.query.slackChannelPolicy.findFirst({ where: { organizationId: f.orgId, slackChannelId: "CROOM" } });
  assert.deepEqual([saved?.threadReplyMode, saved?.newPostsMode, saved?.allowExternalPrompt, saved?.updatedByUserId],
    ["auto", "auto", false, f.userId]);
  const notice = f.all("chat.postMessage").at(-1)!;
  assert.equal(notice.channel, "DPREVIEW");
  assert.match(notice.text, /^Posted\. From now on Waka replies in <#CROOM> directly/);
  assert.match(notice.text, /<https:\/\/waka\.example\.test\/channels\|Chat apps>\.$/);
});

test("a member demoted before clicking still posts the draft but keeps the review setting", async t => {
  const f = await fixture(t, "zh", true, "CROOM", false, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  await f.emit("turn.started");
  await f.reply("Draft");
  assert.equal(f.buttons()[1].text.text, "发送，以后这个群直接发");
  await db.update(tables.member).set({ role: "member" }).where(eq(tables.member.id, f.memberId));
  await (await f.click(postAuto)).finished;
  assert.equal(f.writes().length, 1);
  assert.equal(await db.query.slackChannelPolicy.findFirst({ where: { organizationId: f.orgId } }), undefined);
  assert.match(f.all("chat.postMessage").at(-1)!.text, /只有团队管理员能改成直接发送/);
});

test("rooms reviewed for guests or an unverified audience never offer direct posting", async t => {
  const f = await fixture(t, "en", false, "CROOM", true, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  await f.emit("turn.started");
  await f.reply("Draft");
  assert.deepEqual(f.buttons().map(b => b.action_id), [post, reject]);
  assert.doesNotMatch(JSON.stringify(f.blocks()), /direct posting/);
});

test("members see which admins can turn on direct posting instead of the button", async t => {
  const f = await fixture(t, "en", true, "CROOM", false, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  const adminId = await makeTestUser();
  t.after(() => dropTestUsers([adminId]));
  await db.update(tables.user).set({ name: "Avery" }).where(eq(tables.user.id, adminId));
  await db.insert(tables.member).values({ id: "m-" + adminId, organizationId: f.orgId, userId: adminId, role: "admin" });
  await f.emit("turn.started");
  await f.reply("Draft");
  assert.deepEqual(f.buttons().map(b => b.action_id), [post, reject]);
  const notice = f.blocks().find(b => JSON.stringify(b).includes("Avery"));
  assert.ok(notice, "the review card names the admin");
  assert.equal((notice as { type: string }).type, "context");
  assert.match(JSON.stringify(notice), /To post directly, ask an admin \(Avery\)\./);
});

test("automatic Slack Connect replies use the original thread without a review", async t => {
  const f = await fixture(t, "en", true, "CROOM", false, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: f.orgId, slackTeamId: f.ctx.slack.teamId, slackChannelId: "CROOM", threadReplyMode: "auto",
  });
  await f.emit("turn.started");
  await f.reply("Direct reply for @Maya Lin");
  assert.equal(f.all("users.list").length, 0);
  assert.match(JSON.stringify([f.posts, f.writes()]), /@Maya Lin/);
  assert.equal(f.buttons().length, 0);
  assert.equal(f.posts.length + f.writes().length, 1);
});

for (const mode of ["auto", "preview", "paused"]) {
  test(`scheduled Slack Connect posts respect the new posts setting (${mode})`, async t => {
    const f = await fixture(t, "en", true, "CROOM", false, true);
    process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
    const { channelId, threadTs, teamId } = f.ctx.slack;
    const threadId = channelId + ":" + threadTs;
    const chat = await ensureChat({ organizationId: f.orgId, platform: "slack", channelId: threadId, threadRootId: f.memberId, chatType: "group" });
    const segment = { organizationId: f.orgId, turnId: randomUUID(), chatId: chat.id, parts: [] };
    const scheduledSegmentId = randomUUID();
    await db.insert(tables.message).values({ ...segment, id: segment.turnId, role: "user", createdByUserId: f.userId });
    await db.insert(tables.message).values({ ...segment, id: scheduledSegmentId, role: "assistant", status: "unknown" });
    await db.insert(tables.slackChannelPolicy).values({ organizationId: f.orgId, slackTeamId: teamId,
      slackChannelId: channelId, newPostsMode: mode === "paused" ? "auto" : mode, threadReplyMode: mode === "auto" ? "preview" : "auto" });
    if (mode === "paused") await db.update(tables.slackConnection).set({ allowExternalChannels: false })
      .where(eq(tables.slackConnection.organizationId, f.orgId));
    const current = memberAuth("waka-slack", { orgId: f.orgId, memberId: null, userId: null }, {
      scheduledVisibility: "org", scheduledRecipientMemberId: f.memberId, scheduledOccurrenceId: randomUUID(),
      scheduledSegmentId, threadId, slackTeamId: teamId,
    });
    f.tool.session.auth.current = current;
    f.tool.session.auth.initiator = current;
    await f.emit("turn.started");
    if (mode === "preview") await f.stage();
    await f.reply("Team digest for @Maya Lin");
    await f.settle();
    assert.equal(f.all("users.list").length, 0);
    const row = await db.query.message.findFirst({ where: { id: scheduledSegmentId } });
    assert.equal(row?.error, mode === "paused" ? "slack_external_paused" : null);
    assert.equal(row?.status, mode === "paused" ? "failed" : "done");
    if (mode === "auto") {
      assert.equal(f.buttons().length, 0);
      assert.equal(f.posts.length + f.writes().length, 1);
    } else if (mode === "preview") {
      f.privateOnly();
      assert.equal(f.all("chat.postMessage")[0].channel, "USENDER");
      assert.equal(f.buttons()[0].text.text, "Post to #partners");
      await (await f.click(post)).finished;
      assert.equal(f.writes().length, 2);
      assert.equal(f.writes()[0].fields.thread_ts, threadTs);
      assert.equal(f.writes()[1].fields.channel_id, channelId);
    } else {
      f.privateOnly();
      assert.equal(f.buttons().length, 0);
    }
  });
}

test("external team service publishes team Docs without granting member or public access", async t => {
  const f = await fixture(t, "en", true, "CROOM", false, true);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  const { channelId, threadTs, teamId } = f.ctx.slack;
  await db.insert(tables.slackChannelPolicy).values({ organizationId: f.orgId, slackTeamId: teamId,
    slackChannelId: channelId, allowExternalPrompt: true, threadReplyMode: "auto" });
  const current = memberAuth("waka-slack", { orgId: f.orgId, memberId: null, userId: null }, {
    slackThreadId: channelId + ":" + threadTs, slackTeamId: teamId, slackUserId: "UPARTNER", slackExternalSender: "true",
  });
  f.tool.session.auth.current = current;
  f.tool.session.auth.initiator = current;
  await f.emit("turn.started");
  const { docId } = await f.doc();
  const { doc, version } = await readDoc({ docId, userId: f.userId });
  assert.equal(doc.createdByUserId, null);
  assert.equal(version.createdByUserId, null);
  assert.equal(f.buttons().length, 0);
});

for (const mode of ["auto", "preview", "paused", "revoked"]) {
  test(`a team-owned Slack Connect task checks the live installation and policy before delivery (${mode})`, async t => {
    const f = await fixture(t, "en", true, "CROOM", false, true);
    const organizationId = f.orgId;
    process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = organizationId;
    const { channelId, threadTs, teamId } = f.ctx.slack;
    const connection = await db.query.slackConnection.findFirst({ where: { organizationId } });
    assert.ok(connection);
    const chat = await ensureChat({ organizationId, platform: "slack", channelId: channelId + ":" + threadTs,
      threadRootId: connection.id, chatType: "group" });
    const [policy] = await db.insert(tables.slackChannelPolicy).values({ organizationId, slackTeamId: teamId,
      slackChannelId: channelId, allowExternalPrompt: true, threadReplyMode: "auto", newPostsMode: "auto" }).returning();
    const at = new Date(Date.now() - 60_000);
    const reminder = await createReminder({ organizationId, createdByUserId: null, chatId: chat.id, title: "Digest",
      instruction: "Check updates", visibility: "org", timeZone: "UTC", schedule: { kind: "once", at: at.toISOString().slice(0, 16) },
      now: new Date(at.getTime() - 60_000) });
    const jobs: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
    await dispatchDueReminders(async job => { jobs.push(job); }, undefined, { reminderIds: [reminder.id] });
    assert.equal(jobs.length, 1);
    const { auth } = jobs[0];
    assert.equal(auth.principalType, "service");
    assert.equal(auth.principalId, organizationId);
    assert.ok(!("scheduledRecipientMemberId" in auth.attributes));
    f.tool.session.auth.current = auth;
    f.tool.session.auth.initiator = auth;
    const { abortSignal, session } = f.tool;
    assert.equal((await memoryGrant("organization", session.auth, abortSignal))?.writable, false);
    assert.equal(await memoryGrant("personal", session.auth, abortSignal), undefined);
    assert.equal((await memoryGrant("task", session.auth, abortSignal))?.writable, true);
    await f.emit("turn.started");
    if (mode === "paused") await db.update(tables.slackConnection).set({ allowExternalChannels: false })
      .where(eq(tables.slackConnection.id, connection.id));
    if (mode === "preview") await db.update(tables.slackChannelPolicy).set({ newPostsMode: "preview" })
      .where(eq(tables.slackChannelPolicy.id, policy.id));
    if (mode === "revoked") await db.update(tables.slackChannelPolicy).set({ allowExternalPrompt: false })
      .where(eq(tables.slackChannelPolicy.id, policy.id));
    await f.reply("Team digest");
    await f.settle();
    const segment = await db.query.message.findFirst({ where: { id: String(Reflect.get(auth.attributes, "scheduledSegmentId")) } });
    assert.equal(segment?.error, mode === "paused" ? "slack_external_paused" : mode === "preview" ? "slack_preview_requires_member" :
      mode === "revoked" ? "slack_task_audience_unavailable" : null);
    assert.equal(segment?.status, mode === "auto" ? "done" : "failed");
    assert.equal(f.buttons().length, 0);
    if (mode === "auto") assert.equal(f.posts.length + f.writes().length, 1);
    else f.privateOnly();
  });
}

test("Slack reasoning and narration content.completed events reuse turn.started audience while final replies still check live", async t => {
  const f = await fixture(t, "en", false, "CINTERNAL");
  const infoCallsBefore = f.all("conversations.info").length;
  const usersListBefore = f.all("users.list").length;
  assert.equal(infoCallsBefore, 1);
  assert.equal(usersListBefore, 1);

  await f.emit("content.completed", { kind: "reasoning", runId: "r1", value: "Thinking about tools" });
  await f.emit("content.completed", { kind: "text", phase: "narration", runId: "r1", value: "Checking data" });
  await f.emit("content.completed", { kind: "text", phase: "reply", runId: "r1", value: "" });
  assert.equal(f.all("conversations.info").length, infoCallsBefore);
  assert.equal(f.all("users.list").length, usersListBefore);

  // A cut-off generation never posts, even internally. The final reply still checks the live audience.
  await f.emit("content.completed", { kind: "text", phase: "reply", runId: "r1", value: "partial", interrupted: true });
  assert.equal(f.posts.length + f.writes().length, 0);
  f.room.external = true;
  await f.reply("Final team reply");
  await f.settle();
  assert.ok(f.all("conversations.info").length > infoCallsBefore);
  f.privateOnly();
});
