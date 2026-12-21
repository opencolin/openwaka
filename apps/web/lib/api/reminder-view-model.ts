import type { Locale } from "@/lib/locale";
import { DEFAULT_TIME_ZONE, MIN_INTERVAL_MINUTES, localNow, nextSlotAfter, onceAtInZone } from "@waka/db/reminder-schedule";
import { isRunStatus } from "@waka/db/turn-outcome";

import type { PersonRef, ReminderItem, ReminderSchedule, ReminderStatus, SimulationRecord } from "@/lib/state";
import { isDeliveryChannel, type DeliveryChannel } from "@/lib/channels-data";

type ApiPerson = { id?: unknown; name?: unknown; image?: unknown } | null | undefined;

type ApiReminderRun = {
  id: string;
  number?: number;
  trigger?: string;
  triggeredBy?: ApiPerson;
  durationMs?: number | null;
  status?: string;
  taskOutcome?: string;
  reason?: string | null;
  channel?: string | null;
  runAt?: string | null;
  createdAt?: string | null;
  messages?: unknown;
  files?: unknown;
};

type ApiReminder = {
  id: string;
  title: string;
  instruction?: string | null;
  status: string;
  schedule?: unknown;
  timeZone?: string | null;
  channel?: string | null;
  chatId?: string | null;
  chatType?: string | null;
  visibility?: string | null;
  contextMode?: string | null;
  aisaBudgetMicros?: number | null;
  createdBy?: ApiPerson;
  mine?: boolean;
  canManage?: boolean;
  runCount?: number;
  nextRunAt?: string | null;
  createdAt?: string | Date | null;
  runs?: ApiReminderRun[];
};

function mapReminderStatus(s: string): ReminderStatus {
  if (s === "cancelled" || s === "canceled") return "cancelled";
  if (s === "paused") return "paused";
  if (s === "completed") return "completed";
  return "active";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asPerson(value: ApiPerson): PersonRef | null {
  if (!value || typeof value.id !== "string") return null;
  return { id: value.id, name: typeof value.name === "string" ? value.name : "", image: typeof value.image === "string" ? value.image : null };
}

function asSchedule(value: unknown): ReminderSchedule | null {
  const record = asRecord(value);
  const kind = record?.kind;
  if (kind !== "once" && kind !== "weekly" && kind !== "monthly" && kind !== "interval") return null;
  const schedule: ReminderSchedule = { kind };
  if (typeof record?.at === "string") schedule.at = record.at;
  if (typeof record?.time === "string") schedule.time = record.time;
  if (Array.isArray(record?.weekdays)) schedule.weekdays = record.weekdays.filter((day): day is number => typeof day === "number");
  if (typeof record?.dayOfMonth === "number") schedule.dayOfMonth = record.dayOfMonth;
  if (typeof record?.everyMinutes === "number") schedule.everyMinutes = record.everyMinutes;
  return schedule;
}

export function mapApiReminderToDemo(row: ApiReminder): ReminderItem {
  const channel = isDeliveryChannel(row.channel) ? row.channel : "whatsapp";
  return {
    id: row.id,
    title: row.title || "(untitled)",
    instruction: row.instruction ?? "",
    schedule: asSchedule(row.schedule),
    timeZone: row.timeZone || DEFAULT_TIME_ZONE,
    channel,
    chatId: row.chatId ?? null,
    chatType: row.chatType ?? null,
    visibility: row.visibility === "org" ? "org" : "personal",
    contextMode: row.visibility === "org" || row.contextMode === "task" ? "task" : "conversation",
    aisaBudgetMicros: typeof row.aisaBudgetMicros === "number" && Number.isSafeInteger(row.aisaBudgetMicros) && row.aisaBudgetMicros >= 0 ? row.aisaBudgetMicros : null,
    createdBy: asPerson(row.createdBy),
    mine: row.mine === true,
    canManage: row.canManage === true,
    runCount: typeof row.runCount === "number" ? row.runCount : (row.runs ?? []).length,
    status: mapReminderStatus(row.status),
    nextRunAt: row.nextRunAt ?? null,
    createdAt: row.createdAt ? String(row.createdAt) : "",
    simulationHistory: (row.runs ?? []).map(mapReminderRun),
  };
}

function mapReminderRun(run: ApiReminderRun): SimulationRecord {
  const rawChannel = asText(run.channel) ?? "";
  const channel = normalizeDeliveryChannel(rawChannel);
  const reason = asText(run.reason);
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  return {
    id: run.id,
    number: typeof run.number === "number" ? run.number : 0,
    trigger: run.trigger === "manual" ? "manual" : "schedule",
    triggeredBy: asPerson(run.triggeredBy),
    durationMs: typeof run.durationMs === "number" ? run.durationMs : null,
    runAt: asText(run.runAt) ?? (run.createdAt ? String(run.createdAt) : ""),
    // A value this client does not know shows as unknown. Defaulting to pending made a stale run look like it was still
    // waiting to run, which it never would.
    status: isRunStatus(run.status) ? run.status : "unknown",
    taskOutcome: run.taskOutcome === "completed" || run.taskOutcome === "blocked" || run.taskOutcome === "partial" ? run.taskOutcome : undefined,
    reason,
    summary: reason ?? "",
    messages: strings(run.messages),
    files: strings(run.files),
    channelUsed: channel ?? rawChannel,
    channel: channel ?? undefined,
  };
}

function normalizeDeliveryChannel(value: string): DeliveryChannel | null {
  return isDeliveryChannel(value) ? value : null;
}

// ---- Scheduled task schedules for forms and lists ----

/** Form recurrence choices. Daily and workdays are common weekly patterns. */
export type ScheduleCadence = "once" | "daily" | "workdays" | "weekly" | "monthly" | "interval";

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const WORKDAYS = [1, 2, 3, 4, 5];

export function cadenceOf(schedule: ReminderSchedule | null): ScheduleCadence {
  if (!schedule) return "daily";
  if (schedule.kind !== "weekly") return schedule.kind;
  const days = (schedule.weekdays ?? []).join(",");
  if (days === ALL_DAYS.join(",")) return "daily";
  if (days === WORKDAYS.join(",")) return "workdays";
  return "weekly";
}

/** Convert form fields to the API schedule. Let the server report specific missing-field errors. */
export function scheduleFromForm(form: {
  cadence: ScheduleCadence;
  at: string;
  time: string;
  weekdays: number[];
  dayOfMonth: number;
  everyMinutes: number;
  intervalStart?: string | null;
}): ReminderSchedule {
  if (form.cadence === "once") return { kind: "once", at: form.at };
  if (form.cadence === "daily") return { kind: "weekly", time: form.time, weekdays: ALL_DAYS };
  if (form.cadence === "workdays") return { kind: "weekly", time: form.time, weekdays: WORKDAYS };
  if (form.cadence === "weekly") return { kind: "weekly", time: form.time, weekdays: [...form.weekdays].sort((a, b) => a - b) };
  if (form.cadence === "monthly") return { kind: "monthly", time: form.time, dayOfMonth: form.dayOfMonth };
  // Keep the original first run when editing an interval to preserve its cadence. For new tasks, omit it so the server starts one interval from now.
  return form.intervalStart
    ? { kind: "interval", everyMinutes: form.everyMinutes, at: form.intervalStart }
    : { kind: "interval", everyMinutes: form.everyMinutes };
}

/** Maximum runs per day, using the same calculation as `runsPerDay` in `@waka/db`. */
export function scheduleRunsPerDay(schedule: ReminderSchedule): number {
  if (schedule.kind === "interval" && schedule.everyMinutes && schedule.everyMinutes > 0) {
    return Math.ceil((24 * 60) / schedule.everyMinutes);
  }
  return 1;
}

/** Show a cost notice for more than six runs per day. */
export const HIGH_FREQUENCY_RUNS_PER_DAY = 6;
export { MIN_INTERVAL_MINUTES };

const WEEKDAY_LABEL = {
  zh: ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"],
  "pt-BR": ["", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb.", "dom."],
  de: ["", "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
  en: ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
} as const;

export function weekdayLabel(day: number, locale: Locale): string {
  return WEEKDAY_LABEL[locale][day] ?? "";
}

/** List description of the schedule. Keep wall times in the task's time zone. */
export function describeSchedule(schedule: ReminderSchedule | null, locale: Locale): string {
  if (!schedule) return locale === "zh" ? "（日程无法读取）" : locale === "pt-BR" ? "(agenda indisponível)" : locale === "de" ? "(Zeitplan nicht lesbar)" : "(unreadable schedule)";
  const zh = locale === "zh";
  if (schedule.kind === "once") {
    const at = (schedule.at ?? "").replace("T", " ");
    return zh ? `${at} 一次` : locale === "pt-BR" ? `Uma vez em ${at}` : locale === "de" ? `Einmalig am ${at}` : `Once at ${at}`;
  }
  const time = schedule.time ?? "";
  if (schedule.kind === "weekly") {
    const cadence = cadenceOf(schedule);
    if (cadence === "daily") return zh ? `每天 ${time}` : locale === "pt-BR" ? `Todos os dias às ${time}` : locale === "de" ? `Täglich um ${time} Uhr` : `Every day ${time}`;
    if (cadence === "workdays") return zh ? `每个工作日 ${time}` : locale === "pt-BR" ? `De segunda a sexta às ${time}` : locale === "de" ? `Montag bis Freitag um ${time} Uhr` : `Every weekday ${time}`;
    const days = (schedule.weekdays ?? []).map((day) => weekdayLabel(day, locale)).join(zh ? "、" : ", ");
    return zh ? `每${days} ${time}` : locale === "pt-BR" ? `Toda semana: ${days} às ${time}` : locale === "de" ? `Wöchentlich: ${days} um ${time} Uhr` : `Every ${days} ${time}`;
  }
  if (schedule.kind === "monthly") {
    return zh ? `每月 ${schedule.dayOfMonth} 日 ${time}` : locale === "pt-BR" ? `Todo mês no dia ${schedule.dayOfMonth} às ${time}` : locale === "de" ? `Monatlich am ${schedule.dayOfMonth}. um ${time} Uhr` : `Monthly on day ${schedule.dayOfMonth} ${time}`;
  }
  const every = schedule.everyMinutes ?? 0;
  if (locale === "de") {
    if (every === 60) return "Stündlich";
    return every % 60 === 0 ? `Alle ${every / 60} Std.` : `Alle ${every} Min.`;
  }
  const span = every % 60 === 0 ? (zh ? `${every / 60} 小时` : `${every / 60}h`) : zh ? `${every} 分钟` : `${every} min`;
  return zh ? `每 ${span}` : locale === "pt-BR" ? `A cada ${span}` : `Every ${span}`;
}

/** The setup task is relative to now, even during a repeated hour. Send an absolute UTC minute. */
export function soonOnceAt(from = new Date()): string {
  return localNow(new Date(from.getTime() + 2 * 60_000), "UTC") + "Z";
}

/** Default to an hour ahead. If that minute repeats, use the first representable local minute after it. */
export function defaultOnceAt(timeZone: string, from = new Date()): string {
  let target = new Date(from.getTime() + 60 * 60_000);
  let local = onceAtInZone(target, timeZone);
  while (local.timeZone !== timeZone) {
    target = new Date(target.getTime() + 60_000);
    local = onceAtInZone(target, timeZone);
  }
  return local.at;
}

export function duplicateOnceAt(at: string, sourceZone: string, targetZone: string, now = new Date()) {
  const instant = nextSlotAfter({ kind: "once", at }, sourceZone, now);
  if (!instant) return { at: defaultOnceAt(targetZone, now), timeZone: targetZone };
  if (sourceZone === targetZone) return { at, timeZone: targetZone };
  return onceAtInZone(instant, targetZone);
}

/** Format the instant in the given zone. Omit the year for the current year (e.g. Nov 5, 09:00). */
export function formatClockIn(date: Date, timeZone: string, locale: Locale, now = new Date()): string {
  const read = (value: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(value);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
    return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") === "24" ? "00" : get("hour"), minute: get("minute") };
  };
  const clock = read(date);
  const current = read(now);
  const time = `${clock.hour}:${clock.minute}`;
  if (locale === "zh") {
    const day = `${clock.month}月${clock.day}日 ${time}`;
    return clock.year === current.year ? day : `${clock.year}年${day}`;
  }
  const month = new Intl.DateTimeFormat(locale === "pt-BR" ? "pt-BR" : locale === "de" ? "de-DE" : "en-GB", { timeZone, month: "short" }).format(date);
  if (locale === "de") {
    const day = `${clock.day}. ${month} ${time}`;
    return clock.year === current.year ? day : `${clock.day}. ${month} ${clock.year} ${time}`;
  }
  const day = `${clock.day} ${month} ${time}`;
  return clock.year === current.year ? day : `${clock.day} ${month} ${clock.year} ${time}`;
}
