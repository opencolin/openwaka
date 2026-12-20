import { imessageKeyPrefix, normalizeImessageHandle, type PhotonSettings } from "@waka/db";
import type { Message, WebhookOptions } from "chat";

import { logEvent } from "../../lib/event-log";
import type { ImessageProvider } from "./imessage-provider";

const PHOTON_API = "https://api.photon.codes";

/** The webhook's message as far as the channel reads it; the adapter keeps all of it as the Chat SDK message's `raw`. */
type PhotonRaw = {
  platform?: unknown; projectId?: unknown; metadata?: { transport?: unknown };
  sentBy?: { handle?: unknown }; receivedBy?: { handle?: unknown }; space?: { kind?: unknown };
} | undefined;

/** A webhook event as far as a failed send goes. */
type PhotonEvent = { type?: unknown; data?: { object?: { platform?: unknown; failure?: { code?: unknown } } } } | null;

/** iMessage through Photon, on a dedicated line or, without PHOTON_PHONE_NUMBER, a shared one. */
export function photonProvider(settings: PhotonSettings): ImessageProvider {
  const raw = (message: Message) => message.raw as PhotonRaw;
  const baseUrl = settings.baseURL ?? PHOTON_API;
  return {
    adapterName: "photon",
    keyPrefix: imessageKeyPrefix(settings.line),
    parties(message) {
      const { sentBy, receivedBy, projectId } = raw(message) ?? {};
      const number = typeof receivedBy?.handle === "string" ? normalizeImessageHandle(receivedBy.handle) : null;
      return {
        handle: typeof sentBy?.handle === "string" ? sentBy.handle : "",
        // A shared line's number is Photon's and differs per person, so the project stands in for the line.
        line: settings.phoneNumber ? number : typeof projectId === "string" ? projectId : null,
      };
    },
    // Photon's iMessage numbers also receive SMS and RCS, marked only by `transport`, and one project can carry SMS,
    // WhatsApp, Telegram and email too. Their senders are not verified the way iMessage's are, so a text that claims a
    // linked member's number there must never act as that member.
    isDirect(_thread, message) {
      const { platform, metadata, space } = raw(message) ?? {};
      if (platform !== "imessage" || space?.kind !== "direct") return false;
      if (metadata?.transport === "imessage") return true;
      // The sender gets no reply, so the log is where an admin can see why.
      console.warn("Ignored a Photon message that did not come over iMessage", { transport: metadata?.transport ?? "unknown" });
      return false;
    },
    isGroup(thread, message) {
      if (thread.isDM) return false;
      const { platform, metadata, space } = raw(message) ?? {};
      if (platform !== "imessage" || space?.kind !== "group") return false;
      if (metadata?.transport === "imessage") return true;
      console.warn("Ignored a Photon group message that did not come over iMessage", { transport: metadata?.transport ?? "unknown" });
      return false;
    },
    async connect() {
      // Loaded on first use, so a deployment on another provider never loads it.
      const { PhotonAdapter } = await import("@photon-ai/chat-adapter");
      class PhotonImessageAdapter extends PhotonAdapter {
        /** The adapter acknowledges delivery events without handling them; a failed iMessage send is logged as Linq's is. */
        override async handleWebhook(request: Request, options?: WebhookOptions) {
          const copy = request.clone();
          const response = await super.handleWebhook(request, options);
          if (!response.ok) return response;
          const event = await copy.json().catch(() => null) as PhotonEvent;
          const failed = event?.data?.object;
          if (event?.type === "message.failed" && failed?.platform === "imessage") {
            const code = failed.failure?.code;
            logEvent("channel.send_failed", { platform: "imessage", reason: `photon_${typeof code === "string" ? code.toLowerCase() : "failed"}` }, "ERROR");
          }
          return response;
        }
      }
      // Passed explicitly, so the adapter does not fall back to its own PHOTON_* variables.
      const adapter = new PhotonImessageAdapter({ projectId: settings.projectId, apiKey: settings.apiKey, webhookSecret: settings.webhookSecret, baseUrl });
      return {
        adapter,
        // Photon's client sets an idempotency key on each send and retries under it.
        post: (threadId, message) => adapter.postMessage(threadId, message),
        markRead: (threadId, messageId) => adapter.markAsRead(threadId, messageId),
      };
    },
    /** The API key can read the project. Not the line: listing lines needs a permission the key does not have to have. */
    async health(probe) {
      const { status, ok, body } = await probe(`${baseUrl}/v1/projects/${encodeURIComponent(settings.projectId)}`, {
        headers: { authorization: `Bearer ${settings.apiKey}`, "photon-version": "2026-07-01" },
      });
      if (status === 401) return { ok: false, reason: "token_invalid" };
      if (!ok) return { ok: false, reason: `http_${status}` };
      return body?.projectId === settings.projectId ? { ok: true } : { ok: false, reason: "unexpected_response" };
    },
  };
}
