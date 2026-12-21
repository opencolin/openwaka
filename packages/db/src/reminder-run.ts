import { db, requireRow, whereSql } from "./client";
import * as tables from "./schema";

import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { ensureChat, webThreadId, type ChatType } from "./chat";

import { errorReason } from "./failure-reason";
import { boundRow, readParts, type MessagePart, type RunAudience } from "./message-parts";
import { isSlackPlaceholderEmail } from "./placeholder-email";
import { withPendingOccurrence } from "./occurrence-owner";
import {
  advanceReminderNextRunAt,
  effectiveContextMode,
  type ReminderContextMode,
  completeOnceIfThisSlot,
  ensureOccurrence,
  failPendingOccurrence,
  skipPendingOccurrence,
} from "./reminder";
import { scheduleFromColumns, slotsBetween } from "./reminder-schedule";
import { telegramThreadId } from "./telegram-binding";
import { runOf, summarizeTurn } from "./turn-outcome";
import { whatsappThreadId } from "./whatsapp";
import { readImessageSettings } from "./imessage-settings";
import { readWhatsappSettings } from "./whatsapp-settings";

type ReminderTickOutcome = {
  reminderId: string;
  occurrenceId: string;
  /** Queued runs are ready for Eve. A null outcome means no result was written. */
  outcome: "queued" | "failed" | "skipped" | null;
  reason: string | null;
};

type ScheduledTarget = {
  organizationId: string;
  chatRowId: string;
  threadId: string;
} & (
  | { platform: "slack"; memberId: null; userId: null; slackTeamId: string }
  | ({ memberId: string; userId: string } & (
    | { platform: "whatsapp"; phoneNumberId: string; waUserId: string }
    | { platform: "telegram"; telegramUserId: string }
    | { platform: "imessage"; handle: string; chatType: ChatType }
    | { platform: "slack" }
    | { platform: "web" }
  ))
);

/** A due occurrence stays pending until startScheduledTurn claims it for Eve. */
export type ScheduledRunJob = {
  occurrenceId: string;
  trigger: "manual" | "schedule";
  scheduleKind: string;
  reminderId: string;
  title: string;
  instruction: string;
  /** Take this from the same row snapshot as the instruction. Other admins can edit team tasks, so those tasks cannot borrow the creator's private authorization. */
  visibility: "personal" | "org";
  executionMode?: "turn" | "memory";
  /** From the same row snapshot. task: a fresh Eve session per run, with the task's memory and recent run outcomes. */
  contextMode: ReminderContextMode;
  /** Optional per-run AIsa data spend cap in micro-USD snapshotted with the run. Runtime still rechecks the live row. */
  aisaBudgetMicros: number | null;
  timeZone: string;
  scheduledAt: Date;
  /** The task's creator: the member it is delivered to. */
  createdByUserId: string | null;
  target: ScheduledTarget;
};

type ScheduledRunDispatch = (job: ScheduledRunJob) => void;

type ReminderTargetRow = { visibility: string; executionMode: string; organizationId: string; createdByUserId: string | null; chatId: string | null };

/**
 * Resolve the target when due and identify failures before starting (no message or retry). A task is delivered to
 * its creator's WhatsApp conversation with the team number (the task's chat, or the creator's own when it has
 * none).
 * It runs only while the deployment has a WhatsApp number and the creator is still the member linked to that
 * conversation: whatsapp_not_paired (no number configured, or the chat belongs to another number),
 * whatsapp_not_linked (the binding is gone, moved to another member or another WhatsApp account),
 * channel_not_connected (the chat is not a WhatsApp chat).
 * Nothing is sent to anyone else. Telegram, iMessage, Slack and web tasks keep their recorded chat or thread.
 * An iMessage task fails with imessage_not_configured while iMessage is not set up, and with imessage_not_linked when
 * its creator's link is gone or now runs through another chat or line.
 */
async function resolveScheduledTarget(
  reminder: ReminderTargetRow,
): Promise<{ ok: true; target: ScheduledTarget } | { ok: false; reason: string }> {
  const chat = reminder.chatId
    ? await db.query.chat
      .findFirst({
        where: { id: reminder.chatId },
        columns: { id: true, platform: true, chatType: true, channelId: true, threadRootId: true, organizationId: true },
      })
      .then((row) => row ?? null)
    : null;
  if (reminder.chatId && (!chat || chat.organizationId !== reminder.organizationId ||
      (chat.platform !== "whatsapp" && chat.platform !== "telegram" && chat.platform !== "slack" && chat.platform !== "web" && chat.platform !== "imessage"))) {
    return { ok: false, reason: "channel_not_connected" };
  }
  if (chat?.platform === "web") {
    const member = reminder.createdByUserId && await db.query.member
      .findFirst({
        where: {
          id: chat.threadRootId,
          organizationId: reminder.organizationId,
          userId: reminder.createdByUserId,
        },
        columns: { id: true, userId: true },
      })
      .then((row) => row ?? null);
    if (!member || chat.channelId !== webThreadId(member.id)) return { ok: false, reason: "web_member_unavailable" };
    return { ok: true, target: {
      platform: "web", organizationId: reminder.organizationId, chatRowId: chat.id,
      threadId: chat.channelId, memberId: member.id, userId: member.userId,
    } };
  }
  if (chat?.platform === "slack" && reminder.createdByUserId === null && reminder.visibility === "org" && reminder.executionMode === "turn") {
    // Only installation-bound team channels and threads qualify. A former member's orphaned task must never be promoted.
    const connection = await db.query.slackConnection.findFirst({
      where: { id: chat.threadRootId, organizationId: reminder.organizationId }, columns: { slackTeamId: true },
    });
    if (!connection || !/^[CG][A-Z0-9]+(?::\d+\.\d+)?$/.test(chat.channelId)) return { ok: false, reason: "slack_member_unavailable" };
    return { ok: true, target: {
      platform: "slack", organizationId: reminder.organizationId, chatRowId: chat.id, slackTeamId: connection.slackTeamId,
      threadId: chat.channelId, memberId: null, userId: null,
    } };
  }
  if (chat?.platform === "telegram" || chat?.platform === "slack") {
    const { platform } = chat;
    if (platform === "telegram" && !process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      return { ok: false, reason: "telegram_not_configured" };
    }
    const member = reminder.createdByUserId && await db.query.member
      .findFirst({
        where: {
          id: chat.threadRootId,
          organizationId: reminder.organizationId,
          userId: reminder.createdByUserId,
        },
        columns: { id: true, userId: true },
        with: {
          user: { columns: { email: true, emailVerified: true } },
          telegramBinding: { columns: { telegramUserId: true } },
        },
      })
      .then((row) => row ?? null);
    const reason = platform === "slack" ? "slack_member_unavailable" : "telegram_not_linked";
    if (!member) return { ok: false, reason };
    const target = {
      organizationId: reminder.organizationId, chatRowId: chat.id,
      threadId: chat.channelId, memberId: member.id, userId: member.userId,
    };
    if (platform === "slack") {
      // Slack-only accounts are verified against the connected workspace and live directory before dispatch.
      if (!member.user.emailVerified && !isSlackPlaceholderEmail(member.user.email)) return { ok: false, reason };
      return { ok: true, target: { ...target, platform } };
    }
    const telegramUserId = member.telegramBinding?.telegramUserId;
    if (!telegramUserId || telegramThreadId(telegramUserId) !== chat.channelId) return { ok: false, reason };
    return { ok: true, target: { ...target, platform, telegramUserId } };
  }
  if (chat?.platform === "imessage") {
    const line = readImessageSettings()?.line;
    if (!line) return { ok: false, reason: "imessage_not_configured" };
    const member = reminder.createdByUserId && await db.query.member
      .findFirst({
        where: { id: chat.threadRootId, organizationId: reminder.organizationId, userId: reminder.createdByUserId },
        columns: { id: true, userId: true },
        with: { imessageBinding: { columns: { handle: true, threadId: true, line: true } } },
      })
      .then((row) => row ?? null);
    const link = member ? member.imessageBinding : null;
    const isGroup = chat.chatType === "group";
    // The task keeps the chat it was made in: a number that was unlinked, or a 1:1 link that now writes from another
    // chat, gets nothing. Group iMessage tasks are always org-visible and require the creator to stay linked on the line.
    if (!member || !link?.handle || link.line !== line || (isGroup ? reminder.visibility !== "org" : link.threadId !== chat.channelId)) {
      return { ok: false, reason: "imessage_not_linked" };
    }
    return { ok: true, target: {
      platform: "imessage", organizationId: reminder.organizationId, chatRowId: chat.id,
      threadId: chat.channelId, memberId: member.id, userId: member.userId, handle: link.handle,
      chatType: isGroup ? "group" : "p2p",
    } };
  }
  const phoneNumberId = readWhatsappSettings()?.phoneNumberId;
  if (!phoneNumberId) return { ok: false, reason: "whatsapp_not_paired" };
  const member = reminder.createdByUserId
    ? await db.query.member
      .findFirst({
        where: { organizationId: reminder.organizationId, userId: reminder.createdByUserId },
        columns: { id: true },
        with: { whatsappBinding: { columns: { waUserId: true } } },
      })
      .then((row) => row ?? null)
    : null;
  const waUserId = member?.whatsappBinding?.waUserId;
  if (!member || !waUserId || !reminder.createdByUserId) return { ok: false, reason: "whatsapp_not_linked" };
  const threadId = whatsappThreadId(phoneNumberId, waUserId);
  if (chat && (chat.channelId !== threadId || chat.threadRootId !== member.id)) return { ok: false, reason: "whatsapp_not_linked" };
  const row = chat ?? await ensureChat({
    organizationId: reminder.organizationId, platform: "whatsapp", channelId: threadId, threadRootId: member.id, chatType: "p2p",
  });
  return {
    ok: true,
    target: { platform: "whatsapp", organizationId: reminder.organizationId, chatRowId: row.id, threadId, phoneNumberId, memberId: member.id, waUserId, userId: reminder.createdByUserId },
  };
}

type Execution = { outcome: "queued" | "failed" | "skipped" | null; reason: string | null };

/** Resolve the recipient and queue the occurrence for dispatch, or record why it cannot run. */
async function prepareReminderOccurrence(input: {
  occurrenceId: string;
  memoryOrganizationIds?: string[];
  dispatch?: ScheduledRunDispatch;
}): Promise<Execution> {
  const occurrence = await db.query.reminderOccurrence.findFirst({ where: { id: input.occurrenceId }, with: { reminder: true } }).then(requireRow);
  if (occurrence.status !== "pending") return { outcome: null, reason: "not_pending" };
  const reminder = occurrence.reminder;
  if (reminder.executionMode === "memory" && !input.memoryOrganizationIds?.includes(reminder.organizationId)) {
    return { outcome: null, reason: "automatic_memory_disabled" };
  }
  if (reminder.status === "cancelled" || reminder.status === "paused" || reminder.status === "completed") {
    const owned = await skipPendingOccurrence(occurrence.id);
    return owned ? { outcome: "skipped", reason: null } : { outcome: null, reason: "not_pending" };
  }

  const resolved = await resolveScheduledTarget(reminder);
  if (!resolved.ok || !input.dispatch) {
    const reason = !resolved.ok ? resolved.reason : "scheduled_runner_unavailable";
    const owned = await failPendingOccurrence(occurrence.id, reason);
    return owned ? { outcome: "failed", reason } : { outcome: null, reason: "not_pending" };
  }
  input.dispatch({
    occurrenceId: occurrence.id,
    trigger: occurrence.trigger === "manual" ? "manual" : "schedule",
    scheduleKind: reminder.kind,
    reminderId: reminder.id,
    title: reminder.title,
    instruction: reminder.instruction,
    visibility: reminder.visibility === "personal" ? "personal" : "org",
    executionMode: reminder.executionMode === "memory" ? "memory" : "turn",
    contextMode: effectiveContextMode(reminder),
    aisaBudgetMicros: reminder.aisaBudgetMicros ?? null,
    timeZone: reminder.timeZone,
    scheduledAt: occurrence.scheduledAt,
    createdByUserId: reminder.createdByUserId,
    target: resolved.target,
  });
  return { outcome: "queued", reason: null };
}

export type RecentRunOutcome = { runAt: Date; outcome: "succeeded" | "partial" | "blocked" | "failed"; reason: string | null };

/** Matching executed runs read per page while looking for the latest finished ones. */
const RECENT_RUN_SCAN = 20;

/**
 * Record the audience a run was delivered to on its trigger message, once. Only the run's own trigger in the given
 * organization and chat is changed, and an existing record is never overwritten.
 */
export async function recordRunAudience(turnId: string, organizationId: string, audience: RunAudience): Promise<void> {
  await db.execute(sql`
    UPDATE message SET parts = jsonb_set(parts, '{0,data,audience}', ${JSON.stringify(audience)}::jsonb)
    WHERE id = ${turnId} AND "organizationId" = ${organizationId} AND "chatId" = ${audience.chatId} AND role = 'user'
      AND parts->0->>'type' = 'data-scheduled-trigger' AND NOT ((parts->0->'data') ? 'audience')
  `);
}

/**
 * The latest finished runs of a task delivered to the same audience, newest first: runs that started a turn and ended
 * delivered or completed (including partial and blocked checks) or failed. Excludes the given occurrence, runs still in progress, runs whose outcome
 * is unknown and occurrences that never started a turn (missed, skipped or failed before starting). Only the status and
 * reason, no message text or files.
 *
 * Audience: a run counts only when its trigger records the same visibility, platform, audience type and destination
 * chat (recordRunAudience), and its messages were written to that chat when it was claimed. A run without that record
 * (conversation mode, or before the record existed, or an unconfirmed audience) is never shown. The limit applies after
 * matching.
 */
export async function recentRunOutcomes(reminderId: string, excludeOccurrenceId: string, audience: RunAudience, limit = 3): Promise<RecentRunOutcome[]> {
  const snapshot = JSON.stringify([{ type: "data-scheduled-trigger", data: { audience } }]);
  const outcomes: RecentRunOutcome[] = [];
  for (let offset = 0; outcomes.length < limit; offset += RECENT_RUN_SCAN) {
    const page = await db.execute<{ id: string }>(sql`
      SELECT o.id FROM reminder_occurrence o JOIN message m ON m.id = o."messageId"
      WHERE o."reminderId" = ${reminderId} AND o.status = 'executed' AND o.id <> ${excludeOccurrenceId}
        AND m."chatId" = ${audience.chatId} AND m.parts @> ${snapshot}::jsonb
      ORDER BY o."executedAt" DESC NULLS LAST, o.id DESC
      LIMIT ${RECENT_RUN_SCAN} OFFSET ${offset}
    `, "objects");
    if (page.length === 0) break;
    const ids = page.map((row) => row.id);
    const occurrences = await db.query.reminderOccurrence.findMany({
      where: { id: { in: ids } },
      columns: { id: true, status: true, error: true, executedAt: true, scheduledAt: true, messageId: true },
    });
    const turnIds = occurrences.flatMap((row) => (row.messageId ? [row.messageId] : []));
    const rows = await db.query.message.findMany({
      where: { turnId: { in: turnIds } },
      orderBy: { seq: "asc" },
      columns: { turnId: true, chatId: true, role: true, status: true, error: true, parts: true },
    });
    for (const id of ids) {
      const occurrence = occurrences.find((row) => row.id === id);
      const turn = rows.filter((row) => row.turnId === occurrence?.messageId);
      if (!occurrence || turn.length === 0 || turn.some((row) => row.chatId !== audience.chatId)) continue;
      const { status, reason, taskOutcome } = runOf(occurrence, summarizeTurn(turn.map((row) => ({ role: row.role, status: row.status, error: row.error, parts: readParts(row.parts) }))));
      if (status !== "delivered" && status !== "completed" && status !== "failed") continue;
      outcomes.push({
        runAt: occurrence.executedAt ?? occurrence.scheduledAt,
        outcome: status === "failed" ? "failed" : taskOutcome === "partial" || taskOutcome === "blocked" ? taskOutcome : "succeeded",
        reason: status === "failed" ? reason : null,
      });
      if (outcomes.length >= limit) break;
    }
    if (page.length < RECENT_RUN_SCAN) break;
  }
  return outcomes;
}

/** Parts for the trigger message. */
export function scheduledTriggerParts(job: Pick<ScheduledRunJob, "reminderId" | "title" | "instruction" | "scheduledAt" | "timeZone" | "executionMode">): MessagePart[] {
  return [
    {
      type: "data-scheduled-trigger",
      data: {
        reminderId: job.reminderId,
        title: job.title,
        instruction: job.instruction,
        scheduledAt: job.scheduledAt.toISOString(),
        timeZone: job.timeZone,
        ...(job.executionMode === "memory" ? { executionMode: "memory" as const } : {}),
      },
    },
  ];
}

/** Claim the pending occurrence and write its trigger and outcome placeholder in one transaction. */
export async function startScheduledTurn(input: {
  occurrenceId: string;
  organizationId: string;
  chatId: string;
  parts: MessagePart[];
  createdByUserId: string | null;
  now?: Date;
}): Promise<{ turnId: string; segmentId: string } | null> {
  const turnId = randomUUID();
  const segmentId = randomUUID();
  const parts = JSON.stringify(boundRow(input.parts));
  const started = await withPendingOccurrence(input.occurrenceId, async (tx) => {
    // Skip this occurrence if the task was paused or canceled while queued.
    const owner = await tx.query.reminderOccurrence
      .findFirst({
        where: { id: input.occurrenceId },
        columns: {},
        with: { reminder: { columns: { status: true } } },
      })
      .then(requireRow);
    if (owner.reminder.status !== "active") {
      await tx
        .update(tables.reminderOccurrence)
        .set({ status: "skipped" })
        .where(eq(tables.reminderOccurrence.id, input.occurrenceId))
        .returning()
        .then(([row]) => requireRow(row));
      return false;
    }
    await tx.execute(sql`
      INSERT INTO message (id, "organizationId", "chatId", role, parts, "turnId", "createdByUserId")
      VALUES (${turnId}, ${input.organizationId}, ${input.chatId}, 'user', ${parts}::jsonb, ${turnId}, ${input.createdByUserId})
    `);
    // An Eve job has its own session. Until Eve reports its outcome, interruption may have left it partially executed.
    await tx.execute(sql`
      INSERT INTO message (id, "organizationId", "chatId", role, parts, status, "turnId")
      VALUES (${segmentId}, ${input.organizationId}, ${input.chatId}, 'assistant', '[]'::jsonb, 'unknown', ${turnId})
    `);
    const row = await tx
      .update(tables.reminderOccurrence)
      .set({ status: "executed", executedAt: input.now ?? new Date(), messageId: turnId })
      .where(eq(tables.reminderOccurrence.id, input.occurrenceId))
      .returning({
        reminderId: tables.reminderOccurrence.reminderId,
        scheduledAt: tables.reminderOccurrence.scheduledAt,
      })
      .then(([row]) => requireRow(row));
    await completeOnceIfThisSlot(tx, row.reminderId, row.scheduledAt);
    return true;
  });
  return started.owned && started.value ? { turnId, segmentId } : null;
}

/** Maximum items per tick. Do not restart pagination from the beginning. */
const EXECUTION_BUDGET = 100;
/** Limit the number of missed slots recorded per reminder on each poll. */
const MISSED_SLOT_LIMIT = 50;
const MAX_CATCH_UP_DELAY_MS = 60 * 60_000;
/**
 * Maximum attempts for pre-start errors such as chat creation failure. Then mark the occurrence failed.
 * Increment claimGeneration after each pre-start failure instead of storing a separate count.
 */
const REMINDER_EXECUTE_MAX_ATTEMPTS = 5;

/** On a pre-start error, increment the count only if still pending. Mark failed at the limit and report whether retries were abandoned. */
async function noteOccurrenceStartFailed(occurrenceId: string, reason: string): Promise<boolean> {
  const updated = await withPendingOccurrence(occurrenceId, async (tx) => {
    const row = await tx
      .update(tables.reminderOccurrence)
      .set({ claimGeneration: sql`${tables.reminderOccurrence.claimGeneration} + 1` })
      .where(eq(tables.reminderOccurrence.id, occurrenceId))
      .returning({
        claimGeneration: tables.reminderOccurrence.claimGeneration,
        reminderId: tables.reminderOccurrence.reminderId,
        scheduledAt: tables.reminderOccurrence.scheduledAt,
      })
      .then(([row]) => requireRow(row));
    if (row.claimGeneration < REMINDER_EXECUTE_MAX_ATTEMPTS) return false;
    await tx
      .update(tables.reminderOccurrence)
      .set({ status: "failed", error: reason })
      .where(eq(tables.reminderOccurrence.id, occurrenceId))
      .returning()
      .then(([row]) => requireRow(row));
    await completeOnceIfThisSlot(tx, row.reminderId, row.scheduledAt);
    return true;
  });
  return updated.owned && updated.value;
}

/**
 * Each due slot has at most one occurrence across scheduler instances.
 * Catch up the latest due slot within the grace window, record up to 50 missed slots, and advance the schedule.
 * Then prepare pending occurrences, including manual runs and retries.
 */
export async function pollDueReminders(input: {
  now?: Date;
  /** Automatic memory is opt-in. Filter before the budget so disabled tasks cannot starve ordinary tasks. */
  memoryOrganizationIds?: string[];
  reminderIds?: string[];
  /** Dispatches the turn. Without it, the slot fails with scheduled_runner_unavailable. */
  dispatch?: ScheduledRunDispatch;
  /** Return false to stop the remaining work for this tick during shutdown. */
  accepting?: () => boolean;
} = {}): Promise<{ outcomes: ReminderTickOutcome[]; missed: number }> {
  const now = input.now ?? new Date();
  const outcomes: ReminderTickOutcome[] = [];
  const accepting = input.accepting ?? (() => true);
  /** Number of slots recorded as missed in this tick, for telemetry. */
  let missed = 0;
  const reminderFilter = input.reminderIds ? { id: { in: input.reminderIds } } : {};
  const executionFilter = { OR: [
    { executionMode: "turn" },
    { executionMode: "memory", organizationId: { in: input.memoryOrganizationIds ?? [] } },
  ] };
  const dueReminders = await db.query.reminder.findMany({
    where: { status: "active", nextRunAt: { lte: now }, ...reminderFilter, ...executionFilter },
    orderBy: { nextRunAt: "asc", id: "asc" },
    limit: EXECUTION_BUDGET,
  });

  for (const reminder of dueReminders) {
    if (!accepting()) return { outcomes, missed };
    const schedule = scheduleFromColumns(reminder);
    if (schedule && reminder.nextRunAt) {
      const slots = slotsBetween(schedule, reminder.timeZone, reminder.nextRunAt, now, MISSED_SLOT_LIMIT + 1);
      const latest = slots.at(-1);
      const grace = schedule.kind === "interval"
        ? Math.min(MAX_CATCH_UP_DELAY_MS, schedule.everyMinutes * 60_000 / 2)
        : MAX_CATCH_UP_DELAY_MS;
      const catchUp = latest && now.getTime() - latest.getTime() <= grace ? slots.pop() : undefined;
      if (slots.length > 0) {
        const created = await db
          .insert(tables.reminderOccurrence)
          .values(
            slots
              .slice(-MISSED_SLOT_LIMIT)
              .map((scheduledAt) => ({ reminderId: reminder.id, scheduledAt, status: "missed" })),
          )
          .onConflictDoNothing()
          .then(({ rowCount }) => ({ count: rowCount ?? 0 }));
        missed += created.count;
      }
      if (catchUp) await ensureOccurrence(reminder.id, catchUp);
      if (schedule.kind === "once" && latest) {
        const completed = await db
          .update(tables.reminder)
          .set({
            status: "completed",
            nextRunAt: null,
            scheduleVersion: sql`${tables.reminder.scheduleVersion} + 1`,
          })
          .where(
            whereSql("reminder", {
              id: reminder.id,
              scheduleVersion: reminder.scheduleVersion,
              occurrences: { scheduledAt: { eq: latest }, status: "missed" },
            }),
          )
          .then(({ rowCount }) => ({ count: rowCount ?? 0 }));
        if (completed.count > 0) continue;
      }
    }
    await advanceReminderNextRunAt(reminder, now);
  }
  const pending = await db.query.reminderOccurrence.findMany({
    where: {
      status: "pending",
      reminder: executionFilter,
      ...(input.reminderIds ? { reminderId: { in: input.reminderIds } } : {}),
    },
    orderBy: { scheduledAt: "asc", id: "asc" },
    limit: EXECUTION_BUDGET,
    columns: { id: true, reminderId: true },
  });

  for (const target of pending) {
    if (!accepting()) break;
    try {
      const result = await prepareReminderOccurrence({ occurrenceId: target.id, dispatch: input.dispatch, memoryOrganizationIds: input.memoryOrganizationIds });
      outcomes.push({ reminderId: target.reminderId, occurrenceId: target.id, outcome: result.outcome, reason: result.reason });
    } catch (error) {
      const reason = errorReason(error, "execute_failed");
      // Stop leaving the occurrence pending at the limit so it cannot retry every tick indefinitely.
      const givenUp = await noteOccurrenceStartFailed(target.id, reason).catch(() => false);
      outcomes.push({ reminderId: target.reminderId, occurrenceId: target.id, outcome: givenUp ? "failed" : null, reason });
    }
  }
  return { outcomes, missed };
}
