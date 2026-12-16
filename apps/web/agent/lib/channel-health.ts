import { db, imessageProvidersConflict, openChannelSecret, readImessageSettings, readWhatsappSettings } from "@waka/db";

import { appBaseURL } from "../../lib/auth/origin";
import { logEvent, type EventAttributes } from "../../lib/event-log";
import { flushMetrics, recordChannelHealth } from "../../lib/event-metrics";
import { TELEGRAM_WEBHOOK_PATH, telegramBotToken } from "../../lib/telegram-bot";
import { imessageProvider } from "./imessage-provider";

/** The Graph API version the WhatsApp adapter (@chat-adapter/whatsapp) calls by default. */
export const WHATSAPP_GRAPH_VERSION = "v25.0";
const TIMEOUT_MS = 10_000;
const TELEGRAM_ERROR_WINDOW_S = 5 * 60;
const TELEGRAM_MAX_BACKLOG = 20;

type Fetch = typeof fetch;
type Health = { ok: boolean; reason?: string; status?: string; quality?: string; detail?: string };
/** `botToken` opens the sealed token only when the check runs, so a bad seal is that connection's `exception`. */
type SlackConnection = { id: string; organizationId: string; botToken: () => string };

export type ChannelHealthOptions = {
  env?: NodeJS.ProcessEnv;
  fetch?: Fetch;
  now?: () => number;
  slackConnections?: () => Promise<SlackConnection[]>;
  log?: (attributes: EventAttributes, failed: boolean) => void;
};

// Meta and Slack return upper- or lower-case enum codes; anything else is not ours to log.
const code = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : undefined;

async function getJson(fetchFn: Fetch, url: string, init: RequestInit = {}) {
  const response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  return { status: response.status, ok: response.ok, body };
}

/** Run a check; a thrown error or timeout is reported as `exception`. Error text is never logged: it can hold a URL with a token. */
async function guarded(check: () => Promise<Health>): Promise<Health> {
  try {
    return await check();
  } catch {
    return { ok: false, reason: "exception" };
  }
}

async function whatsappHealth(phoneNumberId: string, accessToken: string, fetchFn: Fetch = fetch): Promise<Health> {
  const fields = "status,quality_rating,name_status,code_verification_status,platform_type";
  const url = `https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}?fields=${fields}`;
  const { status: http, ok, body } = await getJson(fetchFn, url, { headers: { authorization: `Bearer ${accessToken}` } });
  const error = body?.error as { code?: unknown } | undefined;
  if (http === 401 || error?.code === 190) return { ok: false, reason: "token_invalid" };
  if (!ok || !body) return { ok: false, reason: `http_${http}` };
  const status = code(body.status) ?? "MISSING";
  const quality = code(body.quality_rating);
  const facts = { status, ...(quality && { quality }) };
  if (status !== "CONNECTED") return { ok: false, reason: `number_status_${status}`, ...facts };
  if (quality === "RED") return { ok: false, reason: "quality_RED", ...facts };
  return { ok: true, ...facts };
}

async function slackHealth(botToken: string, fetchFn: Fetch = fetch): Promise<Health> {
  const { status: http, ok, body } = await getJson(fetchFn, "https://slack.com/api/auth.test", {
    method: "POST", headers: { authorization: `Bearer ${botToken}` },
  });
  if (http === 401) return { ok: false, reason: "token_invalid" };
  if (!ok || !body) return { ok: false, reason: `http_${http}` };
  if (body.ok === true) return { ok: true };
  const error = code(body.error) ?? "unknown";
  if (["invalid_auth", "not_authed", "account_inactive", "token_revoked", "token_expired"].includes(error)) {
    return { ok: false, reason: "token_invalid" };
  }
  return { ok: false, reason: `api_${error}` };
}

/** Remove the bot token and anything shaped like one from Telegram's free-text error. */
function scrub(text: string, token: string) {
  return text.split(token).join("[token]").replace(/\d{5,}:[\w-]{20,}/g, "[token]").slice(0, 100);
}

async function telegramHealth(token: string, expectedUrl: string | undefined, fetchFn: Fetch = fetch, now = Date.now()): Promise<Health> {
  const call = (method: string) => getJson(fetchFn, `https://api.telegram.org/bot${token}/${method}`, { method: "POST" });
  const me = await call("getMe");
  if (me.status === 401 || me.status === 404) return { ok: false, reason: "token_invalid" };
  if (!me.ok || me.body?.ok !== true) return { ok: false, reason: `http_${me.status}` };

  const info = await call("getWebhookInfo");
  if (!info.ok || info.body?.ok !== true) return { ok: false, reason: `http_${info.status}` };
  const result = (info.body.result ?? {}) as { url?: unknown; last_error_date?: unknown; last_error_message?: unknown; pending_update_count?: unknown };
  const url = typeof result.url === "string" ? result.url : "";
  if (!url || (expectedUrl && url !== expectedUrl)) return { ok: false, reason: "webhook_missing" };
  if (typeof result.last_error_date === "number" && now / 1000 - result.last_error_date <= TELEGRAM_ERROR_WINDOW_S) {
    const message = typeof result.last_error_message === "string" ? scrub(result.last_error_message, token) : undefined;
    return { ok: false, reason: "webhook_error", ...(message && { detail: message }) };
  }
  if (typeof result.pending_update_count === "number" && result.pending_update_count > TELEGRAM_MAX_BACKLOG) {
    return { ok: false, reason: "webhook_backlog" };
  }
  return { ok: true };
}

async function listSlackConnections(env: NodeJS.ProcessEnv): Promise<SlackConnection[]> {
  const rows = await db.query.slackConnection.findMany({ columns: { id: true, organizationId: true, botTokenSealed: true } });
  return rows.map((row) => ({
    id: row.id, organizationId: row.organizationId, botToken: () => openChannelSecret(row.botTokenSealed, env),
  }));
}

function defaultLog(attributes: EventAttributes, failed: boolean) {
  logEvent("channel.health", attributes, failed ? "ERROR" : "INFO");
}

/**
 * Probe every configured chat channel once, log one `channel.health` event and record the `openwaka.channel.*`
 * metrics per channel, then flush the metrics (see docs/observability.md#alert-metrics). Unconfigured channels
 * record nothing. Never throws.
 */
export async function checkChannelHealth(options: ChannelHealthOptions = {}) {
  const env = options.env ?? process.env;
  const fetchFn = options.fetch ?? fetch;
  const log = options.log ?? defaultLog;
  const report = async (platform: string, health: Health, extra: { org_id?: string; channel_id?: string } = {}) => {
    log({ platform, ...extra, ...health }, !health.ok);
    await recordChannelHealth({ platform, ok: health.ok, reason: health.reason, channel_id: extra.channel_id });
  };
  const checks: Promise<void>[] = [];

  const whatsapp = readWhatsappSettings(env);
  if (whatsapp) {
    checks.push(guarded(() => whatsappHealth(whatsapp.phoneNumberId, whatsapp.accessToken, fetchFn))
      .then((health) => report("whatsapp", health)));
  }

  const imessage = readImessageSettings(env);
  if (imessage) {
    checks.push(guarded(() => imessageProvider(imessage).health((url, init) => getJson(fetchFn, url, init)))
      .then((health) => report("imessage", health)));
  } else if (imessageProvidersConflict(env)) {
    checks.push(report("imessage", { ok: false, reason: "provider_conflict" }));
  }

  const telegram = telegramBotToken(env);
  if (telegram) {
    const origin = appBaseURL(env);
    const expectedUrl = origin ? new URL(TELEGRAM_WEBHOOK_PATH, origin).href : undefined;
    checks.push(guarded(() => telegramHealth(telegram, expectedUrl, fetchFn, (options.now ?? Date.now)()))
      .then((health) => report("telegram", health)));
  }

  checks.push((async () => {
    let connections: SlackConnection[];
    try {
      connections = await (options.slackConnections ?? (() => listSlackConnections(env)))();
    } catch {
      await report("slack", { ok: false, reason: "exception" });
      return;
    }
    await Promise.all(connections.map(async (connection) => {
      const health = await guarded(() => slackHealth(connection.botToken(), fetchFn));
      await report("slack", health, { org_id: connection.organizationId, channel_id: connection.id });
    }));
  })());

  await Promise.all(checks);
  // A serverless function can freeze as soon as the schedule returns: export the gauge and counters now.
  await flushMetrics();
}
