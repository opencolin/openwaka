import { consumeImessageBindCode, db, hashImessageBindCode, requireRow, tables, whereSql } from "@waka/db";

import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { DELETE, GET, POST } from "../../app/api/orgs/[orgId]/channels/imessage/route";
import { parseImessageLinkCode, parseImessageStatus, validImessageOpenUrl } from "../imessage-link-view";
import { captureProductEvents, ownProperties } from "../analytics/capture-fixture";
import { setSessionResolverForTests } from "../auth/session-user";

const tag = randomUUID().slice(0, 8);
const orgId = randomUUID();
const memberUser = randomUUID();
const otherUser = randomUUID();
const outsider = randomUUID();
const line = "+15550002222";
const settings = {
  LINQ_PHONE_NUMBER: "+1 (555) 000-2222",
  LINQ_API_KEY: "test-linq-key",
  LINQ_WEBHOOK_SECRET: "whsec_test",
};
const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));

type Status = { available: boolean; phoneNumber: string | null; linked: boolean; handle: string | null; linkedAt: string | null; pendingUntil: string | null; openUrl: string | null };

function params() {
  return { params: Promise.resolve({ orgId }) };
}

function request(method: string) {
  return new Request(`http://localhost/api/orgs/${orgId}/channels/imessage`, { method });
}

async function as(userId: string) {
  setSessionResolverForTests(async () => userId);
}

async function status() {
  return (await (await GET(request("GET"), params())).json()) as Status;
}

async function memberIdOf(userId: string) {
  return (await db.query.member.findFirst({ where: { organizationId: orgId, userId }, columns: { id: true } }).then(requireRow)).id;
}

before(async () => {
  Object.assign(process.env, settings);
  for (const id of [memberUser, otherUser, outsider]) {
    await db.insert(tables.user).values({ id, name: "User", email: `${id}@example.com`, emailVerified: true });
  }
  await db.insert(tables.organization).values({ id: orgId, name: "iMessage link org", slug: `imsg-link-${tag}` });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: memberUser, role: "member" });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: otherUser, role: "admin" });
});

after(async () => {
  for (const key of Object.keys(settings)) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  setSessionResolverForTests();
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId));
  await db.delete(tables.user).where(inArray(tables.user.id, [memberUser, otherUser, outsider]));
  await db.$client.end();
});

describe("imessage link route", { concurrency: 1 }, () => {
  it("asks a member with an unverified email to verify it before issuing a code", async () => {
    await as(otherUser);
    await db.update(tables.user).set({ emailVerified: false }).where(eq(tables.user.id, otherUser));
    try {
      const refused = await POST(request("POST"), params());
      assert.equal(refused.status, 403);
      assert.deepEqual(await refused.json(), { error: "email_verification_required" });
      assert.equal(await db.$count(tables.imessageBinding, eq(tables.imessageBinding.memberId, await memberIdOf(otherUser))), 0);
    } finally {
      await db.update(tables.user).set({ emailVerified: true }).where(eq(tables.user.id, otherUser));
    }
  });

  it("gives a member their own code with an sms: link and QR, and keeps only its hash", async () => {
    await as(outsider);
    assert.equal((await POST(request("POST"), params())).status, 404);
    assert.equal((await GET(request("GET"), params())).status, 404);

    await as(memberUser);
    assert.deepEqual(await status(), { available: true, phoneNumber: line, linked: false, handle: null, linkedAt: null, pendingUntil: null, openUrl: null });
    const started = await POST(request("POST"), params());
    assert.equal(started.status, 200);
    const body = (await started.json()) as { code: string; expiresAt: string; link: string; qrImage: string; phoneNumber: string };
    assert.match(body.code, /^IMSG(?:-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
    assert.equal(body.phoneNumber, line);
    assert.equal(body.link, `sms:${line}?&body=${encodeURIComponent(body.code)}`);
    assert.match(body.qrImage, /^data:image\/png;base64,/);
    assert.deepEqual(parseImessageLinkCode(body), body);
    const row = await db.query.imessageBinding.findFirst({ where: { member: { organizationId: orgId, userId: memberUser } } }).then(requireRow);
    assert.equal(row.codeHash, hashImessageBindCode(body.code));
    assert.equal(row.handle, null);
    assert.equal(JSON.stringify(row).includes(body.code), false);
    assert.deepEqual(await status(), { available: true, phoneNumber: line, linked: false, handle: null, linkedAt: null, pendingUntil: body.expiresAt, openUrl: null });
  });

  it("shows the link once the sender confirms, only to its member, and unlinks it", async (t) => {
    const events = captureProductEvents(t);
    await as(memberUser);
    const { code } = (await (await POST(request("POST"), params())).json()) as { code: string };
    const handle = `+1202${String(randomInt(1_000_000, 9_999_999))}`;
    const consume = (confirmed: boolean) => consumeImessageBindCode({ codeHash: hashImessageBindCode(code), handle, threadId: `thread-${tag}`, line, confirmed });

    // A code alone links nothing until the sender replies YES.
    assert.equal((await consume(false)).status, "needs_confirmation");
    assert.equal((await status()).linked, false);
    assert.equal((await consume(true)).status, "linked");

    const linked = await status();
    assert.equal(linked.linked, true);
    assert.equal(linked.handle, handle);
    assert.equal(linked.pendingUntil, null);
    assert.equal(linked.openUrl, `sms:${line}`);
    assert.ok(linked.linkedAt && !Number.isNaN(Date.parse(linked.linkedAt)));
    assert.deepEqual(parseImessageStatus(linked), { available: true, linked: true, handle, pendingUntil: null, openUrl: `sms:${line}` });

    // An admin sees only their own link, cannot remove the member's, and a code of their own leaves it alone.
    await as(otherUser);
    const adminView = await status();
    assert.equal(adminView.linked, false);
    assert.equal(adminView.handle, null);
    assert.equal(JSON.stringify(adminView).includes(handle), false);
    assert.deepEqual(await (await DELETE(request("DELETE"), params())).json(), { removed: false });
    assert.equal((await POST(request("POST"), params())).status, 200);
    assert.deepEqual(await (await DELETE(request("DELETE"), params())).json(), { removed: true });
    // Discarding an unused code is not a disconnect.
    await events.none();
    await as(memberUser);
    assert.equal((await status()).handle, handle);

    // A link made through another line is not connected after the deployment moves to a new line.
    process.env.LINQ_PHONE_NUMBER = "+15550003333";
    try {
      const moved = await status();
      assert.equal(moved.linked, false);
      assert.equal(moved.openUrl, null);
      assert.equal(moved.phoneNumber, "+15550003333");
    } finally {
      process.env.LINQ_PHONE_NUMBER = settings.LINQ_PHONE_NUMBER;
    }

    assert.deepEqual(await (await DELETE(request("DELETE"), params())).json(), { removed: true });
    const disconnected = await events.next();
    assert.deepEqual([disconnected.event, disconnected.distinct_id], ["waka_channel_disconnected", memberUser]);
    assert.deepEqual(ownProperties(disconnected), { source: "web", product: "waka", org_id: orgId, channel: "imessage" });
    assert.deepEqual(await status(), { available: true, phoneNumber: line, linked: false, handle: null, linkedAt: null, pendingUntil: null, openUrl: null });
    assert.equal(await db.$count(tables.imessageBinding, eq(tables.imessageBinding.memberId, await memberIdOf(memberUser))), 0);
    assert.equal(await db.$count(tables.imessageBinding, whereSql("imessageBinding", { member: { organizationId: orgId } })), 0);
  });

  it("refuses new codes when a Linq setting is missing", async () => {
    delete process.env.LINQ_API_KEY;
    try {
      await as(memberUser);
      const refused = await POST(request("POST"), params());
      assert.equal(refused.status, 403);
      assert.deepEqual(await refused.json(), { error: "imessage_unavailable" });
      const view = await status();
      assert.equal(view.available, false);
      assert.equal(view.phoneNumber, null);
    } finally {
      process.env.LINQ_API_KEY = settings.LINQ_API_KEY;
    }
  });
});

describe("imessage link view", () => {
  const code = "IMSG-7K2M-Q9XD-4T6W-8HPN";
  const good = { code, expiresAt: "2026-12-12T10:00:00.000Z", link: `sms:${line}?&body=${code}`, qrImage: "data:image/png;base64,iVBORw0KGgo=", phoneNumber: line };

  it("accepts only the shape the server builds", () => {
    assert.deepEqual(parseImessageLinkCode(good), good);
    assert.equal(parseImessageLinkCode({ ...good, link: `javascript:alert(1)//sms:${line}` }), null);
    assert.equal(parseImessageLinkCode({ ...good, link: `sms:+15559999999?&body=${code}` }), null);
    assert.equal(parseImessageLinkCode({ ...good, link: `sms:${line}?&body=${code}&x=1` }), null);
    assert.equal(parseImessageLinkCode({ ...good, phoneNumber: "15550002222", link: `sms:15550002222?&body=${code}` }), null);
    assert.equal(parseImessageLinkCode({ ...good, qrImage: "https://example.com/qr.png" }), null);
    assert.equal(parseImessageLinkCode({ ...good, code: "WAKA-7K2M-Q9XD-4T6W-8HPN", link: `sms:${line}?&body=WAKA-7K2M-Q9XD-4T6W-8HPN` }), null);
    assert.equal(parseImessageLinkCode({ ...good, expiresAt: 5 }), null);
    // Without a number to text, the code comes alone; a partial set of the other fields is refused.
    assert.deepEqual(parseImessageLinkCode({ code, expiresAt: good.expiresAt }), { code, expiresAt: good.expiresAt });
    assert.equal(parseImessageLinkCode({ code, expiresAt: good.expiresAt, link: good.link }), null);
  });

  it("opens a chat only through an sms: URL of a phone number, and only while linked", () => {
    assert.equal(validImessageOpenUrl(`sms:${line}`), `sms:${line}`);
    assert.equal(validImessageOpenUrl("sms:+1555000222<script>"), null);
    assert.equal(validImessageOpenUrl("https://example.com"), null);
    assert.equal(validImessageOpenUrl(`sms:${line}?&body=hi`), null);
    assert.equal(parseImessageStatus({ available: true, linked: false, openUrl: `sms:${line}`, handle: "+12025550123" }).openUrl, null);
    assert.equal(parseImessageStatus({ available: true, linked: false, openUrl: `sms:${line}`, handle: "+12025550123" }).handle, null);
    assert.equal(parseImessageStatus({ available: true, linked: true, openUrl: "tel:+15550002222", handle: 5 }).openUrl, null);
  });
});
