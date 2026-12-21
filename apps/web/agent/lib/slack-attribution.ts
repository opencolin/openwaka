import { db } from "@waka/db";

import { inferApprovalLocale } from "../../lib/approval-copy";
import { isLocale, type Locale } from "../../lib/locale";

const from = {
  en: (name: string) => `_From ${name} via Waka_`,
  zh: (name: string) => `_由 ${name} 通过 Waka 发送_`,
  "pt-BR": (name: string) => `_De ${name} via Waka_`,
  de: (name: string) => `_Von ${name} über Waka_`,
};

export function slackLabel(value?: string) {
  return value?.replace(/[<>\r\n\t]/g, " ").trim().slice(0, 100);
}

export async function slackSenderDetails(userId: string, text: string) {
  const sender = await db.query.user.findFirst({
    where: { id: userId }, columns: { name: true, locale: true },
  }).catch(() => null);
  const senderName = slackLabel(sender?.name);
  if (!senderName) return;
  return { senderName, locale: inferApprovalLocale(text, isLocale(sender?.locale) ? sender.locale : "en") };
}

export function slackAttribution(sender: { senderName: string; locale: Locale }) {
  return from[sender.locale](sender.senderName);
}
