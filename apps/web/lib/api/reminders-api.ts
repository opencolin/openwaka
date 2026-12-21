import {
  POST_MESSAGE_TOOL,
  SEND_FILE_TOOL,
  createReminder,
  db,
  effectiveContextMode,
  ensureChat,
  isCurrentImessageLink,
  isToolPart,
  memberTimeZone,
  minIntervalMinutesForEnv,
  parseScheduleInput,
  readImessageSettings,
  readParts,
  replyTextOf,
  requireRow,
  runOf,
  scheduleFromColumns,
  scheduleToInput,
  summarizeTurn,
  tables,
  telegramThreadId,
  toolNameOf,
  type MessagePart,
  type RunStatus,
  type ScheduledTaskOutcome,
  webThreadId,
} from "@waka/db";
import { onceAtInZone, parseLocalDateTime, wallToInstant } from "@waka/db/reminder-schedule";
import { sql } from "drizzle-orm";
import { captureProductEvent } from "../analytics/product-server";
import { cancelTrackedReminder, captureReminderCreated, editTrackedReminder } from "../reminder-analytics";
import { aisaTurnLimitMicros } from "../aisa-limit";
import { telegramBotToken } from "../telegram-bot";
import type { OrgActor } from "./org-context";
import {
  asScheduleInput, assertLockedReminderUpdateAllowed, asVisibility, canManageReminder, contextModeFor, destinationSelect,
  INSTRUCTION_MAX, isOwnedBy, isPrivateChatTask, LockedReminderUpdateRejection, parseAisaBudgetMicros, prepareReminderUpdate,
  reminderChannelError, resolveTargetChat, runReminderNow, textField, TITLE_MAX, visibleReminderWhere, type ChatTypeRef,
  type ReminderUpdate,
} from "@waka/db/reminder-management";

export { isPrivateChatTask } from "@waka/db/reminder-management";

export type ReminderRunRecency = {
  id: string;
  executedAt?: Date | string | null;
  finishedAt?: Date | string | null;
  createdAt?: Date | string | null;
};

function recencyMillis(value: Date | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

/**
 * Order by actual execution time: occurrence.executedAt, then finishedAt, then createdAt.
 * Break ties by descending ID. Ordering by scheduledAt could put an earlier result first.
 */
function compareReminderRunsByRecency(a: ReminderRunRecency, b: ReminderRunRecency): number {
  const aTime = recencyMillis(a.executedAt) ?? recencyMillis(a.finishedAt) ?? recencyMillis(a.createdAt) ?? 0;
  const bTime = recencyMillis(b.executedAt) ?? recencyMillis(b.finishedAt) ?? recencyMillis(b.createdAt) ?? 0;
  if (aTime !== bTime) return bTime - aTime;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

export function orderReminderRunsByRecency<T extends ReminderRunRecency>(runs: T[]): T[] {
  return [...runs].sort(compareReminderRunsByRecency);
}

/**
 * Filter these tasks with visibleReminderWhere, as /reminders does.
 * The chat page uses the same filter to decide whether to show the task name and instruction for a scheduled turn.
 */
export async function visibleReminderIds(actor: OrgActor, ids: Iterable<string | null | undefined>): Promise<Set<string>> {
  const unique = [...new Set([...ids].filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Set();
  const rows = await db.query.reminder.findMany({ where: { ...visibleReminderWhere(actor), id: { in: unique } }, columns: { id: true } });
  return new Set(rows.map((row) => row.id));
}

/** Load the target chat and creator with the task. */
const withRelations = (organizationId: string) => ({
  chat: { columns: destinationSelect },
  createdBy: { columns: { id: true, image: true, name: true } },
}) as const;

/** Person shown in lists and run history. */
type PersonView = { id: string; name: string; image: string | null };

function personView(user: { id: string; name: string; image: string | null } | null | undefined): PersonView | null {
  return user ? { id: user.id, name: user.name, image: user.image } : null;
}

/** Limit both the number of sent message bodies per run and the length of each body. */
const RUN_TEXT_LIMIT = 6;
const RUN_TEXT_CHARS = 1000;
/** Number of recent runs to include for each task in the list. */
const REMINDER_RUNS_SHOWN = 10;

export type ReminderRunView = {
  id: string;
  /** One-based run number in occurrence insertion order, including missed and skipped runs. */
  number: number;
  /** schedule marks a scheduled slot. manual means someone clicked Run now. */
  trigger: "schedule" | "manual";
  /** User who clicked Run now, or null for scheduled runs and deleted users. */
  triggeredBy: PersonView | null;
  /** Milliseconds from the start of the turn to the end of the last segment. Null for unstarted, running or unknown outcomes. */
  durationMs: number | null;
  /** One of RUN_STATUSES in @waka/db/turn-outcome, which says what each value means. */
  status: RunStatus;
  taskOutcome?: ScheduledTaskOutcome;
  reason: string | null;
  channel: string | null;
  runAt: string;
  createdAt: string;
  /** Message bodies confirmed sent in this turn (post_message reached output-available). */
  messages: string[];
  /** Names of files confirmed sent in this turn. */
  files: string[];
};

type TurnRow = { role: string; status: string | null; error: string | null; parts: MessagePart[] };

/** Measure duration from anchor insertion to the end of the last segment. An unfinished or unknown segment has no end time. */
export function turnDurationMs(rows: ReadonlyArray<{ role: string; createdAt: Date; finishedAt: Date | null }>): number | null {
  const anchor = rows[0];
  const last = rows.filter((row) => row.role === "assistant").at(-1);
  if (!anchor || !last?.finishedAt) return null;
  return Math.max(0, last.finishedAt.getTime() - anchor.createdAt.getTime());
}

/**
 * The message texts and file names a run confirmed sent, for the run row. Only that: the run's status and reason come
 * from runOf and summarizeTurn.
 */
export function turnSentContent(rows: ReadonlyArray<{ role: string; parts: readonly MessagePart[] }>): { messages: string[]; files: string[] } {
  const messages: string[] = [];
  const files: string[] = [];
  for (const row of rows) {
    if (row.role !== "assistant") continue;
    for (const part of row.parts) {
      if (!isToolPart(part) || part.state !== "output-available") continue;
      const name = toolNameOf(part);
      if (name !== POST_MESSAGE_TOOL && name !== SEND_FILE_TOOL) continue;
      if (name === POST_MESSAGE_TOOL) {
        const text = replyTextOf(part.input);
        if (text && messages.length < RUN_TEXT_LIMIT) messages.push(Array.from(text).slice(0, RUN_TEXT_CHARS).join(""));
      } else {
        const output = part.output && typeof part.output === "object" ? (part.output as Record<string, unknown>) : {};
        const filename = typeof output.filename === "string" ? output.filename : "file";
        files.push(filename);
      }
    }
  }
  return { messages, files };
}

/**
 * Return each task's total run count and latest runs by actual execution time, newest first. Use the turn if the
 * occurrence links to a trigger message.
 * Otherwise use the occurrence: pre-start failures and abandoned runs are failed with occurrence.error, slots
 * missed during scheduler downtime are missed, and runs waiting for the chat lock are pending.
 * Callers must select tasks with visibleReminderWhere first. For private chats, return only status and reason,
 * omitting message bodies and filenames.
 */
async function loadReminderRuns(
  rows: Array<{ id: string } & ChatTypeRef>,
  limit = REMINDER_RUNS_SHOWN,
  selectedRunId: string | null = null,
): Promise<{ runs: Map<string, ReminderRunView[]>; totals: Map<string, number> }> {
  const result = new Map<string, ReminderRunView[]>();
  const totals = new Map<string, number>();
  if (rows.length === 0) return { runs: result, totals };
  const ids = rows.map((row) => row.id);
  // Include the selected occurrence even when newer scheduled slots have pushed it outside the history window.
  // Number occurrences in insertion order (createdAt, id). Occurrences are retained, so their numbers stay stable.
  const picked = await db.execute<{ id: string; number: bigint; total: bigint }>(sql`
    SELECT id, number, total FROM (
      SELECT id,
        row_number() OVER (PARTITION BY "reminderId" ORDER BY "createdAt", id) AS number,
        count(*) OVER (PARTITION BY "reminderId") AS total,
        row_number() OVER (
          PARTITION BY "reminderId"
          ORDER BY COALESCE("executedAt", "scheduledAt") DESC, id DESC
        ) AS rn
      FROM reminder_occurrence
      WHERE "reminderId" = ANY(${sql.param(ids)}::text[])
    ) ranked
    WHERE rn <= ${limit} OR id = ${selectedRunId}
  `, "objects");
  const numberOf = new Map(picked.map((row) => [row.id, Number(row.number)]));
  const occurrences = picked.length
    ? await db.query.reminderOccurrence.findMany({
      where: { id: { in: picked.map((row) => row.id) } },
      with: {
        triggeredBy: { columns: { id: true, image: true, name: true } },
        reminder: { columns: { executionMode: true } },
      },
    })
    : [];
  for (const row of picked) {
    const occurrence = occurrences.find((item) => item.id === row.id);
    if (occurrence) totals.set(occurrence.reminderId, Number(row.total));
  }
  const turnIds = occurrences.flatMap((row) => (row.messageId ? [row.messageId] : []));
  const turnRows = turnIds.length
    ? await db.query.message.findMany({
      where: { turnId: { in: turnIds } },
      orderBy: { seq: "asc" },
      columns: {
        turnId: true,
        role: true,
        status: true,
        error: true,
        parts: true,
        createdAt: true,
        finishedAt: true,
      },
      with: { chat: { columns: { platform: true } } },
    })
    : [];
  const byTurn = new Map<
    string,
    { platform: string; rows: TurnRow[]; times: Array<{ role: string; createdAt: Date; finishedAt: Date | null }> }
  >();
  for (const row of turnRows) {
    const entry = byTurn.get(row.turnId) ?? {
      platform: row.chat.platform,
      rows: [],
      times: [],
    };
    entry.rows.push({ role: row.role, status: row.status, error: row.error, parts: readParts(row.parts) });
    entry.times.push({ role: row.role, createdAt: row.createdAt, finishedAt: row.finishedAt });
    byTurn.set(row.turnId, entry);
  }
  const destinations = new Map(rows.map((row) => [row.id, reminderChannel(row.chat?.platform)]));
  const privateChat = new Set(rows.filter(isPrivateChatTask).map((row) => row.id));
  const listed = new Map<string, Array<{ view: ReminderRunView; recency: ReminderRunRecency }>>();
  for (const occurrence of occurrences) {
    const turn = occurrence.messageId ? byTurn.get(occurrence.messageId) : undefined;
    // The shared rule (turn-outcome.ts): the occurrence until its turn starts, then the turn's outcome.
    const { status, reason, taskOutcome } = runOf(occurrence, turn ? summarizeTurn(turn.rows) : null, occurrence.reminder.executionMode);
    let messages: string[] = [];
    let files: string[] = [];
    let durationMs: number | null = null;
    if (turn) {
      if (occurrence.reminder.executionMode !== "memory" && !privateChat.has(occurrence.reminderId)) ({ messages, files } = turnSentContent(turn.rows));
      if (status !== "running" && status !== "unknown") durationMs = turnDurationMs(turn.times);
    }
    const runAt = (occurrence.executedAt ?? occurrence.scheduledAt).toISOString();
    const view: ReminderRunView = {
      id: occurrence.id,
      number: numberOf.get(occurrence.id) ?? 0,
      trigger: occurrence.trigger === "manual" ? "manual" : "schedule",
      triggeredBy: personView(occurrence.triggeredBy),
      durationMs,
      status,
      taskOutcome,
      reason,
      channel: turn?.platform ?? destinations.get(occurrence.reminderId) ?? "whatsapp",
      runAt,
      createdAt: runAt,
      messages,
      files,
    };
    const list = listed.get(occurrence.reminderId) ?? [];
    list.push({
      view,
      recency: {
        id: occurrence.id,
        executedAt: occurrence.status === "missed" ? occurrence.scheduledAt : (occurrence.executedAt ?? occurrence.scheduledAt),
        createdAt: occurrence.createdAt,
      },
    });
    listed.set(occurrence.reminderId, list);
  }
  for (const [reminderId, list] of listed) {
    result.set(reminderId, [...list].sort((a, b) => compareReminderRunsByRecency(a.recency, b.recency)).map((item) => item.view));
  }
  return { runs: result, totals };
}

function reminderChannel(platform: string | undefined) {
  return platform === "slack" || platform === "telegram" || platform === "imessage" || platform === "web" ? platform : "whatsapp";
}

type ReminderRecord = typeof tables.reminder.$inferSelect & {
  chat: { platform: string; chatType: string; channelId: string; threadRootId: string } | null;
  createdBy: { id: string; name: string; image: string | null } | null;
};

/** API representation of a task. The schedule matches the write format so the form can send it back directly. */
function toReminderView(actor: OrgActor, row: ReminderRecord, runs: ReminderRunView[] = [], runCount = runs.length) {
  const schedule = scheduleFromColumns(row);
  return {
    id: row.id,
    title: row.title,
    instruction: row.instruction,
    status: row.status,
    schedule: schedule ? scheduleToInput(schedule) : null,
    timeZone: row.timeZone,
    channel: reminderChannel(row.chat?.platform),
    /** The task's target chat; empty for the creator's own conversation. */
    chatId: row.chatId,
    chatType: row.chat?.chatType ?? null,
    /** org is visible to the whole team. personal is visible only to the creator, or only to admins when there is no creator. */
    visibility: row.visibility === "org" ? ("org" as const) : ("personal" as const),
    /** conversation: runs continue the destination chat's session. task: each run starts a fresh session. */
    contextMode: effectiveContextMode(row),
    /** Optional per-run AIsa data spend cap in micro-USD. null keeps the default automatic limits. */
    aisaBudgetMicros: row.aisaBudgetMicros ?? null,
    createdBy: personView(row.createdBy),
    /** Whether the current user created this task. */
    mine: isOwnedBy(actor, row.createdByUserId),
    /** The creator and admins manage visible tasks. Members can also pause an active team task. */
    canManage: canManageReminder(actor, row),
    nextRunAt: row.nextRunAt ? row.nextRunAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    runCount,
    runs,
  };
}

/** How many finished (cancelled or completed) tasks the list returns, newest first. */
export const REMINDER_LIST_FINISHED = 100;

/**
 * Every unfinished (active or paused) task, which the scheduler may still run, plus the newest finished ones.
 * `hasMore`: older finished tasks were left out.
 */
export async function listRemindersForOrg(actor: OrgActor) {
  const unfinished = ["active", "paused"];
  const query = { with: withRelations(actor.organizationId), orderBy: { createdAt: "desc" as const } };
  const [open, finished] = await Promise.all([
    db.query.reminder.findMany({ ...query, where: { ...visibleReminderWhere(actor), status: { in: unfinished } } }),
    db.query.reminder.findMany({ ...query, where: { ...visibleReminderWhere(actor), status: { notIn: unfinished } }, limit: REMINDER_LIST_FINISHED + 1 }),
  ]);
  const hasMore = finished.length > REMINDER_LIST_FINISHED;
  const rows = [...open, ...finished.slice(0, REMINDER_LIST_FINISHED)].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const { runs, totals } = await loadReminderRuns(rows);
  const items = rows.map((row) => toReminderView(actor, row, runs.get(row.id) ?? [], totals.get(row.id) ?? 0));
  const targets: Array<{ platform: "web" | "whatsapp" | ChatAppTarget }> = [{ platform: "web" }];
  const [whatsappError, chatApps] = await Promise.all([
    reminderChannelError({ organizationId: actor.organizationId, creatorUserId: actor.userId, chatId: null }),
    ownChatAppChats(actor),
  ]);
  if (!whatsappError) targets.push({ platform: "whatsapp" });
  for (const platform of ["telegram", "imessage"] as const) if (chatApps[platform]) targets.push({ platform });
  return {
    items,
    empty: items.length === 0,
    hasMore,
    targets,
    aisaEnabled: Boolean(process.env.AISA_API_KEY?.trim()),
    aisaTurnLimitMicros: aisaTurnLimitMicros(),
    minIntervalMinutes: minIntervalMinutesForEnv(),
  };
}

/** Number of recent runs included in each detail response. */
const REMINDER_DETAIL_RUNS = 50;

/** Return the task with its latest 50 runs, the selected run, and total run count, or null if it is not visible. */
export async function getReminderDetailForOrg(actor: OrgActor, reminderId: string, selectedRunId: string | null = null) {
  const row = await getReminderForOrg(actor, reminderId);
  if (!row) return null;
  const { runs, totals } = await loadReminderRuns([row], REMINDER_DETAIL_RUNS, selectedRunId);
  return toReminderView(actor, row, runs.get(row.id) ?? [], totals.get(row.id) ?? 0);
}

type ChatAppTarget = "telegram" | "imessage";

/**
 * The creator's own private Telegram and iMessage chats, as the reminder tool records them when the task is made in that
 * chat, while the app is set up and the account is linked. Delivery checks the link again on every run.
 */
async function ownChatAppChats(actor: OrgActor) {
  const member = await db.query.member.findFirst({
    where: { organizationId: actor.organizationId, userId: actor.userId },
    columns: { id: true },
    with: { telegramBinding: { columns: { telegramUserId: true, boundAt: true } }, imessageBinding: { columns: { handle: true, line: true, threadId: true } } },
  });
  const telegramUserId = member?.telegramBinding?.boundAt ? member.telegramBinding.telegramUserId : null;
  const imessage = member?.imessageBinding;
  const imessageThreadId = imessage?.threadId && isCurrentImessageLink(imessage, readImessageSettings()?.line ?? null) ? imessage.threadId : null;
  return {
    memberId: member?.id ?? null,
    telegram: telegramUserId && telegramBotToken() ? telegramThreadId(telegramUserId) : null,
    imessage: imessageThreadId,
  };
}

/** Default to org for a target chat or personal for delivery to the creator's own private chat. */
export function defaultVisibility(chatId: string | null): "org" | "personal" {
  return chatId ? "org" : "personal";
}

/**
 * Console creation targets the creator's own web chat or linked WhatsApp, Telegram or iMessage conversation.
 * The creator's time zone (theirs, else the team's, else UTC) is captured on the task.
 */
export async function createReminderForOrg(
  actor: OrgActor,
  body: { entryPoint?: unknown; setupTemplate?: unknown; title?: unknown; instruction?: unknown; schedule?: unknown; chatId?: unknown; platform?: unknown; visibility?: unknown; contextMode?: unknown; aisaBudgetMicros?: unknown },
  now = new Date(),
) {
  const title = textField(body.title, TITLE_MAX);
  if (!title) return { ok: false as const, error: "title_required" as const };
  const instruction = textField(body.instruction, INSTRUCTION_MAX);
  if (!instruction) return { ok: false as const, error: "instruction_required" as const };
  let timeZone = await memberTimeZone(actor.organizationId, actor.userId);
  let schedule = asScheduleInput(body.schedule);
  if (schedule.kind === "once" && typeof schedule.at === "string" && schedule.at.endsWith("Z")) {
    const utc = parseLocalDateTime(schedule.at.slice(0, -1));
    if (!utc) return { ok: false as const, error: "schedule_at_invalid" as const };
    const local = onceAtInZone(wallToInstant(utc, "UTC"), timeZone);
    schedule = { ...schedule, at: local.at };
    timeZone = local.timeZone;
  }
  const parsed = parseScheduleInput(schedule, timeZone, now, {
    minIntervalMinutes: minIntervalMinutesForEnv(),
  });
  if (!parsed.ok) return { ok: false as const, error: parsed.error };
  const target = resolveTargetChat(body.chatId);
  const platforms: unknown[] = ["web", "whatsapp", "telegram", "imessage"];
  if (!target.ok || (body.platform !== undefined && !platforms.includes(body.platform))) {
    return { ok: false as const, error: "target_invalid" as const };
  }
  const visibility = body.visibility === undefined ? defaultVisibility(target.chatId) : asVisibility(body.visibility);
  if (!visibility) return { ok: false as const, error: "visibility_invalid" as const };
  const contextMode = contextModeFor(body.contextMode, visibility);
  if (!contextMode.ok) return { ok: false as const, error: "context_mode_invalid" as const };
  const aisaBudget = parseAisaBudgetMicros(body.aisaBudgetMicros);
  if (!aisaBudget.ok) return { ok: false as const, error: aisaBudget.error };
  let chatId: string | null = target.chatId;
  if (body.platform === "web") {
    const member = await db.query.member.findFirst({ where: { organizationId: actor.organizationId, userId: actor.userId }, columns: { id: true } }).then((row) => row ?? null);
    if (!member) return { ok: false as const, error: "channel_not_connected" as const };
    const chat = await ensureChat({
      organizationId: actor.organizationId, platform: "web", channelId: webThreadId(member.id), threadRootId: member.id, chatType: "p2p",
    });
    chatId = chat.id;
  } else if (body.platform === "telegram" || body.platform === "imessage") {
    const own = await ownChatAppChats(actor);
    const channelId = own[body.platform];
    if (!own.memberId || !channelId) return { ok: false as const, error: "channel_not_connected" as const };
    const chat = await ensureChat({
      organizationId: actor.organizationId, platform: body.platform, channelId, threadRootId: own.memberId, chatType: "p2p",
    });
    chatId = chat.id;
  } else {
    const channelError = await reminderChannelError({
      organizationId: actor.organizationId, creatorUserId: actor.userId, chatId,
    });
    if (channelError) return { ok: false as const, error: channelError };
  }
  const reminder = await createReminder({
    organizationId: actor.organizationId,
    createdByUserId: actor.userId,
    chatId,
    visibility,
    contextMode: contextMode.mode,
    aisaBudgetMicros: aisaBudget.value ?? null,
    title,
    instruction,
    timeZone,
    schedule: parsed.schedule,
    now,
  });
  const entry = body.entryPoint;
  const channel = typeof body.platform === "string" ? body.platform : "whatsapp";
  captureReminderCreated(reminder, channel, "web", entry === "form" || entry === "duplicate" || entry === "setup" ? entry : "api");
  const created = await db.query.reminder.findFirst({ where: { id: reminder.id }, with: withRelations(actor.organizationId) }).then(requireRow);
  if (created.kind === "once" && (body.setupTemplate === "default" || body.setupTemplate === "edited")) {
    captureProductEvent("waka_setup_try_started", { userId: actor.userId, orgId: actor.organizationId, key: created.id, at: created.createdAt },
      { channel: reminderChannel(created.chat?.platform), edited: body.setupTemplate === "edited" });
  }
  return { ok: true as const, reminder: toReminderView(actor, created) };
}

async function getReminderForOrg(actor: OrgActor, reminderId: string) {
  return db.query.reminder
    .findFirst({
      where: { id: reminderId, ...visibleReminderWhere(actor) },
      with: withRelations(actor.organizationId),
    })
    .then((row) => row ?? null);
}

/**
 * Update title, instruction, schedule, target (chatId, or null for the creator's own private chat), visibility or
 * pause status. Interpret the schedule in the task's existing time zone.
 * A workspace member may pause a team task. Other edits require its creator or an admin.
 * Only the creator can change visibility. Even admins cannot make someone else's task personal or public.
 * Private chat tasks allow their creator to edit the instruction, while rejecting instruction edits by non-creators
 * and retargeting with private_chat_task. A new target requires a connected channel.
 */
export async function updateReminderForOrg(
  actor: OrgActor,
  reminderId: string,
  body: ReminderUpdate,
  now = new Date(),
) {
  const existing = await getReminderForOrg(actor, reminderId);
  const prepared = await prepareReminderUpdate(actor, existing, body, now);
  if (!prepared.ok) return { ok: false as const, error: prepared.error };
  let updated;
  try {
    updated = await editTrackedReminder(actor, "web", reminderChannel(existing?.chat?.platform), reminderId, prepared.patch, now,
      (locked, tx) => assertLockedReminderUpdateAllowed(tx, actor, locked, prepared.patch));
  } catch (error) {
    if (error instanceof LockedReminderUpdateRejection) {
      return { ok: false as const, error: error.code };
    }
    throw error;
  }
  if (!updated) return { ok: false as const, error: "not_found" as const };
  const reloaded = await getReminderForOrg(actor, updated.id);
  if (!reloaded) return { ok: false as const, error: "not_found" as const };
  return { ok: true as const, reminder: toReminderView(actor, reloaded) };
}

/**
 * Run now inserts a pending manual occurrence with the caller's identity. Eve claims it and runs a turn. The web
 * app calls neither the model nor the messaging service.
 * Only creators and admins can trigger a run. Private chat tasks reject web requests with private_chat_task.
 */
export async function runReminderNowForOrg(actor: OrgActor, reminderId: string) {
  const task = await getReminderForOrg(actor, reminderId);
  const run = await runReminderNow(actor, task);
  if (task && run.ok && !run.reused) {
    captureProductEvent("waka_scheduled_run_requested", {
      userId: actor.userId, orgId: actor.organizationId, key: run.occurrenceId,
    }, { channel: reminderChannel(task.chat?.platform), trigger: "manual", context_mode: effectiveContextMode(task) });
  }
  return run;
}

/** Only the creator or an admin can cancel. Cancellation is final and retains the task and its run history. */
export async function cancelReminderForOrg(actor: OrgActor, reminderId: string) {
  const existing = await getReminderForOrg(actor, reminderId);
  if (!existing) return { ok: false as const, error: "not_found" as const };
  if (!canManageReminder(actor, existing)) return { ok: false as const, error: "forbidden" as const };
  let cancelled;
  try {
    cancelled = await cancelTrackedReminder(actor, "web", reminderChannel(existing.chat?.platform), reminderId, existing.visibility);
  } catch (error) {
    if (error instanceof LockedReminderUpdateRejection) return { ok: false as const, error: error.code };
    throw error;
  }
  const reloaded = cancelled && await getReminderForOrg(actor, reminderId);
  if (!reloaded) return { ok: false as const, error: "not_found" as const };
  return { ok: true as const, reminder: toReminderView(actor, reloaded) };
}
