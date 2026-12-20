import { db } from "@waka/db";

import { SLACK_EMAIL_DOMAIN, slackPlaceholderPrefix } from "../../lib/auth/placeholder-email";

import type { SessionIdentity } from "./identity";

export function slackThreadTarget(threadId: string) {
  if (/^[CG][A-Z0-9]+$/.test(threadId)) return { channelId: threadId };
  const [channelId, threadTs, extra] = threadId.split(":");
  if (extra !== undefined || !/^[CDG][A-Z0-9]+$/.test(channelId) || !/^\d+\.\d+$/.test(threadTs ?? "")) {
    throw new Error("slack_thread_unavailable");
  }
  return { channelId, threadTs };
}

// Eve starts a proactive post with no thread and remembers its root ts after the first send.
// The approved destination remains the channel for the whole isolated occurrence.
export function slackDeliveryTarget(attrs: Record<string, unknown> | undefined, channel: { channelId?: unknown; threadTs?: unknown }) {
  const id = attrs?.scheduledOccurrenceId ? attrs.threadId : attrs?.slackThreadId;
  if (typeof id !== "string") return;
  const target = slackThreadTarget(id);
  if (target.channelId !== channel.channelId || (target.threadTs ? target.threadTs !== channel.threadTs : !attrs?.scheduledOccurrenceId)) return;
  return { ...target, id };
}

export async function checkSlackScheduledMember(orgId: string, userId: string, memberId: string, workspaceId?: string | null) {
  const connection = await db.query.slackConnection.findFirst({ where: { organizationId: orgId }, columns: { slackTeamId: true } }).then((row) => row ?? null);
  if (!connection || (workspaceId !== undefined && connection.slackTeamId !== workspaceId)) {
    throw new Error("slack_not_configured");
  }
  const member = await db.query.member
    .findFirst({
      where: {
        id: memberId,
        organizationId: orgId,
        userId,
        user: {
          OR: [
            { emailVerified: true },
            {
              email: {
                like: slackPlaceholderPrefix(connection.slackTeamId) + "%" + `@${SLACK_EMAIL_DOMAIN}`,
              },
            },
          ],
        },
      },
      columns: { id: true },
    })
    .then((row) => row ?? null);
  if (!member) throw new Error("slack_member_unavailable");
  return connection.slackTeamId;
}

export async function verifySlackScheduledRun(identity: SessionIdentity, segmentId: string, threadId: string, workspaceId: string | null | undefined) {
  const segment = await db.query.message
    .findFirst({
      where: { id: segmentId, organizationId: identity.orgId, role: "assistant" },
      columns: { turnId: true, chatId: true },
      with: {
        turn: { columns: { createdByUserId: true } },
        chat: { columns: { platform: true, channelId: true, threadRootId: true } },
      },
    })
    .then((row) => row ?? null);
  const userId = segment?.turn.createdByUserId;
  if (segment && userId === null && identity.userId === null && identity.memberId === null && workspaceId &&
      segment.chat.platform === "slack" && segment.chat.channelId === threadId && !slackThreadTarget(threadId).channelId.startsWith("D")) {
    const connection = await db.query.slackConnection.findFirst({
      where: { id: segment.chat.threadRootId, organizationId: identity.orgId, slackTeamId: workspaceId }, columns: { id: true },
    });
    const occurrence = connection && await db.query.reminderOccurrence.findFirst({
      where: { messageId: segment.turnId, status: "executed", reminder: {
        organizationId: identity.orgId, chatId: segment.chatId, visibility: "org", executionMode: "turn", createdByUserId: { isNull: true },
      } }, columns: { id: true },
    });
    if (occurrence) return null;
  }
  if (!segment || !userId || segment.chat.platform !== "slack" || segment.chat.channelId !== threadId ||
      (identity.userId !== null && identity.userId !== userId) ||
      (identity.memberId !== null && identity.memberId !== segment.chat.threadRootId)) {
    throw new Error("slack_member_unavailable");
  }
  await checkSlackScheduledMember(identity.orgId, userId, segment.chat.threadRootId, workspaceId ?? null);
  return segment.chat.threadRootId;
}
