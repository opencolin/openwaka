import { isPlaceholderEmail } from "./auth/placeholder-email";

/** Maximum addresses per invitation batch, enforced by the UI and POST /api/orgs/{orgId}/invitations/batch. */
export const INVITE_BATCH_MAX = 20;

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Normalize a single email address for invitations, returning null if malformed or a channel placeholder. */
export function normalizeInviteEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!EMAIL.test(email) || isPlaceholderEmail(email)) return null;
  return email;
}

/**
 * Split addresses on commas, semicolons or whitespace, including newlines. Accept pasted Name <a@b.com> entries.
 * Lowercase and deduplicate in input order. Preserve unparseable fragments in invalid.
 */
export function parseInviteEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  // For Ann Lee <ann@x.com>, keep only the address in angle brackets.
  const plain = text.replace(/[^,;，；\n<>]*<([^<>]*)>/g, " $1 ");
  for (const raw of plain.split(/[\s,;，；]+/)) {
    const piece = raw.trim();
    if (!piece) continue;
    const email = normalizeInviteEmail(piece);
    if (!email) {
      invalid.push(piece);
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return { emails, invalid };
}
