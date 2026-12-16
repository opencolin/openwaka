import {
  confirmImessageChat,
  consumeImessageBindCode,
  hashImessageBindCode,
  imessageBindCodeIn,
  imessageMemberOf,
  normalizeImessageHandle,
  type ImessageMember,
} from "@waka/db";
import type { Lock } from "chat";

import { captureConversion } from "../../lib/analytics/server";
import { appBaseURL } from "../../lib/auth/origin";
import type { Locale } from "../../lib/locale";

/**
 * Short-lived values kept beside the chat state: a pending link, failed attempts, the last notice to a stranger; and
 * a lock per sender while a link code is checked.
 */
export type ImessageIntakeStore = {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  /** Writes only when the key is unset or expired; true when it wrote. */
  setIfNotExists(key: string, value: unknown, ttlMs?: number): Promise<boolean>;
  delete(key: string): Promise<void>;
  acquireLock(key: string, ttlMs: number): Promise<Lock | null>;
  releaseLock(lock: Lock): Promise<void>;
};

/**
 * What the iMessage channel does with an inbound message, decided before any model call:
 * - a group chat, or a sender that is not a phone number or an email, gets nothing;
 * - a short message carrying a link code gets a question naming the team, and links nothing yet;
 * - YES after that question links the sender (moving the handle away from another team when it had one);
 * - a sender with no linked member gets the sign-in link once a day (nothing when the app's public origin is unknown);
 * - a linked member's message starts or continues an Eve turn as that member.
 */
export type ImessageIntake =
  | { kind: "reply"; reason: "confirm_link" | "linked" | "link_invalid" | "link_cancelled" | "link_limited" | "email_verification_required" | "not_linked"; text: string }
  | { kind: "turn"; member: ImessageMember; handle: string }
  | { kind: "ignore" };

const CONFIRM_TTL_MS = 10 * 60 * 1000;
const CODE_LOCK_TTL_MS = 30 * 1000;
const ATTEMPT_WINDOW_MS = 60 * 60 * 1000;
export const IMESSAGE_LINK_ATTEMPTS = 5;
const NOTICE_INTERVAL_MS = 24 * 60 * 60 * 1000;

const YES = /^\s*(?:yes|y|sim|s|ja|j|是|好|确认)\s*[.!。！]?\s*$/i;
const NO = /^\s*(?:no|n|não|nao|nein|否|不|取消)\s*[.!。！]?\s*$/i;

const copy = {
  en: {
    confirm: (team: string) => `Link this number to Waka for ${team}? Reply YES to link it, or NO to cancel.`,
    move: (from: string, team: string) => `This number is linked to Waka for ${from}. Reply YES to move it to ${team}, or NO to keep it.`,
    linked: (team: string) => `Linked to Waka for ${team}. You can chat here now.`,
    invalid: "This link code is wrong or expired. Get a new one in Waka.",
    cancelled: "Okay, nothing was linked.",
    limited: "Too many wrong link codes. Try again in an hour.",
    verifyEmail: "Verify your Waka email before linking iMessage.",
    notLinked: "To chat with Waka, sign in or create an account and link iMessage:",
  },
  zh: {
    confirm: (team: string) => `要把这个号码关联到 ${team} 的 Waka 吗？回复“是”确认，回复“否”取消。`,
    move: (from: string, team: string) => `这个号码已关联到 ${from} 的 Waka。回复“是”改为关联 ${team}，回复“否”保持不变。`,
    linked: (team: string) => `已关联 ${team} 的 Waka。现在可以在这里对话了。`,
    invalid: "关联码无效或已过期。请在 Waka 中获取新的关联码。",
    cancelled: "好的，没有关联任何内容。",
    limited: "错误的关联码次数过多。请一小时后再试。",
    verifyEmail: "请先验证 Waka 邮箱，再关联 iMessage。",
    notLinked: "要与 Waka 对话，请先登录或注册并关联 iMessage：",
  },
  "pt-BR": {
    confirm: (team: string) => `Vincular este número ao Waka da equipe ${team}? Responda SIM para vincular ou NÃO para cancelar.`,
    move: (from: string, team: string) => `Este número está vinculado ao Waka da equipe ${from}. Responda SIM para mudar para ${team} ou NÃO para manter.`,
    linked: (team: string) => `Sua conta Waka está vinculada à equipe ${team}. Pode conversar por aqui!`,
    invalid: "Este código expirou ou é inválido. Gere outro no Waka.",
    cancelled: "Certo, nada foi vinculado.",
    limited: "Muitos códigos errados. Tente de novo em uma hora.",
    verifyEmail: "Verifique seu e-mail no Waka antes de vincular o iMessage.",
    notLinked: "Para conversar com o Waka, entre ou crie sua conta e vincule o iMessage:",
  },
  de: {
    confirm: (team: string) => `Diese Nummer mit Waka im Team ${team} verknüpfen? Antworten Sie JA, um sie zu verknüpfen, oder NEIN, um abzubrechen.`,
    move: (from: string, team: string) => `Diese Nummer ist mit Waka im Team ${from} verknüpft. Antworten Sie JA, um sie in das Team ${team} zu verschieben, oder NEIN, um nichts zu ändern.`,
    linked: (team: string) => `Mit Waka im Team ${team} verknüpft. Sie können jetzt hier chatten.`,
    invalid: "Dieser Verknüpfungscode ist falsch oder abgelaufen. Fordern Sie in Waka einen neuen an.",
    cancelled: "In Ordnung, es wurde nichts verknüpft.",
    limited: "Zu viele falsche Verknüpfungscodes. Versuchen Sie es in einer Stunde erneut.",
    verifyEmail: "Bestätigen Sie die E-Mail-Adresse Ihres Waka-Kontos, bevor Sie iMessage verknüpfen.",
    notLinked: "Um mit Waka zu chatten, melden Sie sich an oder erstellen Sie ein Konto und verknüpfen Sie iMessage:",
  },
} satisfies Record<Locale, unknown>;

/** A sender has no account language until linked: go by the country of the number. */
function localeOf(handle: string): Locale {
  if (handle.startsWith("+55")) return "pt-BR";
  if (handle.startsWith("+86")) return "zh";
  if (["+49", "+43", "+41"].some((country) => handle.startsWith(country))) return "de";
  return "en";
}

const teamName = (name: string) => name.trim().replace(/\s+/g, " ");

export async function imessageIntake(input: {
  /** The sender's handle as the provider reports it. */
  handle: string;
  threadId: string;
  isGroup: boolean;
  text: string;
  line: string;
  store: ImessageIntakeStore;
  env?: NodeJS.ProcessEnv;
}): Promise<ImessageIntake> {
  const { store, threadId, line } = input;
  const handle = input.isGroup ? null : normalizeImessageHandle(input.handle);
  if (!handle) return { kind: "ignore" };
  const text = copy[localeOf(handle)];
  const confirmKey = `imessage-link:${handle}`;
  const attemptsKey = `imessage-link-attempts:${handle}`;

  const link = async (codeHash: string, confirmed: boolean): Promise<ImessageIntake> => {
    const outcome = await consumeImessageBindCode({ codeHash, handle, threadId, line, confirmed });
    if (outcome.status === "linked") {
      captureConversion("waka_channel_connected", outcome.userId, undefined, { org_id: outcome.organizationId, channel: "imessage", source: "agent" });
      await Promise.all([store.delete(confirmKey), store.delete(attemptsKey)]);
      return { kind: "reply", reason: "linked", text: text.linked(teamName(outcome.organizationName)) };
    }
    if (outcome.status === "needs_confirmation") {
      await store.set(confirmKey, codeHash, CONFIRM_TTL_MS);
      const team = teamName(outcome.toOrganizationName);
      return {
        kind: "reply",
        reason: "confirm_link",
        text: outcome.fromOrganizationName === null ? text.confirm(team) : text.move(teamName(outcome.fromOrganizationName), team),
      };
    }
    await store.delete(confirmKey);
    if (outcome.status === "email_verification_required") return { kind: "reply", reason: outcome.status, text: text.verifyEmail };
    return { kind: "reply", reason: "link_invalid", text: text.invalid };
  };

  const code = imessageBindCodeIn(input.text);
  if (code) {
    // One code at a time per sender: codes checked in parallel would each read the same count of wrong ones.
    const lock = await store.acquireLock(`imessage-link:${handle}`, CODE_LOCK_TTL_MS);
    if (!lock) return { kind: "ignore" };
    try {
      const attempts = await store.get<number>(attemptsKey) ?? 0;
      // Say so once, then stay silent until the hour is over.
      if (attempts > IMESSAGE_LINK_ATTEMPTS) return { kind: "ignore" };
      if (attempts === IMESSAGE_LINK_ATTEMPTS) {
        await store.set(attemptsKey, attempts + 1, ATTEMPT_WINDOW_MS);
        return { kind: "reply", reason: "link_limited", text: text.limited };
      }
      const result = await link(hashImessageBindCode(code), false);
      if (result.kind === "reply" && result.reason === "link_invalid") await store.set(attemptsKey, attempts + 1, ATTEMPT_WINDOW_MS);
      return result;
    } finally {
      await store.releaseLock(lock);
    }
  }

  const pending = await store.get<string>(confirmKey);
  if (pending && YES.test(input.text)) return link(pending, true);
  if (pending && NO.test(input.text)) {
    await store.delete(confirmKey);
    return { kind: "reply", reason: "link_cancelled", text: text.cancelled };
  }

  const member = await imessageMemberOf(handle);
  if (!member) {
    const origin = webOrigin(input.env ?? process.env);
    // Claimed in one step, so messages handled at the same time still get one notice a day.
    if (!origin || !await store.setIfNotExists(`imessage-unlinked:${handle}`, true, NOTICE_INTERVAL_MS)) return { kind: "ignore" };
    return { kind: "reply", reason: "not_linked", text: `${text.notLinked}\n${new URL("/login?next=%2Fchannels%3Fconnect%3Dimessage", origin).href}` };
  }
  // The provider opens a new chat when the line changes: a linked member who writes there is connected through it.
  if (member.threadId !== threadId || member.line !== line) await confirmImessageChat(member.memberId, { threadId, line });
  return { kind: "turn", member: { memberId: member.memberId, organizationId: member.organizationId, userId: member.userId }, handle };
}

/** The web app's public origin, or null when it is unset or not a plain http(s) URL. */
function webOrigin(env: NodeJS.ProcessEnv): string | null {
  const raw = appBaseURL(env);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}
