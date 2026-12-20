import { imessageKeyPrefix, normalizeImessageHandle, type LinqSettings } from "@waka/db";
import { randomUUID } from "node:crypto";

import { logEvent } from "../../lib/event-log";
import type { ImessageProvider } from "./imessage-provider";

/** iMessage through Linq, which also carries RCS and SMS for senders who are not on iMessage. */
export function linqProvider(settings: LinqSettings): ImessageProvider {
  return {
    adapterName: "linq",
    keyPrefix: imessageKeyPrefix(settings.line),
    parties(message) {
      const raw = message.raw as { sender_handle?: { handle?: unknown }; chat?: { owner_handle?: { handle?: unknown } | null } } | undefined;
      const sender = raw?.sender_handle?.handle;
      const line = raw?.chat?.owner_handle?.handle;
      return {
        // Chat SDK's author id prefers Linq's internal handle id; a link is keyed by the phone number or the email.
        handle: typeof sender === "string" && sender ? sender : message.author.userName,
        line: typeof line === "string" ? normalizeImessageHandle(line) : null,
      };
    },
    isDirect: (thread) => thread.isDM,
    isGroup(thread, message) {
      if (thread.isDM) return false;
      const raw = message.raw as { service?: unknown; sender_handle?: { service?: unknown } } | undefined;
      const service = raw?.service ?? raw?.sender_handle?.service;
      return service === undefined || service === "iMessage";
    },
    async connect() {
      // Loaded on first use, so a deployment on another provider never loads it.
      const { createLinqAdapter } = await import("@linqapp/chat-sdk-adapter");
      const linq = createLinqAdapter({ apiKey: settings.apiKey, signingSecret: settings.webhookSecret, ...(settings.baseURL && { baseURL: settings.baseURL }) });
      linq.onDeliveryStatus((event) => {
        if (event.status !== "failed") return;
        logEvent("channel.send_failed", { platform: "imessage", reason: `linq_${event.error?.code ?? "failed"}` }, "ERROR");
      });
      return {
        adapter: linq,
        // The Linq client retries a failed request itself; one key for the whole call keeps a retry from sending twice.
        post: (threadId, message) => linq.postMessage(threadId, message, { idempotencyKey: randomUUID() }),
        markRead: (threadId, messageId) => linq.markRead(threadId, messageId),
      };
    },
    /** The key works and the configured line is one of the account's lines. */
    async health(probe) {
      const base = settings.baseURL ?? "https://api.linqapp.com/api/partner";
      const { status, ok, body } = await probe(`${base}/v3/phone_numbers`, { headers: { authorization: `Bearer ${settings.apiKey}` } });
      if (status === 401 || status === 403) return { ok: false, reason: "token_invalid" };
      if (!ok || !body) return { ok: false, reason: `http_${status}` };
      const lines = Array.isArray(body.phone_numbers) ? body.phone_numbers : [];
      const found = lines.some((line) => (line as { phone_number?: unknown } | null)?.phone_number === settings.phoneNumber);
      return found ? { ok: true } : { ok: false, reason: "line_missing" };
    },
  };
}
