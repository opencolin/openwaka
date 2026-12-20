import * as tables from "./schema";
import { requireRow } from "./client";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";

import { hashImessageBindCode, imessageKeyPrefix } from "./imessage.ts";
import { db } from "./client.ts";
import { dropTestOrgs, dropTestUsers, makeTestMember, makeTestOrg, makeTestUser } from "@waka/db/testing";
import {
  confirmImessageChat,
  consumeImessageBindCode,
  deleteImessageBinding,
  imessageBindingView,
  imessageGroupAccess,
  imessageGroupThreadsOf,
  imessageMemberOf,
  startImessageBinding,
} from "./imessage-binding.ts";
import { collectOrgMemoryKeys, deleteOrganizationDatabaseRecords, loadOrgDeletionSnapshot } from "./deletion.ts";
import { ensureChat } from "./chat.ts";

const LINE = `+1202555${String(Date.now()).slice(-4)}`;
const KEY_PREFIX = imessageKeyPrefix(LINE);
const orgs = new Set<string>();
const users = new Set<string>();

after(async () => {
  await dropTestOrgs(orgs);
  await dropTestUsers(users);
  await db.execute(sql`DELETE FROM chat_state_lists WHERE key_prefix = ${KEY_PREFIX}`);
  await db.execute(sql`DELETE FROM chat_state_cache WHERE key_prefix = ${KEY_PREFIX}`);
  await db.execute(sql`DELETE FROM chat_state_subscriptions WHERE key_prefix = ${KEY_PREFIX}`);
  await db.$client.end();
});

async function member(orgName = "Shop"): Promise<{ organizationId: string; userId: string; memberId: string }> {
  const organizationId = await makeTestOrg(`im_${randomUUID()}`);
  await db.update(tables.organization).set({ name: orgName }).where(eq(tables.organization.id, organizationId)).returning().then(([row]) => requireRow(row));
  const userId = await makeTestUser();
  await db.update(tables.user).set({ emailVerified: true }).where(eq(tables.user.id, userId));
  orgs.add(organizationId);
  users.add(userId);
  await makeTestMember(organizationId, userId);
  return { organizationId, userId, memberId: `m-${organizationId}-${userId}` };
}

/** A sender and the Linq chat it writes through. */
function sender() {
  const digits = randomUUID().replace(/\D/g, "").padEnd(10, "0").slice(0, 10);
  return { handle: `+1${digits}`, threadId: `linq:${randomUUID()}`, line: LINE };
}

/** The sender texts the code and agrees to the team it names. */
function send(code: string, from: ReturnType<typeof sender>, confirmed = true) {
  return consumeImessageBindCode({ codeHash: hashImessageBindCode(code), ...from, confirmed });
}

async function seedHistory(threadId: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO chat_state_lists (key_prefix, list_key, value, expires_at)
    VALUES (${KEY_PREFIX}, ${`msg-history:${threadId}`}, '{}', now() + interval '1 day')
  `);
}

async function historyRows(threadId: string): Promise<number> {
  const rows = await db.execute<{ count: bigint }>(sql`
    SELECT count(*)::bigint AS count FROM chat_state_lists
    WHERE key_prefix = ${KEY_PREFIX} AND list_key = ${`msg-history:${threadId}`}
  `, "objects");
  return Number(rows[0]?.count ?? 0);
}

function row(memberId: string) {
  return db.query.imessageBinding.findFirst({ where: { memberId } }).then((found) => found ?? null);
}

describe("imessage binding", () => {
  it("links the handle that sends the code, once", async () => {
    const shop = await member("Shop One");
    const phone = sender();
    const { code, expiresAt } = await startImessageBinding(shop.memberId);
    assert.ok(expiresAt.getTime() > Date.now());
    assert.deepEqual(await imessageBindingView(shop.memberId, LINE), { linked: false, handle: null, linkedAt: null, pendingUntil: expiresAt });
    assert.notEqual((await row(shop.memberId))?.codeHash, code);

    assert.deepEqual(await send(code, phone), {
      status: "linked",
      organizationId: shop.organizationId,
      organizationName: "Shop One",
      userId: shop.userId,
      memberId: shop.memberId,
    });
    assert.deepEqual(await imessageMemberOf(phone.handle), {
      memberId: shop.memberId, organizationId: shop.organizationId, userId: shop.userId, threadId: phone.threadId, line: LINE,
    });
    const view = await imessageBindingView(shop.memberId, LINE);
    assert.equal(view.linked, true);
    assert.equal(view.handle, phone.handle);
    assert.equal(view.pendingUntil, null);

    // The code is cleared when it is used: sending it again does nothing.
    assert.deepEqual(await send(code, phone), { status: "invalid" });
  });

  it("rejects an expired code and an unknown code", async () => {
    const shop = await member();
    const phone = sender();
    const { code } = await startImessageBinding(shop.memberId, new Date(Date.now() - 11 * 60 * 1000));
    assert.deepEqual(await send(code, phone), { status: "invalid" });
    assert.deepEqual(await send("IMSG-0000-0000-0000-0000", phone), { status: "invalid" });
    assert.equal(await imessageMemberOf(phone.handle), null);
    assert.equal((await imessageBindingView(shop.memberId, LINE)).pendingUntil, null);
  });

  it("links nothing while the code's member has an unverified email", async () => {
    const shop = await member();
    const phone = sender();
    const { code } = await startImessageBinding(shop.memberId);
    await db.update(tables.user).set({ emailVerified: false }).where(eq(tables.user.id, shop.userId));
    assert.deepEqual(await send(code, phone), { status: "email_verification_required" });
    assert.equal(await imessageMemberOf(phone.handle), null);
    await db.update(tables.user).set({ emailVerified: true }).where(eq(tables.user.id, shop.userId));
    assert.equal((await send(code, phone)).status, "linked");
  });

  it("links nothing on a code alone: the sender confirms the team first", async () => {
    const shop = await member("Shop One");
    const phone = sender();
    const { code, expiresAt } = await startImessageBinding(shop.memberId);
    assert.deepEqual(await send(code, phone, false), { status: "needs_confirmation", fromOrganizationName: null, toOrganizationName: "Shop One" });
    assert.equal(await imessageMemberOf(phone.handle), null);
    // The code is not spent by asking: it links once the sender confirms.
    assert.equal((await imessageBindingView(shop.memberId, LINE)).pendingUntil?.getTime(), expiresAt.getTime());
    assert.equal((await send(code, phone)).status, "linked");

    // The same handle linking to the same member again has nothing to confirm.
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, phone, false)).status, "linked");
  });

  it("does not move a handle that another member holds on a code alone", async () => {
    const first = await member("First");
    const second = await member("Second");
    const phone = sender();
    const one = await startImessageBinding(first.memberId);
    assert.equal((await send(one.code, phone)).status, "linked");
    await seedHistory(phone.threadId);

    const two = await startImessageBinding(second.memberId);
    assert.deepEqual(await send(two.code, phone, false), { status: "needs_confirmation", fromOrganizationName: "First", toOrganizationName: "Second" });
    // Nothing changed: the handle, its history and the pending code are as they were.
    assert.equal((await imessageMemberOf(phone.handle))?.memberId, first.memberId);
    assert.equal(await historyRows(phone.threadId), 1);
    assert.equal((await imessageBindingView(second.memberId, LINE)).pendingUntil?.getTime(), two.expiresAt.getTime());
    // Asking again gives the same answer; the code is not spent by the refusal.
    assert.equal((await send(two.code, phone, false)).status, "needs_confirmation");
  });

  it("moves the handle once the sender confirms, and deletes its old thread history", async () => {
    const first = await member("First");
    const second = await member("Second");
    const phone = sender();
    const bystander = sender();
    assert.equal((await send((await startImessageBinding(first.memberId)).code, phone)).status, "linked");
    await seedHistory(phone.threadId);
    await seedHistory(bystander.threadId);

    const two = await startImessageBinding(second.memberId);
    const moved = await send(two.code, phone);
    assert.equal(moved.status === "linked" && moved.organizationId, second.organizationId);
    assert.equal((await imessageMemberOf(phone.handle))?.memberId, second.memberId);
    // The first member had no pending code, so the row is gone.
    assert.equal(await row(first.memberId), null);
    assert.equal(await historyRows(phone.threadId), 0);
    assert.equal(await historyRows(bystander.threadId), 1);
  });

  it("keeps the previous member's pending code when the handle moves", async () => {
    const first = await member();
    const second = await member();
    const phone = sender();
    assert.equal((await send((await startImessageBinding(first.memberId)).code, phone)).status, "linked");
    const pending = await startImessageBinding(first.memberId);
    assert.equal((await send((await startImessageBinding(second.memberId)).code, phone)).status, "linked");
    const kept = await row(first.memberId);
    assert.equal(kept?.handle, null);
    assert.equal(kept?.threadId, null);
    assert.equal(kept?.codeHash, hashImessageBindCode(pending.code));
  });

  it("links the same member to another handle, replacing the previous one", async () => {
    const shop = await member();
    const oldPhone = sender();
    const newPhone = sender();
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, oldPhone)).status, "linked");
    await seedHistory(oldPhone.threadId);
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, newPhone)).status, "linked");
    assert.equal(await imessageMemberOf(oldPhone.handle), null);
    assert.equal((await imessageMemberOf(newPhone.handle))?.memberId, shop.memberId);
    assert.equal(await historyRows(oldPhone.threadId), 0);
  });

  it("links one code once when two handles send it at the same time", async () => {
    const shop = await member();
    const { code } = await startImessageBinding(shop.memberId);
    const outcomes = await Promise.all([send(code, sender()), send(code, sender())]);
    assert.deepEqual(outcomes.map((outcome) => outcome.status).sort(), ["invalid", "linked"]);
  });

  it("unlinks, and drops the row and the history with the member", async () => {
    const shop = await member();
    const phone = sender();
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, phone)).status, "linked");
    await seedHistory(phone.threadId);
    assert.equal(await deleteImessageBinding(shop.memberId), true);
    assert.equal(await deleteImessageBinding(shop.memberId), false);
    assert.equal(await imessageMemberOf(phone.handle), null);
    assert.equal(await historyRows(phone.threadId), 0);

    assert.equal((await send((await startImessageBinding(shop.memberId)).code, phone)).status, "linked");
    await seedHistory(phone.threadId);
    await db.delete(tables.member).where(eq(tables.member.id, shop.memberId));
    assert.equal(await row(shop.memberId), null);
    assert.equal(await historyRows(phone.threadId), 0);
  });

  it("refuses a row with neither a code nor a handle, and a handle without its chat", async () => {
    const shop = await member();
    await assert.rejects(db.insert(tables.imessageBinding).values({ memberId: shop.memberId }));
    await assert.rejects(db.insert(tables.imessageBinding).values({ memberId: shop.memberId, handle: "+14155550100", boundAt: new Date() }));
  });

  it("shows a link connected only for the line it was made through, and follows the member to a new chat", async () => {
    const shop = await member();
    const phone = sender();
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, phone)).status, "linked");
    await seedHistory(phone.threadId);
    assert.equal((await imessageBindingView(shop.memberId, LINE)).linked, true);
    // Without iMessage set up there is no line to text: nothing is linked.
    assert.equal((await imessageBindingView(shop.memberId, null)).linked, false);
    assert.equal((await imessageBindingView(shop.memberId, "+12025550000")).linked, false);

    // The admin changes the line; the member texts the new one and is connected through the new chat.
    const moved = { threadId: `linq:${randomUUID()}`, line: "+12025550000" };
    await confirmImessageChat(shop.memberId, moved);
    assert.equal((await imessageBindingView(shop.memberId, "+12025550000")).linked, true);
    assert.deepEqual(await imessageMemberOf(phone.handle).then((found) => found && { threadId: found.threadId, line: found.line }), moved);
    assert.equal(await historyRows(phone.threadId), 0);
  });

  it("clears the chat's state and what was kept under the handle on unlink, and leaves other chats alone", async () => {
    const shop = await member();
    const phone = sender();
    const other = sender();
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, phone)).status, "linked");
    const keys = [`batch:${phone.threadId}:${shop.memberId}`, `imessage-link-attempts:${phone.handle}`, `batch:${other.threadId}:x`, `imessage-unlinked:${other.handle}`];
    for (const key of keys) {
      await db.execute(sql`INSERT INTO chat_state_cache (key_prefix, cache_key, value) VALUES (${KEY_PREFIX}, ${key}, '1')`);
    }
    for (const thread of [phone.threadId, other.threadId]) {
      await db.execute(sql`INSERT INTO chat_state_subscriptions (key_prefix, thread_id) VALUES (${KEY_PREFIX}, ${thread})`);
    }
    assert.equal(await deleteImessageBinding(shop.memberId), true);
    const left = await db.execute<{ cache_key: string }>(sql`SELECT cache_key FROM chat_state_cache WHERE key_prefix = ${KEY_PREFIX} ORDER BY cache_key`, "objects");
    assert.deepEqual(left.map((row) => row.cache_key), [keys[2], keys[3]].sort());
    const threads = await db.execute<{ thread_id: string }>(sql`SELECT thread_id FROM chat_state_subscriptions WHERE key_prefix = ${KEY_PREFIX}`, "objects");
    assert.deepEqual(threads.map((row) => row.thread_id), [other.threadId]);
  });

  it("serves a group only while it is bound to the team, an unlinked participant only while the team has a link, and removes the group with the team", async () => {
    const shop = await member();
    const other = await member();
    const group = `linq:${randomUUID()}`;
    const kept = `linq:${randomUUID()}`;
    const seed = (key: string, value: unknown) =>
      db.execute(sql`INSERT INTO chat_state_cache (key_prefix, cache_key, value) VALUES (${KEY_PREFIX}, ${key}, ${JSON.stringify(value)})`);
    await seed(`imessage-group-org:${group}`, shop.organizationId);
    await seed(`imessage-group-policy:${group}`, { orgId: shop.organizationId, trusted: true });
    await seed(`imessage-group-bot-msg:${group}:m1`, 1);
    await seed(`imessage-group-org:${kept}`, other.organizationId);
    const space = `spc-${randomUUID()}`;
    await seed(`imessage-photon-space:${space}`, { threadId: group, agentUserId: "agent", projectId: "project" });

    assert.equal(await imessageGroupAccess(group, shop.organizationId), true);
    assert.equal(await imessageGroupAccess(group, other.organizationId), false);
    assert.equal(await imessageGroupAccess(`linq:${randomUUID()}`, shop.organizationId), false);
    // No member of the team is linked: nobody could have bound the group, so a guest is not served.
    assert.equal(await imessageGroupAccess(group, shop.organizationId, { guest: true }), false);
    assert.equal((await send((await startImessageBinding(shop.memberId)).code, sender())).status, "linked");
    assert.equal(await imessageGroupAccess(group, shop.organizationId, { guest: true }), true);
    assert.equal(await deleteImessageBinding(shop.memberId), true);
    assert.equal(await imessageGroupAccess(group, shop.organizationId, { guest: true }), false);

    assert.deepEqual(await imessageGroupThreadsOf(shop.organizationId), [group]);
    // A group Waka has departed has no binding any more, but its chat row still names it.
    const departed = `linq:${randomUUID()}`;
    await ensureChat({ organizationId: shop.organizationId, platform: "imessage", channelId: departed, chatType: "group", threadRootId: shop.memberId });
    const snapshot = await loadOrgDeletionSnapshot(shop.organizationId);
    assert.deepEqual(snapshot?.imessageGroupThreadIds, [group, departed]);
    const memoryKeys = collectOrgMemoryKeys({
      orgId: shop.organizationId, memberIds: [], slackTeamIds: [], slackChannelIds: [], reminders: [], chats: [],
      imessageGroupThreadIds: [group],
    }, (slot, scope) => `${slot}:${scope.join("/")}`);
    assert.ok(memoryKeys.includes(`channel:${shop.organizationId}/imessage/group/${group}`));
    assert.ok(memoryKeys.includes(`channel:${shop.organizationId}/imessage/group-external/${group}`));

    await deleteOrganizationDatabaseRecords(shop.organizationId, { memberIds: [shop.memberId], waUserIds: [], slackPlaceholderUserIds: [] });
    const left = await db.execute<{ cache_key: string }>(sql`
      SELECT cache_key FROM chat_state_cache WHERE key_prefix = ${KEY_PREFIX} AND cache_key LIKE 'imessage-group-%'
    `, "objects");
    assert.deepEqual(left.map((row) => row.cache_key), [`imessage-group-org:${kept}`]);
    const spaces = await db.execute<{ cache_key: string }>(sql`
      SELECT cache_key FROM chat_state_cache WHERE key_prefix = ${KEY_PREFIX} AND cache_key = ${`imessage-photon-space:${space}`}
    `, "objects");
    assert.deepEqual(spaces, []);
    assert.equal(await imessageGroupAccess(group, shop.organizationId), false);
  });

});
