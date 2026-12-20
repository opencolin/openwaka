import { readParts } from "./message-parts";
import { runOf, summarizeTurn } from "./turn-outcome";
import * as tables from "./schema";
import { transaction, db, requireRow, type Database } from "./client";
import { and, eq, sql } from "drizzle-orm";

import type { ReminderContextMode, ReminderRow } from "./reminder";
import { minIntervalMinutesForEnv } from "./reminder-cadence";
import { parseScheduleInput, type ScheduleInput, type ScheduleValidationOptions } from "./reminder-schedule";

/** A verified workspace member, or the team service restricted to the current Slack Connect channel. */
export type ReminderActor = { organizationId: string; userId: string; role?: string }
  | { organizationId: string; userId: null; role?: never; slackChatIds: string[] };

export function visibleReminderWhere(actor: ReminderActor) {
  if (actor.userId === null) return {
    organizationId: actor.organizationId, executionMode: "turn", visibility: "org",
    chatId: { in: actor.slackChatIds }, createdByUserId: { isNull: true as const },
  };
  const shared = { visibility: "org" };
  const mine = { visibility: "personal", createdByUserId: actor.userId };
  const ownerless = { visibility: "personal", createdByUserId: { isNull: true as const } };
  return {
    organizationId: actor.organizationId,
    executionMode: "turn",
    OR: actor.role === "admin" ? [shared, mine, ownerless] : [shared, mine],
  };
}

export function canManageReminder(actor: ReminderActor, row: {
  createdByUserId: string | null; chatId?: string | null; visibility?: string; organizationId?: string;
}): boolean {
  if (actor.userId === null) return row.organizationId === actor.organizationId && row.createdByUserId === null &&
    row.visibility === "org" && !!row.chatId && actor.slackChatIds.includes(row.chatId);
  return isOwnedBy(actor, row.createdByUserId) || actor.role === "admin";
}

export function isOwnedBy(actor: ReminderActor, userId: string | null): boolean {
  return userId !== null && actor.userId === userId;
}

export type ChatTypeRef = { chatId: string | null; chat?: { chatType: string; platform?: string } | null };

/**
 * Web and chat restrict non-creator instruction edits, retargeting and manual runs in private chat-app chats.
 * The task's creator may still edit the instruction of their own task; a web chat task is the member's own
 * console conversation, so it is managed like a console task.
 */
export function isPrivateChatTask(row: ChatTypeRef): boolean {
  if (row.chatId === null || row.chat?.platform === "web") return false;
  return row.chat?.chatType !== "group" || row.chat.platform === "slack" || row.chat.platform === "imessage";
}

type ManagedReminder = ReminderRow & ChatTypeRef;

export const destinationSelect = { id: true, platform: true, chatType: true, channelId: true, threadRootId: true } as const;

/**
 * A null destination uses the creator's linked WhatsApp conversation. An explicit chat must belong to the team.
 */
export async function reminderChannelError(input: {
  organizationId: string;
  creatorUserId: string | null;
  chatId: string | null;
}, connection: Pick<Database, "query"> = db): Promise<"channel_not_connected" | null> {
  if (input.chatId) {
    const chat = await connection.query.chat.findFirst({ where: { id: input.chatId, organizationId: input.organizationId }, columns: { platform: true } }).then((row) => row ?? null);
    return chat?.platform === "whatsapp" || chat?.platform === "telegram" || chat?.platform === "slack" || chat?.platform === "web" || chat?.platform === "imessage"
      ? null : "channel_not_connected";
  }
  const linked = input.creatorUserId
    ? await connection.query.whatsappBinding
      .findFirst({
        where: {
          waUserId: { isNotNull: true },
          member: { organizationId: input.organizationId, userId: input.creatorUserId },
        },
        columns: { memberId: true },
      })
      .then((row) => row ?? null)
    : null;
  return linked ? null : "channel_not_connected";
}

export const TITLE_MAX = 60;
export const INSTRUCTION_MAX = 2000;
/**
 * Validate an optional per-run AIsa data budget in integer micro-USD (>= 0).
 * undefined leaves the value unset/unchanged; null clears it back to the default automatic cap.
 */
export function parseAisaBudgetMicros(
  value: unknown,
): { ok: true; value: number | null | undefined } | { ok: false; error: "aisa_budget_invalid" } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return { ok: false, error: "aisa_budget_invalid" };
  }
  return { ok: true, value };
}

export function textField(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || Array.from(trimmed).length > max) return null;
  return trimmed;
}

/** The legacy console target selector accepts only the creator's own WhatsApp conversation. */
export function resolveTargetChat(value: unknown): { ok: true; chatId: null } | { ok: false } {
  return value === undefined || value === null || value === "" ? { ok: true, chatId: null } : { ok: false };
}

export function asVisibility(value: unknown): "org" | "personal" | null {
  return value === "org" || value === "personal" ? value : null;
}

function asContextMode(value: unknown): ReminderContextMode | null {
  return value === "conversation" || value === "task" ? value : null;
}

/**
 * Validate a requested context mode against the visibility the task will have. A team task only runs as task.
 * Undefined keeps the default (conversation for a new personal task).
 */
export function contextModeFor(value: unknown, visibility: "org" | "personal"): { ok: true; mode: ReminderContextMode | undefined } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, mode: undefined };
  const mode = asContextMode(value);
  if (!mode || (visibility === "org" && mode === "conversation")) return { ok: false };
  return { ok: true, mode };
}

export function asScheduleInput(value: unknown): ScheduleInput {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as ScheduleInput) : {};
}

export type ReminderUpdate = {
  title?: unknown;
  instruction?: unknown;
  schedule?: unknown;
  status?: unknown;
  chatId?: unknown;
  visibility?: unknown;
  contextMode?: unknown;
  aisaBudgetMicros?: unknown;
};

/** Validate a partial edit before it is applied. Web uses the same checks. */
export async function prepareReminderUpdate(
  actor: ReminderActor,
  existing: ManagedReminder | null,
  body: ReminderUpdate,
  now: Date,
  options?: ScheduleValidationOptions,
) {
  if (!existing || existing.status === "cancelled") return { ok: false as const, error: "not_found" as const };
  const pauseOnly = existing.visibility === "org" && body.status === "paused"
    && Object.entries(body).every(([key, value]) => key === "status" || value === undefined);
  if ((!pauseOnly || actor.userId === null) && !canManageReminder(actor, existing)) return { ok: false as const, error: "forbidden" as const };
  let title: string | undefined;
  let instruction: string | undefined;
  let validatedInstruction: string | undefined;
  if (body.title !== undefined) {
    const value = textField(body.title, TITLE_MAX);
    if (!value) return { ok: false as const, error: "title_required" as const };
    if (value !== existing.title) title = value;
  }
  if (body.instruction !== undefined) {
    const value = textField(body.instruction, INSTRUCTION_MAX);
    if (!value) return { ok: false as const, error: "instruction_required" as const };
    if (actor.userId !== null && isPrivateChatTask(existing) && !isOwnedBy(actor, existing.createdByUserId) && value !== existing.instruction) {
      return { ok: false as const, error: "private_chat_task" as const };
    }
    validatedInstruction = value;
    if (value !== existing.instruction) instruction = value;
  }
  let status: "active" | "paused" | undefined;
  if (body.status !== undefined) {
    if (body.status !== "active" && body.status !== "paused") return { ok: false as const, error: "invalid_status" as const };
    status = body.status;
  }
  let schedule;
  if (body.schedule !== undefined) {
    const minIntervalMinutes = options?.minIntervalMinutes ?? minIntervalMinutesForEnv();
    const parsed = parseScheduleInput(asScheduleInput(body.schedule), existing.timeZone, now, { minIntervalMinutes });
    if (!parsed.ok) return { ok: false as const, error: parsed.error };
    schedule = parsed.schedule;
  }
  let chatId: string | null | undefined;
  if (body.chatId !== undefined && (body.chatId ?? null) !== existing.chatId) {
    if (isPrivateChatTask(existing)) return { ok: false as const, error: "private_chat_task" as const };
    const target = resolveTargetChat(body.chatId);
    // The destination is the creator's own conversation, so it requires a creator.
    if (!target.ok || (target.chatId === null && !existing.createdByUserId)) {
      return { ok: false as const, error: "target_invalid" as const };
    }
    const channelError = await reminderChannelError({
      organizationId: actor.organizationId,
      creatorUserId: existing.createdByUserId,
      chatId: target.chatId,
    });
    if (channelError) return { ok: false as const, error: channelError };
    chatId = target.chatId;
  }
  let visibility: "org" | "personal" | undefined;
  if (body.visibility !== undefined) {
    const value = asVisibility(body.visibility);
    if (!value) return { ok: false as const, error: "visibility_invalid" as const };
    if (value !== existing.visibility) {
      if (!isOwnedBy(actor, existing.createdByUserId)) return { ok: false as const, error: "forbidden" as const };
      if (value === "personal" && existing.chat?.chatType === "group") {
        return { ok: false as const, error: "visibility_invalid" as const };
      }
      // Switching a team task back to personal runs under the creator's private principal; require the creator to
      // explicitly supply and confirm the instruction and always write it atomically under editReminder's lock.
      if (existing.visibility === "org" && value === "personal") {
        if (validatedInstruction === undefined) return { ok: false as const, error: "instruction_required" as const };
        instruction = validatedInstruction;
      }
      visibility = value;
    }
  }
  let contextMode: ReminderContextMode | undefined;
  if (body.contextMode !== undefined) {
    const requested = contextModeFor(body.contextMode, visibility ?? (existing.visibility === "org" ? "org" : "personal"));
    if (!requested.ok || !requested.mode) return { ok: false as const, error: "context_mode_invalid" as const };
    if (requested.mode !== existing.contextMode) contextMode = requested.mode;
  }
  let aisaBudgetMicros: number | null | undefined;
  if (body.aisaBudgetMicros !== undefined) {
    const parsedBudget = parseAisaBudgetMicros(body.aisaBudgetMicros);
    if (!parsedBudget.ok) return { ok: false as const, error: parsedBudget.error };
    if (parsedBudget.value !== existing.aisaBudgetMicros) aisaBudgetMicros = parsedBudget.value;
  }
  return { ok: true as const, patch: { title, instruction, schedule, status, chatId, visibility, contextMode, aisaBudgetMicros } };
}

export type LockedReminderUpdateError = "not_found" | "forbidden" | "instruction_required";

export class LockedReminderUpdateRejection extends Error {
  readonly code: LockedReminderUpdateError;
  constructor(code: LockedReminderUpdateError) {
    super(code);
    this.code = code;
  }
}

/**
 * Re-verify visibility, ownership, pause-only permission, and org->personal instruction confirmation
 * after locking the task. Hold the member's role stable through the edit or cancellation.
 */
export async function assertLockedReminderUpdateAllowed(
  tx: Database,
  actor: ReminderActor,
  locked: Pick<ReminderRow, "organizationId" | "executionMode" | "visibility" | "createdByUserId"> & { chatId?: string | null },
  patch: ReminderUpdate = {},
) {
  if (locked.organizationId !== actor.organizationId || locked.executionMode !== "turn") {
    throw new LockedReminderUpdateRejection("not_found");
  }
  if (actor.userId !== null) {
    const [member] = await tx.select({ role: tables.member.role }).from(tables.member).where(and(
      eq(tables.member.organizationId, actor.organizationId), eq(tables.member.userId, actor.userId),
    )).for("share");
    if (!member) throw new LockedReminderUpdateRejection("not_found");
    actor = { ...actor, role: member.role };
  }
  const visible = locked.visibility === "org"
    || isOwnedBy(actor, locked.createdByUserId)
    || (locked.createdByUserId === null && actor.role === "admin");
  if (!visible) throw new LockedReminderUpdateRejection("not_found");
  const pauseOnly = locked.visibility === "org" && patch.status === "paused"
    && Object.entries(patch).every(([key, value]) => key === "status" || value === undefined);
  if ((!pauseOnly || actor.userId === null) && !canManageReminder(actor, locked)) {
    throw new LockedReminderUpdateRejection("forbidden");
  }
  if (patch.visibility !== undefined && patch.visibility !== locked.visibility) {
    if (!isOwnedBy(actor, locked.createdByUserId)) {
      throw new LockedReminderUpdateRejection("forbidden");
    }
    if (locked.visibility === "org" && patch.visibility === "personal" && patch.instruction === undefined) {
      throw new LockedReminderUpdateRejection("instruction_required");
    }
  }
}

export async function runReminderNow(actor: ReminderActor, existing: ManagedReminder | null) {
  if (!existing) return { ok: false as const, error: "not_found" as const };
  return transaction(async (tx) => {
    // Wait for edits first, then evaluate both reuse and insertion against current permissions.
    await tx.execute(sql`
      SELECT id FROM reminder WHERE id = ${existing.id} FOR NO KEY UPDATE
    `);
    const requester = actor.userId === null ? actor : await tx.query.member.findFirst({
      where: { organizationId: actor.organizationId, userId: actor.userId },
      columns: { organizationId: true, userId: true, role: true },
    });
    if (!requester) return { ok: false as const, error: "not_found" as const };
    const current = await tx.query.reminder.findFirst({
      where: { id: existing.id, ...visibleReminderWhere(requester) },
      with: { chat: { columns: destinationSelect } },
    });
    if (!current) return { ok: false as const, error: "not_found" as const };
    if (!canManageReminder(requester, current)) return { ok: false as const, error: "forbidden" as const };
    if (isPrivateChatTask(current)) return { ok: false as const, error: "private_chat_task" as const };
    if (current.status !== "active") return { ok: false as const, error: "not_runnable" as const };
    const channelError = await reminderChannelError({
      organizationId: actor.organizationId, creatorUserId: current.createdByUserId, chatId: current.chatId,
    }, tx);
    if (channelError) return { ok: false as const, error: channelError };
    const now = Date.now();
    const recent = new Date(now - 60_000);
    const prior = await tx.query.reminderOccurrence
      .findFirst({
        where: {
          reminderId: existing.id,
          trigger: "manual",
          OR: [{ status: "pending" }, { createdAt: { gte: recent } }, { executedAt: { gte: recent } }],
        },
        orderBy: { scheduledAt: "desc" },
      })
      .then((row) => row ?? null);
    if (prior) {
      const messages = prior.messageId ? await tx.query.message.findMany({
        where: { turnId: prior.messageId },
        orderBy: { seq: "asc" },
        columns: { role: true, status: true, error: true, parts: true },
      }) : [];
      const turn = messages.length ? summarizeTurn(messages.map((row) => ({ ...row, parts: readParts(row.parts) }))) : null;
      const { status } = runOf(prior, turn, current.executionMode);
      return { ok: true as const, occurrenceId: prior.id, deferred: prior.status === "pending", reused: true, status };
    }
    // Scheduled slots land on a minute boundary, so keep a manual run separate even at that instant.
    const scheduledAt = new Date(now % 60_000 === 0 ? now - 1 : now);
    const occurrence = await tx
      .insert(tables.reminderOccurrence)
      .values({ reminderId: existing.id, scheduledAt, trigger: "manual", triggeredByUserId: actor.userId })
      .returning()
      .then(([row]) => requireRow(row));
    return { ok: true as const, occurrenceId: occurrence.id, deferred: true, reused: false, status: "pending" as const };
  });
}
