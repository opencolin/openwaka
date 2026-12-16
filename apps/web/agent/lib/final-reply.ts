import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout } from "node:timers/promises";
import { db } from "@waka/db";

import { logEvent } from "../../lib/event-log";
import { emailLocale, type Locale } from "../../lib/locale";

const notices = {
  en: "Sorry, my reply couldn't be delivered. Please ask again.",
  zh: "抱歉，我的回复未能送达。请再问一次。",
  "pt-BR": "Desculpe, não consegui entregar minha resposta. Por favor, pergunte novamente.",
  de: "Entschuldigung, meine Antwort konnte nicht zugestellt werden. Bitte fragen Sie erneut.",
} satisfies Record<Locale, string>;

type Channel = "whatsapp" | "telegram" | "slack" | "imessage";
type Failure = number | "network";
type Delivery = { channel: Channel; failure?: Failure };
type Notice = { userId: unknown; post: (text: string) => Promise<unknown> };
const activeReply = new AsyncLocalStorage<Delivery>();

function transient(failure: Failure | undefined) {
  return failure === "network" || failure === 429 ||
    (typeof failure === "number" && failure >= 500 && failure < 600);
}

export function deliverFinalReply<T>(channel: Channel, send: () => Promise<T>): Promise<T>;
export function deliverFinalReply<T>(channel: Channel, send: () => Promise<T>, notice: Notice): Promise<T | undefined>;
export async function deliverFinalReply<T>(channel: Channel, send: () => Promise<T>, notice?: Notice) {
  const delivery: Delivery = { channel };
  try {
    return await activeReply.run(delivery, send);
  } catch (error) {
    console.warn("Final reply delivery failed", { channel, failure: delivery.failure ?? "send_error" });
    logEvent("channel.send_failed", { platform: channel, reason: String(delivery.failure ?? "send_error") }, "ERROR");
    if (!notice) throw error;
    if (!transient(delivery.failure)) return;

    const user = typeof notice.userId === "string" ? await db.query.user.findFirst({ where: { id: notice.userId }, columns: { locale: true } }).then((row) => row ?? null).catch(() => null) : null;
    try {
      await notice.post(notices[emailLocale(user?.locale)]);
    } catch {
      console.warn("Final reply failure notice could not be delivered", { channel });
    }
  }
}

/** SDKs can split long replies. Retry only the provider request that failed. */
export const fetchFinalReply: typeof fetch = async (input, init) => {
  const delivery = activeReply.getStore();
  if (!delivery || !isReplyRequest(delivery.channel, input, init)) return fetch(input, init);

  const attempt = async () => {
    try {
      const response = await fetch(input, init);
      delivery.failure = response.ok ? undefined : response.status;
      return { response };
    } catch (error) {
      delivery.failure = "network";
      return { error };
    }
  };
  let result = await attempt();
  if (transient(delivery.failure)) {
    await setTimeout(await retryDelay(result.response, delivery.channel));
    result = await attempt();
  }
  if (result.response) return result.response;
  throw result.error;
};

function isReplyRequest(channel: Channel, input: Parameters<typeof fetch>[0], init: RequestInit | undefined) {
  if (init?.method !== "POST") return false;
  const { pathname, hostname } = new URL(input instanceof Request ? input.url : input);
  if (channel === "whatsapp") return pathname.endsWith("/messages");
  if (channel === "telegram") return pathname.endsWith("/sendMessage");
  return pathname.endsWith("/chat.postMessage") || pathname.endsWith("/files.getUploadURLExternal") ||
    pathname.endsWith("/files.completeUploadExternal") || hostname === "files.slack.com";
}

async function retryDelay(response: Response | undefined, channel: Channel) {
  const header = response?.headers.get("retry-after")?.trim();
  let milliseconds = header ? Number(header) * 1_000 : NaN;
  if (header && Number.isNaN(milliseconds)) milliseconds = Date.parse(header) - Date.now();
  if (Number.isNaN(milliseconds) && channel === "telegram" && response?.status === 429) {
    const body = await response.json().catch(() => null);
    if (typeof body?.parameters?.retry_after === "number") milliseconds = body.parameters.retry_after * 1_000;
  } else {
    void response?.body?.cancel().catch(() => {});
  }
  return Number.isNaN(milliseconds) ? 500 : Math.min(3_000, Math.max(0, milliseconds));
}
