import QRCode from "qrcode";
import { deleteImessageBinding, db, imessageBindingView, startImessageBinding, type ImessageSettings } from "@waka/db";

import { canLinkChat } from "../auth/placeholder-email";
import type { OrgActor } from "./org-context";

/**
 * The caller's own iMessage link in this organization. Every member links their own number or Apple ID; nobody can
 * see or change another member's link. Linking is done by texting the returned code to the deployment's line and
 * replying YES when Waka asks to confirm; the Eve iMessage channel consumes it.
 */
export type ImessageBindingStatus = {
  linked: boolean;
  /** The linked phone number or Apple ID email, shown only to the member who linked it. */
  handle: string | null;
  linkedAt: string | null;
  /** When the code from the last request expires, while it is unused. */
  pendingUntil: string | null;
  /** sms: URL of the line, which opens Messages on Apple devices and the SMS app elsewhere. */
  openUrl: string | null;
};

/**
 * Without a number (a Photon shared-pool project, whose admin hands the number out) the code comes alone: no sms: link,
 * no QR code and no number.
 */
export type ImessageLinkStart = {
  /** Text this to the deployment's number. */
  code: string;
  expiresAt: string;
} | {
  code: string;
  expiresAt: string;
  /** sms: link that opens a conversation with the number and the code typed in. */
  link: string;
  qrImage: string;
  /** The number to text, for typing the code by hand. */
  phoneNumber: string;
};

/** `settings` is the deployment's iMessage configuration, null when there is none. */
export async function readOwnImessageBinding(actor: OrgActor, settings: ImessageSettings | null): Promise<ImessageBindingStatus | null> {
  const memberId = await memberIdOf(actor);
  if (!memberId) return null;
  const view = await imessageBindingView(memberId, settings?.line ?? null);
  return {
    linked: view.linked,
    handle: view.handle,
    linkedAt: view.linkedAt?.toISOString() ?? null,
    pendingUntil: view.pendingUntil?.toISOString() ?? null,
    openUrl: view.linked && settings?.phoneNumber ? `sms:${settings.phoneNumber}` : null,
  };
}

/** Issues a new code for the caller; it replaces any unused one. A handle already linked stays linked until a code arrives. */
export async function startOwnImessageLink(actor: OrgActor, phoneNumber: string | null): Promise<ImessageLinkStart | { error: "email_verification_required" } | null> {
  const member = await db.query.member.findFirst({
    where: { organizationId: actor.organizationId, userId: actor.userId }, columns: { id: true },
    with: { user: { columns: { email: true, emailVerified: true } } },
  });
  if (!member) return null;
  if (!canLinkChat(member.user)) return { error: "email_verification_required" };
  const { code, expiresAt } = await startImessageBinding(member.id);
  const issued = { code, expiresAt: expiresAt.toISOString() };
  return phoneNumber ? { ...issued, ...await imessageMessageLink(phoneNumber, code), phoneNumber } : issued;
}

/** `sms:<number>?&body=` is the form iOS, macOS and Android all read the body from. */
async function imessageMessageLink(phoneNumber: string, text: string) {
  const link = `sms:${phoneNumber}?&body=${encodeURIComponent(text)}`;
  return { link, qrImage: await QRCode.toDataURL(link, { width: 240 }) };
}

export async function unlinkOwnImessage(actor: OrgActor): Promise<{ removed: boolean; wasLinked: boolean } | null> {
  const memberId = await memberIdOf(actor);
  if (!memberId) return null;
  const binding = await db.query.imessageBinding.findFirst({ where: { memberId }, columns: { boundAt: true } });
  const removed = await deleteImessageBinding(memberId);
  // A row without boundAt is an unused link code, not a connection.
  return { removed, wasLinked: removed && Boolean(binding?.boundAt) };
}

async function memberIdOf(actor: OrgActor): Promise<string | null> {
  const member = await db.query.member.findFirst({ where: { organizationId: actor.organizationId, userId: actor.userId }, columns: { id: true } }).then((row) => row ?? null);
  return member?.id ?? null;
}
