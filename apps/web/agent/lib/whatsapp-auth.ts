import { db, readWhatsappSettings, whatsappLinkedMemberOf, whatsappSenderAiChatAvailable, whatsappThreadId } from "@waka/db";

import type { SessionIdentity } from "./identity";

/** Authenticators of a member's own chat; tools accept each (memberScope). */
export const MEMBER_AUTHENTICATORS = ["waka-whatsapp", "waka-web", "waka-telegram", "waka-slack", "waka-imessage"] as const;

export function whatsappAuth(identity: SessionIdentity, extra: Record<string, string> = {}) {
  return memberAuth("waka-whatsapp", identity, extra);
}

export async function resolveWhatsappInputAuth({ user }: { user: { userId: string } }) {
  const waUserId = user.userId;
  const member = await whatsappLinkedMemberOf(waUserId);
  if (!member || !whatsappSenderAiChatAvailable(waUserId, { organizationId: member.organizationId })) return null;
  return whatsappAuth({ ...member, orgId: member.organizationId }, { waUserId });
}

export function memberAuth(
  authenticator: (typeof MEMBER_AUTHENTICATORS)[number],
  { orgId, userId, memberId }: SessionIdentity,
  extra: Record<string, string> = {},
) {
  return {
    authenticator,
    // Each scheduled occurrence gets its own issuer so Eve never coalesces it with a user turn or another due run,
    // and never lets a scheduled trigger steer into a paused or active interactive turn.
    ...(extra.scheduledOccurrenceId && { issuer: `scheduled:${extra.scheduledOccurrenceId}` }),
    principalType: userId === null ? "service" : "user",
    principalId: userId ?? orgId,
    // Eve accepts only strings and string arrays in authentication attributes.
    attributes: { ...extra, orgId, ...(userId && { userId }), ...(memberId && { memberId }) },
  };
}

export async function verifyScheduledRun(identity: SessionIdentity, segmentId: string, waUserId: string, threadId: string) {
  const segment = await db.query.message
    .findFirst({
      where: { id: segmentId, organizationId: identity.orgId, role: "assistant" },
      columns: {},
      with: {
        turn: { columns: { createdByUserId: true } },
        chat: { columns: { channelId: true, threadRootId: true } },
      },
    })
    .then((row) => row ?? null);
  const userId = segment?.turn.createdByUserId;
  if (!segment || !userId || segment.chat.channelId !== threadId ||
      (identity.userId !== null && identity.userId !== userId) ||
      (identity.memberId !== null && identity.memberId !== segment.chat.threadRootId)) {
    throw new Error("whatsapp_not_linked");
  }
  await checkScheduledRecipient({ orgId: identity.orgId, userId, memberId: segment.chat.threadRootId, waUserId, threadId });
}

export async function checkScheduledRecipient(input: {
  orgId: string;
  userId: string;
  memberId: string;
  waUserId: string;
  threadId: string;
}) {
  const current = readWhatsappSettings()?.phoneNumberId;
  if (!current || whatsappThreadId(current, input.waUserId) !== input.threadId) throw new Error("whatsapp_not_paired");
  const member = await whatsappLinkedMemberOf(input.waUserId);
  if (member?.organizationId !== input.orgId || member.userId !== input.userId || member.memberId !== input.memberId) {
    throw new Error("whatsapp_not_linked");
  }
  if (!whatsappSenderAiChatAvailable(input.waUserId, { organizationId: member.organizationId })) throw new Error("whatsapp_region_unavailable");
}
