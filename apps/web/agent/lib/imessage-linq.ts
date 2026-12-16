import { normalizeImessageHandle, type ImessageSettings } from "@waka/db";
import type { AdapterPostableMessage, Message } from "chat";
import { randomUUID } from "node:crypto";

import { logEvent } from "../../lib/event-log";

// iMessage through Linq, which also carries RCS and SMS for senders who are not on iMessage.

/** A GET for the health probe; the caller applies the timeout and turns a thrown error into `exception`. */
type Probe = (url: string, init?: RequestInit) => Promise<{ status: number; ok: boolean; body: Record<string, unknown> | null }>;

/** The sender's handle as Linq reports it, and the line that received the message (null: no check). */
export function linqParties(message: Message): { handle: string; line: string | null } {
  const raw = message.raw as { sender_handle?: { handle?: unknown }; chat?: { owner_handle?: { handle?: unknown } | null } } | undefined;
  const sender = raw?.sender_handle?.handle;
  const line = raw?.chat?.owner_handle?.handle;
  return {
    // Chat SDK's author id prefers Linq's internal handle id; a link is keyed by the phone number or the email.
    handle: typeof sender === "string" && sender ? sender : message.author.userName,
    line: typeof line === "string" ? normalizeImessageHandle(line) : null,
  };
}

/** Linq's Chat SDK adapter, built when the channel first needs it. A send that Linq reports as failed is logged. */
export async function connectLinq(settings: ImessageSettings) {
  // Loaded on first use, so a deployment without iMessage never loads it.
  const { createLinqAdapter } = await import("@linqapp/chat-sdk-adapter");
  const linq = createLinqAdapter({ apiKey: settings.apiKey, signingSecret: settings.webhookSecret, ...(settings.baseURL && { baseURL: settings.baseURL }) });
  linq.onDeliveryStatus((event) => {
    if (event.status !== "failed") return;
    logEvent("channel.send_failed", { platform: "imessage", reason: `linq_${event.error?.code ?? "failed"}` }, "ERROR");
  });
  return {
    adapter: linq,
    // The Linq client retries a failed request itself; one key for the whole call keeps a retry from sending twice.
    post: (threadId: string, message: AdapterPostableMessage) => linq.postMessage(threadId, message, { idempotencyKey: randomUUID() }),
  };
}

/** The key works and the configured line is one of the account's lines. */
export async function linqHealth(settings: ImessageSettings, probe: Probe): Promise<{ ok: boolean; reason?: string }> {
  const base = settings.baseURL ?? "https://api.linqapp.com/api/partner";
  const { status, ok, body } = await probe(`${base}/v3/phone_numbers`, { headers: { authorization: `Bearer ${settings.apiKey}` } });
  if (status === 401 || status === 403) return { ok: false, reason: "token_invalid" };
  if (!ok || !body) return { ok: false, reason: `http_${status}` };
  const lines = Array.isArray(body.phone_numbers) ? body.phone_numbers : [];
  const found = lines.some((line) => (line as { phone_number?: unknown } | null)?.phone_number === settings.line);
  return found ? { ok: true } : { ok: false, reason: "line_missing" };
}
