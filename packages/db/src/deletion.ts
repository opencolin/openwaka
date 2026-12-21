import { createHash } from "node:crypto";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";

import { CHARGE_ROW_ID_PREFIX, UNATTRIBUTED_CHARGE_CHANNEL, webThreadId } from "./chat";
import { poolSlots } from "./pool-slots";
import { imessageGroupThreadsOf, purgeImessageChatState, purgeImessageGroupState } from "./imessage-binding";
import { db as database, transaction, type Database } from "./client";
import type { ObjectStore } from "./object-store";
import * as tables from "./schema";
import { starterClaimHashes } from "./starter-claim";

const SLACK_PLACEHOLDER_SUFFIX = "@slack.invalid";
const DELETE_BATCH_SIZE = 1000;
const TASK_AUDIENCES = ["direct", "public", "private", "group", "external"] as const;
const MEMORY_APP_ROOT = "openwaka";
const MEMORY_NODE_ID = "__root__";

export type EveMemorySlot = "organization" | "personal" | "channel" | "task";

function isSlackPlaceholderEmail(email: string): boolean {
  return email.toLowerCase().endsWith(SLACK_PLACEHOLDER_SUFFIX);
}

/**
 * Acquire a sorted set of PostgreSQL session advisory locks on a single connection so concurrent
 * multi-org deletions never deadlock or partially delete before detecting contention.
 * Returns `{ acquired: false }` if any lock is currently held, releasing all previously acquired locks.
 */
// Each deletion pins up to two pool connections (account deletion nests org locks) for its whole run, including
// external cleanup. Two at a time per process leaves the rest of the shared pool to everyone else.
const deletionSlots = poolSlots(2, 5_000);

export async function withDeletionLocks<T>(
  lockKeys: readonly string[],
  work: () => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const sorted = [...new Set(lockKeys.filter((k) => k.length > 0))].sort();
  if (sorted.length === 0) return { acquired: true, value: await work() };
  const held = await deletionSlots(() => lockAndRun(sorted, work));
  return held ? held.value : { acquired: false };
}

async function lockAndRun<T>(sorted: string[], work: () => Promise<T>): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const client = await database.$client.connect();
  const acquiredKeys: string[] = [];
  try {
    for (const key of sorted) {
      const res = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [key],
      );
      if (!res.rows[0]?.locked) return { acquired: false };
      acquiredKeys.push(key);
    }
    return { acquired: true, value: await work() };
  } finally {
    for (const key of acquiredKeys.reverse()) {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [key]).catch(() => {});
    }
    client.release();
  }
}

/**
 * Serialize destructive operations on a single organization or user across external cleanup steps
 * without holding an open database transaction across network calls.
 */
export async function withDeletionLock<T>(
  lockKey: string,
  work: () => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  return withDeletionLocks([lockKey], work);
}

/** Delete every object whose key starts with `prefix` in 1000-key batches. Returns the deleted key count. */
export async function deletePrefixObjects(objects: ObjectStore, prefix: string): Promise<number> {
  if (!prefix) throw new Error("Refusing to delete an empty object prefix");
  let deleted = 0;
  let batch: string[] = [];
  for await (const item of objects.list(prefix)) {
    batch.push(item.key);
    if (batch.length >= DELETE_BATCH_SIZE) {
      await objects.deleteMany(batch);
      deleted += batch.length;
      batch = [];
    }
  }
  if (batch.length > 0) {
    await objects.deleteMany(batch);
    deleted += batch.length;
  }
  return deleted;
}

/** Delete a known list of object keys in 1000-key batches. Silently ignores keys that do not exist. */
export async function deleteObjectKeys(objects: ObjectStore, keys: readonly string[]): Promise<number> {
  const unique = [...new Set(keys.filter((key) => key.length > 0))];
  for (let start = 0; start < unique.length; start += DELETE_BATCH_SIZE) {
    await objects.deleteMany(unique.slice(start, start + DELETE_BATCH_SIZE));
  }
  return unique.length;
}

function uint32Be(value: number): Buffer {
  const buf = Buffer.allocUnsafe(4);
  buf.writeUInt32BE(value);
  return buf;
}

function lengthPrefix(bytes: Buffer): Buffer {
  return Buffer.concat([uint32Be(bytes.byteLength), bytes]);
}

function encodeScalar(tag: string, value: string): Buffer {
  return Buffer.concat([Buffer.from(`${tag}-v1\0`), lengthPrefix(Buffer.from(value, "utf8"))]);
}

function encodeScope(scope: readonly string[]): Buffer {
  return Buffer.concat([
    Buffer.from("scope-tuple-v1\0"),
    uint32Be(scope.length),
    ...scope.map((part) => lengthPrefix(Buffer.from(part, "utf8"))),
  ]);
}

function sha256Base64Url(prefix: string, input: Buffer): string {
  return `${prefix}${createHash("sha256").update(input).digest("base64url")}`;
}

function resolveVercelProjectId(env: NodeJS.ProcessEnv): string | undefined {
  const direct = env.VERCEL_PROJECT_ID?.trim();
  if (direct) return direct;
  const oidc = env.VERCEL_OIDC_TOKEN?.trim();
  if (!oidc) return undefined;
  const payload = oidc.split(".")[1];
  if (!payload) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { project_id?: unknown };
    return typeof parsed.project_id === "string" ? parsed.project_id : undefined;
  } catch {
    return undefined;
  }
}

/** Match Eve's defaultNamespace({ appRoot: "openwaka", node: "__root__", slot }) serialization. */
function eveMemoryNamespace(slot: EveMemorySlot, env: NodeJS.ProcessEnv = process.env): string {
  const projectId = resolveVercelProjectId(env);
  if (projectId === undefined) {
    return JSON.stringify([
      "eve-memory-default-namespace-v1",
      "local",
      createHash("sha256").update(MEMORY_APP_ROOT).digest("base64url"),
      MEMORY_NODE_ID,
      slot,
    ]);
  }
  const targetEnv = env.VERCEL_TARGET_ENV?.trim() || env.VERCEL_ENV?.trim() || "production";
  const branch = targetEnv === "preview"
    ? env.VERCEL_GIT_COMMIT_REF?.trim() || env.VERCEL_DEPLOYMENT_ID?.trim() || env.VERCEL_URL?.trim() || "unknown-preview"
    : null;
  const workspaceMember = env.EVE_INTERNAL_AGENT_WORKSPACE_MEMBER === "1";
  const publicPrefix = workspaceMember ? normalizeRoutePrefix(env.EVE_PUBLIC_ROUTE_PREFIX) : undefined;
  return JSON.stringify([
    "eve-memory-default-namespace-v1",
    "vercel",
    projectId,
    targetEnv,
    branch,
    ...(publicPrefix === undefined ? [] : [publicPrefix]),
    MEMORY_NODE_ID,
    slot,
  ]);
}

function normalizeRoutePrefix(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "/") return "/";
  const withLead = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLead.endsWith("/") ? withLead.slice(0, -1) : withLead;
}

/** Match Eve's createMemoryScope({ namespace, scope, slot }).key computation. */
function eveMemoryScopeKey(slot: EveMemorySlot, scope: readonly string[], env: NodeJS.ProcessEnv = process.env, namespace?: string): string {
  const ns = namespace ?? eveMemoryNamespace(slot, env);
  const nsDigest = sha256Base64Url("memns1_", encodeScalar("namespace", ns));
  const scopeDigest = sha256Base64Url("memscope1_", encodeScope(scope));
  const composite = Buffer.concat([
    Buffer.from("eve-memory-composite-v1\0"),
    lengthPrefix(Buffer.from(nsDigest)),
    lengthPrefix(Buffer.from(scopeDigest)),
  ]);
  return sha256Base64Url("memscope1_", composite);
}

/** Match memory-store.ts partition prefix: `_eve-memory/v1/{base64url(JSON.stringify(partition))}/`. */
function eveMemoryPartitionPrefix(env: NodeJS.ProcessEnv = process.env): string {
  const environment = env.VERCEL_TARGET_ENV || env.VERCEL_ENV || "local";
  const branch = env.VERCEL_GIT_COMMIT_REF || env.VERCEL_DEPLOYMENT_ID || env.VERCEL_URL;
  const partition = environment === "preview" && branch ? [environment, branch] : [environment];
  return `_eve-memory/v1/${Buffer.from(JSON.stringify(partition)).toString("base64url")}/`;
}

/** Exact object-store path written by `apps/web/agent/lib/memory-store.ts` for one Eve memory slot and scope tuple. */
export function eveMemoryObjectKey(
  slot: EveMemorySlot,
  scope: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  namespace?: string,
): string {
  const scopeKey = eveMemoryScopeKey(slot, scope, env, namespace);
  return `${eveMemoryPartitionPrefix(env)}${Buffer.from(scopeKey).toString("base64url")}.md`;
}

type MemoryKeyResolver = (slot: EveMemorySlot, scope: readonly string[]) => string;

function defaultResolver(env: NodeJS.ProcessEnv = process.env): MemoryKeyResolver {
  return (slot, scope) => eveMemoryObjectKey(slot, scope, env);
}

/** Extract the Slack channel ID (C/D/G...) from stored chat.channelId values like `C123:1700000000.000100` or `C123`. */
function slackChannelFromChat(channelId: string): string | null {
  const match = /^([DCG][A-Za-z0-9_-]+)(?::\d+\.\d+)?$/.exec(channelId.trim());
  return match?.[1] ?? null;
}

/** Collect every Eve memory object key owned by an organization (organization, personal, channel, and task slots). */
export function collectOrgMemoryKeys(
  input: {
    orgId: string;
    memberIds: readonly string[];
    slackTeamIds: readonly string[];
    slackChannelIds: readonly string[];
    imessageGroupThreadIds?: readonly string[];
    reminders: readonly { id: string; visibility: string; chatId: string | null }[];
    chats: readonly { id: string; platform: string; channelId: string }[];
  },
  resolveKey: MemoryKeyResolver = defaultResolver(),
): string[] {
  const keys = new Set<string>();
  const { orgId } = input;
  keys.add(resolveKey("organization", [orgId]));
  for (const memberId of input.memberIds) {
    keys.add(resolveKey("personal", [orgId, memberId]));
  }
  const slackChannels = new Set<string>(input.slackChannelIds);
  for (const chat of input.chats) {
    if (chat.platform !== "slack") continue;
    const ch = slackChannelFromChat(chat.channelId);
    if (ch) slackChannels.add(ch);
  }
  for (const teamId of input.slackTeamIds) {
    for (const channelId of slackChannels) {
      keys.add(resolveKey("channel", [orgId, "slack", teamId, channelId]));
    }
  }
  // Both partitions of a group's notes: with team access, and group-only (see memory-scope.ts in the agent).
  for (const threadId of input.imessageGroupThreadIds ?? []) {
    keys.add(resolveKey("channel", [orgId, "imessage", "group", threadId]));
    keys.add(resolveKey("channel", [orgId, "imessage", "group-external", threadId]));
  }
  const chatById = new Map(input.chats.map((c) => [c.id, c]));
  const whatsappChats = input.chats.filter((c) => c.platform === "whatsapp");
  for (const reminder of input.reminders) {
    const targets = reminder.chatId
      ? (chatById.has(reminder.chatId) ? [chatById.get(reminder.chatId)!] : [])
      : whatsappChats;
    for (const chat of targets) {
      const audiences = chat.platform === "slack" ? TASK_AUDIENCES : (["direct"] as const);
      for (const visibility of ["personal", "org"] as const) {
        for (const audience of audiences) {
          keys.add(resolveKey("task", [orgId, reminder.id, visibility, chat.platform, audience, chat.id]));
        }
      }
    }
  }
  return [...keys];
}

/** Collect every Eve memory object key owned privately by one member inside a kept organization. */
export function collectMemberMemoryKeys(
  input: {
    orgId: string;
    memberId: string;
    personalReminders: readonly { id: string; chatId: string | null }[];
    chats: readonly { id: string; platform: string }[];
  },
  resolveKey: MemoryKeyResolver = defaultResolver(),
): string[] {
  const keys = new Set<string>();
  keys.add(resolveKey("personal", [input.orgId, input.memberId]));
  const chatById = new Map(input.chats.map((c) => [c.id, c]));
  const whatsappChats = input.chats.filter((c) => c.platform === "whatsapp");
  for (const reminder of input.personalReminders) {
    const targets = reminder.chatId
      ? (chatById.has(reminder.chatId) ? [chatById.get(reminder.chatId)!] : [])
      : whatsappChats;
    for (const chat of targets) {
      const audiences = chat.platform === "slack" ? TASK_AUDIENCES : (["direct"] as const);
      for (const audience of audiences) {
        keys.add(resolveKey("task", [input.orgId, reminder.id, "personal", chat.platform, audience, chat.id]));
      }
    }
  }
  return [...keys];
}

type OrgDeletionSnapshot = {
  id: string;
  name: string;
  stripeCustomerId: string | null;
  members: Array<{ id: string; userId: string; role: string; email: string }>;
  slackConnection: { id: string; slackTeamId: string; botTokenSealed: string } | null;
  slackCacheChannelIds: string[];
  imessageGroupThreadIds: string[];
  chats: Array<{ id: string; platform: string; channelId: string; chatType: string; threadRootId: string }>;
  reminders: Array<{ id: string; visibility: string; chatId: string | null }>;
  waUserIds: string[];
  slackPlaceholderUserIds: string[];
};

/** Pre-read everything needed to clean up an organization's external channels, storage, memory, and ghost users. */
export async function loadOrgDeletionSnapshot(
  orgId: string,
  db: Database = database,
): Promise<OrgDeletionSnapshot | null> {
  const org = await db.query.organization
    .findFirst({
      where: { id: orgId },
      columns: { id: true, name: true, stripeCustomerId: true },
    })
    .then((row) => row ?? null);
  if (!org) return null;

  const [members, slackConn, chats, reminders] = await Promise.all([
    db.query.member.findMany({
      where: { organizationId: orgId },
      columns: { id: true, userId: true, role: true },
      with: { user: { columns: { email: true } } },
    }),
    db.query.slackConnection
      .findFirst({
        where: { organizationId: orgId },
        columns: { id: true, slackTeamId: true, botTokenSealed: true },
      })
      .then((row) => row ?? null),
    db.query.chat.findMany({
      where: { organizationId: orgId },
      columns: { id: true, platform: true, channelId: true, chatType: true, threadRootId: true },
    }),
    db.query.reminder.findMany({
      where: { organizationId: orgId },
      columns: { id: true, visibility: true, chatId: true },
    }),
  ]);

  const memberIds = members.map((m) => m.id);
  const waBindings = memberIds.length > 0
    ? await db.query.whatsappBinding.findMany({
      where: { memberId: { in: memberIds }, waUserId: { isNotNull: true } },
      columns: { waUserId: true },
    })
    : [];

  const slackCacheChannelIds: string[] = [];
  if (slackConn) {
    const prefix = `${slackConn.id}:`;
    const cached = await db.execute<{ cache_key: string }>(sql`
      SELECT cache_key FROM chat_state_cache
      WHERE key_prefix = 'openwaka:slack-thread' AND cache_key LIKE ${`${prefix}%`}
    `, "objects");
    for (const row of cached) {
      const rest = row.cache_key.slice(prefix.length);
      const ch = slackChannelFromChat(rest);
      if (ch) slackCacheChannelIds.push(ch);
    }
  }

  const slackPlaceholderUserIds = members
    .filter((m) => isSlackPlaceholderEmail(m.user.email))
    .map((m) => m.userId);

  return {
    id: org.id,
    name: org.name,
    stripeCustomerId: org.stripeCustomerId,
    members: members.map((m) => ({ id: m.id, userId: m.userId, role: m.role, email: m.user.email })),
    slackConnection: slackConn,
    slackCacheChannelIds: [...new Set(slackCacheChannelIds)],
    // Bound groups, plus groups Waka has since left: their binding is gone but their chat row and notes remain.
    imessageGroupThreadIds: [...new Set([
      ...await imessageGroupThreadsOf(orgId, db),
      ...chats.filter((c) => c.platform === "imessage" && c.chatType === "group").map((c) => c.channelId),
    ])],
    chats,
    reminders,
    waUserIds: [...new Set(waBindings.map((b) => b.waUserId).filter((id): id is string => Boolean(id)))],
    slackPlaceholderUserIds: [...new Set(slackPlaceholderUserIds)],
  };
}

/** Cancel active and paused scheduled tasks immediately so no new occurrences fire while deletion runs. */
export async function cancelOrgReminders(orgId: string, db: Database = database): Promise<void> {
  await db
    .update(tables.reminder)
    .set({ status: "cancelled", nextRunAt: null })
    .where(and(eq(tables.reminder.organizationId, orgId), inArray(tables.reminder.status, ["active", "paused"])));
}

/** Remove non-FK Chat SDK state rows (`chat_state_*`) for the given web members, their iMessage chats and WhatsApp users. */
async function deleteChatStateForMembers(
  db: Database,
  input: { memberIds: readonly string[]; waUserIds: readonly string[] },
): Promise<void> {
  for (const memberId of input.memberIds) {
    const thread = webThreadId(memberId);
    const colonThread = `:${thread}`;
    await db.execute(sql`
      DELETE FROM chat_state_cache
      WHERE key_prefix = 'web' AND (cache_key = ${thread} OR right(cache_key, ${colonThread.length}) = ${colonThread})
    `);
    await db.execute(sql`
      DELETE FROM chat_state_lists
      WHERE key_prefix = 'web' AND (list_key = ${thread} OR right(list_key, ${colonThread.length}) = ${colonThread})
    `);
    await db.execute(sql`DELETE FROM chat_state_locks WHERE key_prefix = 'web' AND thread_id = ${thread}`);
    await db.execute(sql`DELETE FROM chat_state_queues WHERE key_prefix = 'web' AND thread_id = ${thread}`);
    await db.execute(sql`DELETE FROM chat_state_subscriptions WHERE key_prefix = 'web' AND thread_id = ${thread}`);
  }
  await purgeImessageChatState(db, input.memberIds);
  for (const waUserId of input.waUserIds) {
    await db.execute(sql`
      DELETE FROM chat_state_cache
      WHERE key_prefix LIKE 'whatsapp:%'
        AND (
          cache_key = key_prefix || ':' || ${waUserId}
          OR right(cache_key, length(':' || key_prefix || ':' || ${waUserId})) = ':' || key_prefix || ':' || ${waUserId}
        )
    `);
    await db.execute(sql`
      DELETE FROM chat_state_lists
      WHERE key_prefix LIKE 'whatsapp:%'
        AND list_key = 'msg-history:' || key_prefix || ':' || ${waUserId}
    `);
    await db.execute(sql`
      DELETE FROM chat_state_locks
      WHERE key_prefix LIKE 'whatsapp:%' AND thread_id = key_prefix || ':' || ${waUserId}
    `);
    await db.execute(sql`
      DELETE FROM chat_state_queues
      WHERE key_prefix LIKE 'whatsapp:%' AND thread_id = key_prefix || ':' || ${waUserId}
    `);
    await db.execute(sql`
      DELETE FROM chat_state_subscriptions
      WHERE key_prefix LIKE 'whatsapp:%' AND thread_id = key_prefix || ':' || ${waUserId}
    `);
  }
}

/**
 * Delete an organization's database rows atomically:
 * - clears `chat_state_*` for its members, WhatsApp links and iMessage groups
 * - clears `session.activeOrganizationId` references
 * - deletes the `organization` row (cascading members, chats, messages, reminders, docs, connections -> `connector_revocation` trigger, mcp_servers, slack_connection, subscriptions, credit_grants)
 * - deletes `@slack.invalid` placeholder users that have no remaining membership in any other organization
 */
export async function deleteOrganizationDatabaseRecords(
  orgId: string,
  input: {
    memberIds: readonly string[];
    waUserIds: readonly string[];
    slackPlaceholderUserIds: readonly string[];
  },
): Promise<{ deleted: boolean }> {
  return transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`waka:delete-org-tx:${orgId}`}, 0))`);
    await deleteChatStateForMembers(tx, { memberIds: input.memberIds, waUserIds: input.waUserIds });
    await purgeImessageGroupState(tx, await imessageGroupThreadsOf(orgId, tx));
    await tx.execute(sql`DELETE FROM chat_state_locks WHERE key_prefix = 'credit-turn-hold' AND thread_id = ${orgId}`);
    await tx
      .update(tables.session)
      .set({ activeOrganizationId: null })
      .where(eq(tables.session.activeOrganizationId, orgId));
    const removed = await tx
      .delete(tables.organization)
      .where(eq(tables.organization.id, orgId))
      .returning({ id: tables.organization.id });
    if (removed.length === 0) return { deleted: false };

    if (input.slackPlaceholderUserIds.length > 0) {
      await tx.execute(sql`
        DELETE FROM "user" u
        WHERE u.id IN (${sql.join(input.slackPlaceholderUserIds.map((id) => sql`${id}`), sql`, `)})
          AND lower(u.email) LIKE ${`%${SLACK_PLACEHOLDER_SUFFIX}`}
          AND NOT EXISTS (SELECT 1 FROM "member" m WHERE m."userId" = u.id)
      `);
    }
    return { deleted: true };
  }, { timeout: 15_000 });
}

/**
 * Move the content-free charge rows of chats about to be deleted to the team's unattributed charge chat,
 * so the team keeps each charge's amount and time after a member deletes their account.
 * Only anchors move explicitly; their charge rows follow through message_turnId_chatId_fkey ON UPDATE CASCADE.
 */
async function keepChargeRows(tx: Database, organizationId: string, chats: ReturnType<typeof and>): Promise<void> {
  const chatIds = tx.select({ id: tables.chat.id }).from(tables.chat).where(chats);
  const anchors = and(
    eq(tables.message.organizationId, organizationId),
    inArray(tables.message.chatId, chatIds),
    eq(tables.message.role, "user"),
    sql`${tables.message.parts} = '[]'::jsonb`,
    sql`starts_with(${tables.message.id}, ${CHARGE_ROW_ID_PREFIX})`,
  );
  const [found] = await tx.select({ id: tables.message.id }).from(tables.message).where(anchors).limit(1);
  if (!found) return;
  const key = { organizationId, platform: "web", channelId: UNATTRIBUTED_CHARGE_CHANNEL, threadRootId: "" } as const;
  await tx.insert(tables.chat).values({ ...key, chatType: "p2p" }).onConflictDoNothing();
  const [target] = await tx.select({ id: tables.chat.id }).from(tables.chat).where(and(
    eq(tables.chat.organizationId, key.organizationId),
    eq(tables.chat.platform, key.platform),
    eq(tables.chat.channelId, key.channelId),
    eq(tables.chat.threadRootId, key.threadRootId),
  ));
  if (!target) throw new Error("Unattributed charge chat is missing");
  await tx.update(tables.message).set({ chatId: target.id, createdByUserId: null }).where(anchors);
}

/**
 * Delete one member's private data inside an organization that will be kept:
 * - 1:1 `p2p` chats (`threadRootId = memberId` or web thread) and their messages
 * - personal scheduled tasks (`visibility = 'personal'`) and their occurrences
 * - personal OOMOL connections (`ownerMemberId = memberId`, triggering `connector_revocation`)
 * - web & WhatsApp `chat_state_*` entries
 */
async function deleteMemberOrgDatabaseRecords(
  tx: Database,
  input: { organizationId: string; memberId: string; userId: string; waUserId: string | null },
): Promise<void> {
  const webThread = webThreadId(input.memberId);
  const privateChats = and(
    eq(tables.chat.organizationId, input.organizationId),
    eq(tables.chat.chatType, "p2p"),
    or(
      eq(tables.chat.threadRootId, input.memberId),
      and(eq(tables.chat.platform, "web"), eq(tables.chat.channelId, webThread)),
    ),
  );
  await keepChargeRows(tx, input.organizationId, privateChats);
  await tx.delete(tables.chat).where(privateChats);
  await tx
    .delete(tables.reminder)
    .where(
      and(
        eq(tables.reminder.organizationId, input.organizationId),
        eq(tables.reminder.visibility, "personal"),
        eq(tables.reminder.createdByUserId, input.userId),
      ),
    );
  await tx
    .delete(tables.connection)
    .where(
      and(
        eq(tables.connection.organizationId, input.organizationId),
        eq(tables.connection.ownerMemberId, input.memberId),
      ),
    );
  await deleteChatStateForMembers(tx, {
    memberIds: [input.memberId],
    waUserIds: input.waUserId ? [input.waUserId] : [],
  });
}

/**
 * Delete a user's personal data in kept teams, non-FK temporary auth records (`verification`, `whatsapp_login`),
 * and finally the `user` row itself (cascading `session`, `account`, `member`, `invitation`, channel bindings, and
 * anonymizing shared team messages/docs/reminders via `ON DELETE SET NULL`).
 */
export async function deleteUserDatabaseRecords(input: {
  userId: string;
  email: string;
  keptMemberships: readonly { organizationId: string; memberId: string; waUserId: string | null }[];
  waUserIds: readonly string[];
}): Promise<{ deleted: boolean }> {
  const emailLower = input.email.trim().toLowerCase();
  const userCodePrefix = `openwaka-delete-code:${input.userId}:`;
  const passwordAttemptKey = `openwaka-delete-password-attempts:${input.userId}`;
  const emailIdentifiers = [
    emailLower,
    `sign-in-otp-${emailLower}`,
    `email-verification-otp-${emailLower}`,
    `change-email-otp-${emailLower}`,
    `forget-password-otp-${emailLower}`,
  ];
  return transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`waka:delete-user-tx:${input.userId}`}, 0))`);
    for (const membership of input.keptMemberships) {
      await deleteMemberOrgDatabaseRecords(tx, {
        organizationId: membership.organizationId,
        memberId: membership.memberId,
        userId: input.userId,
        waUserId: membership.waUserId,
      });
    }
    const keptOrgIds = [...new Set(input.keptMemberships.map((m) => m.organizationId))];
    if (keptOrgIds.length > 0) {
      const block = tables.slackAutoJoinBlock;
      await tx.insert(block).values(keptOrgIds.map(organizationId => ({ organizationId, email: emailLower })))
        .onConflictDoUpdate({ target: [block.organizationId, block.email], set: { revokedAt: sql`now()` } });
      await tx
        .update(tables.organization)
        .set({ inviteToken: null })
        .where(and(inArray(tables.organization.id, keptOrgIds), isNotNull(tables.organization.inviteToken)));
      await tx
        .update(tables.invitation)
        .set({ status: "canceled" })
        .where(and(
          inArray(tables.invitation.organizationId, keptOrgIds),
          eq(tables.invitation.status, "pending"),
          sql`lower(${tables.invitation.email}) = ${emailLower}`,
        ));
    }
    await tx.execute(sql`
      DELETE FROM "verification"
      WHERE lower(identifier) IN (${sql.join(emailIdentifiers.map((id) => sql`${id}`), sql`, `)})
         OR left(identifier, ${userCodePrefix.length}) = ${userCodePrefix}
         OR identifier = ${passwordAttemptKey}
    `);
    await tx.delete(tables.chatStateCache).where(and(
      inArray(tables.chatStateCache.keyPrefix, ["openwaka:google-click", "openwaka:meta-click"]), eq(tables.chatStateCache.cacheKey, input.userId),
    ));
    if (input.waUserIds.length > 0) {
      await tx.delete(tables.whatsappLogin).where(inArray(tables.whatsappLogin.waUserId, [...input.waUserIds]));
    }
    // Persist keyed identity digests before cascading user/account rows so historical and newly linked
    // accounts cannot reclaim starter credits after self-deletion.
    const existingUser = await tx.query.user
      .findFirst({
        where: { id: input.userId },
        columns: { email: true, emailVerified: true, starterCreditsGrantedAt: true },
      })
      .then((row) => row ?? null);
    if (existingUser?.starterCreditsGrantedAt) {
      const linkedAccounts = await tx.query.account.findMany({
        where: { userId: input.userId },
        columns: { providerId: true, accountId: true },
      });
      const { primaryHashes } = starterClaimHashes({
        email: existingUser.email,
        emailVerified: existingUser.emailVerified,
        accounts: linkedAccounts,
      });
      if (primaryHashes.length > 0) {
        await tx
          .insert(tables.starterCreditClaim)
          .values(primaryHashes.map((identityHash) => ({ identityHash })))
          .onConflictDoNothing();
      }
    }
    const removed = await tx
      .delete(tables.user)
      .where(eq(tables.user.id, input.userId))
      .returning({ id: tables.user.id });
    return { deleted: removed.length > 0 };
  }, { timeout: 15_000 });
}

type KeptMemberCleanupSnapshot = {
  organizationId: string;
  memberId: string;
  waUserId: string | null;
  personalReminders: Array<{ id: string; chatId: string | null }>;
  chats: Array<{ id: string; platform: string }>;
};

/** Pre-read one member's private reminders, chats, and WhatsApp link before deleting their personal data in a kept org. */
export async function loadKeptMemberCleanupSnapshot(
  organizationId: string,
  memberId: string,
  userId: string,
  db: Database = database,
): Promise<KeptMemberCleanupSnapshot> {
  const [waBinding, personalReminders, chats] = await Promise.all([
    db.query.whatsappBinding
      .findFirst({ where: { memberId }, columns: { waUserId: true } })
      .then((row) => row ?? null),
    db.query.reminder.findMany({
      where: { organizationId, visibility: "personal", createdByUserId: userId },
      columns: { id: true, chatId: true },
    }),
    db.query.chat.findMany({
      where: { organizationId },
      columns: { id: true, platform: true },
    }),
  ]);
  return {
    organizationId,
    memberId,
    waUserId: waBinding?.waUserId ?? null,
    personalReminders,
    chats,
  };
}
