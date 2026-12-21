import { db, fileScopePrefix, LocalDirObjectStore, requireRow, sha256Hex, tables, webThreadId } from "@waka/db";
import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { ToolContext } from "eve/tools";

import { memberAuth } from "../../agent/lib/whatsapp-auth";
import { fileSender } from "../../agent/tools/send_file";
import { GET } from "../../app/api/orgs/[orgId]/files/[hash]/[filename]/route";
import { setSessionResolverForTests } from "../auth/session-user";
import { workspaceBlobStore } from "./blob-runtime";

const sendFile = fileSender();

test("web send_file keeps binary versions private to the member who received them", async (t) => {
  const orgId = randomUUID(), memberId = randomUUID(), userId = randomUUID();
  const colleagueId = randomUUID();
  const filename = "Vendas (São Paulo).xlsx";
  const dir = await mkdtemp(join(tmpdir(), "waka-sent-file-"));
  t.mock.property(process, "env", { ...process.env, S3_BUCKET_NAME: "", WAKA_S3_BUCKET_NAME: "", WAKA_LOCAL_BLOB_DIR: dir, WAKA_DEV_HEADER_AUTH: "" });
  await db.insert(tables.organization).values({ id: orgId, name: "Shop", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Merchant", email: userId + "@test.invalid" });
  await db.insert(tables.member).values({ id: memberId, userId, organizationId: orgId, role: "member" });
  await db.insert(tables.user).values({ id: colleagueId, name: "Colleague", email: colleagueId + "@test.invalid",
  });
  await db.insert(tables.member).values({ id: randomUUID(), userId: colleagueId, organizationId: orgId, role: "admin" });
  t.after(async () => {
    setSessionResolverForTests();
    await rm(dir, { recursive: true, force: true });
    await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    await db.delete(tables.user).where(inArray(tables.user.id, [userId, colleagueId]));
  });

  const threadId = webThreadId(memberId);
  const current = memberAuth("waka-web", { orgId, userId, memberId }, { webThreadId: threadId });
  async function send(bytes: Uint8Array) {
    const ctx = {
      session: { auth: { current } }, channel: { metadata: { threadId } }, abortSignal: new AbortController().signal,
      getSandbox: async () => ({
        run: async () => ({ exitCode: 0, stdout: "/workspace/outputs/" + filename, stderr: "" }),
        readFile: async () => new Response(Buffer.from(bytes)).body,
      }),
    } as unknown as ToolContext;
    const result = await sendFile.execute({ path: "outputs/" + filename }, ctx);
    assert.ok("url" in result && result.url);
    const url = new URL(result.url);
    return () => GET(new Request(url), { params: Promise.resolve({ orgId, hash: url.pathname.split("/").at(-2)!, filename }) });
  }

  const bytes = Buffer.from([0x50, 0x4b, 3, 4, 0, 255, 0]);
  const first = await send(bytes);
  const objects = workspaceBlobStore().objects();
  const path = `workspace/outputs/shared/${sha256Hex(bytes)}/${filename}`;
  assert.ok(await objects.head(fileScopePrefix({ kind: "user", organizationId: orgId, userId }) + path));
  assert.equal(await objects.head(fileScopePrefix({ kind: "org", organizationId: orgId }) + path), null);
  const second = await send(Buffer.from("updated"));
  setSessionResolverForTests(async () => null);
  assert.equal((await first()).status, 401);
  setSessionResolverForTests(async () => colleagueId);
  assert.equal((await first()).status, 404);
  setSessionResolverForTests(async () => userId);
  const file = await first();
  assert.equal(file.status, 200);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  assert.match(file.headers.get("content-disposition")!, /^attachment; .*S%C3%A3o%20Paulo/);
  assert.equal(file.headers.get("content-type"), "application/octet-stream");
  assert.equal(await (await second()).text(), "updated");
  await db.delete(tables.member).where(eq(tables.member.id, memberId)).returning().then(([row]) => requireRow(row));
  assert.equal((await first()).status, 404);
});

test("web chat images and videos are served inline, with byte ranges for video", async (t) => {
  const orgId = randomUUID(), memberId = randomUUID(), userId = randomUUID();
  const dir = await mkdtemp(join(tmpdir(), "waka-sent-media-"));
  t.mock.property(process, "env", { ...process.env, S3_BUCKET_NAME: "", WAKA_S3_BUCKET_NAME: "", WAKA_LOCAL_BLOB_DIR: dir, WAKA_DEV_HEADER_AUTH: "" });
  await db.insert(tables.organization).values({ id: orgId, name: "Media", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Merchant", email: userId + "@test.invalid" });
  await db.insert(tables.member).values({ id: memberId, userId, organizationId: orgId, role: "member" });
  t.after(async () => {
    setSessionResolverForTests();
    await rm(dir, { recursive: true, force: true });
    await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    await db.delete(tables.user).where(eq(tables.user.id, userId));
  });
  const threadId = webThreadId(memberId);
  const current = memberAuth("waka-web", { orgId, userId, memberId }, { webThreadId: threadId });
  async function send(filename: string, bytes: Uint8Array) {
    const ctx = {
      session: { auth: { current } }, channel: { metadata: { threadId } }, abortSignal: new AbortController().signal,
      getSandbox: async () => ({
        run: async () => ({ exitCode: 0, stdout: "/workspace/outputs/" + filename, stderr: "" }),
        readFile: async () => new Response(Buffer.from(bytes)).body,
      }),
    } as unknown as ToolContext;
    const result = await sendFile.execute({ path: "outputs/" + filename }, ctx);
    assert.ok("url" in result && result.url);
    const url = new URL(result.url);
    return (headers?: HeadersInit) => GET(new Request(url, { headers }), { params: Promise.resolve({ orgId, hash: url.pathname.split("/").at(-2)!, filename }) });
  }
  setSessionResolverForTests(async () => userId);

  const image = await (await send("us30y-trend.png", Buffer.from("png-bytes")))();
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.match(image.headers.get("content-disposition")!, /^inline; filename\*=UTF-8''us30y-trend\.png$/);
  assert.equal(image.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await image.text(), "png-bytes");

  const svg = await (await send("logo.svg", Buffer.from("<svg onload=alert(1)>")))();
  assert.equal(svg.headers.get("content-type"), "application/octet-stream");
  assert.match(svg.headers.get("content-disposition")!, /^attachment;/);

  const video = await send("demo.mp4", Buffer.from("0123456789"));
  const whole = await video();
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  assert.equal(whole.headers.get("accept-ranges"), "bytes");
  assert.equal(whole.headers.get("content-length"), "10");
  const part = await video({ range: "bytes=2-5" });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(part.headers.get("content-length"), "4");
  assert.equal(await part.text(), "2345");
  const tail = await video({ range: "bytes=7-" });
  assert.equal(tail.status, 206);
  assert.equal(await tail.text(), "789");
  const past = await video({ range: "bytes=10-" });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get("content-range"), "bytes */10");
  const several = await video({ range: "bytes=0-1,4-5" });
  assert.equal(several.status, 200);
  assert.equal(await several.text(), "0123456789");

  setSessionResolverForTests(async () => null);
  assert.equal((await video({ range: "bytes=0-1" })).status, 401);
});

test("cancelling a Telegram file delivery aborts the multipart upload to the bound chat", async (t) => {
  const orgId = randomUUID(), memberId = randomUUID(), userId = randomUUID();
  const chatId = "57423389", boundAt = new Date();
  await db.insert(tables.organization).values({ id: orgId, name: "Telegram", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Merchant", email: userId + "@test.invalid" });
  await db.insert(tables.member).values({
    id: memberId, userId, organizationId: orgId, role: "member",
  });
  t.after(async () => {
    await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    await db.delete(tables.user).where(eq(tables.user.id, userId)).returning().then(([row]) => requireRow(row));
  });
  await db.insert(tables.telegramBinding).values({ memberId, telegramUserId: chatId, boundAt });
  t.mock.property(process, "env", { ...process.env, TELEGRAM_BOT_TOKEN: "fixture-token" });
  const abort = new AbortController();
  let aborted = false;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    assert.ok(init.body instanceof FormData);
    assert.equal(init.body.get("chat_id"), chatId);
    assert.equal((init.body.get("document") as File).name, "report.txt");
    abort.abort();
    aborted = Boolean(init.signal?.aborted);
    throw abort.signal.reason;
  });
  const current = memberAuth("waka-telegram", { orgId, memberId, userId }, { telegramUserId: chatId, telegramBoundAt: boundAt.toISOString() });
  const ctx = {
    session: { auth: { current } }, channel: { metadata: { chatId } }, abortSignal: abort.signal,
    getSandbox: async () => ({
        run: async () => ({ exitCode: 0, stdout: "/workspace/outputs/report.txt", stderr: "" }),
        readFile: async () => new Response("report").body,
      }),
  } as unknown as ToolContext;
  await assert.rejects(async () => sendFile.execute({ path: "outputs/report.txt" }, ctx));
  assert.ok(aborted);
});

test("shared media range requests stream via openStream without buffering whole objects, support suffix ranges, cancellation, and version changes", async (t) => {
  const orgId = randomUUID(), memberId = randomUUID(), userId = randomUUID();
  const dir = await mkdtemp(join(tmpdir(), "waka-range-stream-"));
  t.mock.property(process, "env", { ...process.env, S3_BUCKET_NAME: "", WAKA_S3_BUCKET_NAME: "", WAKA_LOCAL_BLOB_DIR: dir, WAKA_DEV_HEADER_AUTH: "" });
  await db.insert(tables.organization).values({ id: orgId, name: "Range", slug: orgId });
  await db.insert(tables.user).values({ id: userId, name: "Merchant", email: userId + "@test.invalid" });
  await db.insert(tables.member).values({ id: memberId, userId, organizationId: orgId, role: "member" });
  t.after(async () => {
    setSessionResolverForTests();
    await rm(dir, { recursive: true, force: true });
    await db.delete(tables.organization).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    await db.delete(tables.user).where(eq(tables.user.id, userId));
  });
  setSessionResolverForTests(async () => userId);

  const bytes = Buffer.from("abcdefghij");
  const hash = sha256Hex(bytes);
  const filename = "clip.mp4";
  const key = `${fileScopePrefix({ kind: "user", organizationId: orgId, userId })}workspace/outputs/shared/${hash}/${filename}`;
  const objects = workspaceBlobStore().objects();
  await objects.put(key, bytes, { contentType: "video/mp4" });

  let getCalls = 0;
  let openStreamCalls = 0;
  const origGet = LocalDirObjectStore.prototype.get;
  const origOpenStream = LocalDirObjectStore.prototype.openStream;
  t.mock.method(LocalDirObjectStore.prototype, "get", async function (this: LocalDirObjectStore, ...args: Parameters<LocalDirObjectStore["get"]>) {
    getCalls += 1;
    return origGet.apply(this, args);
  });
  t.mock.method(LocalDirObjectStore.prototype, "openStream", async function (this: LocalDirObjectStore, ...args: Parameters<LocalDirObjectStore["openStream"]>) {
    openStreamCalls += 1;
    return origOpenStream.apply(this, args);
  });

  const url = `https://waka.test/api/orgs/${orgId}/files/${hash}/${filename}`;
  // Suffix range bytes=-4 returns last 4 bytes with private headers and 0 whole-object get() calls.
  const suffix = await GET(new Request(url, { headers: { range: "bytes=-4" } }), { params: Promise.resolve({ orgId, hash, filename }) });
  assert.equal(suffix.status, 206);
  assert.equal(suffix.headers.get("content-range"), "bytes 6-9/10");
  assert.equal(suffix.headers.get("content-length"), "4");
  assert.equal(suffix.headers.get("cache-control"), "private, no-store");
  assert.equal(suffix.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await suffix.text(), "ghij");
  assert.equal(getCalls, 0);
  assert.equal(openStreamCalls, 1);

  // Request cancellation aborts before serving.
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => GET(new Request(url, { headers: { range: "bytes=0-3" }, signal: ac.signal }), {
    params: Promise.resolve({ orgId, hash, filename }),
  }), { name: "AbortError" });
  assert.equal(getCalls, 0);

  // Object version change between head and openStream retries cleanly and serves the new version's range.
  let flipped = false;
  const origHead = LocalDirObjectStore.prototype.head;
  t.mock.method(LocalDirObjectStore.prototype, "head", async function (this: LocalDirObjectStore, k: string) {
    const meta = await origHead.call(this, k);
    if (!flipped && k === key) {
      flipped = true;
      await objects.put(key, Buffer.from("WXYZ456789012"), { contentType: "video/mp4" });
    }
    return meta;
  });
  const retried = await GET(new Request(url, { headers: { range: "bytes=0-3" } }), { params: Promise.resolve({ orgId, hash, filename }) });
  assert.equal(retried.status, 206);
  assert.equal(retried.headers.get("content-range"), "bytes 0-3/13");
  assert.equal(await retried.text(), "WXYZ");
  assert.equal(getCalls, 0);
});
