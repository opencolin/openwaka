import { db, imessageGroupAccess, imessageMemberOf, type ImessageMember } from "@waka/db";

import { memberAuth } from "./whatsapp-auth";

/** `handle` is the sender's normalized phone number or Apple ID email; `threadId` is the provider's chat the turn runs in. */
export function imessageAuth(
  member: ImessageMember,
  chat: { handle: string; threadId: string; chatType?: "p2p" | "group"; trusted?: boolean },
  extra: Record<string, string> = {},
) {
  return memberAuth(
    "waka-imessage",
    { orgId: member.organizationId, userId: member.userId, memberId: member.memberId },
    {
      ...extra,
      imessageHandle: chat.handle,
      imessageThreadId: chat.threadId,
      ...(chat.chatType === "group"
        ? { imessageChatType: "group", imessageGroupTrusted: chat.trusted !== false ? "true" : "false" }
        : {}),
    },
  );
}

/**
 * Service principal for an unlinked (external) participant addressing Waka in an iMessage group
 * bound to a team. Never receives team memory, team files, team connectors, or personal data.
 */
export function imessageExternalAuth(orgId: string, chat: { handle: string; threadId: string }) {
  return {
    principalType: "service" as const,
    principalId: orgId,
    authenticator: "waka-imessage" as const,
    attributes: {
      orgId,
      imessageHandle: chat.handle,
      imessageThreadId: chat.threadId,
      imessageChatType: "group",
      imessageExternalSender: "true",
      imessageGroupTrusted: "false",
    },
  };
}

/** A channel event can outlive the link that started it: the handle must still belong to this member, in this chat. */
export async function currentImessageLink(auth: { attributes: Record<string, unknown> } | null | undefined) {
  const attrs = auth?.attributes;
  if (typeof attrs?.imessageHandle !== "string") return false;
  if (
    attrs.imessageChatType === "group" &&
    attrs.imessageExternalSender === "true" &&
    typeof attrs.orgId === "string" &&
    attrs.orgId.length > 0 &&
    typeof attrs.imessageThreadId === "string" &&
    attrs.imessageThreadId.length > 0
  ) {
    // An unlinked participant acts for the team the group is bound to: that binding and the team must still exist.
    return imessageGroupAccess(attrs.imessageThreadId, attrs.orgId, { guest: true });
  }
  const member = await imessageMemberOf(attrs.imessageHandle);
  if (!member || member.memberId !== attrs.memberId || member.organizationId !== attrs.orgId) return false;
  if (attrs.imessageChatType === "group") {
    return typeof attrs.imessageThreadId === "string" && imessageGroupAccess(attrs.imessageThreadId, member.organizationId);
  }
  return member.threadId === attrs.imessageThreadId;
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
        chat: { columns: { platform: true, chatType: true, channelId: true, threadRootId: true } },
      },
    })
    .then((row) => row ?? null);
  const member = await imessageMemberOf(attrs.imessageHandle);
  const isGroup = segment?.chat.chatType === "group";
  return member !== null && member.organizationId === attrs.orgId && segment?.chat.platform === "imessage" &&
    segment.chat.channelId === attrs.imessageThreadId &&
    (isGroup ? attrs.imessageChatType === "group" : member.threadId === attrs.imessageThreadId) &&
    segment.chat.threadRootId === member.memberId && segment.turn.createdByUserId === member.userId;
}
