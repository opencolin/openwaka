import * as tables from "./schema";
import { db, hasDatabaseError, requireRow } from "./client";
import { eq } from "drizzle-orm";



/** whatsapp: a WhatsApp conversation; web: a member's console chat (apps/web/agent/channels/web.ts). */
export type ChatPlatform = "whatsapp" | "web" | "telegram" | "slack" | "imessage";
export type ChatType = "p2p" | "group";

/** One web conversation per member, scoped to that user's membership in a team. */
export function webThreadId(memberId: string) {
  return `web:${memberId}:chat`;
}

/** Prefix for internal conversations excluded from member-facing turn lists. */
export const AGENT_CHAT_PREFIX = "agent:";

/** Web channelId of the team chat that holds charge rows whose own conversation no longer exists. */
export const UNATTRIBUTED_CHARGE_CHANNEL = "billing:unattributed";

/** Id prefix of the content-free anchor and charge rows that record turn charges. */
export const CHARGE_ROW_ID_PREFIX = "eve-";

/**
 * Find or create the chat for an inbound message or a due reminder.
 * Store the Chat SDK adapter's channelIdFromThreadId result as an opaque channelId.
 * threadRootId identifies the member or, for team-owned Slack Connect tasks, the installation.
 * Use the latest inbound message's chatType.
 */
export async function ensureChat(input: {
  organizationId: string;
  platform: ChatPlatform;
  channelId: string;
  threadRootId?: string;
  chatType: ChatType;
}) {
  const threadRootId = input.threadRootId ?? "";
  const key = {
      organizationId: input.organizationId,
      platform: input.platform,
      channelId: input.channelId,
      threadRootId,
  };
  const existing = await db.query.chat.findFirst({ where: key }).then((row) => row ?? null);
  if (existing) {
    if (existing.chatType === input.chatType) return existing;
    return db.update(tables.chat).set({ chatType: input.chatType }).where(eq(tables.chat.id, existing.id)).returning().then(([row]) => requireRow(row));
  }
  try {
    return await db.insert(tables.chat).values({ ...input, threadRootId }).returning().then(([row]) => requireRow(row));
  } catch (error) {
    // The unique key makes concurrent first messages for the same chat resolve to one row.
    if (hasDatabaseError(error, "23505")) {
      return db.query.chat.findFirst({ where: key }).then(requireRow);
    }
    throw error;
  }
}
