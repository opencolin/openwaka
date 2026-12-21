import type { SessionReader } from "eve/sessions";
import { callSlackApi } from "eve/channels/slack";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, timingSafeEqual } from "node:crypto";

import {
  cachedSlackConnectionForToken, removeRevokedSlackConnection, slackConnectionForTeam, slackTokenRevoked,
} from "../../lib/slack-connection";
import { acceptedSlackReplyPart, fetchFinalReply } from "./final-reply";
import {
  hydrateSlackThreadCache, readSlackThreadCache, recordSlackOutboundMessage, recordWakaSlackPost, sliceCachedThreadReplies,
} from "./slack-thread-cache";

export type SlackWebhookConnection = NonNullable<Awaited<ReturnType<typeof slackConnectionForTeam>>>;
export const slackWebhookContext = new AsyncLocalStorage<{
  connection?: SlackWebhookConnection;
  sender?: Record<string, unknown>;
  resolveSession?: (address: string) => Promise<SessionReader | undefined>;
  channelId?: string;
  channelType?: string;
  allowSenderEmail?: Promise<boolean>;
  typedText?: string;
  keepInteractionOpen?: boolean;
  budget?: { budgetInteraction: string; budgetMicros: string };
  batch?: { batchInteraction: string; batchSelection: string };
  isDirectMessage?: boolean;
}>();

type Payload = {
  state?: { values?: Record<string, Record<string, { selected_options?: { value: string }[] }>> };
  message?: { blocks?: Record<string, unknown>[] };
  actions?: { action_id?: string; value?: string }[];
  response_url?: string;
  type?: string;
  challenge?: unknown;
  api_app_id?: string;
  team_id?: string;
  team?: { id?: string };
  channel?: { id?: string };
  user?: { id?: string };
  authorizations?: { is_bot?: boolean; team_id?: string }[];
  event_time?: number;
  event?: { type?: string; channel?: string; channel_type?: string; user?: string; message?: { user?: string }; tokens?: { bot?: string[] } };
};

export function slackWebhookPayload(body: string, contentType: string | null) {
  const form = contentType?.includes("application/x-www-form-urlencoded");
  try {
    const payload: Payload | null = JSON.parse(form ? new URLSearchParams(body).get("payload") ?? "" : body);
    const authorizations = Array.isArray(payload?.authorizations)
      ? payload.authorizations.filter((entry) => typeof entry?.team_id === "string")
      : [];
    const teamId = form ? payload?.team?.id :
      authorizations.find((entry) => entry.is_bot === true)?.team_id ?? authorizations[0]?.team_id ?? payload?.team_id;
    return { payload, form, teamId, userId: form ? payload?.user?.id : payload?.event?.message?.user ?? payload?.event?.user };
  } catch {
    return {};
  }
}

export async function verifySlackWebhook(request: Request, body: string) {
  const signingSecret = process.env.SLACK_SIGNING_SECRET?.trim();
  const timestamp = request.headers.get("x-slack-request-timestamp");
  const signature = request.headers.get("x-slack-signature");
  if (!signingSecret || !timestamp || !/^\d+$/.test(timestamp) ||
      Math.abs(Math.floor(Date.now() / 1_000) - Number(timestamp)) > 300 ||
      !signature || !/^v0=[a-f0-9]{64}$/.test(signature)) return false;

  const expected = createHmac("sha256", signingSecret).update(`v0:${timestamp}:${body}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(3), "hex"))) return false;

  const { payload, form, teamId } = slackWebhookPayload(body, request.headers.get("content-type"));
  if (typeof teamId !== "string" || typeof payload?.api_app_id !== "string") return true;
  // Webhooks routed by another process must observe connector mode changes immediately.
  const connection = await slackConnectionForTeam(teamId, true);
  if (!connection || connection.appId !== payload.api_app_id) return true;

  const scope = slackWebhookContext.getStore();
  if (scope) {
    scope.connection = connection;
    const channel = form ? payload.channel?.id : payload.event?.channel;
    scope.channelId = typeof channel === "string" ? channel : undefined;
    scope.channelType = payload.event?.channel_type;
  }
  const revokedBots = payload.event?.tokens?.bot;
  const revoked = payload.event?.type === "tokens_revoked" && Array.isArray(revokedBots) && revokedBots.includes(connection.botUserId);
  if (!form && payload.type === "event_callback" && (payload.event?.type === "app_uninstalled" || revoked) &&
      (typeof payload.event_time !== "number" || payload.event_time >= Math.floor(connection.updatedAt.getTime() / 1_000))) {
    await removeRevokedSlackConnection(connection);
  }
  return true;
}

function isSlackApiOrigin(origin: string) {
  if (origin === "https://slack.com") return true;
  const fake = process.env.NODE_ENV !== "production" ? process.env.WAKA_E2E_SLACK_ORIGIN : undefined;
  if (!fake) return false;
  try {
    return origin === new URL(fake).origin;
  } catch {
    return false;
  }
}

async function parseSlackRequestFields(url: URL, input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]) {
  const fields: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) fields[key] = value;

  const contentType = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("content-type") ?? "";
  let raw = "";
  if (typeof init?.body === "string") raw = init.body;
  else if (init?.body instanceof URLSearchParams) raw = init.body.toString();
  else if (input instanceof Request && init?.body === undefined && input.method !== "GET" && input.method !== "HEAD") {
    raw = await input.clone().text().catch(() => "");
  }
  if (!raw) return fields;

  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") fields[key] = String(value);
      }
    } catch {
      // Ignore unparseable JSON body.
    }
    return fields;
  }
  for (const [key, value] of new URLSearchParams(raw).entries()) fields[key] = value;
  return fields;
}

function slackJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const DEFAULT_RATE_LIMIT_MS = 60_000;
const repliesCooldownUntil = new Map<string, number>();
const inFlightReplies = new Map<string, Promise<{ status: number; result: Record<string, unknown> | null; retryAfterMs: number | null }>>();

function parseRetryAfterMs(response: Response): number | null {
  const header = response.headers.get("retry-after")?.trim();
  if (header === undefined || header === "") return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1_000, 300_000);
  return null;
}

function cachedRepliesResponse(
  thread: NonNullable<Awaited<ReturnType<typeof readSlackThreadCache>>>,
  fields: Record<string, string>,
) {
  const limit = Number(fields.limit);
  const sliced = sliceCachedThreadReplies(thread.messages, {
    latest: fields.latest,
    oldest: fields.oldest,
    inclusive: fields.inclusive === "true" || fields.inclusive === "1",
    // Check one extra reply within the requested time window for limited history reads.
    limit: limit > 0 ? limit + 1 : undefined,
  });
  const hasMore = limit > 0 && sliced.length > limit;
  const missingEarlier = thread.truncated && (!fields.oldest || Number(fields.oldest) < Number(thread.messages[0]?.ts));
  return slackJsonResponse({ ok: true, messages: hasMore ? sliced.slice(-limit) : sliced, has_more: hasMore || !!missingEarlier });
}

/**
 * Record a post Slack accepted as Waka's latest in its thread: a message, the start of a streamed reply (its ts is the
 * message's), or a file shared into a thread. Updates of an existing message are not new posts.
 */
async function recordDeliveredPost(connectionId: string, operation: string, fields: Record<string, string>, result: Record<string, unknown>) {
  const message = result.message && typeof result.message === "object" ? result.message as Record<string, unknown> : undefined;
  if (operation === "chat.postMessage" || operation === "chat.startStream") {
    const channel = (typeof result.channel === "string" && result.channel) || fields.channel || "";
    const ts = (typeof result.ts === "string" && result.ts) || (typeof message?.ts === "string" ? message.ts : "");
    const threadTs = fields.thread_ts || (typeof message?.thread_ts === "string" ? message.thread_ts : "") || ts;
    await recordWakaSlackPost(connectionId, channel, threadTs, ts, fields.text ?? message?.text);
  } else if (operation === "files.completeUploadExternal" && fields.channel_id && fields.thread_ts) {
    // Slack returns no message ts for the share; its echo records the exact one, this records the delivery now.
    await recordWakaSlackPost(connectionId, fields.channel_id, fields.thread_ts);
  }
}

export const fetchSlack: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const token = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    .get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const isSlackApi = isSlackApiOrigin(url.origin) && url.pathname.startsWith("/api/");
  const operation = isSlackApi ? url.pathname.slice("/api/".length) : "";
  const storeConnection = slackWebhookContext.getStore()?.connection;
  const connection = isSlackApi && token
    ? (storeConnection?.botToken === token ? storeConnection : cachedSlackConnectionForToken(token))
    : undefined;

  const trackFields = connection && (operation === "conversations.replies" || operation === "chat.postMessage" || operation === "chat.update" ||
    operation === "chat.startStream" || operation === "files.completeUploadExternal")
    ? await parseSlackRequestFields(url, input, init)
    : null;
  const cacheableReplies = Boolean(connection && operation === "conversations.replies" && trackFields?.channel && trackFields?.ts && !trackFields?.cursor);
  const cachedThread = cacheableReplies
    ? await readSlackThreadCache(connection!.id, trackFields!.channel, trackFields!.ts).catch(() => null)
    : null;

  if (cacheableReplies && cachedThread && (cachedThread.rootSeen || cachedThread.hydrated)) {
    return cachedRepliesResponse(cachedThread, trackFields!);
  }

  // Respect an active per-workspace 429 cooldown for conversations.replies without hitting Slack again.
  if (cacheableReplies && (repliesCooldownUntil.get(connection!.id) ?? 0) > Date.now()) {
    if (cachedThread && cachedThread.messages.length > 0) return cachedRepliesResponse(cachedThread, trackFields!);
    return slackJsonResponse({ ok: false, error: "ratelimited" }, 429);
  }

  // Coalesce concurrent cold conversations.replies misses for the same thread into one upstream request.
  if (cacheableReplies && !trackFields!.latest && !trackFields!.oldest) {
    const pageSize = Number(trackFields!.limit);
    const flightKey = `${connection!.id}:${trackFields!.channel}:${trackFields!.ts}:${Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : "default"}`;
    const existing = inFlightReplies.get(flightKey);
    if (existing) {
      const outcome = await existing;
      if (outcome.result?.ok === true && Array.isArray(outcome.result.messages)) {
        return slackJsonResponse(outcome.result);
      }
      if ((outcome.status === 429 || outcome.result?.error === "ratelimited") && cachedThread && cachedThread.messages.length > 0) {
        return cachedRepliesResponse(cachedThread, trackFields!);
      }
      return slackJsonResponse(outcome.result ?? { ok: false, error: "request_failed" }, outcome.status);
    }

    let resolveFlight!: (v: { status: number; result: Record<string, unknown> | null; retryAfterMs: number | null }) => void;
    const flight = new Promise<{ status: number; result: Record<string, unknown> | null; retryAfterMs: number | null }>((resolve) => {
      resolveFlight = resolve;
    });
    inFlightReplies.set(flightKey, flight);
    try {
      const response = await fetchFinalReply(input, init);
      const result = response.headers.get("content-type")?.includes("application/json")
        ? await response.clone().json().catch(() => null) as Record<string, unknown> | null
        : null;
      const retryAfterMs = parseRetryAfterMs(response);
      resolveFlight({ status: response.status, result, retryAfterMs });

      if (result?.ok === false && slackTokenRevoked(result.error)) {
        await removeRevokedSlackConnection(connection!);
        return response;
      }
      const rateLimited = response.status === 429 || (result?.ok === false && result.error === "ratelimited");
      if (rateLimited) {
        const cooldown = retryAfterMs ?? DEFAULT_RATE_LIMIT_MS;
        if (cooldown > 0) repliesCooldownUntil.set(connection!.id, Date.now() + cooldown);
        if (cachedThread && cachedThread.messages.length > 0) return cachedRepliesResponse(cachedThread, trackFields!);
        return response;
      }
      if (result?.ok === true && Array.isArray(result.messages)) {
        const nextCursor = (result.response_metadata as { next_cursor?: unknown } | undefined)?.next_cursor;
        const complete = result.has_more !== true && !(typeof nextCursor === "string" && nextCursor.length > 0);
        await hydrateSlackThreadCache(connection!.id, trackFields!.channel, trackFields!.ts, result.messages, complete)
          .catch((err) => console.warn("Could not hydrate Slack thread cache", err));
      }
      return response;
    } catch (err) {
      resolveFlight({ status: 500, result: null, retryAfterMs: null });
      throw err;
    } finally {
      inFlightReplies.delete(flightKey);
    }
  }

  const response = await fetchFinalReply(input, init);
  if (!connection) return response;

  const result = response.headers.get("content-type")?.includes("application/json")
    ? await response.clone().json().catch(() => null) as Record<string, unknown> | null
    : null;

  if (result?.ok === true) acceptedSlackReplyPart(operation);
  if (result?.ok === false && slackTokenRevoked(result.error)) {
    await removeRevokedSlackConnection(connection);
    return response;
  }

  if (cacheableReplies) {
    const rateLimited = response.status === 429 || (result?.ok === false && result.error === "ratelimited");
    if (rateLimited) {
      const cooldown = parseRetryAfterMs(response) ?? DEFAULT_RATE_LIMIT_MS;
      if (cooldown > 0) repliesCooldownUntil.set(connection.id, Date.now() + cooldown);
      if (cachedThread && cachedThread.messages.length > 0) return cachedRepliesResponse(cachedThread, trackFields!);
    } else if (result?.ok === true && Array.isArray(result.messages)) {
      await hydrateSlackThreadCache(connection.id, trackFields!.channel, trackFields!.ts, result.messages, false)
        .catch((err) => console.warn("Could not hydrate Slack thread cache", err));
    }
  } else if ((operation === "chat.postMessage" || operation === "chat.update") && result?.ok === true && trackFields) {
    await recordSlackOutboundMessage(connection.id, connection, operation, trackFields, result)
      .catch((err) => console.warn("Could not cache outbound Slack reply", err));
  }
  if (result?.ok === true && trackFields) {
    await recordDeliveredPost(connection.id, operation, trackFields, result)
      .catch((err) => console.warn("Could not record Waka's Slack post", err));
  }

  return response;
};

export async function requestSlack(
  source: { botToken: string; request?: typeof callSlackApi; signal?: AbortSignal }, operation: string, body: Record<string, unknown>,
) {
  const timeout = AbortSignal.timeout(operation === "users.info" ? 700 : 3_000);
  return (source.request ?? callSlackApi)({
    botToken: source.botToken, operation, body,
    api: {
      async fetch(input, init) {
        const signals = [timeout];
        if (source.signal) signals.push(source.signal);
        if (init?.signal) signals.push(init.signal);
        const signal = AbortSignal.any(signals);
        const response = await fetchSlack(input, { ...init, signal });
        // Eve otherwise waits for Retry-After and retries, delaying the reply.
        if (response.status !== 429) return response;
        await response.body?.cancel();
        return Response.json({ ok: false, error: "ratelimited" });
      },
    },
  });
}
