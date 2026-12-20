import { readImessageSettings, readWhatsappSettings, telegramThreadId, webThreadId, whatsappThreadId, type ChatType } from "@waka/db";

/** Who an Eve session acts for. Set by chat channels and scheduled runs. */
export type SessionIdentity = { orgId: string; userId: string | null; memberId: string | null };

export function sessionIdentity(auth: { current?: { attributes?: Record<string, unknown> } } | undefined): SessionIdentity {
  const a = auth?.current?.attributes ?? {};
  if (typeof a.orgId !== "string" || !a.orgId) throw new Error("session has no organization");
  return { orgId: a.orgId, userId: typeof a.userId === "string" ? a.userId : null, memberId: typeof a.memberId === "string" ? a.memberId : null };
}

export const reminderChannelNames = { whatsapp: "WhatsApp", telegram: "Telegram", slack: "Slack", web: "Web chat", imessage: "iMessage" } as const;

export function reminderChatOf(auth: { authenticator: string; attributes: Record<string, unknown> } | null | undefined):
  { platform: keyof typeof reminderChannelNames; channelId: string; chatType: ChatType } | null {
  if (!auth) return null;
  const { waUserId, telegramUserId, slackThreadId, memberId, webThreadId: threadId } = auth.attributes;
  switch (auth.authenticator) {
    case "waka-web":
      return typeof memberId === "string" && threadId === webThreadId(memberId)
        ? { platform: "web", channelId: threadId, chatType: "p2p" }
        : null;
    case "waka-telegram":
      return typeof telegramUserId === "string"
        ? { platform: "telegram", channelId: telegramThreadId(telegramUserId), chatType: "p2p" }
        : null;
    case "waka-slack":
      return typeof slackThreadId === "string"
        ? { platform: "slack", channelId: slackThreadId, chatType: slackThreadId.startsWith("D") ? "p2p" : "group" }
        : null;
    case "waka-imessage":
      // The chat is the provider's thread the number writes from; requireMember checks the number is still linked to it.
      if (!readImessageSettings() || typeof auth.attributes.imessageThreadId !== "string") return null;
      return {
        platform: "imessage",
        channelId: auth.attributes.imessageThreadId,
        chatType: auth.attributes.imessageChatType === "group" ? "group" : "p2p",
      };
    case "waka-whatsapp": {
      const phoneId = readWhatsappSettings()?.phoneNumberId;
      return phoneId && typeof waUserId === "string"
        ? { platform: "whatsapp", channelId: whatsappThreadId(phoneId, waUserId), chatType: "p2p" }
        : null;
    }
    default:
      return null;
  }
}

export function reminderChannelName(authenticator: string) {
  if (authenticator === "waka-slack") return reminderChannelNames.slack;
  if (authenticator === "waka-telegram") return reminderChannelNames.telegram;
  if (authenticator === "waka-web") return reminderChannelNames.web;
  if (authenticator === "waka-imessage") return reminderChannelNames.imessage;
  return reminderChannelNames.whatsapp;
}
