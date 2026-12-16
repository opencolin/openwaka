import type { Locale } from "@/lib/locale";
/**
 * Pure helpers for scheduled task lists, calendars and details: filters, weekly calendar cells and duration
 * formatting.
 * Use the same database-free @waka/db functions as the scheduler for slots and time zone conversion.
 */
import {
  scheduleFromInput,
  slotsBetween,
  wallClock,
  wallToInstant,
  type ScheduleInput,
} from "@waka/db/reminder-schedule";
import { runNotSent, type RunStatus } from "@waka/db/turn-outcome";

import { reasonParts } from "@/lib/channel-view";
import type { ReminderItem, SimulationRecord } from "@/lib/state";

/** Active tasks use the latest run. A completed one-time task uses the run from its scheduled slot. */
export function failingRun(item: Pick<ReminderItem, "status" | "simulationHistory">) {
  const run = item.status === "completed" ? item.simulationHistory.find((run) => run.trigger === "schedule")
    : item.status === "active" ? item.simulationHistory[0] : undefined;
  return run && runNotSent(run.status) ? run : undefined;
}

/** For an unconfigured or unlinked channel, show Reconnect in run history. It opens Chat apps so the user can fix the channel and retry. */
const CHANNEL_REASONS = new Set([
  "channel_not_connected",
  "whatsapp_not_linked",
  "whatsapp_not_paired",
  "imessage_not_linked",
  "imessage_not_configured",
  "slack_not_configured",
  "slack_member_unavailable",
  "slack_thread_unavailable",
]);

export function isChannelProblem(reason: string | null | undefined): boolean {
  return CHANNEL_REASONS.has(reasonParts(reason).code);
}

/** Format durations as seconds below a minute, minutes and seconds below an hour, and hours and minutes thereafter. */
export function formatDuration(ms: number, locale: Locale): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return locale === "zh" ? `${seconds} 秒` : `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    if (locale === "zh") return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
    return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (locale === "zh") return restMinutes ? `${hours} 小时 ${restMinutes} 分` : `${hours} 小时`;
  return restMinutes ? `${hours}h ${restMinutes}m` : `${hours}h`;
}

// ---- Run history CSV export ----

/** One CSV cell: RFC 4180 quoting, with spreadsheet formula prefixes neutralized. */
function csvCell(value: string): string {
  // A leading =, +, - or @ (after optional whitespace, which spreadsheets may
  // trim) would be read as a formula, so mark the cell as text with a quote.
  const safe = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The runs already shown on a task's detail page as UTF-8 CSV (with BOM so
 * spreadsheet apps detect UTF-8 automatically): run number, ISO timestamp,
 * status, trigger, who triggered a manual run, delivery channel, duration in
 * milliseconds (empty while a run has no duration yet), failure/skip reason,
 * confirmed sent message bodies, and confirmed sent file names. Callers pass
 * only runs the viewer can already see (backend already strips messages/files
 * on private chat tasks), so the export never widens access to run history.
 */
export function runHistoryCsv(
  runs: readonly Pick<
    SimulationRecord,
    "number" | "runAt" | "status" | "trigger" | "triggeredBy" | "channelUsed" | "durationMs" | "reason" | "summary" | "messages" | "files"
  >[],
): string {
  const header = "run_number,timestamp,status,trigger,triggered_by,channel,duration_ms,reason,messages,files";
  const rows = runs.map((run) =>
    [
      String(run.number),
      run.runAt,
      run.status,
      run.trigger,
      run.triggeredBy?.name ?? "",
      run.channelUsed,
      run.durationMs === null ? "" : String(run.durationMs),
      run.reason ?? run.summary,
      run.messages.join("\n\n"),
      run.files.join(", "),
    ]
      .map(csvCell)
      .join(","),
  );
  return "\uFEFF" + [header, ...rows].join("\r\n") + "\r\n";
}

// ---- Weekly calendar ----

export type CalendarEntry = {
  reminderId: string;
  title: string;
  /** ISO timestamp for this cell. */
  at: string;
  /** Day of the week in the viewer's time zone, from 0 (Monday) to 6 (Sunday). */
  day: number;
  /** Minutes since midnight in the viewer's time zone. */
  minute: number;
  /** run is an existing run with a status. upcoming is a future scheduled slot. */
  kind: "run" | "upcoming";
  status: RunStatus | null;
  /** Number of slots combined into one cell for an interval task on the same day. */
  count: number;
};

/** Combine a task's slots into one cell when its daily count exceeds this threshold. */
const DAY_SLOT_LIMIT = 3;
const MAX_WEEK_SLOTS = 400;

/** Monday at 00:00 in timeZone for the week containing the instant. */
export function weekStartOf(instant: Date, timeZone: string): Date {
  const wall = wallClock(instant, timeZone);
  const monday = new Date(Date.UTC(wall.year, wall.month - 1, wall.day) - (wall.weekday - 1) * 86_400_000);
  return wallToInstant(
    { year: monday.getUTCFullYear(), month: monday.getUTCMonth() + 1, day: monday.getUTCDate(), hour: 0, minute: 0 },
    timeZone,
  );
}

/** Shift Monday by whole calendar weeks in local time to preserve alignment across DST. */
export function shiftWeek(weekStart: Date, weeks: number, timeZone: string): Date {
  return shiftDays(weekStart, weeks * 7, timeZone);
}

/** Move from local midnight to midnight a given number of calendar days later. */
export function shiftDays(dayStart: Date, days: number, timeZone: string): Date {
  const wall = wallClock(dayStart, timeZone);
  const day = new Date(Date.UTC(wall.year, wall.month - 1, wall.day) + days * 86_400_000);
  return wallToInstant(
    { year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate(), hour: 0, minute: 0 },
    timeZone,
  );
}

function place(instant: Date, weekStart: Date, timeZone: string): { day: number; minute: number } | null {
  const wall = wallClock(instant, timeZone);
  const start = wallClock(weekStart, timeZone);
  const day = Math.round(
    (Date.UTC(wall.year, wall.month - 1, wall.day) - Date.UTC(start.year, start.month - 1, start.day)) / 86_400_000,
  );
  if (day < 0 || day > 6) return null;
  return { day, minute: wall.hour * 60 + wall.minute };
}

/**
 * Place recent runs at their actual times with their statuses. For active tasks, calculate upcoming slots from now
 * or the start of the displayed week.
 * Group more than three slots for one task on one day into a single cell showing the count. Use the viewer's
 * timeZone to assign days.
 */
export function weekEntries(
  items: readonly ReminderItem[],
  weekStart: Date,
  timeZone: string,
  now: Date,
): CalendarEntry[] {
  const weekEnd = shiftWeek(weekStart, 1, timeZone);
  const entries: CalendarEntry[] = [];
  for (const item of items) {
    const runs: SimulationRecord[] = item.simulationHistory.filter((run) => {
      const at = Date.parse(run.runAt);
      return !Number.isNaN(at) && at >= weekStart.getTime() && at < weekEnd.getTime();
    });
    const raw: Array<{ at: Date; kind: "run" | "upcoming"; status: RunStatus | null }> = runs.map((run) => ({
      at: new Date(run.runAt),
      kind: "run",
      status: run.status,
    }));
    if (item.status === "active" && item.schedule) {
      const shaped = scheduleFromInput(item.schedule as ScheduleInput, item.timeZone, now);
      const from = new Date(Math.max(now.getTime(), weekStart.getTime()));
      if (shaped.ok && from.getTime() < weekEnd.getTime()) {
        const slots = slotsBetween(shaped.schedule, item.timeZone, from, new Date(weekEnd.getTime() - 1), MAX_WEEK_SLOTS);
        for (const at of slots) if (at.getTime() > now.getTime()) raw.push({ at, kind: "upcoming", status: null });
      }
    }
    const byDay = new Map<number, Array<{ at: Date; kind: "run" | "upcoming"; status: RunStatus | null; minute: number }>>();
    for (const entry of raw) {
      const spot = place(entry.at, weekStart, timeZone);
      if (!spot) continue;
      const list = byDay.get(spot.day) ?? [];
      list.push({ ...entry, minute: spot.minute });
      byDay.set(spot.day, list);
    }
    for (const [day, list] of byDay) {
      list.sort((a, b) => a.at.getTime() - b.at.getTime());
      if (list.length > DAY_SLOT_LIMIT) {
        const first = list[0]!;
        // If any grouped run failed to deliver, show that status. Otherwise show the latest run.
        const bad = list.find((entry) => entry.status !== null && runNotSent(entry.status));
        const lastRun = [...list].reverse().find((entry) => entry.kind === "run");
        entries.push({
          reminderId: item.id,
          title: item.title,
          at: first.at.toISOString(),
          day,
          minute: first.minute,
          kind: lastRun ? "run" : "upcoming",
          status: bad?.status ?? lastRun?.status ?? null,
          count: list.length,
        });
        continue;
      }
      for (const entry of list) {
        entries.push({
          reminderId: item.id,
          title: item.title,
          at: entry.at.toISOString(),
          day,
          minute: entry.minute,
          kind: entry.kind,
          status: entry.status,
          count: 1,
        });
      }
    }
  }
  return entries.sort((a, b) => a.day - b.day || a.minute - b.minute || a.title.localeCompare(b.title));
}

// ---- Creator filter ----

export type CreatorFilter = "anyone" | "mine" | "none" | `user:${string}`;

export function matchesCreator(item: Pick<ReminderItem, "mine" | "createdBy">, filter: CreatorFilter): boolean {
  if (filter === "anyone") return true;
  if (filter === "mine") return item.mine;
  if (filter === "none") return item.createdBy === null;
  return item.createdBy?.id === filter.slice("user:".length);
}

/** Other creators present in the list, sorted by name for the creator filter. */
export function otherCreators(items: readonly Pick<ReminderItem, "mine" | "createdBy">[]) {
  const seen = new Map<string, { id: string; name: string }>();
  for (const item of items) {
    if (item.mine || !item.createdBy) continue;
    seen.set(item.createdBy.id, { id: item.createdBy.id, name: item.createdBy.name });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
