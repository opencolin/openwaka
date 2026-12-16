import type { Locale } from "@/lib/locale";
import { deliveryChannelName, isDeliveryChannel } from "./channels-data";
/**
 * The channel view the bots page, the overview and reminders read.
 * Only the channels array of GET /api/orgs/{orgId}/channels counts.
 */
const CHANNEL_PHASES = ["not_bound", "connected"] as const;
export type ChannelPhase = (typeof CHANNEL_PHASES)[number];

export type ChannelView = {
  platform: "whatsapp";
  phase: ChannelPhase;
  live: boolean;
  canDeliver: boolean;
  displayName: string | null;
  since: string | null;
  canManage: boolean;
  openUrl: string | null;
};

const REASON_KEYS = {
  channel_not_connected: "remindersReasonChannelNotConnected",
  execute_failed: "remindersReasonExecuteFailed",
  model_failed: "remindersReasonModelFailed",
  credits_exhausted: "remindersReasonCreditsExhausted",
  model_timeout: "remindersReasonModelTimeout",
  model_aborted: "remindersReasonWorkerLost",
  model_empty: "remindersReasonModelEmpty",
  worker_lost_mid_run: "remindersReasonWorkerLost",
  scheduled_runner_unavailable: "remindersReasonRunnerUnavailable",
  model_not_configured: "remindersReasonModelNotConfigured",
  whatsapp_not_linked: "remindersReasonWhatsappNotLinked",
  whatsapp_not_paired: "remindersReasonWhatsappNotPaired",
  whatsapp_awaiting_reply: "remindersReasonWhatsappAwaitingReply",
  whatsapp_window_closed: "remindersReasonWhatsappWindowClosed",
  imessage_not_linked: "remindersReasonImessageNotLinked",
  imessage_not_configured: "remindersReasonImessageNotConfigured",
  imessage_send_failed: "remindersReasonImessageSendFailed",
} as const;

export type ReasonCopyKey = (typeof REASON_KEYS)[keyof typeof REASON_KEYS] | "remindersReasonGeneric";

/**
 * Reasons start with a stable code and may include details (e.g. whatsapp_send_failed http=502). Use the first
 * word to select the message.
 */
export function plainReasonKey(reason: string | null | undefined): ReasonCopyKey {
  const code = reasonParts(reason).code;
  if (!code) return "remindersReasonGeneric";
  const key = REASON_KEYS[code as keyof typeof REASON_KEYS];
  return key ?? "remindersReasonGeneric";
}

/** Split the reason code from the detail shown in scheduled task history. */
export function reasonParts(reason: string | null | undefined): { code: string; detail: string | null } {
  const trimmed = (reason ?? "").trim();
  const space = trimmed.search(/\s/);
  if (space < 0) return { code: trimmed, detail: null };
  return { code: trimmed.slice(0, space), detail: trimmed.slice(space + 1).trim() || null };
}

/** For known codes, show the text after the code as run details. For unknown codes, show the entire reason. */
export function reasonDetail(reason: string | null | undefined): string | null {
  const parts = reasonParts(reason);
  if (!parts.code) return null;
  if (plainReasonKey(reason) === "remindersReasonGeneric") return (reason ?? "").trim();
  return parts.detail;
}

/** Only 2xx indicates acceptance. A rejected run must not appear to be running. */
export function runAttemptOutcome(status: number): "accepted" | "rejected" {
  return status === 200 || status === 201 ? "accepted" : "rejected";
}

const UNKNOWN_CHANNEL = { zh: "未指定", en: "Not set", "pt-BR": "Não definido", de: "Nicht festgelegt" } as const;

/** Fall back to the reminder's channel if the run omits it. Ignore unrecognized channel values. */
export function runRowChannelName(
  runChannel: string | null | undefined,
  parentChannel: string | null | undefined,
  locale: Locale,
): string {
  const named = (value: string | null | undefined) => {
    const raw = (value ?? "").trim();
    if (!raw) return null;
    const label = userFacingChannelName(raw, locale);
    return label === UNKNOWN_CHANNEL[locale] ? null : label;
  };
  return named(runChannel) ?? named(parentChannel) ?? UNKNOWN_CHANNEL[locale];
}

export function phaseLabelKey(phase: ChannelPhase) {
  switch (phase) {
    case "not_bound":
      return "botsPhaseNotBound" as const;
    case "connected":
      return "botsPhaseConnected" as const;
  }
}

export type ChannelAction = "connect" | "manage";

export function channelAction(phase: ChannelPhase): ChannelAction {
  return phase === "connected" ? "manage" : "connect";
}

export function actionLabelKey(action: ChannelAction) {
  return action === "manage" ? ("botsActionManage" as const) : ("whatsappConnect" as const);
}

export function qrCountdown(expiresAt: string | null, now: number): string | null {
  if (!expiresAt) return null;
  const end = Date.parse(expiresAt);
  if (Number.isNaN(end)) return null;
  const total = Math.max(0, Math.ceil((end - now) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** User-facing channel name. Never expose internal, tenant IDs or raw status codes. */
export function userFacingChannelName(value: string | null | undefined, locale: Locale): string {
  const raw = (value ?? "").trim().toLowerCase();
  if (isDeliveryChannel(raw)) return deliveryChannelName(raw, locale);
  return UNKNOWN_CHANNEL[locale];
}

export function deliverableCatalogIds(views: ChannelView[]): Array<"whatsapp"> {
  return views.some((view) => view.platform === "whatsapp" && view.canDeliver) ? ["whatsapp"] : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isPhase(value: unknown): value is ChannelPhase {
  return typeof value === "string" && (CHANNEL_PHASES as readonly string[]).includes(value);
}

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length > 0 ? name : null;
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return null;
  return value;
}

function validWhatsappOpenUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^https:\/\/wa\.me\/[0-9]{6,20}$/.test(trimmed) ? trimmed : null;
}

function parseOne(value: unknown): ChannelView | null {
  const row = asRecord(value);
  if (!row || row.platform !== "whatsapp" || !isPhase(row.phase)) return null;
  const phase = row.phase;
  return {
    platform: "whatsapp",
    phase,
    live: row.live === true && phase === "connected",
    canDeliver: row.canDeliver === true,
    displayName: cleanName(row.displayName),
    since: isoOrNull(row.since),
    canManage: row.canManage === true,
    openUrl: phase === "connected" ? validWhatsappOpenUrl(row.openUrl) : null,
  };
}

/** The channels the server lists: WhatsApp appears only when the deployment has a WhatsApp number. Anything else is ignored. */
export function parseChannelViews(body: unknown): ChannelView[] {
  const channels = asRecord(body)?.channels;
  if (!Array.isArray(channels)) return [];
  return channels.flatMap((item) => {
    const view = parseOne(item);
    return view ? [view] : [];
  });
}
