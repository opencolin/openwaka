import { db, imessageMemberOf, type ImessageMember } from "@waka/db";

import { memberAuth } from "./whatsapp-auth";

/** `handle` is the sender's normalized phone number or Apple ID email; `threadId` is the provider's chat the turn runs in. */
export function imessageAuth(member: ImessageMember, chat: { handle: string; threadId: string }, extra: Record<string, string> = {}) {
  return memberAuth(
    "waka-imessage",
    { orgId: member.organizationId, userId: member.userId, memberId: member.memberId },
    { ...extra, imessageHandle: chat.handle, imessageThreadId: chat.threadId },
  );
}

/** A channel event can outlive the link that started it: the handle must still belong to this member, in this chat. */
export async function currentImessageLink(auth: { attributes: Record<string, unknown> } | null | undefined) {
  const attrs = auth?.attributes;
  if (typeof attrs?.imessageHandle !== "string") return false;
  const member = await imessageMemberOf(attrs.imessageHandle);
  return member !== null && member.memberId === attrs.memberId && member.organizationId === attrs.orgId &&
    member.threadId === attrs.imessageThreadId;
}

/**
 * A scheduled run may post only to the chat its task was made in, and only while that chat's number is still linked
 * to the member the task runs for. A team task runs as the team, so the member comes from the recorded chat.
 */
export async function verifyImessageScheduledRun(
  auth: { attributes: Record<string, unknown> } | null | undefined,
  segmentId: unknown,
  status: "unknown" | "failed" = "unknown",
) {
  const attrs = auth?.attributes;
  if (typeof attrs?.orgId !== "string" || typeof attrs.imessageHandle !== "string" || typeof segmentId !== "string") return false;
  const segment = await db.query.message
    .findFirst({
      where: { id: segmentId, organizationId: attrs.orgId, role: "assistant", status },
      columns: {},
      with: {
        turn: { columns: { createdByUserId: true } },
        chat: { columns: { platform: true, channelId: true, threadRootId: true } },
      },
    })
    .then((row) => row ?? null);
  const member = await imessageMemberOf(attrs.imessageHandle);
  return member !== null && member.organizationId === attrs.orgId && segment?.chat.platform === "imessage" &&
    segment.chat.channelId === attrs.imessageThreadId && member.threadId === attrs.imessageThreadId &&
    segment.chat.threadRootId === member.memberId && segment.turn.createdByUserId === member.userId;
}
