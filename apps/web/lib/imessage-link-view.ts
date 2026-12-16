/**
 * Client-side reading of GET and POST /api/orgs/{orgId}/channels/imessage. Nothing from the response reaches an href
 * or an img src unless it has the exact shape the server builds (lib/api/imessage-binding.ts).
 */

const E164 = /^\+[1-9]\d{6,14}$/;
const CODE = /^IMSG(?:-[0-9A-HJKMNP-TV-Z]{4}){4}$/;
const QR_IMAGE = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

export type ImessageLinkStatus = {
  available: boolean;
  linked: boolean;
  /** The linked number or Apple ID email, shown to the member who linked it. */
  handle: string | null;
  pendingUntil: string | null;
  /** `sms:+<digits>`, only while linked. */
  openUrl: string | null;
};

/** Without a number to text (the member's admin hands it out) the code comes alone. */
export type ImessageLinkCode = { code: string; expiresAt: string } | {
  code: string;
  expiresAt: string;
  /** `sms:+<digits>?&body=<code>`. */
  link: string;
  qrImage: string;
  /** The number to text, in E.164. */
  phoneNumber: string;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** `sms:+<digits>` for the line, or null. */
export function validImessageOpenUrl(value: unknown): string | null {
  const url = text(value);
  return url && /^sms:\+[1-9]\d{6,14}$/.test(url) ? url : null;
}

export function parseImessageStatus(body: Record<string, unknown>): ImessageLinkStatus {
  const linked = body.linked === true;
  return {
    available: body.available === true,
    linked,
    handle: linked ? text(body.handle) : null,
    pendingUntil: text(body.pendingUntil),
    openUrl: linked ? validImessageOpenUrl(body.openUrl) : null,
  };
}

/** A freshly issued code, or null unless every field has the shape the server builds. */
export function parseImessageLinkCode(body: Record<string, unknown>): ImessageLinkCode | null {
  const { code, expiresAt, link, qrImage, phoneNumber } = body;
  if (typeof code !== "string" || !CODE.test(code)) return null;
  if (typeof expiresAt !== "string" || Number.isNaN(Date.parse(expiresAt))) return null;
  if (link === undefined && qrImage === undefined && phoneNumber === undefined) return { code, expiresAt };
  if (typeof phoneNumber !== "string" || !E164.test(phoneNumber)) return null;
  if (typeof link !== "string" || !link.startsWith("sms:+") || link !== `sms:${phoneNumber}?&body=${encodeURIComponent(code)}`) return null;
  if (typeof qrImage !== "string" || !QR_IMAGE.test(qrImage)) return null;
  return { code, expiresAt, link, qrImage, phoneNumber };
}
