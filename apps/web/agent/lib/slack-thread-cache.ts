import { db } from "@waka/db";
import { sql } from "drizzle-orm";

import { isSlackRefusal } from "./slack-refusal";

const MUTE_PREFIX = "openwaka:slack-mute";
const CACHE_PREFIX = "openwaka:slack-thread";
const HISTORY_PREFIX = "openwaka:slack-history";
export const SLACK_ACTIVE_PREFIX = "openwaka:slack-active";
const REFUSAL_PREFIX = "openwaka:slack-ext-refusal:";
const MAX_THREAD_MESSAGES = 50;
const MAX_DELETED_TS = 100;
const ROOT_ONLY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const THREAD_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CACHEABLE_SUBTYPES = new Set(["file_share", "bot_message", "thread_broadcast", "me_message"]);

export type CachedSlackMessage = {
  ts: string;
  thread_ts?: string;
  text?: string;
  user?: string;
  bot_id?: string;
  app_id?: string;
  subtype?: string;
  blocks?: unknown[];
  attachments?: unknown[];
  files?: Record<string, unknown>[];
  edited?: boolean;
  editedTs?: string;
};

export type CachedSlackThread = {
  rootSeen: boolean;
  hydrated: boolean;
  truncated?: boolean;
  messages: CachedSlackMessage[];
  deleted?: string[];
};

function cacheKey(connectionId: string, channelId: string, threadTs: string) {
  return `${connectionId}:${channelId}:${threadTs}`;
}

function compareSlackTs(a: string, b: string) {
  const [aSec = "0", aFrac = "0"] = a.split(".");
  const [bSec = "0", bFrac = "0"] = b.split(".");
  const secDiff = Number(aSec) - Number(bSec);
  if (secDiff !== 0 && Number.isFinite(secDiff)) return secDiff;
  const fracDiff = Number(aFrac.padEnd(6, "0")) - Number(bFrac.padEnd(6, "0"));
  if (fracDiff !== 0 && Number.isFinite(fracDiff)) return fracDiff;
  return a.localeCompare(b);
}

function compactFile(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of [
    // Eve reads url_private on earlier thread files when a later mention asks about them.
    "id", "name", "title", "mimetype", "size", "url_private", "mode", "is_external",
  ] as const) {
    if (raw[key] !== undefined) out[key] = raw[key];
  }
  return Object.keys(out).length > 0 ? out : null;
}

function extractEditedTs(raw: Record<string, unknown>): string | undefined {
  const edited = raw.edited;
  if (edited && typeof edited === "object" && !Array.isArray(edited)) {
    const ts = (edited as { ts?: unknown }).ts;
    if (typeof ts === "string" && ts) return ts;
  }
  if (typeof raw.editedTs === "string" && raw.editedTs) return raw.editedTs;
  return undefined;
}

export function compactSlackMessage(value: unknown): CachedSlackMessage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.ts !== "string" || !raw.ts) return null;
  const msg: CachedSlackMessage = { ts: raw.ts };
  if (typeof raw.thread_ts === "string" && raw.thread_ts) msg.thread_ts = raw.thread_ts;
  if (typeof raw.text === "string") msg.text = raw.text;
  if (typeof raw.user === "string" && raw.user) msg.user = raw.user;
  if (typeof raw.bot_id === "string" && raw.bot_id) msg.bot_id = raw.bot_id;
  if (typeof raw.app_id === "string" && raw.app_id) msg.app_id = raw.app_id;
  if (typeof raw.subtype === "string" && raw.subtype) msg.subtype = raw.subtype;
  if (Array.isArray(raw.blocks) && raw.blocks.length > 0) msg.blocks = raw.blocks;
  if (Array.isArray(raw.attachments) && raw.attachments.length > 0) msg.attachments = raw.attachments;
  if (Array.isArray(raw.files) && raw.files.length > 0) {
    const files = raw.files.map(compactFile).filter((f): f is Record<string, unknown> => f !== null);
    if (files.length > 0) msg.files = files;
  }
  const editedTs = extractEditedTs(raw);
  if (editedTs) {
    msg.edited = true;
    msg.editedTs = editedTs;
  } else if (raw.edited === true) {
    msg.edited = true;
  }
  return msg;
}

function mergeMessage(existing: CachedSlackMessage | undefined, incoming: CachedSlackMessage, replace = false): CachedSlackMessage {
  if (!existing) return incoming;
  if (replace) {
    // Reject out-of-order/retried edits whose Slack edit timestamp is older than the cached edit.
    if (existing.editedTs) {
      if (!incoming.editedTs || compareSlackTs(incoming.editedTs, existing.editedTs) < 0) return existing;
    }
    const editedTs = incoming.editedTs ?? existing.editedTs;
    return {
      ts: incoming.ts,
      thread_ts: incoming.thread_ts ?? existing.thread_ts,
      text: incoming.text ?? "",
      user: incoming.user ?? existing.user,
      bot_id: incoming.bot_id ?? existing.bot_id,
      app_id: incoming.app_id ?? existing.app_id,
      subtype: incoming.subtype,
      blocks: incoming.blocks,
      attachments: incoming.attachments,
      files: incoming.files,
      edited: true,
      ...(editedTs ? { editedTs } : {}),
    };
  }
  // Never let an older non-edit event or stale hydration overwrite a newer edited message.
  if (existing.edited) {
    if (!incoming.edited) return existing;
    if (existing.editedTs) {
      if (!incoming.editedTs || compareSlackTs(incoming.editedTs, existing.editedTs) <= 0) return existing;
    } else if (!incoming.editedTs) {
      return existing;
    }
    return {
      ts: incoming.ts,
      thread_ts: incoming.thread_ts ?? existing.thread_ts,
      text: incoming.text ?? "",
      user: incoming.user ?? existing.user,
      bot_id: incoming.bot_id ?? existing.bot_id,
      app_id: incoming.app_id ?? existing.app_id,
      subtype: incoming.subtype,
      blocks: incoming.blocks,
      attachments: incoming.attachments,
      files: incoming.files,
      edited: true,
      ...(incoming.editedTs ? { editedTs: incoming.editedTs } : {}),
    };
  }
  return {
    ...existing,
    ...incoming,
    // Keep richer payloads when app_mention and message.* arrive for the same ts.
    text: incoming.text !== undefined && incoming.text !== "" ? incoming.text : existing.text ?? incoming.text,
    user: incoming.user ?? existing.user,
    bot_id: incoming.bot_id ?? existing.bot_id,
    app_id: incoming.app_id ?? existing.app_id,
    blocks: incoming.blocks ?? existing.blocks,
    attachments: incoming.attachments ?? existing.attachments,
    files: incoming.files ?? existing.files,
  };
}

function mergeMessages(
  existing: CachedSlackMessage[],
  incoming: CachedSlackMessage[],
  deleted: readonly string[] = [],
  replace = false,
): CachedSlackMessage[] {
  const deletedSet = new Set(deleted);
  const byTs = new Map<string, CachedSlackMessage>();
  for (const msg of existing) {
    if (!deletedSet.has(msg.ts)) byTs.set(msg.ts, msg);
  }
  for (const msg of incoming) {
    if (!deletedSet.has(msg.ts)) byTs.set(msg.ts, mergeMessage(byTs.get(msg.ts), msg, replace));
  }
  return [...byTs.values()].sort((a, b) => compareSlackTs(a.ts, b.ts));
}

function parseCachedThread(raw: string | undefined): CachedSlackThread | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedSlackThread>;
    if (!Array.isArray(parsed.messages)) return null;
    const deleted = Array.isArray(parsed.deleted)
      ? parsed.deleted.filter((ts): ts is string => typeof ts === "string" && ts.length > 0).slice(-MAX_DELETED_TS)
      : undefined;
    return {
      rootSeen: parsed.rootSeen === true,
      hydrated: parsed.hydrated === true,
      ...(parsed.truncated === true ? { truncated: true } : {}),
      messages: parsed.messages.map(compactSlackMessage).filter((m): m is CachedSlackMessage => m !== null),
      ...(deleted && deleted.length > 0 ? { deleted } : {}),
    };
  } catch {
    return null;
  }
}

async function mutateThread(
  connectionId: string,
  channelId: string,
  threadTs: string,
  update: (current: CachedSlackThread | null) => CachedSlackThread | null,
) {
  const key = cacheKey(connectionId, channelId, threadTs);
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${CACHE_PREFIX}:${key}`}))`);
    const [row] = await tx.execute<{ value: string }>(sql`
      SELECT value FROM chat_state_cache
      WHERE key_prefix = ${CACHE_PREFIX} AND cache_key = ${key}
        AND (expires_at IS NULL OR expires_at > now())
    `, "objects");
    const current = parseCachedThread(row?.value);
    const next = update(current);
    if (!next) return;
    if (current?.truncated || next.messages.length > MAX_THREAD_MESSAGES) {
      next.truncated = true;
      next.messages = next.messages.slice(-MAX_THREAD_MESSAGES);
    }
    const ttlMs = next.hydrated || next.messages.length > 1 ? THREAD_TTL_MS : ROOT_ONLY_TTL_MS;
    const expiresAt = new Date(Date.now() + ttlMs);
    // Serialize with installation deletion. A late Slack response must not recreate a purged cache.
    await tx.execute(sql`
      INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
      SELECT ${CACHE_PREFIX}, ${key}, ${JSON.stringify(next)}, ${expiresAt}
      FROM slack_connection WHERE id = ${connectionId} FOR KEY SHARE
      ON CONFLICT (key_prefix, cache_key)
      DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()
    `);
  });
}

export async function readSlackThreadCache(connectionId: string, channelId: string, threadTs: string): Promise<CachedSlackThread | null> {
  const key = cacheKey(connectionId, channelId, threadTs);
  const [row] = await db.execute<{ value: string }>(sql`
    SELECT value FROM chat_state_cache
    WHERE key_prefix = ${CACHE_PREFIX} AND cache_key = ${key}
      AND (expires_at IS NULL OR expires_at > now())
  `, "objects");
  return parseCachedThread(row?.value);
}

type SlackApp = { id: string; botUserId: string; appId: string; allowTeamAccountsInChannels?: boolean };

function postedByWaka(message: CachedSlackMessage, app: Pick<SlackApp, "botUserId" | "appId">): boolean {
  return (message.user === app.botUserId || message.app_id === app.appId) && !isSlackRefusal(message.text);
}

/**
 * Waka follows a thread while it posted there within the last 7 days: a reply, its channel greeting, a scheduled result
 * or a file. The latest post's time is recorded on delivery and from Slack's echo (recordWakaSlackPost), apart from the
 * thread's 50 cached messages, so busy threads keep it. Threads whose only record is a Waka post in the thread cache,
 * from before that record existed, still count.
 */
export async function followsSlackThread(
  app: SlackApp, channelId: string, threadTs: string, now = Date.now(),
): Promise<boolean> {
  return await slackThreadActivity(app, channelId, threadTs, undefined, now) === "posted";
}

function mentionsWaka(app: SlackApp, text?: string) {
  return text?.includes(`<@${app.botUserId}>`) || text?.includes(`<@${app.botUserId}|`);
}

// For delivery, a teammate's mention can bridge the first post only in a shared
// session. The channel still checks that the session is active.
export async function slackThreadActivity(app: SlackApp, channelId: string, threadTs: string, sender?: string, now = Date.now()) {
  const [marker] = await db.execute<{ key_prefix: string }>(sql`
    SELECT key_prefix FROM chat_state_cache
    WHERE key_prefix IN (${FOLLOW_PREFIX}, ${MUTE_PREFIX}) AND cache_key = ${cacheKey(app.id, channelId, threadTs)}
      AND expires_at > ${new Date(now)}
    ORDER BY (key_prefix = ${MUTE_PREFIX}) DESC LIMIT 1
  `, "objects");
  if (marker) return marker.key_prefix === MUTE_PREFIX ? "muted" : "posted";
  const thread = await readSlackThreadCache(app.id, channelId, threadTs);
  if (thread?.messages.some(message => postedByWaka(message, app) && slackTsMs(message.ts) >= now - SLACK_FOLLOW_MS)) return "posted";
  if (thread?.messages.some(message => (sender ? app.allowTeamAccountsInChannels || message.user === sender : message.ts === threadTs) &&
      mentionsWaka(app, message.text))) return "mentioned";
  return null;
}

// Separate from delivery so a late reply, a scheduled post or its echo cannot undo a mute.
export async function muteSlackThread(connectionId: string, channelId: string, threadTs: string, ts: string) {
  const rows = await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    SELECT ${MUTE_PREFIX}, ${cacheKey(connectionId, channelId, threadTs)}, ${ts}, now() + interval '7 days'
    FROM slack_connection WHERE id = ${connectionId} FOR KEY SHARE
    ON CONFLICT (key_prefix, cache_key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()
    WHERE chat_state_cache.value::numeric < EXCLUDED.value::numeric
    RETURNING 1
  `, "objects");
  return rows.length > 0;
}

export async function unmuteSlackThread(connectionId: string, channelId: string, threadTs: string, ts: string) {
  const rows = await db.execute(sql`
    DELETE FROM chat_state_cache WHERE key_prefix = ${MUTE_PREFIX} AND cache_key = ${cacheKey(connectionId, channelId, threadTs)}
      AND value::numeric < ${ts}::numeric AND expires_at > now()
    RETURNING 1
  `, "objects");
  return rows.length > 0;
}

export async function recordSlackInboundEvent(app: SlackApp, payload: unknown): Promise<void> {
  const connectionId = app.id;
  if (!payload || typeof payload !== "object") return;
  const envelope = payload as { type?: unknown; event?: Record<string, unknown> };
  if (envelope.type !== "event_callback" || !envelope.event || typeof envelope.event !== "object") return;
  const event = envelope.event;
  if (event.type !== "message" && event.type !== "app_mention") return;
  const channel = typeof event.channel === "string" ? event.channel : "";
  if (!channel) return;

  if (event.subtype === "message_changed") {
    const edited = compactSlackMessage(event.message);
    if (!edited) return;
    const editedTs = edited.editedTs ?? (typeof event.event_ts === "string" && event.event_ts ? event.event_ts : undefined);
    const threadTs = edited.thread_ts ?? edited.ts;
    await mutateThread(connectionId, channel, threadTs, (current) => {
      if (!current?.messages.some(message => message.ts === edited.ts)) return null;
      return {
        ...current,
        messages: mergeMessages(
          current.messages,
          [{ ...edited, edited: true, ...(editedTs ? { editedTs } : {}) }],
          current.deleted,
          true,
        ),
      };
    });
    return;
  }

  if (event.subtype === "message_deleted") {
    const prev = event.previous_message && typeof event.previous_message === "object"
      ? (event.previous_message as Record<string, unknown>) : undefined;
    const deletedTs = typeof event.deleted_ts === "string" ? event.deleted_ts
      : typeof prev?.ts === "string" ? prev.ts : "";
    if (!deletedTs) return;
    const threadTs = typeof prev?.thread_ts === "string" && prev.thread_ts ? prev.thread_ts : deletedTs;
    await mutateThread(connectionId, channel, threadTs, (current) => {
      if (!current) return null;
      const deleted = [...new Set([...(current.deleted ?? []), deletedTs])].slice(-MAX_DELETED_TS);
      return {
        ...current,
        messages: current.messages.filter((m) => m.ts !== deletedTs),
        deleted,
      };
    });
    return;
  }

  if (typeof event.subtype === "string" && !CACHEABLE_SUBTYPES.has(event.subtype)) return;
  const msg = compactSlackMessage(event);
  if (!msg) return;
  const threadTs = msg.thread_ts ?? msg.ts;
  const isRoot = !msg.thread_ts || msg.thread_ts === msg.ts;
  if (event.channel_type !== "im" && !channel.startsWith("D") && event.type !== "app_mention" &&
      !mentionsWaka(app, msg.text) && !postedByWaka(msg, app)) {
    if (isRoot || !await slackThreadActivity(app, channel, threadTs)) return;
  }
  await mutateThread(connectionId, channel, threadTs, (current) => ({
    rootSeen: (current?.rootSeen ?? false) || isRoot,
    hydrated: current?.hydrated ?? false,
    messages: mergeMessages(current?.messages ?? [], [msg], current?.deleted),
    ...(current?.deleted?.length ? { deleted: current.deleted } : {}),
  }));
}

export async function recordSlackOutboundMessage(
  connectionId: string,
  identity: { botUserId: string; appId: string },
  operation: "chat.postMessage" | "chat.update",
  requestFields: Record<string, string>,
  result: Record<string, unknown>,
): Promise<void> {
  const rawMessage = result.message && typeof result.message === "object" && !Array.isArray(result.message)
    ? (result.message as Record<string, unknown>) : undefined;
  const channel = (typeof result.channel === "string" && result.channel) || requestFields.channel || "";
  const ts = (typeof rawMessage?.ts === "string" && rawMessage.ts)
    || (typeof result.ts === "string" && result.ts)
    || requestFields.ts || "";
  if (!channel || !ts) return;

  const explicitThreadTs = (typeof rawMessage?.thread_ts === "string" && rawMessage.thread_ts)
    || requestFields.thread_ts || "";
  // chat.update omits thread_ts when updating a threaded card; never fabricate a fake root row for it.
  if (operation === "chat.update" && !explicitThreadTs) return;
  const threadTs = explicitThreadTs || ts;

  const msg = compactSlackMessage({
    ...rawMessage,
    ts,
    thread_ts: threadTs,
    text: typeof rawMessage?.text === "string" ? rawMessage.text : requestFields.text ?? requestFields.markdown_text ?? "",
    user: typeof rawMessage?.user === "string" && rawMessage.user ? rawMessage.user : identity.botUserId,
    app_id: typeof rawMessage?.app_id === "string" && rawMessage.app_id ? rawMessage.app_id : identity.appId,
    ...(operation === "chat.update" ? { edited: true } : {}),
  });
  if (!msg) return;

  const isRoot = operation === "chat.postMessage" && threadTs === ts;
  await mutateThread(connectionId, channel, threadTs, (current) => {
    const existing = current?.messages.find((m) => m.ts === msg.ts);
    const outboundMsg = operation === "chat.update" && !msg.editedTs && existing?.editedTs
      ? { ...msg, editedTs: existing.editedTs }
      : msg;
    return {
      rootSeen: (current?.rootSeen ?? false) || isRoot,
      hydrated: current?.hydrated ?? false,
      messages: mergeMessages(current?.messages ?? [], [outboundMsg], current?.deleted, operation === "chat.update"),
      ...(current?.deleted?.length ? { deleted: current.deleted } : {}),
    };
  });
}

export async function hydrateSlackThreadCache(
  connectionId: string,
  channelId: string,
  threadTs: string,
  messages: unknown[],
  complete: boolean,
): Promise<void> {
  const compacted = messages.map(compactSlackMessage).filter((m): m is CachedSlackMessage => m !== null);
  await mutateThread(connectionId, channelId, threadTs, (current) => ({
    rootSeen: (current?.rootSeen ?? false) || (complete && compacted.some((m) => m.ts === threadTs)),
    hydrated: (current?.hydrated ?? false) || complete,
    messages: mergeMessages(current?.messages ?? [], compacted, current?.deleted),
    ...(current?.deleted?.length ? { deleted: current.deleted } : {}),
  }));
}

export function sliceCachedThreadReplies(
  messages: readonly CachedSlackMessage[],
  params: { latest?: string; oldest?: string; inclusive?: boolean; limit?: number },
): CachedSlackMessage[] {
  const inclusive = params.inclusive === true;
  let filtered = [...messages];
  if (params.latest) {
    const latest = params.latest;
    filtered = filtered.filter((m) => {
      const cmp = compareSlackTs(m.ts, latest);
      return inclusive ? cmp <= 0 : cmp < 0;
    });
  }
  if (params.oldest) {
    const oldest = params.oldest;
    filtered = filtered.filter((m) => {
      const cmp = compareSlackTs(m.ts, oldest);
      return inclusive ? cmp >= 0 : cmp > 0;
    });
  }
  const limit = params.limit && Number.isFinite(params.limit) && params.limit > 0
    ? Math.min(Math.floor(params.limit), MAX_THREAD_MESSAGES) : MAX_THREAD_MESSAGES;
  return filtered.slice(-limit);
}

// Reserve a single API read across all processes serving the same unlisted Slack app.
export async function claimSlackHistoryRead(teamId: string) {
  const rows = await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    VALUES (${HISTORY_PREFIX}, ${teamId}, '1', now() + interval '1 minute')
    ON CONFLICT (key_prefix, cache_key) DO UPDATE SET expires_at = EXCLUDED.expires_at, updated_at = now()
    WHERE chat_state_cache.expires_at <= now()
    RETURNING 1
  `, "objects");
  return rows.length > 0;
}

export async function clearSlackThreadCache(connectionId: string, database: Pick<typeof db, "execute"> = db): Promise<void> {
  await database.execute(sql`
    DELETE FROM chat_state_cache
    WHERE key_prefix IN (${CACHE_PREFIX}, ${FOLLOW_PREFIX}, ${MUTE_PREFIX}, ${SLACK_ACTIVE_PREFIX}) AND split_part(cache_key, ':', 1) = ${connectionId}
  `);
}

export async function pruneExpiredSlackThreadCache(database: Pick<typeof db, "execute"> = db): Promise<number> {
  const rows = await database.execute<{ cache_key: string }>(sql`
    DELETE FROM chat_state_cache
    WHERE (key_prefix IN (${CACHE_PREFIX}, ${FOLLOW_PREFIX}, ${MUTE_PREFIX}, ${SLACK_ACTIVE_PREFIX}, ${HISTORY_PREFIX}) OR key_prefix LIKE ${REFUSAL_PREFIX + "%"})
      AND expires_at <= now()
    RETURNING cache_key
  `, "objects");
  return rows.length;
}

/** Only the first mention claims the window. Private replies never extend it. */
export async function claimPublicSlackRefusal(organizationId: string, channelId: string, threadTs: string): Promise<boolean> {
  const rows = await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    VALUES (${REFUSAL_PREFIX + organizationId}, ${`${channelId}:${threadTs}`}, '1', now() + interval '10 minutes')
    ON CONFLICT (key_prefix, cache_key) DO UPDATE SET expires_at = EXCLUDED.expires_at, updated_at = now()
    WHERE chat_state_cache.expires_at <= now()
    RETURNING 1
  `, "objects");
  return rows.length > 0;
}

/**
 * The time of Waka's latest delivered post in each thread, kept apart from the thread's 50 cached messages so other
 * people's messages cannot push it out. One row per installation, channel and thread root; the value is the post's
 * Slack ts and the row expires 7 days after it (SLACK_FOLLOW_MS). A later post moves it forward;
 * an older or repeated one, such as an echo arriving after a newer reply, never moves it back.
 */
const FOLLOW_PREFIX = "openwaka:slack-follow";
export const SLACK_FOLLOW_MS = 7 * 86_400_000;
const SLACK_TS = /^\d{1,12}\.\d{1,6}$/;

function slackTsMs(ts: string): number {
  if (!SLACK_TS.test(ts)) return 0;
  return Math.round(Number(ts) * 1_000);
}

export async function recordWakaSlackPost(connectionId: string, channelId: string, threadTs: string, ts = (Date.now() / 1_000).toFixed(6), text?: unknown): Promise<void> {
  const postedAt = slackTsMs(ts);
  if (!channelId || !SLACK_TS.test(threadTs) || !postedAt || isSlackRefusal(text)) return;
  await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    SELECT ${FOLLOW_PREFIX}, ${cacheKey(connectionId, channelId, threadTs)}, ${ts}, ${new Date(postedAt + SLACK_FOLLOW_MS)}
    FROM slack_connection WHERE id = ${connectionId} FOR KEY SHARE
    ON CONFLICT (key_prefix, cache_key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()
    WHERE chat_state_cache.value::numeric < EXCLUDED.value::numeric
  `);
}

/** Waka's latest delivered post in the thread while it is less than 7 days old, or null. */
export async function readWakaSlackPost(connectionId: string, channelId: string, threadTs: string, now = Date.now()): Promise<string | null> {
  const [row] = await db.execute<{ value: string }>(sql`
    SELECT value FROM chat_state_cache
    WHERE key_prefix = ${FOLLOW_PREFIX} AND cache_key = ${cacheKey(connectionId, channelId, threadTs)} AND expires_at > ${new Date(now)}
  `, "objects");
  return row?.value ?? null;
}

/**
 * Slack's echo of a message Waka posted (message.channels and message.groups deliver the app's own messages), including a
 * file share. Edits, deletions and other people's or other apps' messages are not posts by Waka.
 */
export async function recordWakaSlackEcho(app: { id: string; botUserId: string; appId: string }, payload: unknown): Promise<void> {
  const envelope = payload as { type?: unknown; event?: Record<string, unknown> } | null;
  const event = envelope?.event;
  if (envelope?.type !== "event_callback" || !event || event.type !== "message") return;
  if (event.subtype !== undefined && event.subtype !== "bot_message" && event.subtype !== "file_share" && event.subtype !== "thread_broadcast") return;
  if (event.user !== app.botUserId && event.app_id !== app.appId) return;
  const { channel, ts, thread_ts: threadTs } = event;
  if (typeof channel !== "string" || typeof ts !== "string") return;
  await recordWakaSlackPost(app.id, channel, typeof threadTs === "string" && threadTs ? threadTs : ts, ts, event.text);
}
