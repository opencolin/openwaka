import type { Locale } from "@/lib/locale";

const CATALOG_CHANNEL_IDS = ["whatsapp"] as const;
export type CatalogChannelId = (typeof CATALOG_CHANNEL_IDS)[number];
export type DeliveryChannel = CatalogChannelId | "web" | "telegram" | "slack" | "imessage";

interface ChannelDefinition {
  id: CatalogChannelId;
  name: {
    zh: string;
    en: string;
    "pt-BR": string;
    de: string;
  };
  iconName: string;
  description: {
    zh: string;
    en: string;
    "pt-BR": string;
    de: string;
  };
}

const CHANNELS_CATALOG: readonly ChannelDefinition[] = [
  {
    id: "whatsapp", name: { zh: "WhatsApp", "pt-BR": "WhatsApp", de: "WhatsApp", en: "WhatsApp" }, iconName: "MessageSquare",
    description: {
      zh: "打开 WhatsApp 发送预填消息即可关联。AI 对话支持巴西（+55）、欧洲经济区和土耳其（+90）号码。",
      "pt-BR": "Abra o WhatsApp e envie a mensagem preenchida para vincular. Chat com IA para Brasil (+55), EEE e Turquia (+90).",
      de: "Öffnen Sie WhatsApp und senden Sie die vorausgefüllte Nachricht, um das Konto zu verknüpfen. Der KI-Chat unterstützt Nummern aus Brasilien (+55), dem EWR und der Türkei (+90).",
      en: "Open WhatsApp and send the prefilled message to link. AI chat supports Brazil (+55), EEA, and Türkiye (+90) numbers.",
    },
  },
];

const WEB_CHAT_NAME = {
  zh: "网页聊天",
  "pt-BR": "Chat na web", de: "Web-Chat", en: "Web chat",
} as const;

function isCatalogChannelId(value: unknown): value is CatalogChannelId {
  return CATALOG_CHANNEL_IDS.some((id) => id === value);
}

export function isDeliveryChannel(value: unknown): value is DeliveryChannel {
  return value === "web" || value === "telegram" || value === "slack" || value === "imessage" || isCatalogChannelId(value);
}

function catalogChannelName(id: CatalogChannelId, locale: Locale): string {
  const match = CHANNELS_CATALOG.find((channel) => channel.id === id);
  return match ? match.name[locale] : id;
}

export function deliveryChannelName(channel: DeliveryChannel, locale: Locale): string {
  if (channel === "web") return WEB_CHAT_NAME[locale];
  if (channel === "telegram") return "Telegram";
  if (channel === "slack") return "Slack";
  if (channel === "imessage") return "iMessage";
  return catalogChannelName(channel, locale);
}
