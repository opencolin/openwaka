import { db, readWhatsappSettings, whatsappLinkedMemberOf, whatsappSenderAiChatAvailable, whatsappThreadId } from "@waka/db";

import type { SessionIdentity } from "./identity";
import type { MemberAuth } from "./tool-support";

/** Authenticators of a member's own chat; tools accept each (memberScope). */
export const MEMBER_AUTHENTICATORS = ["waka-whatsapp", "waka-web", "waka-telegram", "waka-slack", "waka-imessage"] as const;

export function whatsappAuth(identity: SessionIdentity, extra: Record<string, string> = {}) {
  const phone = extra.waUserId && !extra.scheduledOccurrenceId && readWhatsappSettings()?.phoneNumberId;
  const threadId = phone && whatsappThreadId(phone, extra.waUserId);
  return memberAuth("waka-whatsapp", identity, { ...(threadId && { threadId }), ...extra });
}

export class WhatsappLinkChanged extends Error {
  constructor() { super("Your WhatsApp account is no longer linked to this chat."); }
}

/** Interactive turns must still belong to the sender and business number that admitted them. */
export async function verifyInteractiveWhatsapp(auth: MemberAuth["current"], threadId?: string, sender?: string) {
  const settings = readWhatsappSettings();
  const attrs = auth?.attributes;
  const waUserId = attrs?.waUserId;
  if (!settings || auth?.authenticator !== "waka-whatsapp" || auth.principalType !== "user" ||
      !attrs || attrs.scheduledOccurrenceId || typeof waUserId !== "string" || !waUserId ||
      (sender !== undefined && waUserId !== sender) || (threadId !== undefined && attrs.threadId !== threadId) ||
      attrs.threadId !== whatsappThreadId(settings.phoneNumberId, waUserId)) throw new WhatsappLinkChanged();
  const member = await whatsappLinkedMemberOf(waUserId);
  if (!member || member.teamNumber !== settings.displayNumber || member.organizationId !== attrs.orgId ||
      member.userId !== auth.principalId || member.userId !== attrs.userId || member.memberId !== attrs.memberId ||
      !whatsappSenderAiChatAvailable(waUserId, { organizationId: member.organizationId })) throw new WhatsappLinkChanged();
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
  const recipient = { orgId: identity.orgId, userId, memberId: segment.chat.threadRootId };
  await checkScheduledRecipient({ ...recipient, waUserId, threadId });
  return recipient;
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
