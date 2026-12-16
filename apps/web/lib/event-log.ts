import { waitUntil } from "@vercel/functions";

import { WEB_SERVICE_NAME } from "./telemetry";

/**
 * Key events exported as OpenTelemetry log records for alerting. Off unless an OTLP logs destination is set;
 * see docs/observability.md#event-logs. Records carry only the allowlisted attributes below: never message
 * content, user text, tokens, emails or secrets.
 */
export type EventName =
  | "turn.completed" | "turn.failed" | "agent.report" | "channel.send_failed" | "webhook.failed" | "channel.health" | "http.failed"
  | "billing.failed" | "email.send_failed" | "sandbox.failed" | "storage.failed" | "upstream.failed" | "model.failed";
export type EventAttributes = Partial<Record<(typeof KEYS)[number], string | number | boolean | null | undefined>>;
type Severity = "INFO" | "WARN" | "ERROR";
type EventRecord = {
  eventName: EventName; body: EventName; severityNumber: number; severityText: Severity;
  attributes: Record<string, string | number | boolean>;
};
export type EventSink = { emit(record: EventRecord): void; flush(): Promise<void> };

const KEYS = [
  "org_id", "platform", "trigger", "reason", "duration_ms",
  "ok", "channel_id", "status", "quality", "detail",
  "route_type", "route_path", "method", "provider",
] as const;
// Failure records accept only these operational codes and the dimensions selected below.
const FAILURE_REASONS: Partial<Record<EventName, readonly string[]>> = {
  "billing.failed": ["stripe_invoice_failed", "stripe_dispute", "webhook_error", "auto_top_up_failed", "credit_charge_failed"],
  "email.send_failed": ["network", "timeout"],
  "sandbox.failed": ["prepare_failed", "open_failed", "mount_failed"],
  "storage.failed": ["read_failed", "write_failed"],
  "upstream.failed": ["auth", "quota", "rate_limit", "timeout", "network", "server_error"],
  "model.failed": ["rate_limit", "timeout", "server_error", "error"],
};
const MAX_LENGTH = 64;
// Longer limits for values that are useless when cut at 64 characters.
const LONG: Partial<Record<(typeof KEYS)[number], number>> = { detail: 100, route_path: 128 };
// OpenTelemetry SeverityNumber values.
const SEVERITY = { INFO: 9, WARN: 13, ERROR: 17 } as const;

/**
 * Logs need an OTLP endpoint of their own: VERCEL_OTEL_ENDPOINTS and the traces endpoint only carry traces.
 */
export function eventLogsEnabled(env: Record<string, string | undefined>): boolean {
  if (env.OTEL_SDK_DISABLED?.trim().toLowerCase() === "true") return false;
  if (env.OTEL_LOGS_EXPORTER?.trim().toLowerCase() === "none") return false;
  return Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() || env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT?.trim());
}

export function eventAttributes(name: EventName, attributes: EventAttributes): Record<string, string | number | boolean> {
  const fields: Record<string, string | number | boolean> = { event: name };
  const reasons = FAILURE_REASONS[name];
  if (reasons) {
    const { reason, org_id, platform, provider, trigger } = attributes;
    if (typeof reason === "string" && (reasons.includes(reason) || (name === "email.send_failed" && /^http_[1-5]\d{2}$/.test(reason)))) fields.reason = reason;
    if (name !== "email.send_failed" && typeof org_id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(org_id)) fields.org_id = org_id;
    if (name === "upstream.failed" && (provider === "oomol" || provider === "aisa")) fields.provider = provider;
    if (name === "model.failed") {
      if (typeof platform === "string" && ["web", "whatsapp", "slack", "telegram", "imessage"].includes(platform)) fields.platform = platform;
      if (trigger === "scheduled" || trigger === "message") fields.trigger = trigger;
    }
    return fields;
  }
  for (const key of KEYS) {
    if (key === "provider") continue;
    const value = attributes[key];
    if (typeof value === "boolean") fields[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) fields[key] = value;
    else if (typeof value === "string" && value.trim()) fields[key] = value.trim().slice(0, LONG[key] ?? MAX_LENGTH);
  }
  return fields;
}

let sink: Promise<EventSink> | undefined;

/** Replace the exporter, for tests. */
export function setEventSink(value: EventSink | undefined) {
  sink = value && Promise.resolve(value);
}

type LogExporter = InstanceType<typeof import("@opentelemetry/exporter-logs-otlp-proto").OTLPLogExporter>;
type LogProcessor = import("@opentelemetry/sdk-logs").LogRecordProcessor;

/** Exports each record as it is emitted; forceFlush resolves once every export started so far has settled. */
export function awaitingProcessor(exporter: Pick<LogExporter, "export" | "shutdown">): LogProcessor {
  const pending = new Set<Promise<void>>();
  return {
    onEmit(record) {
      const sent = new Promise<void>((resolve) => exporter.export([record], () => resolve())).catch(() => {});
      pending.add(sent);
      void sent.finally(() => pending.delete(sent));
    },
    async forceFlush() {
      await Promise.all(Array.from(pending));
    },
    shutdown: () => exporter.shutdown(),
  };
}

async function otlpSink(env: Record<string, string | undefined>): Promise<EventSink> {
  const [{ BatchLogRecordProcessor, LoggerProvider }, { OTLPLogExporter }, { resourceFromAttributes }] = await Promise.all([
    import("@opentelemetry/sdk-logs"), import("@opentelemetry/exporter-logs-otlp-proto"), import("@opentelemetry/resources"),
  ]);
  // The exporter reads OTEL_EXPORTER_OTLP_LOGS_ENDPOINT (or the base endpoint + /v1/logs) and the OTLP headers.
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      "service.name": env.OTEL_SERVICE_NAME?.trim() || WEB_SERVICE_NAME,
      "deployment.environment.name": env.VERCEL_ENV || env.NODE_ENV || "development",
    }),
    // On Vercel export each record right away and let forceFlush wait for every export still in flight, so no
    // record is left buffered when the function ends (the SDK's batch and simple processors don't guarantee that).
    processors: [env.VERCEL
      ? awaitingProcessor(new OTLPLogExporter())
      : new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
  });
  const logger = provider.getLogger("waka.events");
  return { emit: (record) => logger.emit(record), flush: () => provider.forceFlush() };
}

/**
 * Emit one event. Never throws and never delays the caller. On Vercel the batch is flushed right away and
 * waitUntil keeps the function alive until the export settles; a long-lived server exports on the batch timer.
 */
export function logEvent(name: EventName, attributes: EventAttributes = {}, severity: Severity = "INFO") {
  try {
    const env = process.env;
    if (env.NEXT_RUNTIME === "edge" || !eventLogsEnabled(env)) return;
    const record: EventRecord = {
      eventName: name, body: name, severityNumber: SEVERITY[severity], severityText: severity,
      attributes: eventAttributes(name, attributes),
    };
    const sent = (sink ??= otlpSink(env)).then(async (target) => {
      target.emit(record);
      if (env.VERCEL) await target.flush();
    }).catch(() => { /* Telemetry is best effort. */ });
    if (env.VERCEL) waitUntil(sent);
  } catch { /* Telemetry is best effort. */ }
}

/** Report a channel webhook that answers 5xx or throws. The response and the error pass through unchanged. */
export function withWebhookEvent<Args extends unknown[]>(
  platform: string,
  handler: (request: Request, ...args: Args) => Promise<Response>,
) {
  return async (request: Request, ...args: Args) => {
    let response: Response;
    try {
      response = await handler(request, ...args);
    } catch (error) {
      logEvent("webhook.failed", { platform, reason: "exception" }, "ERROR");
      throw error;
    }
    if (response.status >= 500) logEvent("webhook.failed", { platform, reason: `http_${response.status}` }, "ERROR");
    return response;
  };
}
