import { db, deleteImessageBinding, imessageMemberOf, startImessageBinding, tables } from "@waka/db";
import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { captureProductEvents, ownProperties } from "../../lib/analytics/capture-fixture";
import { requireMember } from "./tool-support";
import { imessageAuth } from "./imessage-auth";
import { IMESSAGE_LINK_ATTEMPTS, imessageIntake, type ImessageIntakeStore } from "./imessage-intake";

const tag = randomUUID().slice(0, 8);
const ENV: NodeJS.ProcessEnv = { NODE_ENV: "test", BETTER_AUTH_URL: "https://waka.example" };
const LINE = "+14155550100";
const teams = [0, 1].map((index) => ({ orgId: randomUUID(), userId: randomUUID(), memberId: randomUUID(), name: index ? "Second  Shop" : " First Shop " }));
const [first, second] = teams as [typeof teams[number], typeof teams[number]];
let serial = 0;
const phone = (country = "1415") => `+${country}${Date.now().toString().slice(-6)}${String(serial++).padStart(2, "0")}`;

function memoryStore(): ImessageIntakeStore & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  const locks = new Set<string>();
  return {
    values,
    async get<T>(key: string) { return (values.get(key) as T | undefined) ?? null; },
    async set(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
    // Written or refused at once, as the Postgres state's single INSERT does.
    async setIfNotExists(key, value) {
      if (values.has(key)) return false;
      values.set(key, value);
      return true;
    },
    async acquireLock(key, ttlMs) {
      if (locks.has(key)) return null;
      locks.add(key);
      return { threadId: key, token: randomUUID(), expiresAt: Date.now() + ttlMs };
    },
    async releaseLock(lock) { locks.delete(lock.threadId); },
  };
}

function chat(handle: string, store = memoryStore(), threadId = `linq:${randomUUID()}`) {
  const say = (text: string, over: { isGroup?: boolean; threadId?: string; env?: NodeJS.ProcessEnv } = {}) =>
    imessageIntake({ handle, threadId, isGroup: false, text, line: LINE, store, env: ENV, ...over });
  return { say, store, threadId };
}

before(async () => {
  for (const team of teams) {
    await db.insert(tables.user).values({ id: team.userId, name: "Ana", email: `${team.userId}@example.com`, emailVerified: true });
    await db.insert(tables.organization).values({ id: team.orgId, name: team.name, slug: `imsg-${tag}-${team.memberId.slice(0, 6)}` });
    await db.insert(tables.member).values({ id: team.memberId, organizationId: team.orgId, userId: team.userId, role: "member" });
  }
});

after(async () => {
  await db.delete(tables.organization).where(inArray(tables.organization.id, teams.map((team) => team.orgId)));
  await db.delete(tables.user).where(inArray(tables.user.id, teams.map((team) => team.userId)));
  await db.$client.end();
});

describe("imessage intake", { concurrency: 1 }, () => {
  it("ignores group chats and senders that are not a phone number or an email", async () => {
    const store = memoryStore();
    assert.deepEqual(await chat(phone(), store).say("hello", { isGroup: true }), { kind: "ignore" });
    assert.deepEqual(await chat("22395", store).say("hello"), { kind: "ignore" });
    assert.equal(store.values.size, 0);
  });

  it("sends a stranger the sign-in link once a day, and nothing without a web address", async () => {
    const stranger = chat(phone());
    assert.deepEqual(await stranger.say("hello"), {
      kind: "reply",
      reason: "not_linked",
      text: "To chat with Waka, sign in or create an account and link iMessage:\nhttps://waka.example/login?next=%2Fchannels%3Fconnect%3Dimessage",
    });
    assert.deepEqual(await stranger.say("hello?"), { kind: "ignore" });
    // Without a web address there is nothing to send, and the day's notice is not used up.
    const early = chat(phone());
    assert.deepEqual(await early.say("hello", { env: { NODE_ENV: "test" } }), { kind: "ignore" });
    assert.equal((await early.say("hello")).kind, "reply");
    const brazil = await chat(phone("5511")).say("oi");
    assert.equal(brazil.kind === "reply" && brazil.text.split("\n")[0], "Para conversar com o Waka, entre ou crie sua conta e vincule o iMessage:");
    // Germany (+49), Austria (+43) and Switzerland (+41)
    for (const country of ["4930", "431", "4144"]) {
      const german = await chat(phone(country)).say("hallo");
      assert.equal(german.kind === "reply" && german.text.split("\n")[0], "Um mit Waka zu chatten, melden Sie sich an oder erstellen Sie ein Konto und verknüpfen Sie iMessage:");
    }
  });

  it("sends the sign-in link once to two messages that arrive at the same time", { timeout: 10_000 }, async () => {
    const stranger = chat(phone());
    // The two messages run in step: each read of the store waits for the other message's, as two handlers at once can.
    const read = stranger.store.get;
    const waiting: (() => void)[] = [];
    stranger.store.get = async <T>(key: string) => {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length === 2) for (const release of waiting.splice(0)) release();
      });
      return read<T>(key);
    };
    const results = await Promise.all([stranger.say("hello"), stranger.say("are you there?")]);
    assert.deepEqual(results.map((result) => (result.kind === "reply" ? result.reason : result.kind)).sort(), ["ignore", "not_linked"]);
  });

  it("links nothing on a code alone: the sender confirms the team, and can decline", async (t) => {
    const events = captureProductEvents(t);
    const handle = phone();
    const sender = chat(handle);
    const { code } = await startImessageBinding(first.memberId);
    assert.deepEqual(await sender.say(`Link me to Waka: ${code}`), {
      kind: "reply", reason: "confirm_link", text: "Link this number to Waka for First Shop? Reply YES to link it, or NO to cancel.",
    });
    assert.equal(await imessageMemberOf(handle), null);
    assert.deepEqual(await sender.say("no"), { kind: "reply", reason: "link_cancelled", text: "Okay, nothing was linked." });
    // Declining forgets the question: a later YES is an ordinary message from a stranger.
    assert.equal((await sender.say("yes")).kind === "reply" && (await imessageMemberOf(handle)), null);
    await events.none();

    assert.equal((await sender.say(code)).kind, "reply");
    assert.deepEqual(await sender.say(" Yes! "), { kind: "reply", reason: "linked", text: "Linked to Waka for First Shop. You can chat here now." });
    assert.equal((await imessageMemberOf(handle))?.memberId, first.memberId);
    assert.deepEqual(await sender.say("what's on today?"), {
      kind: "turn", handle, member: { memberId: first.memberId, organizationId: first.orgId, userId: first.userId },
    });
    // The answer was used: YES is now an ordinary message of the linked member.
    assert.equal((await sender.say("yes")).kind, "turn");
    const connected = await events.next();
    assert.deepEqual([connected.event, connected.distinct_id], ["waka_channel_connected", first.userId]);
    assert.deepEqual(ownProperties(connected), { source: "agent", product: "waka", org_id: first.orgId, channel: "imessage" });
    await events.none();
  });

  it("asks German, Austrian and Swiss numbers in German, and takes JA, J or NEIN as the answer", async () => {
    const handle = phone("4930");
    const sender = chat(handle);
    const { code } = await startImessageBinding(first.memberId);
    assert.deepEqual(await sender.say(code), {
      kind: "reply", reason: "confirm_link", text: "Diese Nummer mit Waka im Team First Shop verknüpfen? Antworten Sie JA, um sie zu verknüpfen, oder NEIN, um abzubrechen.",
    });
    assert.deepEqual(await sender.say("Nein."), { kind: "reply", reason: "link_cancelled", text: "In Ordnung, es wurde nichts verknüpft." });
    assert.equal(await imessageMemberOf(handle), null);
    await sender.say(code);
    assert.deepEqual(await sender.say("Ja!"), { kind: "reply", reason: "linked", text: "Mit Waka im Team First Shop verknüpft. Sie können jetzt hier chatten." });
    assert.equal((await imessageMemberOf(handle))?.memberId, first.memberId);

    const austria = phone("431");
    const austrian = chat(austria);
    await austrian.say((await startImessageBinding(first.memberId)).code);
    await austrian.say("j");
    assert.deepEqual(await austrian.say((await startImessageBinding(second.memberId)).code), {
      kind: "reply", reason: "confirm_link",
      text: "Diese Nummer ist mit Waka im Team First Shop verknüpft. Antworten Sie JA, um sie in das Team Second Shop zu verschieben, oder NEIN, um nichts zu ändern.",
    });
    assert.equal((await austrian.say("J")).kind === "reply" && (await imessageMemberOf(austria))?.memberId, second.memberId);
  });

  it("moves a handle to another team only after the sender agrees to the move", async () => {
    const handle = phone();
    const sender = chat(handle);
    await sender.say((await startImessageBinding(first.memberId)).code);
    await sender.say("YES");
    const { code } = await startImessageBinding(second.memberId);
    assert.deepEqual(await sender.say(code), {
      kind: "reply", reason: "confirm_link",
      text: "This number is linked to Waka for First Shop. Reply YES to move it to Second Shop, or NO to keep it.",
    });
    // Anything but YES or NO is an ordinary message of the team the handle is still linked to.
    const turn = await sender.say("remind me at 5");
    assert.equal(turn.kind === "turn" && turn.member.memberId, first.memberId);
    assert.equal((await sender.say("yes")).kind === "reply" && (await imessageMemberOf(handle))?.memberId, second.memberId);
  });

  it("links nothing for a member whose email is not verified yet", async () => {
    const handle = phone();
    const sender = chat(handle);
    const { code } = await startImessageBinding(first.memberId);
    await db.update(tables.user).set({ emailVerified: false }).where(eq(tables.user.id, first.userId));
    try {
      assert.deepEqual(await sender.say(code), {
        kind: "reply", reason: "email_verification_required", text: "Verify your Waka email before linking iMessage.",
      });
      assert.equal(await imessageMemberOf(handle), null);
    } finally {
      await db.update(tables.user).set({ emailVerified: true }).where(eq(tables.user.id, first.userId));
    }
  });

  it("answers a wrong code, and stops answering after too many", async () => {
    const sender = chat(phone());
    for (let attempt = 0; attempt < IMESSAGE_LINK_ATTEMPTS; attempt += 1) {
      assert.deepEqual(await sender.say("IMSG-2222-2222-2222-2222"), { kind: "reply", reason: "link_invalid", text: "This link code is wrong or expired. Get a new one in Waka." });
    }
    const { code } = await startImessageBinding(first.memberId);
    assert.deepEqual(await sender.say(code), { kind: "reply", reason: "link_limited", text: "Too many wrong link codes. Try again in an hour." });
    assert.deepEqual(await sender.say(code), { kind: "ignore" });
  });

  it("counts every wrong code it checks, also when several arrive at once", async () => {
    const handle = phone();
    const sender = chat(handle);
    const results = await Promise.all(Array.from({ length: 4 }, () => sender.say("IMSG-2222-2222-2222-2222")));
    const checked = results.filter((result) => result.kind === "reply" && result.reason === "link_invalid").length;
    assert.ok(checked >= 1);
    assert.equal(sender.store.values.get(`imessage-link-attempts:${handle}`), checked);
  });

  it("stops a tool call of a turn whose number was unlinked or moved while it ran", async () => {
    const handle = phone();
    const sender = chat(handle);
    await sender.say((await startImessageBinding(first.memberId)).code);
    const turn = await sender.say("yes").then(() => sender.say("send the report"));
    assert.ok(turn.kind === "turn");
    const auth = { current: imessageAuth(turn.member, { handle, threadId: sender.threadId }) };
    assert.deepEqual(await requireMember(auth), { orgId: first.orgId, userId: first.userId, memberId: first.memberId });
    await assert.rejects(requireMember({ current: imessageAuth(turn.member, { handle, threadId: "linq:another" }) }), /no longer linked/);
    await deleteImessageBinding(first.memberId);
    await assert.rejects(requireMember(auth), /no longer linked/);
  });

  it("follows a linked member to the chat they write from", async () => {
    const handle = phone();
    const sender = chat(handle);
    await sender.say((await startImessageBinding(first.memberId)).code);
    await sender.say("yes");
    assert.equal((await imessageMemberOf(handle))?.threadId, sender.threadId);
    assert.equal((await sender.say("hi", { threadId: "linq:moved" })).kind, "turn");
    assert.equal((await imessageMemberOf(handle))?.threadId, "linq:moved");
  });
});
