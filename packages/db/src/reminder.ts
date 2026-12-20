import * as tables from "./schema";
import { transaction, db, hasDatabaseError, requireRow, type Database } from "./client";
import { and, eq, sql } from "drizzle-orm";
import { withPendingOccurrence } from "./occurrence-owner";
import {
  nextSlotAfter,
  parseLocalDateTime,
  resolveTimeZone,
  scheduleFromColumns,
  scheduleToColumns,
  wallToInstant,
  type Schedule,
  type ScheduleColumns,
} from "./reminder-schedule";

export type ReminderRow = typeof tables.reminder.$inferSelect;

/** The time zone new tasks snapshot for this member (see resolveTimeZone). */
export async function memberTimeZone(organizationId: string, userId: string): Promise<string> {
  const [user, team] = await Promise.all([
    db.query.user.findFirst({ where: { id: userId }, columns: { timeZone: true } }).then((row) => row ?? null),
    db.query.organization.findFirst({ where: { id: organizationId }, columns: { timeZone: true } }).then((row) => row ?? null),
  ]);
  return resolveTimeZone(user?.timeZone, team?.timeZone);
}

/** Next run after now for this schedule and status. Only active tasks have one. */
function nextRunAtFor(row: ScheduleColumns & { status: string; timeZone: string }, now: Date): Date | null {
  if (row.status !== "active") return null;
  const schedule = scheduleFromColumns(row);
  return schedule ? nextSlotAfter(schedule, row.timeZone, now) : null;
}

/** Instant of a one-off task, or null for other schedules. */
export function onceInstant(row: ScheduleColumns & { timeZone: string }): Date | null {
  const schedule = scheduleFromColumns(row);
  if (schedule?.kind !== "once") return null;
  const wall = parseLocalDateTime(schedule.at);
  return wall ? wallToInstant(wall, row.timeZone) : null;
}

export type ReminderVisibility = "org" | "personal";
export type ReminderExecutionMode = "turn" | "memory";
export type ReminderContextMode = "conversation" | "task";

/**
 * The mode a run uses. A team task always runs as task. A personal task without a stored mode (created before the
 * choice existed) continues its conversation.
 */
export function effectiveContextMode(row: { visibility: string; contextMode: string | null }): ReminderContextMode {
  if (row.visibility === "org") return "task";
  return row.contextMode === "task" ? "task" : "conversation";
}

/**
 * Create a scheduled task. chatId targets a WhatsApp chat, or null for the creator's private chat with the team
 * number.
 * Set visibility independently of the target. The caller validates the schedule with parseScheduleInput, and
 * creation computes nextRunAt immediately.
 */
export async function createReminder(input: {
  organizationId: string;
  createdByUserId?: string | null;
  chatId?: string | null;
  visibility: ReminderVisibility;
  executionMode?: ReminderExecutionMode;
  /** Omitted: conversation for a personal task. A team task always stores task. */
  contextMode?: ReminderContextMode;
  /** Optional per-run AIsa data spend cap in micro-USD. Omitted or null keeps the default limits. */
  aisaBudgetMicros?: number | null;
  title: string;
  instruction: string;
  timeZone: string;
  schedule: Schedule;
  now?: Date;
}, executor: Database = db) {
  const now = input.now ?? new Date();
  const columns = scheduleToColumns(input.schedule);
  const nextRunAt = nextSlotAfter(input.schedule, input.timeZone, now);
  return executor.insert(tables.reminder).values({
      organizationId: input.organizationId,
      createdByUserId: input.createdByUserId ?? null,
      chatId: input.chatId ?? null,
      visibility: input.visibility,
      executionMode: input.executionMode ?? "turn",
      contextMode: input.visibility === "org" ? "task" : (input.contextMode ?? "conversation"),
      aisaBudgetMicros: input.aisaBudgetMicros ?? null,
      title: input.title,
      instruction: input.instruction,
      timeZone: input.timeZone,
      ...columns,
      status: "active",
      nextRunAt,
      createdAt: now,
    }).returning().then(([row]) => requireRow(row));
}

async function lockReminder(tx: Database, reminderId: string) {
  const [row] = await tx.select().from(tables.reminder).where(eq(tables.reminder.id, reminderId)).for("no key update");
  return row;
}

/**
 * Update title, instruction, schedule, active/paused status, target (chatId or null for the creator's private
 * chat) or visibility.
 * On schedule or status changes, increment scheduleVersion and recompute nextRunAt in the same write. Start
 * strictly after now so slots before an edit or during a pause are skipped.
 * A future schedule reactivates a completed one-off task. Resuming a one-off task after its slot marks it
 * completed. Canceled tasks reject edits and return null.
 */
export async function editReminder(
  reminderId: string,
  patch: {
    title?: string;
    instruction?: string;
    schedule?: Schedule;
    status?: "active" | "paused";
    chatId?: string | null;
    visibility?: ReminderVisibility;
    contextMode?: ReminderContextMode;
    aisaBudgetMicros?: number | null;
  },
  now = new Date(),
  /** Runs on the locked row before the write, so its checks see the state the edit applies to. Throw to reject. */
  guard?: (existing: ReminderRow, tx: Database) => void | Promise<void>,
) {
  return transaction(async (tx) => {
    const existing = await lockReminder(tx, reminderId);
    if (!existing || existing.status === "cancelled") return null;
    await guard?.(existing, tx);
    if (existing.executionMode === "memory" && (
      (patch.chatId !== undefined && patch.chatId !== existing.chatId) ||
      (patch.visibility !== undefined && patch.visibility !== "org") ||
      (patch.instruction !== undefined && patch.instruction !== existing.instruction) ||
      (patch.aisaBudgetMicros !== undefined && patch.aisaBudgetMicros !== null)
    )) throw new Error("memory_task_scope_fixed");
    const columns = patch.schedule ? scheduleToColumns(patch.schedule) : null;
    let status = patch.status ?? existing.status;
    if (existing.status === "completed" && patch.status === undefined && columns) status = "active";
    if (existing.status === "completed" && patch.status !== undefined && !columns) status = "completed";
    const scheduleTouched = columns !== null || status !== existing.status;
    const merged = { ...existing, ...(columns ?? {}), status };
    const nextRunAt = scheduleTouched ? nextRunAtFor(merged, now) : null;
    // Complete a one-off task resumed after its slot so it cannot stay active with no future run.
    if (scheduleTouched && status === "active" && merged.kind === "once" && !nextRunAt) status = "completed";
    return tx.update(tables.reminder).set({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.instruction !== undefined ? { instruction: patch.instruction } : {}),
        ...(patch.chatId !== undefined ? { chatId: patch.chatId } : {}),
        ...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
        // A task that becomes a team task runs as task, the only mode a team task has.
        ...(patch.contextMode !== undefined || (patch.visibility ?? existing.visibility) === "org"
          ? { contextMode: (patch.visibility ?? existing.visibility) === "org" ? "task" : patch.contextMode }
          : {}),
        ...(patch.aisaBudgetMicros !== undefined ? { aisaBudgetMicros: patch.aisaBudgetMicros } : {}),
        ...(columns ?? {}),
        status,
        ...(scheduleTouched ? { scheduleVersion: sql`${tables.reminder.scheduleVersion} + 1`, nextRunAt } : {}),
      }).where(eq(tables.reminder.id, reminderId)).returning().then(([row]) => requireRow(row));
  });
}

export async function cancelReminder(
  reminderId: string, visibility: string, onCancelled?: (row: ReminderRow) => void,
  guard?: (existing: ReminderRow, tx: Database) => void | Promise<void>,
) {
  const result = await transaction(async tx => {
    const existing = await lockReminder(tx, reminderId);
    if (!existing || existing.visibility !== visibility) return null;
    await guard?.(existing, tx);
    if (existing.status === "cancelled") return { row: existing, changed: false };
    const row = await tx.update(tables.reminder).set({
      status: "cancelled",
      nextRunAt: null,
      scheduleVersion: sql`${tables.reminder.scheduleVersion} + 1`,
    }).where(eq(tables.reminder.id, reminderId)).returning().then(([row]) => requireRow(row));
    return { row, changed: true };
  });
  if (result?.changed) onCancelled?.(result.row);
  return result?.row ?? null;
}

/**
 * After materializing a slot, set nextRunAt to the first slot after now.
 * Write only if scheduleVersion still matches so a concurrent user edit or status change wins.
 */
export async function advanceReminderNextRunAt(
  reminder: ScheduleColumns & { id: string; status: string; timeZone: string; scheduleVersion: number },
  now: Date,
) {
  await db
    .update(tables.reminder)
    .set({ nextRunAt: nextRunAtFor(reminder, now) })
    .where(
      and(eq(tables.reminder.id, reminder.id), eq(tables.reminder.scheduleVersion, reminder.scheduleVersion)),
    );
}

/**
 * Get or create the occurrence for this instant. A manual run records the user who clicked Run now. Return an
 * existing occurrence unchanged.
 */
export async function ensureOccurrence(reminderId: string, scheduledAt: Date, manual?: { triggeredByUserId: string }) {
  const existing = await db.query.reminderOccurrence.findFirst({ where: { reminderId, scheduledAt: { eq: scheduledAt } } }).then((row) => row ?? null);
  if (existing) return existing;
  try {
    return await db.insert(tables.reminderOccurrence).values({
        reminderId,
        scheduledAt,
        status: "pending",
        ...(manual ? { trigger: "manual", triggeredByUserId: manual.triggeredByUserId } : {}),
      }).returning().then(([row]) => requireRow(row));
  } catch (error) {
    if (hasDatabaseError(error, "23505")) {
      return db.query.reminderOccurrence.findFirst({ where: { reminderId, scheduledAt: { eq: scheduledAt } } }).then(requireRow);
    }
    throw error;
  }
}

/**
 * Abandon a pending occurrence by marking it failed and recording the reason in error. Leave other states alone.
 * Use for definitive pre-start failures and exhausted pre-start retries. Stop retrying and show the reason in run
 * history.
 * Complete a one-off task in the same transaction once its occurrence has a result.
 */
export async function failPendingOccurrence(occurrenceId: string, reason: string) {
  const updated = await withPendingOccurrence(occurrenceId, async (tx) => {
    const row = await tx
      .update(tables.reminderOccurrence)
      .set({ status: "failed", error: reason })
      .where(eq(tables.reminderOccurrence.id, occurrenceId))
      .returning({
        reminderId: tables.reminderOccurrence.reminderId,
        scheduledAt: tables.reminderOccurrence.scheduledAt,
      })
      .then(([row]) => requireRow(row));
    await completeOnceIfThisSlot(tx, row.reminderId, row.scheduledAt);
  });
  return updated.owned;
}

/** Mark a pending occurrence skipped if its task is paused, canceled or complete. */
export async function skipPendingOccurrence(occurrenceId: string) {
  const updated = await withPendingOccurrence(occurrenceId, async (tx) => {
    await tx
      .update(tables.reminderOccurrence)
      .set({ status: "skipped" })
      .where(eq(tables.reminderOccurrence.id, occurrenceId))
      .returning()
      .then(([row]) => requireRow(row));
  });
  return updated.owned;
}

/**
 * Complete a one-off task when its scheduled occurrence starts or fails before starting. Exclude manual runs.
 * If the user rescheduled it before execution, preserve the new slot.
 */
export async function completeOnceIfThisSlot(tx: Database, reminderId: string, scheduledAt: Date) {
  const reminder = await tx.query.reminder.findFirst({ where: { id: reminderId } }).then((row) => row ?? null);
  if (!reminder || reminder.status !== "active") return;
  const at = onceInstant(reminder);
  if (!at || at.getTime() !== scheduledAt.getTime()) return;
  await tx
    .update(tables.reminder)
    .set({
      status: "completed",
      nextRunAt: null,
      scheduleVersion: sql`${tables.reminder.scheduleVersion} + 1`,
    })
    .where(eq(tables.reminder.id, reminderId))
    .returning()
    .then(([row]) => requireRow(row));
}
