import { db, readImessageSettings, readWhatsappSettings } from "@waka/db";

import { readSlackSettings } from "./slack-config";
import { telegramBotToken } from "./telegram-bot";

export type ChatAppId = "whatsapp" | "telegram" | "imessage" | "slack";

export function slackConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(readSlackSettings(env));
}

/** Personal chat apps the deployment's environment sets up. Server only. */
function configuredChatApps(env: NodeJS.ProcessEnv = process.env): ChatAppId[] {
  const apps: ChatAppId[] = [];
  if (readWhatsappSettings(env)) apps.push("whatsapp");
  if (telegramBotToken(env)) apps.push("telegram");
  if (readImessageSettings(env)) apps.push("imessage");
  return apps;
}

/** Chat apps a member can use in the team: the configured ones, plus Slack when the team has connected its app. */
export function teamChatApps(slackConnected: boolean): ChatAppId[] {
  return slackConnected ? [...configuredChatApps(), "slack"] : configuredChatApps();
}

export async function connectedChatApps(organizationId: string | null) {
  const slack = organizationId && await db.query.slackConnection.findFirst({ where: { organizationId }, columns: { id: true } }).then((row) => row ?? null);
  return teamChatApps(Boolean(slack));
}

const NAMES: Record<ChatAppId, string> = { whatsapp: "WhatsApp", telegram: "Telegram", imessage: "iMessage", slack: "Slack" };

export function chatAppName(id: ChatAppId) {
  return NAMES[id];
}
