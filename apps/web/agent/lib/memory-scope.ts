import { createHash } from "node:crypto";
import { db, effectiveContextMode, readS3IntegrationEnv, webThreadId, whatsappLinkedMemberOf } from "@waka/db";
import { sql } from "drizzle-orm";

import { chatAudience, principalCacheKey, teamAudience } from "./chat-audience";
import { isSlackPlaceholderEmail } from "../../lib/auth/placeholder-email";
import { type SessionIdentity } from "./identity";
import { currentImessageLink } from "./imessage-auth";
import { slackThreadTarget } from "./slack-auth";
import { type SlackAudience } from "./slack-channel-meta";
import { isExternalImessageSender, isExternalSlackSender, memberScope, requireMember, type MemberAuth } from "./tool-support";

export type MemorySlot = "organization" | "personal" | "channel" | "task";
type Grant = { scope: string[]; writable: boolean };
type Grants = Partial<Record<MemorySlot, Grant>>;

/**
 * Conversation memory for a turn. A scheduled run reads but never writes it. A task-mode run (isolated) reads
 * organization memory and, in a 1:1 chat, the member's personal memory, but not the room's channel memory.
 */
export function memoryGrants(
  identity: SessionIdentity,
  audience: SlackAudience,
  scheduled: boolean,
  room?: [string, string],
  isolated = false,
  teamAllowed = teamAudience(audience),
  channelPlatform: "slack" | "imessage" = "slack",
): Grants {
  const { orgId, memberId } = identity;
  const grants: Grants = {};
  if (teamAllowed) {
    grants.organization = { scope: [orgId], writable: !scheduled &&
      (audience === "external" || (!!memberId && (audience === "direct" || audience === "public"))) };
  }
  if (!memberId) {
    if (audience === "external" && room && !isolated && (teamAllowed || channelPlatform === "imessage")) {
      grants.channel = { scope: [orgId, channelPlatform, ...room], writable: !scheduled };
    }
    return grants;
  }
  if (audience === "direct") grants.personal = { scope: [orgId, memberId], writable: !scheduled };
  else if (room && !isolated) grants.channel = { scope: [orgId, channelPlatform, ...room], writable: !scheduled };
  return grants;
}

/**
 * Task memory for a task-mode scheduled run, partitioned by task, visibility, platform, audience type and destination
 * chat, so a new visibility or audience starts empty. The run must still be this task's claimed occurrence with the
 * same visibility, mode and destination. A cancelled task stays readable for the claimed run but rejects writes; a
 * paused one does not interrupt it.
 */
async function taskGrant(orgId: string, attrs: Record<string, unknown>, audience: SlackAudience, teamAllowed = teamAudience(audience)): Promise<Grant | undefined> {
  const { scheduledContextMode: mode, scheduledOccurrenceId: occurrenceId, scheduledReminderId: reminderId,
    scheduledVisibility: visibility, scheduledChatId: chatId, scheduledPlatform: platform, scheduledSegmentId: segmentId } = attrs;
  if (mode !== "task" || !teamAllowed || (visibility === "personal" && audience !== "direct")) return;
  if (typeof occurrenceId !== "string" || typeof reminderId !== "string" || typeof chatId !== "string" ||
      typeof platform !== "string" || typeof segmentId !== "string" || (visibility !== "personal" && visibility !== "org")) return;
  const segment = await db.query.message.findFirst({
    where: { id: segmentId, organizationId: orgId, chatId, role: "assistant" },
    columns: { turnId: true }, with: { chat: { columns: { platform: true } } },
  });
  if (!segment || segment.chat.platform !== platform) return;
  const occurrence = await db.query.reminderOccurrence.findFirst({
    where: { id: occurrenceId, reminderId, messageId: segment.turnId, status: "executed" },
    columns: {},
    with: { reminder: { columns: { organizationId: true, visibility: true, contextMode: true, chatId: true, status: true, executionMode: true } } },
  });
  const task = occurrence?.reminder;
  if (!task || task.organizationId !== orgId || task.executionMode !== "turn" || task.visibility !== visibility ||
      effectiveContextMode(task) !== "task" || (task.chatId !== null && task.chatId !== chatId) ||
      (task.chatId === null && platform !== "whatsapp")) return;
  return { scope: [orgId, reminderId, visibility, platform, audience, chatId], writable: task.status !== "cancelled" };
}

export function hasMemoryStorage() {
  return !!(readS3IntegrationEnv(process.env).WAKA_S3_BUCKET_NAME || (!process.env.VERCEL && process.env.WAKA_LOCAL_BLOB_DIR?.trim()));
}

// A group's notes are kept apart by mode, so nothing written with team access is read in group-only mode, and
// nothing an unlinked participant writes is read with team access. deletion.ts in @waka/db removes both.
const IMESSAGE_TRUSTED_ROOM = "group";
const IMESSAGE_GROUP_ONLY_ROOM = "group-external";

async function authorizedGrants(auth: MemberAuth, signal: AbortSignal, fresh = false): Promise<Grants> {
  const principal = auth.current;
  const identity = memberScope(auth);
  if (!principal || !identity || !hasMemoryStorage()) return {};
  const { orgId, memberId, userId } = identity;
  const attrs = principal.attributes;
  const scheduled = !!attrs.scheduledOccurrenceId;
  const isolated = scheduled && attrs.scheduledContextMode === "task";
  if (isExternalSlackSender(auth)) {
    const { audience, room, teamAllowed } = await chatAudience(auth, fresh ? undefined : signal);
    return room && audience === "external" && teamAllowed ? memoryGrants(identity, audience, false, room, false, true) : {};
  }
  if (isExternalImessageSender(auth)) {
    const threadId = attrs.imessageThreadId;
    return typeof threadId === "string" && threadId
      ? memoryGrants(identity, "external", false, [IMESSAGE_GROUP_ONLY_ROOM, threadId], false, false, "imessage")
      : {};
  }
  if (!memberId && (!scheduled || principal.principalType !== "service" || principal.principalId !== orgId)) return {};
  // Channel events and scheduled runs may resume after a member leaves or a binding changes.
  try { await requireMember(auth); } catch { return {}; }
  const recipient = memberId ?? attrs.scheduledRecipientMemberId;
  if (principal.authenticator === "waka-slack" && scheduled && recipient === undefined) {
    const { audience, room, teamAllowed } = await chatAudience(auth, fresh ? undefined : signal);
    if (!room || audience !== "external" || !teamAllowed) return {};
    const grants = memoryGrants(identity, audience, true, room, isolated, teamAllowed);
    const task = await taskGrant(orgId, attrs, audience, teamAllowed);
    if (task) grants.task = task;
    return grants;
  }
  if (typeof recipient !== "string") return {};
  const member = await db.query.member.findFirst({
    where: { id: recipient, organizationId: orgId, ...(userId && { userId }) },
    columns: {}, with: { user: { columns: { email: true } } },
  });
  if (!member) return {};
  const slackOnly = isSlackPlaceholderEmail(member.user.email);
  if (slackOnly && (principal.authenticator !== "waka-slack" || scheduled)) return {};

  if (principal.authenticator === "waka-slack") {
    signal.throwIfAborted();
    const { audience, room, teamAllowed } = await chatAudience(auth, fresh ? undefined : signal);
    if (!room) return {};
    const grants = memoryGrants(identity, audience, scheduled, room, isolated, teamAllowed);
    if (slackOnly) delete grants.personal;
    const task = scheduled ? await taskGrant(orgId, attrs, audience, teamAllowed) : undefined;
    if (task) grants.task = task;
    return grants;
  }
  if (principal.authenticator === "waka-web" && memberId && attrs.webThreadId !== webThreadId(memberId)) return {};
  if (principal.authenticator === "waka-whatsapp" && memberId) {
    const linked = typeof attrs.waUserId === "string" && await whatsappLinkedMemberOf(attrs.waUserId);
    if (!linked || linked.organizationId !== orgId || linked.memberId !== memberId || linked.userId !== userId) return {};
  }
  if (principal.authenticator === "waka-imessage") {
    if (!scheduled && !await currentImessageLink(principal)) return {};
    if (attrs.imessageChatType === "group") {
      if (typeof attrs.imessageThreadId !== "string" || !attrs.imessageThreadId) return {};
      const trusted = attrs.imessageGroupTrusted !== "false";
      const audience = trusted ? "private" : "external";
      const grants = memoryGrants(
        identity,
        audience,
        scheduled,
        [trusted ? IMESSAGE_TRUSTED_ROOM : IMESSAGE_GROUP_ONLY_ROOM, attrs.imessageThreadId],
        isolated,
        trusted,
        "imessage",
      );
      const task = scheduled ? await taskGrant(orgId, attrs, audience, trusted) : undefined;
      if (task) grants.task = task;
      return grants;
    }
  }
  const grants = memoryGrants(identity, "direct", scheduled, undefined, isolated);
  const task = scheduled ? await taskGrant(orgId, attrs, "direct") : undefined;
  if (task) grants.task = task;
  return grants;
}

// Share checks among slots of one turn. Writes always revalidate, including each conditional-write retry.
const reads = new WeakMap<AbortSignal, Map<string, Promise<Grants>>>();
export async function memoryGrant(slot: MemorySlot, auth: MemberAuth, signal: AbortSignal, fresh = false) {
  const principal = auth.current;
  if (!principal) return;
  if (fresh) return (await authorizedGrants(auth, signal, true))[slot];
  const key = principalCacheKey(principal);
  let byPrincipal = reads.get(signal);
  if (!byPrincipal) reads.set(signal, byPrincipal = new Map());
  let grants = byPrincipal.get(key);
  if (!grants) byPrincipal.set(key, grants = authorizedGrants(auth, signal));
  return (await grants)[slot];
}

const ORG_WRITABLE_PREFIX = "memory-org-writable";
const ORG_WRITABLE_TTL_MS = 60 * 60_000;
const MAX_ORG_WRITABLE_ENTRIES = 512;
const orgWritableMemory = new Map<string, { writable: boolean; expiresAt: number }>();

function orgWritableKey(sessionId: string, principal: NonNullable<MemberAuth["current"]>): string {
  return createHash("sha256").update(JSON.stringify([sessionId, principalCacheKey(principal)])).digest("hex");
}

function writeLocalOrgWritable(key: string, writable: boolean, expiresAt: number): void {
  orgWritableMemory.delete(key);
  if (orgWritableMemory.size >= MAX_ORG_WRITABLE_ENTRIES) {
    const oldest = orgWritableMemory.keys().next().value;
    if (oldest !== undefined) orgWritableMemory.delete(oldest);
  }
  orgWritableMemory.set(key, { writable, expiresAt });
}

/**
 * Persist the turn-level `organization` memory writability resolved during Eve's memoized `scope()`
 * so subsequent steps' `provider.tools()` checks do not re-hit Slack `users.list` on every model step.
 * Actual writes still call `memoryGrant(..., fresh = true)` fail-closed before mutating storage.
 */
export async function recordOrgMemoryWritable(sessionId: string, auth: MemberAuth, writable: boolean): Promise<void> {
  const principal = auth.current;
  if (!sessionId || !principal || principal.authenticator !== "waka-slack") return;
  const key = orgWritableKey(sessionId, principal);
  const expiresAtMs = Date.now() + ORG_WRITABLE_TTL_MS;
  writeLocalOrgWritable(key, writable, expiresAtMs);
  await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    VALUES (${ORG_WRITABLE_PREFIX}, ${key}, ${writable ? "1" : "0"}, ${new Date(expiresAtMs)})
    ON CONFLICT (key_prefix, cache_key)
    DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()
  `).catch(() => undefined);
}

async function readOrgMemoryWritable(sessionId: string, principal: NonNullable<MemberAuth["current"]>): Promise<boolean | undefined> {
  if (!sessionId) return undefined;
  const key = orgWritableKey(sessionId, principal);
  const local = orgWritableMemory.get(key);
  if (local) {
    if (local.expiresAt > Date.now()) {
      orgWritableMemory.delete(key);
      orgWritableMemory.set(key, local);
      return local.writable;
    }
    orgWritableMemory.delete(key);
  }
  const rows = await db.execute<{ value: string }>(sql`
    SELECT value FROM chat_state_cache
    WHERE key_prefix = ${ORG_WRITABLE_PREFIX}
      AND cache_key = ${key}
      AND (expires_at IS NULL OR expires_at > now())
    LIMIT 1
  `, "objects").catch(() => []);
  const raw = rows[0]?.value;
  if (raw !== "1" && raw !== "0") return undefined;
  const writable = raw === "1";
  writeLocalOrgWritable(key, writable, Date.now() + ORG_WRITABLE_TTL_MS);
  return writable;
}

/**
 * Determine whether to expose `save_memory` / `remove_memory` tools for a slot whose `scope()`
 * has already been authorized and turn-memoized by Eve. Avoids calling Slack `users.list` on
 * every model step (which otherwise breaks prompt caching on Slack 429s); actual tool executions
 * still perform a live fail-closed `memoryGrant(..., fresh = true)` check.
 */
export async function memoryToolsWritable(
  slot: MemorySlot,
  sessionId: string,
  auth: MemberAuth,
  expectedScope: unknown,
  signal: AbortSignal,
): Promise<boolean> {
  const principal = auth.current;
  const identity = memberScope(auth);
  if (!principal || !identity || !hasMemoryStorage()) return false;
  const expected = JSON.stringify(expectedScope);
  const attrs = principal.attributes;
  const scheduled = !!attrs.scheduledOccurrenceId;

  if (principal.authenticator !== "waka-slack") {
    const grant = await memoryGrant(slot, auth, signal, false);
    return Boolean(grant?.writable && JSON.stringify(grant.scope) === expected);
  }

  // Slack turn: Eve already ran turn-memoized `scope()` (which verified membership & audience).
  if (slot === "personal") {
    return !scheduled && Boolean(identity.memberId) && expected === JSON.stringify([identity.orgId, identity.memberId]);
  }
  if (slot === "channel") {
    const thread = scheduled ? attrs.threadId : attrs.slackThreadId;
    if (scheduled || typeof attrs.slackTeamId !== "string" || typeof thread !== "string") return false;
    const { channelId } = slackThreadTarget(thread);
    return expected === JSON.stringify([identity.orgId, "slack", attrs.slackTeamId, channelId]);
  }
  if (slot === "task") {
    if (!Array.isArray(expectedScope) || expectedScope.length !== 6) return false;
    const audience = expectedScope[4];
    if (typeof audience !== "string") return false;
    const grant = await taskGrant(identity.orgId, attrs, audience as SlackAudience, true);
    return Boolean(grant?.writable && JSON.stringify(grant.scope) === expected);
  }
  // slot === "organization"
  if (scheduled || expected !== JSON.stringify([identity.orgId])) return false;
  if (isExternalSlackSender(auth)) return true;
  const thread = attrs.slackThreadId;
  if (typeof thread === "string") {
    const { channelId } = slackThreadTarget(thread);
    if (channelId.startsWith("D")) return Boolean(identity.memberId);
  }
  const recorded = await readOrgMemoryWritable(sessionId, principal);
  if (recorded !== undefined) return recorded;
  // Direct unit tests or uncached cold fallback: compute once via memoryGrant.
  const grant = await memoryGrant(slot, auth, signal, false);
  return Boolean(grant?.writable && JSON.stringify(grant.scope) === expected);
}
