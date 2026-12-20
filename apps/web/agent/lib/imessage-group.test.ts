import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { chatAudience } from "./chat-audience";
import { reminderChatOf } from "./identity";
import { imessageAuth, imessageExternalAuth } from "./imessage-auth";
import {
  clearImessageGroupHandoff,
  createImessageGroupHandoff,
  handleImessageDmHandoffReply,
  handleImessageLifecycleEvent,
  IMESSAGE_GROUP_INTRO,
  IMESSAGE_GROUP_JOIN_HOLD,
  imessageGroupReplyTo,
  isGroupEffectivelyTrusted,
  isImessageGroupDeliveryAllowed,
  parseImessageGroupCommand,
  readImessageGroupPolicy,
  shouldReplyInImessageGroup,
  writeImessageGroupPolicy,
  type ImessageGroupStore,
} from "./imessage-group";
import { memoryGrants } from "./memory-scope";
import { isExternalImessageSender, memberScope, needsUserApproval } from "./tool-support";
import { sandboxSpace } from "./workspace";

const MEMBER = {
  memberId: "mem-1",
  userId: "user-1",
  organizationId: "org-1",
  organizationName: "Corner Shop",
  threadId: "linq:dm-1",
};

const MEMBER_2 = {
  memberId: "mem-2",
  userId: "user-2",
  organizationId: "org-1",
  organizationName: "Corner Shop",
  threadId: "linq:dm-2",
};

const OTHER_ORG_MEMBER = {
  memberId: "mem-3",
  userId: "user-3",
  organizationId: "org-2",
  organizationName: "Other Shop",
  threadId: "linq:dm-3",
};

function memoryStore(): ImessageGroupStore {
  const data = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return (data.has(key) ? data.get(key) : null) as T | null;
    },
    async set(key: string, value: unknown) {
      data.set(key, value);
    },
    async setIfNotExists(key: string, value: unknown) {
      if (data.has(key)) return false;
      data.set(key, value);
      return true;
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
}

describe("imessage group helpers", () => {
  it("gates group replies to explicit Waka mentions or direct replies to Waka", () => {
    assert.equal(shouldReplyInImessageGroup({ text: "Hey Waka, what's the plan?" }), true);
    assert.equal(shouldReplyInImessageGroup({ text: "waka?" }), true);
    assert.equal(shouldReplyInImessageGroup({ text: "@Waka summarize this" }), true);
    assert.equal(shouldReplyInImessageGroup({ text: "Can you check this, Waka." }), true);
    assert.equal(shouldReplyInImessageGroup({ text: "What about Wakaby?" }), false);
    assert.equal(shouldReplyInImessageGroup({ text: "Let's get kebabs for lunch" }), false);
    assert.equal(shouldReplyInImessageGroup({ text: "Sounds good", isMention: true }), true);
    assert.equal(shouldReplyInImessageGroup({ text: "Thanks!", replyToIsMe: true }), true);
    assert.equal(shouldReplyInImessageGroup({ text: "Follow up on that", isReplyToRecordedBotMessage: true }), true);
  });

  it("parses per-group trust and join-hold commands addressed to Waka", () => {
    assert.equal(parseImessageGroupCommand("Waka, trust this group"), "trust");
    assert.equal(parseImessageGroupCommand("@Waka trust group!"), "trust");
    assert.equal(parseImessageGroupCommand("Waka untrust this group"), "untrust");
    assert.equal(parseImessageGroupCommand("Waka, revoke trust"), "untrust");
    assert.equal(parseImessageGroupCommand("Waka, confirm group"), "confirm");
    assert.equal(parseImessageGroupCommand("Waka group status"), "status");
    assert.equal(parseImessageGroupCommand("trust this group"), null);
    assert.equal(parseImessageGroupCommand("Waka, summarize the meeting"), null);
  });

  it("extracts Linq reply_to metadata safely", () => {
    assert.deepEqual(imessageGroupReplyTo(undefined), {});
    assert.deepEqual(imessageGroupReplyTo({ reply_to: { message_id: "m-1", is_from_me: true } }), {
      messageId: "m-1",
      isMe: true,
    });
    assert.deepEqual(imessageGroupReplyTo({ reply_to: { message_id: "m-2", sender_handle: { is_me: true } } }), {
      messageId: "m-2",
      isMe: true,
    });
    assert.deepEqual(imessageGroupReplyTo({ reply_to: { message_id: "m-3", is_from_me: false } }), {
      messageId: "m-3",
      isMe: false,
    });
  });

  it("isolates group iMessage sessions to private room audience, team/channel memory only, and blocks group approvals", async () => {
    const groupAuth = imessageAuth(MEMBER, { handle: "+14155550101", threadId: "linq:group-1", chatType: "group", trusted: true });
    const untrustedGroupAuth = imessageAuth(MEMBER, { handle: "+14155550101", threadId: "linq:group-1", chatType: "group", trusted: false });
    const externalGroupAuth = imessageExternalAuth("org-1", { handle: "+14155550999", threadId: "linq:group-1" });
    const directAuth = imessageAuth(MEMBER, { handle: "+14155550101", threadId: "linq:dm-1" });

    assert.deepEqual(await chatAudience({ current: groupAuth }), {
      audience: "private",
      room: ["imessage", "linq:group-1"],
      teamAllowed: true,
    });
    assert.deepEqual(await chatAudience({ current: untrustedGroupAuth }), {
      audience: "external",
      room: ["imessage", "linq:group-1"],
      teamAllowed: false,
    });
    assert.deepEqual(await chatAudience({ current: externalGroupAuth }), {
      audience: "external",
      room: ["imessage", "linq:group-1"],
      teamAllowed: false,
    });
    assert.equal(isExternalImessageSender({ current: externalGroupAuth }), true);
    assert.deepEqual(memberScope({ current: externalGroupAuth }), { orgId: "org-1", userId: null, memberId: null });
    assert.deepEqual(await chatAudience({ current: directAuth }), {
      audience: "direct",
      teamAllowed: true,
    });

    const groupMemory = memoryGrants(
      { orgId: "org-1", userId: "user-1", memberId: "mem-1" },
      "private",
      false,
      ["group", "linq:group-1"],
      false,
      true,
      "imessage",
    );
    assert.equal(groupMemory.personal, undefined);
    assert.deepEqual(groupMemory.organization, { scope: ["org-1"], writable: false });
    assert.deepEqual(groupMemory.channel, { scope: ["org-1", "imessage", "group", "linq:group-1"], writable: true });

    // Outsider & untrusted group turns receive ONLY group channel memory (no org memory, no personal memory).
    const outsiderMemory = memoryGrants(
      { orgId: "org-1", userId: null, memberId: null },
      "external",
      false,
      ["group", "linq:group-1"],
      false,
      false,
      "imessage",
    );
    assert.equal(outsiderMemory.personal, undefined);
    assert.equal(outsiderMemory.organization, undefined);
    assert.deepEqual(outsiderMemory.channel, { scope: ["org-1", "imessage", "group", "linq:group-1"], writable: true });

    const groupApproval = needsUserApproval({ current: groupAuth });
    assert.equal(typeof groupApproval, "object");
    assert.equal((groupApproval as { type: string }).type, "denied");
    assert.equal(needsUserApproval({ current: directAuth }), "user-approval");

    const saved = { ...process.env };
    try {
      process.env.LINQ_PHONE_NUMBER = "+14155550100";
      process.env.LINQ_API_KEY = "test-key";
      process.env.LINQ_WEBHOOK_SECRET = "whsec_test";
      assert.deepEqual(reminderChatOf(groupAuth), {
        platform: "imessage",
        channelId: "linq:group-1",
        chatType: "group",
      });
    } finally {
      process.env = saved;
    }
  });

  it("allows a second linked teammate to use the org workspace in a trusted group while blocking untrusted, external, cross-org, or direct swaps", async () => {
    const member1Group = imessageAuth(MEMBER, { handle: "+14155550101", threadId: "linq:group-1", chatType: "group", trusted: true });
    const member2Group = imessageAuth(MEMBER_2, { handle: "+14155550102", threadId: "linq:group-1", chatType: "group", trusted: true });
    const untrustedGroup = imessageAuth(MEMBER_2, { handle: "+14155550102", threadId: "linq:group-1", chatType: "group", trusted: false });
    const externalGroup = imessageExternalAuth("org-1", { handle: "+14155550999", threadId: "linq:group-1" });
    const otherOrgGroup = imessageAuth(OTHER_ORG_MEMBER, { handle: "+14155550103", threadId: "linq:group-1", chatType: "group", trusted: true });
    const member1Direct = imessageAuth(MEMBER, { handle: "+14155550101", threadId: "linq:dm-1" });
    const member2Direct = imessageAuth(MEMBER_2, { handle: "+14155550102", threadId: "linq:dm-1" });

    assert.deepEqual(
      await sandboxSpace({ initiator: member1Group, current: member2Group } as never),
      { kind: "org", organizationId: "org-1" },
    );
    await assert.rejects(
      () => sandboxSpace({ initiator: member1Group, current: untrustedGroup } as never),
    );
    await assert.rejects(
      () => sandboxSpace({ initiator: member1Group, current: externalGroup } as never),
    );
    await assert.rejects(
      () => sandboxSpace({ initiator: member1Group, current: otherOrgGroup } as never),
      /workspace identity changed/i,
    );
    await assert.rejects(
      () => sandboxSpace({ initiator: member1Direct, current: member2Direct } as never),
      /workspace identity changed/i,
    );
  });

  it("handles Linq group lifecycle events (intro once on chat.created, join hold on participant.added, cleanup on bot removal)", async () => {
    const store = memoryStore();
    const line = "+14155550100";
    const threadId = "linq:group-life";

    // Self-introduction on group creation, deduped on repeat deliveries.
    const intro = await handleImessageLifecycleEvent({
      line,
      store,
      event: { event_type: "chat.created", data: { id: "group-life", is_group: true, owner_handle: { handle: line } } },
    });
    assert.deepEqual(intro, { kind: "post", threadId, text: IMESSAGE_GROUP_INTRO });
    const dupIntro = await handleImessageLifecycleEvent({
      line,
      store,
      event: { event_type: "chat.created", data: { id: "group-life", is_group: true, owner_handle: { handle: line } } },
    });
    assert.deepEqual(dupIntro, { kind: "noop" });

    // Trust the group, then add a new participant -> pauses team sharing and posts join-hold notice.
    await writeImessageGroupPolicy(store, threadId, {
      orgId: "org-1",
      trusted: true,
      trustedByMemberId: "mem-1",
      trustedAt: new Date().toISOString(),
      joinVersion: 0,
      pendingJoinHold: null,
    });
    const joinAction = await handleImessageLifecycleEvent({
      line,
      store,
      event: {
        event_type: "participant.added",
        data: { chat_id: "group-life", participant: { handle: "+14155550888", is_me: false } },
      },
    });
    assert.deepEqual(joinAction, { kind: "post", threadId, text: IMESSAGE_GROUP_JOIN_HOLD });
    const pausedPolicy = await readImessageGroupPolicy(store, threadId);
    assert.equal(pausedPolicy?.joinVersion, 1);
    assert.equal(isGroupEffectivelyTrusted(pausedPolicy), false);

    // Removing Waka itself clears the group's trust policy.
    await handleImessageLifecycleEvent({
      line,
      store,
      event: {
        event_type: "participant.removed",
        data: { chat_id: "group-life", participant: { handle: line, is_me: true } },
      },
    });
    assert.equal(await readImessageGroupPolicy(store, threadId), null);
  });

  it("holds 1:1 private-to-group shares when a new participant joins until the owner sends CONFIRM SHARE", async () => {
    const store = memoryStore();
    const line = "+14155550100";
    const groupThreadId = "linq:group-handoff";
    const dmThreadId = "linq:dm-1";

    await writeImessageGroupPolicy(store, groupThreadId, {
      orgId: "org-1",
      trusted: true,
      trustedByMemberId: "mem-1",
      trustedAt: new Date().toISOString(),
      joinVersion: 0,
      pendingJoinHold: null,
    });

    // Normal flow: SHARE posts immediately when membership hasn't changed, and stays stored until caller clears after send.
    const h1 = await createImessageGroupHandoff({
      store,
      groupThreadId,
      dmThreadId,
      orgId: "org-1",
      memberId: "mem-1",
      draft: "Colin is free at 3pm.",
    });
    const posted = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: "SHARE",
    });
    assert.deepEqual(posted, {
      kind: "post_to_group",
      handoffId: h1.id,
      handoffCode: h1.code,
      groupThreadId,
      groupText: "Colin is free at 3pm.",
      dmText: `Posted your approved summary (${h1.code}) to the group.`,
    });
    // Retrying SHARE before clearImessageGroupHandoff still works (e.g. if Linq failed).
    const retried = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: `SHARE ${h1.code}`,
    });
    assert.equal(retried.kind, "post_to_group");
    await clearImessageGroupHandoff(store, dmThreadId, h1.id);

    // Join-safety flow: create a handoff, then someone new joins -> SHARE is held until CONFIRM SHARE!
    // If ANOTHER person joins after the hold warning, CONFIRM SHARE is held again!
    const h2 = await createImessageGroupHandoff({
      store,
      groupThreadId,
      dmThreadId,
      orgId: "org-1",
      memberId: "mem-1",
      draft: "Private calendar summary.",
    });
    await handleImessageLifecycleEvent({
      line,
      store,
      event: {
        event_type: "participant.added",
        data: { chat_id: "group-handoff", participant: { handle: "+14155550777", is_me: false } },
      },
    });
    // Queued trusted group turns are also blocked from delivering while join hold is active.
    const trustedAuth = imessageAuth(MEMBER, { handle: "+14155550101", threadId: groupThreadId, chatType: "group", trusted: true });
    assert.equal(await isImessageGroupDeliveryAllowed(store, groupThreadId, trustedAuth), false);

    // Bare "NO" does not cancel a handoff when a 1:1 tool approval is pending.
    const passThrough = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: "NO",
      hasPendingApproval: true,
    });
    assert.deepEqual(passThrough, { kind: "none" });

    const held = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: "SHARE",
    });
    assert.equal(held.kind, "reply");
    assert.match(held.dmText, new RegExp(`CONFIRM SHARE ${h2.code}`));

    // A second participant joins after the hold warning -> CONFIRM SHARE must re-hold!
    await handleImessageLifecycleEvent({
      line,
      store,
      event: {
        event_type: "participant.added",
        data: { chat_id: "group-handoff", participant: { handle: "+14155550666", is_me: false } },
      },
    });
    const reHeld = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: `CONFIRM SHARE ${h2.code}`,
    });
    assert.equal(reHeld.kind, "reply");
    assert.match(reHeld.dmText, /Another new participant joined/);

    const confirmed = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: `CONFIRM SHARE ${h2.code}: Updated summary for everyone.`,
    });
    assert.deepEqual(confirmed, {
      kind: "post_to_group",
      handoffId: h2.id,
      handoffCode: h2.code,
      groupThreadId,
      groupText: "Updated summary for everyone.",
      dmText: `Posted your approved summary (${h2.code}) to the group.`,
    });
    await clearImessageGroupHandoff(store, dmThreadId, h2.id);

    // Multi-group ambiguity protection: two pending handoffs require an explicit code.
    const gA = await createImessageGroupHandoff({
      store,
      groupThreadId: "linq:group-a",
      dmThreadId,
      orgId: "org-1",
      memberId: "mem-1",
      draft: "Draft A",
    });
    const gB = await createImessageGroupHandoff({
      store,
      groupThreadId: "linq:group-b",
      dmThreadId,
      orgId: "org-1",
      memberId: "mem-1",
      draft: "Draft B",
    });
    const ambiguous = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: "SHARE",
    });
    assert.equal(ambiguous.kind, "reply");
    assert.match(ambiguous.dmText, /multiple pending group shares/i);

    const targeted = await handleImessageDmHandoffReply({
      store,
      dmThreadId,
      memberId: "mem-1",
      text: `SHARE ${gA.code}`,
    });
    assert.equal(targeted.kind, "post_to_group");
    if (targeted.kind === "post_to_group") {
      assert.equal(targeted.groupThreadId, "linq:group-a");
      assert.equal(targeted.groupText, "Draft A");
    }
    assert.notEqual(gA.code, gB.code);
  });
});
