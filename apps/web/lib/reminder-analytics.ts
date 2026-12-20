import { cancelReminder, editReminder, effectiveContextMode, scheduleFromColumns, tables } from "@waka/db";
import { assertLockedReminderUpdateAllowed, type ReminderActor } from "@waka/db/reminder-management";
import { captureProductEvent } from "./analytics/product-server";

type Row = typeof tables.reminder.$inferSelect;
type Actor = { organizationId: string; userId: string | null };
type Source = "web" | "agent";

function frequency(row: Row) {
  if (row.kind === "once") return "once";
  if (row.kind === "interval" && row.everyMinutes !== null && row.everyMinutes < 1440) return "multiple_per_day";
  if ((row.kind === "interval" && row.everyMinutes === 1440) || (row.kind === "weekly" && row.weekdays?.length === 7)) return "daily";
  return "less_than_daily";
}

export function captureReminderCreated(row: Row, channel: string | undefined, source: Source, entryPoint: "chat" | "form" | "duplicate" | "setup" | "api") {
  captureProductEvent("waka_scheduled_task_created", {
    userId: row.createdByUserId, orgId: row.organizationId, source, key: row.id, at: row.createdAt,
  }, {
    channel, schedule_kind: row.kind, frequency_band: frequency(row), visibility: row.visibility,
    context_mode: effectiveContextMode(row), entry_point: entryPoint,
    budget_mode: row.aisaBudgetMicros === null ? "default" : row.aisaBudgetMicros === 0 ? "zero" : "capped",
  });
}

export async function editTrackedReminder(
  actor: Actor, source: Source, channel: string | undefined, ...[id, patch, now, guard]: Parameters<typeof editReminder>
) {
  let before: Row | undefined;
  const after = await editReminder(id, patch, now, (locked, tx) => {
    before = locked;
    return guard?.(locked, tx);
  });
  if (!before || !after) return after;
  const changes = [];
  if (before.title !== after.title || before.instruction !== after.instruction) changes.push("content");
  if (JSON.stringify(scheduleFromColumns(before)) !== JSON.stringify(scheduleFromColumns(after))) changes.push("timing");
  if (before.visibility !== after.visibility || before.chatId !== after.chatId || effectiveContextMode(before) !== effectiveContextMode(after)) changes.push("audience");
  if (before.aisaBudgetMicros !== after.aisaBudgetMicros) changes.push("budget");
  if (before.status !== after.status) changes.push("status");
  if (changes.length) {
    const action = before.status !== after.status && patch.status === "paused" ? "pause"
      : before.status === "paused" && patch.status === "active" ? "resume" : "update";
    captureProductEvent("waka_scheduled_task_changed", { userId: actor.userId, orgId: actor.organizationId, source, at: after.updatedAt }, {
      action, change_group: changes.length === 1 ? changes[0] : "multiple", frequency_band: frequency(after),
      channel: after.chatId === null ? "whatsapp" : channel,
    });
  }
  return after;
}

export function cancelTrackedReminder(actor: ReminderActor, source: Source, channel: string | undefined, id: string, visibility: string) {
  return cancelReminder(id, visibility, (row) => {
    captureProductEvent("waka_scheduled_task_changed", {
      userId: actor.userId, orgId: actor.organizationId, source, key: row.id + ":cancel", at: row.updatedAt,
    }, { action: "cancel", change_group: "status", frequency_band: frequency(row), channel });
  }, (locked, tx) => assertLockedReminderUpdateAllowed(tx, actor, locked));
}
