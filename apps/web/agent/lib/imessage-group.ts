import { imessageGroupOrgCacheKey, imessageMemberOf, normalizeImessageHandle, type ImessageMember } from "@waka/db";
import { randomUUID } from "node:crypto";

import { parseTypedApprovalDecision } from "../../lib/approval-copy";

/** Minimal key-value store backed by Chat SDK's Postgres state adapter. */
export type ImessageGroupStore = {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlMs?: number): Promise<unknown>;
  setIfNotExists(key: string, value: unknown, ttlMs?: number): Promise<boolean>;
  delete?(key: string): Promise<unknown>;
};

export type ImessageGroupPolicy = {
  orgId: string;
  trusted: boolean;
  trustedByMemberId: string | null;
  trustedAt: string | null;
  joinVersion: number;
  pendingJoinHold: { joinedHandles: string[]; at: string } | null;
};

export type ImessageGroupHandoff = {
  id: string;
  code: string;
  groupThreadId: string;
  dmThreadId: string;
  orgId: string;
  memberId: string;
  draft: string;
  createdAt: string;
  expiresAt: string;
  joinVersion: number;
  /** Set when a join-hold warning was already sent for a specific joinVersion; CONFIRM SHARE only clears up to this version. */
  confirmedJoinVersion?: number;
};

export type ImessageGroupIntake =
  | { kind: "turn"; member: ImessageMember; handle: string; orgId: string; trusted: boolean }
  | { kind: "external_turn"; handle: string; orgId: string }
  | { kind: "reply"; text: string }
  | { kind: "ignore" };

export type ImessageLifecycleAction =
  | { kind: "post"; threadId: string; text: string }
  | { kind: "noop" };

export type ImessageDmHandoffReply =
  | { kind: "none" }
  | { kind: "reply"; dmText: string }
  | { kind: "post_to_group"; handoffId: string; handoffCode: string; groupThreadId: string; groupText: string; dmText: string };

const BOT_MSG_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const HANDOFF_TTL_MS = 24 * 60 * 60 * 1000;
const PENDING_APPROVAL_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_PENDING_HANDOFFS = 10;
const WAKA_ADDRESS_PATTERN = /(?:^|[\s,;:(\["'@])waka(?:$|[\s,;:)\]?!."'])/i;

const groupOrgKey = imessageGroupOrgCacheKey;
const groupPolicyKey = (threadId: string) => `imessage-group-policy:${threadId}`;
const groupIntroKey = (threadId: string) => `imessage-group-intro:${threadId}`;
const botMessageKey = (threadId: string, messageId: string) => `imessage-group-bot-msg:${threadId}:${messageId}`;
const pendingGroupApprovalKey = (threadId: string, memberId: string) => `imessage-group-pending-approval:${threadId}:${memberId}`;
const dmHandoffKey = (dmThreadId: string, code: string) => `imessage-group-handoff:${dmThreadId}:${code}`;
const dmHandoffCodesKey = (dmThreadId: string) => `imessage-group-handoff-codes:${dmThreadId}`;

export const IMESSAGE_GROUP_INTRO =
  "Hi! I'm Waka, an AI assistant. Mention \"Waka\" or reply to one of my messages whenever you want me to jump in — otherwise I'll stay quiet. I only see what's shared in this chat (no personal accounts or private data), and anyone can remove me from the group anytime.";

export const IMESSAGE_GROUP_JOIN_HOLD =
  "Heads up: a new participant joined this group. I've paused team-resource sharing and held any pending private-to-group replies until a linked team member says \"Waka, confirm group\" (or \"Waka, untrust this group\").";

/** Extracts reply-to metadata from a Linq webhook message payload, when present. */
export function imessageGroupReplyTo(raw: unknown): { messageId?: string; isMe?: boolean } {
  const record = raw as {
    reply_to?: { message_id?: unknown; is_from_me?: unknown; sender_handle?: { is_me?: unknown } } | null;
  } | undefined;
  const reply = record?.reply_to;
  if (!reply || typeof reply !== "object") return {};
  const messageId = typeof reply.message_id === "string" && reply.message_id ? reply.message_id : undefined;
  const isMe = reply.is_from_me === true || reply.sender_handle?.is_me === true;
  return { messageId, isMe };
}

/**
 * Decides whether Waka should answer a group iMessage turn:
 * reply only when explicitly addressed as Waka, mentioned by the adapter, or replied to directly.
 */
export function shouldReplyInImessageGroup(input: {
  text: string;
  isMention?: boolean;
  replyToIsMe?: boolean;
  isReplyToRecordedBotMessage?: boolean;
}): boolean {
  if (input.isMention || input.replyToIsMe || input.isReplyToRecordedBotMessage) return true;
  return WAKA_ADDRESS_PATTERN.test(input.text);
}

/** Parses explicit per-group trust and join-hold commands addressed to Waka. */
export function parseImessageGroupCommand(text: string): "trust" | "untrust" | "confirm" | "status" | null {
  const trimmed = text.trim();
  if (!WAKA_ADDRESS_PATTERN.test(trimmed)) return null;
  const normalized = trimmed.toLowerCase().replace(/^@?waka[\s,:;-]+/i, "").replace(/[.!?]+$/, "").trim();
  if (/^(trust(\s+this)?\s+group)$/.test(normalized)) return "trust";
  if (/^(untrust(\s+this)?\s+group|revoke(\s+group)?\s+trust)$/.test(normalized)) return "untrust";
  if (/^(confirm(\s+this)?\s+group)$/.test(normalized)) return "confirm";
  if (/^(group\s+status|trust\s+status)$/.test(normalized)) return "status";
  return null;
}

/** Remembers a message Waka sent to a group thread so direct replies to it wake Waka without saying "Waka". */
export async function recordImessageGroupBotMessage(store: ImessageGroupStore, threadId: string, messageId: string): Promise<void> {
  if (!messageId) return;
  await store.set(botMessageKey(threadId, messageId), 1, BOT_MSG_TTL_MS);
}

/** Tracks when a linked member has an open approval prompt in an iMessage group so short replies like "1" wake Waka. */
export async function setImessageGroupPendingApproval(store: ImessageGroupStore, threadId: string, memberId: string): Promise<void> {
  if (!threadId || !memberId) return;
  await store.set(pendingGroupApprovalKey(threadId, memberId), 1, PENDING_APPROVAL_TTL_MS);
}

export async function clearImessageGroupPendingApproval(store: ImessageGroupStore, threadId: string, memberId: string): Promise<void> {
  if (!threadId || !memberId) return;
  await clearKey(store, pendingGroupApprovalKey(threadId, memberId));
}

export async function hasImessageGroupPendingApproval(store: ImessageGroupStore, threadId: string, memberId: string): Promise<boolean> {
  if (!threadId || !memberId) return false;
  return (await store.get<number>(pendingGroupApprovalKey(threadId, memberId))) !== null;
}

function isTypedApprovalReply(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return parseTypedApprovalDecision(trimmed) !== null || /^(?:[\d,，\s]+|all|none)$/i.test(trimmed);
}

export async function readImessageGroupPolicy(store: ImessageGroupStore, threadId: string): Promise<ImessageGroupPolicy | null> {
  return store.get<ImessageGroupPolicy>(groupPolicyKey(threadId));
}

export async function writeImessageGroupPolicy(store: ImessageGroupStore, threadId: string, policy: ImessageGroupPolicy): Promise<void> {
  await store.set(groupPolicyKey(threadId), policy);
}

export function isGroupEffectivelyTrusted(policy: ImessageGroupPolicy | null): boolean {
  return Boolean(policy?.trusted && !policy.pendingJoinHold);
}

/**
 * Re-checks live group trust right before delivering a reply that was generated with team access,
 * so queued turns started before a `participant.added` join hold or trust revocation cannot leak team data.
 */
export async function isImessageGroupDeliveryAllowed(
  store: ImessageGroupStore,
  threadId: string,
  auth: { attributes: Record<string, unknown> } | null | undefined,
): Promise<boolean> {
  const attrs = auth?.attributes;
  if (attrs?.imessageChatType !== "group") return true;
  if (attrs.imessageGroupTrusted !== "true") return true;
  const policy = await readImessageGroupPolicy(store, threadId);
  if (!policy || typeof attrs.orgId !== "string" || policy.orgId !== attrs.orgId) return false;
  return isGroupEffectivelyTrusted(policy);
}

async function clearKey(store: ImessageGroupStore, key: string): Promise<void> {
  if (typeof store.delete === "function") await store.delete(key);
  else await store.set(key, null, 1);
}

function remainingTtlMs(handoff: ImessageGroupHandoff): number {
  const remaining = Date.parse(handoff.expiresAt) - Date.now();
  return Number.isFinite(remaining) ? remaining : 0;
}

async function readHandoffByCode(store: ImessageGroupStore, dmThreadId: string, code: string): Promise<ImessageGroupHandoff | null> {
  const item = await store.get<ImessageGroupHandoff>(dmHandoffKey(dmThreadId, code));
  if (!item) return null;
  if (remainingTtlMs(item) <= 0) {
    await clearKey(store, dmHandoffKey(dmThreadId, code));
    return null;
  }
  return item;
}

async function readPendingHandoffs(store: ImessageGroupStore, dmThreadId: string): Promise<ImessageGroupHandoff[]> {
  const codes = await store.get<string[]>(dmHandoffCodesKey(dmThreadId));
  if (!Array.isArray(codes) || codes.length === 0) return [];
  const items = await Promise.all(codes.map((code) => readHandoffByCode(store, dmThreadId, code)));
  return items.filter((item): item is ImessageGroupHandoff => item !== null);
}

/** Removes a specific pending handoff after its group post has succeeded. */
export async function clearImessageGroupHandoff(
  store: ImessageGroupStore,
  dmThreadId: string,
  handoffId: string,
  handoffCode?: string,
): Promise<void> {
  if (handoffCode) await clearKey(store, dmHandoffKey(dmThreadId, handoffCode));
  const codes = await store.get<string[]>(dmHandoffCodesKey(dmThreadId));
  const list = Array.isArray(codes) ? codes : [];
  const surviving: string[] = [];
  for (const code of list) {
    if (handoffCode && code === handoffCode) continue;
    const item = await readHandoffByCode(store, dmThreadId, code);
    if (!item) continue;
    if (item.id === handoffId) {
      await clearKey(store, dmHandoffKey(dmThreadId, code));
    } else {
      surviving.push(code);
    }
  }
  if (surviving.length === 0) await clearKey(store, dmHandoffCodesKey(dmThreadId));
  else await store.set(dmHandoffCodesKey(dmThreadId), surviving.slice(-MAX_PENDING_HANDOFFS), HANDOFF_TTL_MS);
}

/**
 * Stage 2 group iMessage intake:
 * - gates replies to explicit Waka mentions or direct replies to Waka;
 * - binds each group thread to the first linked member's team so two teams never share one group session;
 * - supports linked-member trust/untrust/confirm/status commands;
 * - allows outsiders (unlinked participants) to address Waka in a bound group in strict group-only mode (no team data).
 */
export async function imessageGroupIntake(input: {
  handle: string;
  threadId: string;
  text: string;
  isMention?: boolean;
  replyToMessageId?: string;
  replyToIsMe?: boolean;
  store: ImessageGroupStore;
}): Promise<ImessageGroupIntake> {
  const handle = normalizeImessageHandle(input.handle);
  if (!handle) return { kind: "ignore" };

  const isReplyToRecordedBotMessage = input.replyToMessageId
    ? (await input.store.get<number>(botMessageKey(input.threadId, input.replyToMessageId))) !== null
    : false;
  const addressed = shouldReplyInImessageGroup({
    text: input.text,
    isMention: input.isMention,
    replyToIsMe: input.replyToIsMe,
    isReplyToRecordedBotMessage,
  });
  let member: ImessageMember | null = null;
  if (!addressed) {
    if (!isTypedApprovalReply(input.text)) return { kind: "ignore" };
    member = await imessageMemberOf(handle);
    if (!member || !await hasImessageGroupPendingApproval(input.store, input.threadId, member.memberId)) {
      return { kind: "ignore" };
    }
  } else {
    member = await imessageMemberOf(handle);
  }

  const orgKey = groupOrgKey(input.threadId);
  let boundOrg = await input.store.get<string>(orgKey);

  if (!member) {
    // Outsiders can participate once a linked team member has bound this group; they never receive team data.
    if (!boundOrg) return { kind: "ignore" };
    return { kind: "external_turn", handle, orgId: boundOrg };
  }

  if (!boundOrg) {
    await input.store.setIfNotExists(orgKey, member.organizationId);
    boundOrg = await input.store.get<string>(orgKey);
  }
  if (boundOrg !== member.organizationId) return { kind: "ignore" };

  let policy = await readImessageGroupPolicy(input.store, input.threadId);
  if (!policy) {
    // A new group starts in group-only mode: people who are not on the team may already be in it.
    policy = {
      orgId: member.organizationId,
      trusted: false,
      trustedByMemberId: null,
      trustedAt: null,
      joinVersion: 0,
      pendingJoinHold: null,
    };
    await writeImessageGroupPolicy(input.store, input.threadId, policy);
  } else if (policy.orgId !== member.organizationId) {
    // A participant joined before the group was bound to a team, or the group was bound again after Waka left:
    // nothing granted under the earlier policy carries over.
    policy = { ...policy, orgId: member.organizationId, trusted: false, trustedByMemberId: null, trustedAt: null };
    await writeImessageGroupPolicy(input.store, input.threadId, policy);
  }

  const command = parseImessageGroupCommand(input.text);
  if (command === "trust") {
    const next: ImessageGroupPolicy = {
      ...policy,
      trusted: true,
      trustedByMemberId: member.memberId,
      trustedAt: new Date().toISOString(),
      pendingJoinHold: null,
    };
    await writeImessageGroupPolicy(input.store, input.threadId, next);
    return {
      kind: "reply",
      text: "This group is now trusted for your team's shared resources (team memory, files, and team connectors). Personal memory and personal accounts stay private in 1:1 chats. Say \"Waka, untrust this group\" anytime to revoke.",
    };
  }
  if (command === "untrust") {
    const next: ImessageGroupPolicy = {
      ...policy,
      trusted: false,
      trustedByMemberId: null,
      trustedAt: null,
      pendingJoinHold: null,
    };
    await writeImessageGroupPolicy(input.store, input.threadId, next);
    return {
      kind: "reply",
      text: "Team-resource trust has been revoked for this group. I'll only use this group's own conversation context until a linked team member trusts it again.",
    };
  }
  if (command === "confirm") {
    const wasHeld = Boolean(policy.pendingJoinHold);
    const next: ImessageGroupPolicy = { ...policy, pendingJoinHold: null };
    await writeImessageGroupPolicy(input.store, input.threadId, next);
    return {
      kind: "reply",
      text: wasHeld
        ? (next.trusted
            ? "Confirmed — I've cleared the new-member hold and resumed team-resource access for linked members here. Any held 1:1 private shares still require confirmation in your 1:1 chat."
            : "Confirmed — I've cleared the new-member hold. This group remains in group-only mode until a linked member says \"Waka, trust this group\".")
        : "There's no active new-member hold on this group.",
    };
  }
  if (command === "status") {
    const mode = isGroupEffectivelyTrusted(policy)
      ? "trusted for team resources (team memory/files; personal data stays private in 1:1)"
      : policy.pendingJoinHold
        ? "paused (new participant joined — say \"Waka, confirm group\" to resume or \"Waka, untrust this group\" to keep group-only)"
        : "group-only (no team memory, team files, or personal data)";
    return { kind: "reply", text: `Group status: ${mode}.` };
  }

  return {
    kind: "turn",
    member,
    handle,
    orgId: member.organizationId,
    trusted: isGroupEffectivelyTrusted(policy),
  };
}

/** Handles Linq group lifecycle webhooks (`chat.created`, `participant.added`, `participant.removed`). */
export async function handleImessageLifecycleEvent(input: {
  event: unknown;
  line: string;
  store: ImessageGroupStore;
}): Promise<ImessageLifecycleAction> {
  const payload = input.event as {
    event_type?: unknown;
    data?: {
      id?: unknown;
      chat_id?: unknown;
      is_group?: unknown;
      chat?: { id?: unknown; is_group?: unknown; owner_handle?: { handle?: unknown } | null };
      owner_handle?: { handle?: unknown } | null;
      handle?: { handle?: unknown; is_me?: unknown } | string;
      participant?: { handle?: unknown; is_me?: unknown };
      handles?: Array<{ handle?: unknown; is_me?: unknown }>;
    };
  } | null;
  if (!payload || typeof payload !== "object" || !payload.data || typeof payload.data !== "object") {
    return { kind: "noop" };
  }
  const eventType = payload.event_type;
  const data = payload.data;
  const ownerRaw = data.chat?.owner_handle?.handle ?? data.owner_handle?.handle;
  const ownerLine = typeof ownerRaw === "string" ? normalizeImessageHandle(ownerRaw) : null;
  if (ownerLine && ownerLine !== input.line) return { kind: "noop" };

  const chatId =
    (typeof data.chat?.id === "string" && data.chat.id) ||
    (typeof data.chat_id === "string" && data.chat_id) ||
    (eventType === "chat.created" && typeof data.id === "string" && data.id) ||
    "";
  if (!chatId) return { kind: "noop" };
  const threadId = `linq:${chatId}`;

  if (eventType === "chat.created") {
    const isGroup = data.is_group === true || data.chat?.is_group === true;
    if (!isGroup) return { kind: "noop" };
    const first = await input.store.setIfNotExists(groupIntroKey(threadId), 1, BOT_MSG_TTL_MS);
    if (!first) return { kind: "noop" };
    return { kind: "post", threadId, text: IMESSAGE_GROUP_INTRO };
  }

  const candidateHandles: Array<{ handle: string; isMe: boolean }> = [];
  if (data.participant && typeof data.participant.handle === "string") {
    candidateHandles.push({ handle: data.participant.handle, isMe: data.participant.is_me === true });
  } else if (typeof data.handle === "string") {
    candidateHandles.push({ handle: data.handle, isMe: false });
  } else if (data.handle && typeof data.handle === "object" && typeof data.handle.handle === "string") {
    candidateHandles.push({ handle: data.handle.handle, isMe: data.handle.is_me === true });
  } else if (Array.isArray(data.handles)) {
    for (const h of data.handles) {
      if (h && typeof h.handle === "string") candidateHandles.push({ handle: h.handle, isMe: h.is_me === true });
    }
  }

  const normalizedLine = normalizeImessageHandle(input.line);

  if (eventType === "participant.added") {
    const joined = candidateHandles
      .filter((entry) => !entry.isMe && normalizeImessageHandle(entry.handle) !== normalizedLine)
      .map((entry) => normalizeImessageHandle(entry.handle) ?? entry.handle);
    if (joined.length === 0) return { kind: "noop" };

    const existing = await readImessageGroupPolicy(input.store, threadId);
    const boundOrg = existing?.orgId || (await input.store.get<string>(groupOrgKey(threadId)));
    // No team owns this group yet, so there is nothing to pause; the first linked member binds it in group-only mode.
    if (!boundOrg) return { kind: "noop" };
    const next: ImessageGroupPolicy = {
      orgId: boundOrg,
      trusted: existing?.trusted ?? false,
      trustedByMemberId: existing?.trustedByMemberId ?? null,
      trustedAt: existing?.trustedAt ?? null,
      joinVersion: (existing?.joinVersion ?? 0) + 1,
      pendingJoinHold: { joinedHandles: joined, at: new Date().toISOString() },
    };
    await writeImessageGroupPolicy(input.store, threadId, next);
    if (!existing?.trusted) return { kind: "noop" };
    return { kind: "post", threadId, text: IMESSAGE_GROUP_JOIN_HOLD };
  }

  if (eventType === "participant.removed") {
    const botRemoved = candidateHandles.some(
      (entry) => entry.isMe || normalizeImessageHandle(entry.handle) === normalizedLine,
    );
    if (botRemoved) {
      await clearKey(input.store, groupPolicyKey(threadId));
      await clearKey(input.store, groupOrgKey(threadId));
      await clearKey(input.store, groupIntroKey(threadId));
    }
    return { kind: "noop" };
  }

  return { kind: "noop" };
}

/** Records a pending 1:1 private-to-group share/confirmation request for a linked member with an atomically unique short code. */
export async function createImessageGroupHandoff(input: {
  store: ImessageGroupStore;
  groupThreadId: string;
  dmThreadId: string;
  orgId: string;
  memberId: string;
  draft: string;
}): Promise<ImessageGroupHandoff> {
  const policy = await readImessageGroupPolicy(input.store, input.groupThreadId);
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + HANDOFF_TTL_MS).toISOString();

  for (let attempt = 0; attempt < 16; attempt++) {
    const id = randomUUID();
    const code = id.replace(/-/g, "").slice(0, 4).toUpperCase();
    const handoff: ImessageGroupHandoff = {
      id,
      code,
      groupThreadId: input.groupThreadId,
      dmThreadId: input.dmThreadId,
      orgId: input.orgId,
      memberId: input.memberId,
      draft: input.draft.trim(),
      createdAt,
      expiresAt,
      joinVersion: policy?.joinVersion ?? 0,
    };
    const claimed = await input.store.setIfNotExists(dmHandoffKey(input.dmThreadId, code), handoff, HANDOFF_TTL_MS);
    if (!claimed) continue;
    const existingCodes = await input.store.get<string[]>(dmHandoffCodesKey(input.dmThreadId));
    const codes = Array.isArray(existingCodes) ? existingCodes.filter((c) => c !== code) : [];
    await input.store.set(dmHandoffCodesKey(input.dmThreadId), [...codes, code].slice(-MAX_PENDING_HANDOFFS), HANDOFF_TTL_MS);
    return handoff;
  }
  throw new Error("Could not allocate a unique iMessage group handoff code.");
}

async function resolveTargetHandoff(
  store: ImessageGroupStore,
  dmThreadId: string,
  memberId: string,
  code: string | undefined,
): Promise<{ target: ImessageGroupHandoff | null; ambiguousCodes?: string[] }> {
  if (code) {
    const direct = await readHandoffByCode(store, dmThreadId, code);
    return { target: direct && direct.memberId === memberId ? direct : null };
  }
  const mine = (await readPendingHandoffs(store, dmThreadId)).filter((item) => item.memberId === memberId);
  if (mine.length === 1) return { target: mine[0]! };
  if (mine.length > 1) return { target: null, ambiguousCodes: mine.map((item) => item.code) };
  return { target: null };
}

/**
 * Handles a linked member's 1:1 reply (`SHARE [CODE]`, `CONFIRM SHARE [CODE]`, `CANCEL SHARE [CODE]`)
 * to a pending group handoff. Does not delete the handoff until the caller confirms delivery succeeded.
 */
export async function handleImessageDmHandoffReply(input: {
  store: ImessageGroupStore;
  dmThreadId: string;
  memberId: string;
  /** The team the member's iMessage link belongs to now. */
  organizationId: string;
  text: string;
  hasPendingApproval?: boolean;
}): Promise<ImessageDmHandoffReply> {
  const trimmed = input.text.trim();

  // Explicit cancel: "CANCEL SHARE [CODE]" or "CANCEL <CODE>" (bare "NO" only when no 1:1 tool approval is pending).
  const cancelCodeMatch = trimmed.match(/^(?:cancel\s+share|cancel|no)(?:\s+([a-f0-9]{4}))?$/i);
  if (cancelCodeMatch) {
    const isBareNo = /^no$/i.test(trimmed);
    if (isBareNo && input.hasPendingApproval) return { kind: "none" };
    const code = cancelCodeMatch[1]?.toUpperCase();
    const { target, ambiguousCodes } = await resolveTargetHandoff(input.store, input.dmThreadId, input.memberId, code);
    if (!target) {
      if (ambiguousCodes) {
        return { kind: "reply", dmText: `You have multiple pending group shares (${ambiguousCodes.join(", ")}). Reply CANCEL <CODE> to cancel a specific one.` };
      }
      return { kind: "none" };
    }
    await clearImessageGroupHandoff(input.store, input.dmThreadId, target.id, target.code);
    return { kind: "reply", dmText: `Cancelled share ${target.code} — nothing was posted to the group.` };
  }

  const confirmMatch = trimmed.match(/^confirm\s+share(?:\s+([a-f0-9]{4}))?(?:\s*:\s*([\s\S]+))?$/i);
  const shareMatch = confirmMatch ? null : trimmed.match(/^share(?:\s+([a-f0-9]{4}))?(?:\s*:\s*([\s\S]+))?$/i);
  if (!confirmMatch && !shareMatch) return { kind: "none" };

  const code = (confirmMatch?.[1] ?? shareMatch?.[1])?.toUpperCase();
  const { target, ambiguousCodes } = await resolveTargetHandoff(input.store, input.dmThreadId, input.memberId, code);
  if (!target) {
    if (ambiguousCodes) {
      return {
        kind: "reply",
        dmText: `You have multiple pending group shares (${ambiguousCodes.join(", ")}). Reply SHARE <CODE> (or CONFIRM SHARE <CODE>) so I post to the right group.`,
      };
    }
    return { kind: "none" };
  }

  const override = (confirmMatch?.[2] ?? shareMatch?.[2])?.trim();
  const groupText = override && override.length > 0 ? override : target.draft;
  const ttlMs = remainingTtlMs(target);
  if (ttlMs <= 0) {
    await clearImessageGroupHandoff(input.store, input.dmThreadId, target.id, target.code);
    return { kind: "none" };
  }

  // The member may have moved to another team, or the group may have been rebound, since the request was made.
  if (target.orgId !== input.organizationId ||
      (await input.store.get<string>(groupOrgKey(target.groupThreadId))) !== target.orgId) {
    await clearImessageGroupHandoff(input.store, input.dmThreadId, target.id, target.code);
    return { kind: "reply", dmText: `Share ${target.code} is no longer available because that group is not connected to your team. Nothing was posted.` };
  }

  const policy = await readImessageGroupPolicy(input.store, target.groupThreadId);
  const currentJoinVersion = policy?.joinVersion ?? 0;

  if (!confirmMatch) {
    const membershipChanged = Boolean(policy && (currentJoinVersion > target.joinVersion || policy.pendingJoinHold));
    if (membershipChanged) {
      await input.store.set(
        dmHandoffKey(input.dmThreadId, target.code),
        { ...target, draft: groupText, confirmedJoinVersion: currentJoinVersion },
        ttlMs,
      );
      return {
        kind: "reply",
        dmText: `Someone new joined the group after share ${target.code} started, so I held the reply. Reply CONFIRM SHARE ${target.code} to post to the updated group, or CANCEL ${target.code}.`,
      };
    }
  } else {
    // Even on CONFIRM SHARE, re-check if ANOTHER participant joined after the hold warning was issued!
    const acknowledgedVersion = target.confirmedJoinVersion ?? target.joinVersion;
    if (policy && currentJoinVersion > acknowledgedVersion) {
      await input.store.set(
        dmHandoffKey(input.dmThreadId, target.code),
        { ...target, draft: groupText, confirmedJoinVersion: currentJoinVersion },
        ttlMs,
      );
      return {
        kind: "reply",
        dmText: `Another new participant joined the group since the last hold on ${target.code}. Reply CONFIRM SHARE ${target.code} again to post to the updated group, or CANCEL ${target.code}.`,
      };
    }
  }

  // Keep the handoff in store (without extending its original expiration) until the caller confirms delivery succeeded.
  await input.store.set(dmHandoffKey(input.dmThreadId, target.code), { ...target, draft: groupText }, ttlMs);
  return {
    kind: "post_to_group",
    handoffId: target.id,
    handoffCode: target.code,
    groupThreadId: target.groupThreadId,
    groupText,
    dmText: `Posted your approved summary (${target.code}) to the group.`,
  };
}
