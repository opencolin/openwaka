import * as tables from "./schema";
import { transaction, db as database, hasDatabaseError, requireRow, type Database } from "./client";
import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { IMESSAGE_BIND_CODE_TTL_MS, hashImessageBindCode, newImessageBindCode } from "./imessage";
import { canLinkChat } from "./placeholder-email";

/**
 * Members' iMessage links (imessage_binding). A member asks the web app for a one-time code and texts it from
 * their own phone to the deployment's line; the Eve iMessage channel consumes it and links the sending
 * handle. One handle maps to one member. Unlike WhatsApp, a code alone links nothing: the sender has to confirm
 * the team the code names, and also any move of the handle away from another member (see consumeImessageBindCode).
 */

export type ImessageMember = { memberId: string; organizationId: string; userId: string };
/** The member a handle is linked to, with the chat and the line the link currently runs through. */
export type ImessageLinkedMember = ImessageMember & { threadId: string; line: string };

/** The member a handle is linked to, or null. `handle` is a normalized handle (normalizeImessageHandle). */
export async function imessageMemberOf(handle: string, db: Database = database): Promise<ImessageLinkedMember | null> {
  if (!handle) return null;
  const [row] = await db.execute<ImessageLinkedMember>(sql`
    SELECT m.id AS "memberId", m."organizationId", m."userId", b."threadId", b.line
    FROM imessage_binding b JOIN member m ON m.id = b."memberId"
    WHERE b.handle = ${handle}
  `, "objects");
  return row ?? null;
}

/**
 * A linked member who writes through another chat or line is connected through it: no new code needed.
 * Changing the chat purges the history kept under the previous one (the purge trigger).
 */
export async function confirmImessageChat(memberId: string, chat: { threadId: string; line: string }): Promise<void> {
  await database
    .update(tables.imessageBinding)
    .set(chat)
    .where(
      and(
        eq(tables.imessageBinding.memberId, memberId),
        isNotNull(tables.imessageBinding.handle),
        or(ne(tables.imessageBinding.threadId, chat.threadId), ne(tables.imessageBinding.line, chat.line)),
      ),
    );
}

/**
 * Issues a new link code for this member and replaces any pending one. A handle the member already linked
 * stays linked until a code arrives from a handle.
 */
export async function startImessageBinding(memberId: string, now = new Date()): Promise<{ code: string; expiresAt: Date }> {
  const expiresAt = new Date(now.getTime() + IMESSAGE_BIND_CODE_TTL_MS);
  for (let attempt = 0; ; attempt += 1) {
    const code = newImessageBindCode();
    const pending = { codeHash: hashImessageBindCode(code), codeExpiresAt: expiresAt };
    try {
      await database
        .insert(tables.imessageBinding)
        .values({ memberId, ...pending })
        .onConflictDoUpdate({ target: tables.imessageBinding.memberId, set: pending });
      return { code, expiresAt };
    } catch (error) {
      // Another row holds the same code hash (80 random bits): draw again.
      if (attempt < 2 && hasDatabaseError(error, "23505")) continue;
      throw error;
    }
  }
}

export type ImessageBindingView = {
  linked: boolean;
  /** The linked phone number or Apple ID email, so the member can see what is linked. Null while not linked. */
  handle: string | null;
  linkedAt: Date | null;
  /** A code that has not been used yet and has not expired. */
  pendingUntil: Date | null;
};

/**
 * Whether a member's link row counts as linked: it has a handle, and it was made through `currentLine`, the line
 * members text now (null while iMessage is not set up). A link made through another line connects nothing until the
 * member links again or texts the current line.
 */
export function isCurrentImessageLink(
  row: { handle: string | null; line: string | null } | null | undefined,
  currentLine: string | null,
): boolean {
  return Boolean(row?.handle) && currentLine !== null && row?.line === currentLine;
}

/** The member's link as the workbench shows it. `currentLine` is as in isCurrentImessageLink. */
export async function imessageBindingView(memberId: string, currentLine: string | null, now = new Date()): Promise<ImessageBindingView> {
  const row = await database.query.imessageBinding
    .findFirst({
      where: { memberId },
      columns: { handle: true, boundAt: true, codeExpiresAt: true, line: true },
    })
    .then((row) => row ?? null);
  const pendingUntil = row?.codeExpiresAt && row.codeExpiresAt > now ? row.codeExpiresAt : null;
  const linked = isCurrentImessageLink(row, currentLine);
  return {
    linked,
    handle: linked ? (row?.handle ?? null) : null,
    linkedAt: linked ? (row?.boundAt ?? null) : null,
    pendingUntil,
  };
}

/**
 * Removes what the channel keeps outside the binding row for these members' linked chats: Chat SDK state
 * (`chat_state_*`) of the chat, and the short-lived values kept under the handle. The purge trigger already
 * removes the message history; this covers the rest, and has to run while the binding rows still exist.
 */
export async function purgeImessageChatState(db: Database, memberIds: readonly string[]): Promise<void> {
  if (!memberIds.length) return;
  const links = await db.execute<{ handle: string; threadId: string }>(sql`
    SELECT handle, "threadId" FROM imessage_binding
    WHERE "memberId" IN (${sql.join(memberIds.map((id) => sql`${id}`), sql`, `)}) AND handle IS NOT NULL
  `, "objects");
  for (const { handle, threadId } of links) {
    const suffix = `:${handle}`;
    await db.execute(sql`
      DELETE FROM chat_state_cache
      WHERE key_prefix LIKE 'imessage:%'
        AND (strpos(cache_key, ${threadId}) > 0 OR right(cache_key, ${suffix.length}) = ${suffix})
    `);
    // Photon keys a group's Space by the Space ID; the thread is in the value.
    await db.execute(sql`
      DELETE FROM chat_state_cache
      WHERE key_prefix LIKE 'imessage:%' AND left(cache_key, 22) = 'imessage-photon-space:' AND (value::jsonb)->>'threadId' = ${threadId}
    `);
    await db.execute(sql`DELETE FROM chat_state_lists WHERE key_prefix LIKE 'imessage:%' AND right(list_key, ${threadId.length}) = ${threadId}`);
    await db.execute(sql`DELETE FROM chat_state_locks WHERE key_prefix LIKE 'imessage:%' AND thread_id = ${threadId}`);
    await db.execute(sql`DELETE FROM chat_state_queues WHERE key_prefix LIKE 'imessage:%' AND thread_id = ${threadId}`);
    await db.execute(sql`DELETE FROM chat_state_subscriptions WHERE key_prefix LIKE 'imessage:%' AND thread_id = ${threadId}`);
  }
}

/** Chat SDK cache key of a group chat's team binding, written by the iMessage channel under the line's key prefix. */
export const imessageGroupOrgCacheKey = (threadId: string) => `imessage-group-org:${threadId}`;

/**
 * Whether a group chat is still bound to this team. With `guest`, also whether the team still has a member linked
 * to iMessage, so an unlinked participant's access ends with the team's last link.
 */
export async function imessageGroupAccess(
  threadId: string,
  organizationId: string,
  options: { guest?: boolean } = {},
  db: Database = database,
): Promise<boolean> {
  if (!threadId || !organizationId) return false;
  const [bound] = await db.execute<{ cache_key: string }>(sql`
    SELECT cache_key FROM chat_state_cache
    WHERE key_prefix LIKE 'imessage:%' AND cache_key = ${imessageGroupOrgCacheKey(threadId)}
      AND value = ${JSON.stringify(organizationId)} AND (expires_at IS NULL OR expires_at > now())
    LIMIT 1
  `, "objects");
  if (!bound) return false;
  if (!options.guest) return true;
  const [linked] = await db.execute<{ id: string }>(sql`
    SELECT m.id FROM imessage_binding b JOIN member m ON m.id = b."memberId"
    WHERE m."organizationId" = ${organizationId} AND b.handle IS NOT NULL
    LIMIT 1
  `, "objects");
  return Boolean(linked);
}

/** The group chats bound to a team, as provider thread IDs. */
export async function imessageGroupThreadsOf(organizationId: string, db: Database = database): Promise<string[]> {
  const prefix = imessageGroupOrgCacheKey("");
  const rows = await db.execute<{ cache_key: string }>(sql`
    SELECT cache_key FROM chat_state_cache
    WHERE key_prefix LIKE 'imessage:%' AND left(cache_key, ${prefix.length}) = ${prefix} AND value = ${JSON.stringify(organizationId)}
  `, "objects");
  return [...new Set(rows.map((row) => row.cache_key.slice(prefix.length)).filter(Boolean))];
}

/** Removes the Chat SDK state of these group chats: the team binding, policy, introduction, sent-message markers and queues. */
export async function purgeImessageGroupState(db: Database, threadIds: readonly string[]): Promise<void> {
  for (const threadId of threadIds) {
    await db.execute(sql`
      DELETE FROM chat_state_cache
      WHERE key_prefix LIKE 'imessage:%' AND left(cache_key, 15) = 'imessage-group-'
        AND (right(cache_key, ${threadId.length}) = ${threadId} OR strpos(cache_key, ${`${threadId}:`}) > 0)
    `);
    // Photon keys a group's Space by the Space ID; the thread is in the value.
    await db.execute(sql`
      DELETE FROM chat_state_cache
      WHERE key_prefix LIKE 'imessage:%' AND left(cache_key, 22) = 'imessage-photon-space:' AND (value::jsonb)->>'threadId' = ${threadId}
    `);
    await db.execute(sql`DELETE FROM chat_state_lists WHERE key_prefix LIKE 'imessage:%' AND right(list_key, ${threadId.length}) = ${threadId}`);
    await db.execute(sql`DELETE FROM chat_state_locks WHERE key_prefix LIKE 'imessage:%' AND thread_id = ${threadId}`);
    await db.execute(sql`DELETE FROM chat_state_queues WHERE key_prefix LIKE 'imessage:%' AND thread_id = ${threadId}`);
    await db.execute(sql`DELETE FROM chat_state_subscriptions WHERE key_prefix LIKE 'imessage:%' AND thread_id = ${threadId}`);
  }
}

/** Unlinks these members' handles and drops their pending codes, clearing their chats' state first. */
export async function deleteImessageBindings(db: Database, memberIds: readonly string[]): Promise<void> {
  if (!memberIds.length) return;
  await purgeImessageChatState(db, memberIds);
  await db.delete(tables.imessageBinding).where(inArray(tables.imessageBinding.memberId, [...memberIds]));
}

/** Unlinks this member's handle, clears the chat's state and drops any pending code. Returns whether a row was deleted. */
export async function deleteImessageBinding(memberId: string): Promise<boolean> {
  return transaction(async (tx) => {
    await purgeImessageChatState(tx, [memberId]);
    const deleted = await tx.delete(tables.imessageBinding).where(eq(tables.imessageBinding.memberId, memberId));
    return (deleted.rowCount ?? 0) > 0;
  });
}

export type ImessageLinkOutcome =
  | { status: "linked"; relinked?: true; organizationId: string; organizationName: string; userId: string; memberId: string }
  /**
   * Nothing changed and the code is still valid: ask the sender to confirm linking to `toOrganizationName`.
   * `fromOrganizationName` is the team of the member who holds the handle now, or null when nobody does.
   */
  | { status: "needs_confirmation"; fromOrganizationName: string | null; toOrganizationName: string }
  /** The code's member uses a real email address that is not verified yet. Nothing changed. */
  | { status: "email_verification_required" }
  /** No unexpired code matches. */
  | { status: "invalid" };

/**
 * Uses a link code sent from a handle. In one transaction, under a lock on the handle: finds and locks the
 * unexpired code and links the handle to the code's member. Only the first confirmed YES for a code links;
 * the code is cleared when it is used. Chat SDK deduplicates webhook deliveries, so a message reaches this once.
 *
 * A link code arrives in a text that whoever made the link prefilled, so sending it proves nothing about which
 * team the sender means to join. Unless the handle is already linked to the code's member, the result is
 * `needs_confirmation` and nothing is written; the caller names the team to the sender and calls again with
 * `confirmed` once they agree.
 */
export async function consumeImessageBindCode(input: {
  codeHash: string;
  handle: string;
  threadId: string;
  line: string;
  confirmed?: boolean;
}): Promise<ImessageLinkOutcome> {
  const { codeHash, handle, threadId, line } = input;
  return transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"waka:imessage-binding:" + handle}, 0))`);
    const [target] = await tx.execute<{ memberId: string; handle: string | null }>(sql`
      SELECT "memberId", "handle" FROM imessage_binding
      WHERE "codeHash" = ${codeHash} AND "codeExpiresAt" > (clock_timestamp() AT TIME ZONE 'UTC')
      FOR UPDATE
    `, "objects");
    if (!target) return { status: "invalid" };

    const member = await tx.query.member
      .findFirst({
        where: { id: target.memberId },
        columns: { organizationId: true, userId: true },
        with: { organization: { columns: { name: true } }, user: { columns: { email: true, emailVerified: true } } },
      })
      .then(requireRow);
    if (!canLinkChat(member.user)) return { status: "email_verification_required" };
    // The member who holds the handle now, if another one: `handle` is unique.
    const previous = await tx.query.imessageBinding.findFirst({
      where: { handle, NOT: { memberId: target.memberId } },
      columns: { memberId: true, codeHash: true },
      with: { member: { columns: {}, with: { organization: { columns: { name: true } } } } },
    });
    if (!input.confirmed) {
      const own = await tx.query.imessageBinding.findFirst({ where: { memberId: target.memberId, handle }, columns: { memberId: true } });
      if (!own) {
        return {
          status: "needs_confirmation",
          fromOrganizationName: previous?.member.organization.name ?? null,
          toOrganizationName: member.organization.name,
        };
      }
    }

    if (previous) {
      // The sender stays in the same chat, so its locks and queue stay; only what was kept for that member goes.
      await tx.execute(sql`
        DELETE FROM chat_state_cache WHERE key_prefix LIKE 'imessage:%' AND strpos(cache_key, ${`${threadId}:${previous.memberId}`}) > 0
      `);
      // If the previous member has a pending code, keep their row and clear only the link; otherwise delete the row.
      if (previous.codeHash) {
        await tx
          .update(tables.imessageBinding)
          .set({ handle: null, threadId: null, boundAt: null, line: null })
          .where(eq(tables.imessageBinding.memberId, previous.memberId))
          .returning()
          .then(([cleared]) => requireRow(cleared));
      } else {
        await tx
          .delete(tables.imessageBinding)
          .where(eq(tables.imessageBinding.memberId, previous.memberId))
          .returning()
          .then(([deleted]) => requireRow(deleted));
      }
    }
    const link = { handle, threadId, line, boundAt: new Date(), codeHash: null, codeExpiresAt: null };
    await tx.insert(tables.imessageBinding).values({ memberId: target.memberId, ...link })
      .onConflictDoUpdate({ target: tables.imessageBinding.memberId, set: link });
    return {
      status: "linked",
      ...(previous || (target.handle && target.handle !== handle) ? { relinked: true as const } : {}),
      organizationId: member.organizationId,
      organizationName: member.organization.name,
      userId: member.userId,
      memberId: target.memberId,
    };
  });
}
