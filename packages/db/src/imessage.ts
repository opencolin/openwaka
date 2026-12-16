import { createHash, randomInt } from "node:crypto";

/**
 * iMessage helpers shared by the web app and the Eve iMessage channel (apps/web/agent). Messages travel through
 * one provider, Linq or Photon (see imessage-settings.ts). A deployment has one line; members link their own number
 * or Apple ID to it (see imessage-binding.ts). Nothing here touches the database or the network.
 */

/**
 * Chat SDK state key prefix of a deployment line (ImessageSettings.line). The history purge trigger in the
 * imessage_binding migration relies on its `imessage:` start.
 */
export function imessageKeyPrefix(line: string): string {
  return `imessage:${line}`;
}

const E164 = /^\+[1-9]\d{6,14}$/;

/** A phone number in E.164 once spaces, dots, dashes and brackets are removed, or null when `raw` is not one. */
export function e164Number(raw: string): string | null {
  const number = raw.trim().replace(/[\s().-]/g, "");
  return E164.test(number) ? number : null;
}

/**
 * A sender handle as stored on a link: an E.164 phone number, or a lower-cased Apple ID email.
 * Null for anything else (a short code, an alphanumeric sender ID, an empty value), which cannot be linked.
 */
export function normalizeImessageHandle(raw: string): string | null {
  const value = raw.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254) return value.toLowerCase();
  return e164Number(value);
}

/** How long a link code stays valid after the member asks for it. */
export const IMESSAGE_BIND_CODE_TTL_MS = 10 * 60 * 1000;

/** Crockford's base32 alphabet (no I, L, O or U), so a code survives being read aloud or retyped. */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BIND_CODE_PATTERN = /\bIMSG(?:-[0-9A-HJKMNP-TV-Z]{4}){4}\b(?!-)/i;
/** A code message is the prefilled code, maybe with a few words around it. Longer text is a normal message. */
const CODE_MESSAGE_MAX_CHARS = 120;

/** A new one-time link code, for example `IMSG-7K2M-Q9XD-4T6W-8HPN` (80 random bits, as for WhatsApp). */
export function newImessageBindCode(): string {
  const group = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return ["IMSG", group(), group(), group(), group()].join("-");
}

/** The link code in a short message, normalized to upper case, or null when the message is not a link attempt. */
export function imessageBindCodeIn(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length > CODE_MESSAGE_MAX_CHARS) return null;
  return BIND_CODE_PATTERN.exec(trimmed)?.[0].toUpperCase() ?? null;
}

/** SHA-256 (hex) of a normalized code. Only this is stored. */
export function hashImessageBindCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}
