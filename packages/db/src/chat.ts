import * as tables from "./schema";
import { db, requireRow, type Database } from "./client";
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
}, database: Database = db) {
  const threadRootId = input.threadRootId ?? "";
  const key = {
      organizationId: input.organizationId,
      platform: input.platform,
      channelId: input.channelId,
      threadRootId,
  };
  const existing = await database.query.chat.findFirst({ where: key }).then((row) => row ?? null);
  if (existing) {
    if (existing.chatType === input.chatType) return existing;
    return database.update(tables.chat).set({ chatType: input.chatType }).where(eq(tables.chat.id, existing.id)).returning().then(([row]) => requireRow(row));
  }
  // A concurrent first message may have created the chat. A unique violation would abort a caller's transaction.
  const [created] = await database.insert(tables.chat).values({ ...input, threadRootId }).onConflictDoNothing().returning();
  return created ?? database.query.chat.findFirst({ where: key }).then(requireRow);
}
