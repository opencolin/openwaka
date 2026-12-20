import { rejectedApproval } from "../lib/product-events";
import {
  createReminder,
  db,
  describeInstant,
  effectiveContextMode,
  ensureChat,
  localNow,
  MIN_INTERVAL_MINUTES,
  minIntervalMinutesForEnv,
  onceInstant,
  parseScheduleInput,
  requireRow,
  resolveTimeZone,
  scheduleFromColumns,
  scheduleToInput,
  tables,
  transaction,
  type Database,
} from "@waka/db";
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  assertLockedReminderUpdateAllowed, canManageReminder, contextModeFor, destinationSelect, INSTRUCTION_MAX,
  LockedReminderUpdateRejection, parseAisaBudgetMicros, prepareReminderUpdate, textField, TITLE_MAX, visibleReminderWhere, type ReminderActor,
} from "@waka/db/reminder-management";
import { nextSlotAfter, type Schedule } from "@waka/db/reminder-schedule";
import { calls } from "eve/events";
import { defineDynamic, defineTool, type DynamicContext, type DynamicToolSet } from "eve/tools";
import { z } from "zod";

import { aisaTurnLimitMicros } from "../../lib/aisa-limit";
import { cancelTrackedReminder, captureReminderCreated, editTrackedReminder } from "../../lib/reminder-analytics";
import { inferApprovalLocale } from "../../lib/approval-copy";
import { formatAisaUsd, latestTurnAisaQuote, type LatestAisaQuote } from "./aisa";
import { chatAudience, requireTeamAudience, turnChatAudience } from "../lib/chat-audience";
import { memberPreferences } from "../lib/member-preferences";
import { reminderChannelNames, reminderChatOf } from "../lib/identity";
import { checkSlackScheduledMember } from "../lib/slack-auth";
import { currentImessageLink } from "../lib/imessage-auth";
import { currentTelegramLink } from "../lib/telegram-auth";
import { checkScheduledRecipient } from "../lib/whatsapp-auth";
import { verifiedExternalSlackRoom, sameInteractiveRequester, isExternalSlackSender, memberScope, parseToolInput, requireMember, type MemberAuth } from "../lib/tool-support";

const scheduleQuestion = {
  en: (title: string) => `Schedule ${title}?`,
  zh: (title: string) => `安排「${title}」吗？`,
  "pt-BR": (title: string) => `Agendar “${title}”?`,
  de: (title: string) => `„${title}“ planen?`,
};

const updateQuestion = {
  en: (title: string) => `Update ${title}?`,
  zh: (title: string) => `更新「${title}」吗？`,
  "pt-BR": (title: string) => `Atualizar “${title}”?`,
  de: (title: string) => `„${title}“ aktualisieren?`,
};

const cancelQuestion = {
  en: (title: string) => `Permanently cancel ${title}?`,
  zh: (title: string) => `永久取消「${title}」吗？`,
  "pt-BR": (title: string) => `Cancelar “${title}” permanentemente?`,
  de: (title: string) => `„${title}“ endgültig abbrechen?`,
};

const quotePromptLine = {
  en: (quote: LatestAisaQuote) =>
    quote.mayExceedEstimate
      ? `Latest AIsa quote: ~${formatAisaUsd(quote.totalMicros)} (actual cost may be higher)`
      : `Latest AIsa quote: ${formatAisaUsd(quote.totalMicros)}`,
  zh: (quote: LatestAisaQuote) =>
    quote.mayExceedEstimate
      ? `本次询价：约 ${formatAisaUsd(quote.totalMicros)}（实扣可能更高）`
      : `本次询价：${formatAisaUsd(quote.totalMicros)}`,
  "pt-BR": (quote: LatestAisaQuote) =>
    quote.mayExceedEstimate
      ? `Cotação AIsa atual: ~${formatAisaUsd(quote.totalMicros)} (o custo real pode ser maior)`
      : `Cotação AIsa atual: ${formatAisaUsd(quote.totalMicros)}`,
  de: (quote: LatestAisaQuote) =>
    quote.mayExceedEstimate
      ? `Aktuelle AIsa-Kostenschätzung: ca. ${formatAisaUsd(quote.totalMicros)} (die tatsächlichen Kosten können höher sein)`
      : `Aktuelle AIsa-Kostenschätzung: ${formatAisaUsd(quote.totalMicros)}`,
};

const budgetPromptLine = {
  en: (micros: number) =>
    micros === 0
      ? "AIsa data budget: US$0.00 per run (paid calls blocked)"
      : `AIsa data budget: up to ${formatAisaUsd(micros)} per run`,
  zh: (micros: number) =>
    micros === 0
      ? "AIsa 数据预算：每次 US$0.00（禁止付费调用）"
      : `AIsa 数据预算：每次最多 ${formatAisaUsd(micros)}`,
  "pt-BR": (micros: number) =>
    micros === 0
      ? "Orçamento de dados AIsa: US$0.00 por execução (chamadas pagas bloqueadas)"
      : `Orçamento de dados AIsa: até ${formatAisaUsd(micros)} por execução`,
  de: (micros: number) =>
    micros === 0
      ? "AIsa-Datenbudget: 0,00 US$ pro Ausführung (kostenpflichtige Aufrufe gesperrt)"
      : `AIsa-Datenbudget: bis zu ${formatAisaUsd(micros)} pro Ausführung`,
};

const defaultBudgetPromptLine = {
  en: (limit: string) => `AIsa data budget: default automatic limit (up to ${limit}/run)`,
  zh: (limit: string) => `AIsa 数据预算：默认自动上限（每次运行最多 ${limit}）`,
  "pt-BR": (limit: string) => `Orçamento de dados AIsa: limite automático padrão (até ${limit}/execução)`,
  de: (limit: string) => `AIsa-Datenbudget: automatisches Standardlimit (bis zu ${limit} pro Ausführung)`,
};

const updateVisibilityLine = {
  en: (v: "org" | "personal") => (v === "org" ? "Visibility: team" : "Visibility: personal"),
  zh: (v: "org" | "personal") => (v === "org" ? "可见范围：团队任务" : "可见范围：个人任务"),
  "pt-BR": (v: "org" | "personal") => (v === "org" ? "Visibilidade: equipe" : "Visibilidade: pessoal"),
  de: (v: "org" | "personal") => (v === "org" ? "Sichtbarkeit: Team" : "Sichtbarkeit: persönlich"),
};

const updateResumeLine = {
  en: "Status: active",
  zh: "状态：恢复运行",
  "pt-BR": "Status: ativo",
  de: "Status: aktiv",
};

const updateScheduleLine = {
  en: (summary: string) => `New schedule: ${summary}`,
  zh: (summary: string) => `新计划：${summary}`,
  "pt-BR": (summary: string) => `Novo agendamento: ${summary}`,
  de: (summary: string) => `Neuer Zeitplan: ${summary}`,
};

const onceLabel = {
  en: "Once",
  zh: "单次",
  "pt-BR": "Uma vez",
  de: "Einmalig",
};

const firstRunPrefix = {
  en: "First run: ",
  zh: "首次：",
  "pt-BR": "Primeira execução: ",
  de: "Erste Ausführung: ",
};

const weekdayLabels = {
  zh: ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"],
  "pt-BR": ["", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb.", "dom."],
  de: ["", "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
  en: ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
} as const;

/** Human-readable schedule summary for approval cards (pure Node, mirrors console `describeSchedule`). */
export function formatScheduleSummary(schedule: Schedule, locale: "en" | "zh" | "pt-BR" | "de"): string {
  const zh = locale === "zh";
  if (schedule.kind === "once") {
    const at = schedule.at.replace("T", " ");
    return zh ? `${at} 一次` : locale === "pt-BR" ? `Uma vez em ${at}` : locale === "de" ? `Einmalig am ${at}` : `Once at ${at}`;
  }
  if (schedule.kind === "interval") {
    const every = schedule.everyMinutes;
    if (locale === "de") {
      if (every === 60) return "Stündlich";
      return every % 60 === 0 ? `Alle ${every / 60} Std.` : `Alle ${every} Min.`;
    }
    const span = every % 60 === 0 ? (zh ? `${every / 60} 小时` : `${every / 60}h`) : zh ? `${every} 分钟` : `${every} min`;
    return zh ? `每 ${span}` : locale === "pt-BR" ? `A cada ${span}` : `Every ${span}`;
  }
  const hhmm = `${String(Math.floor(schedule.minuteOfDay / 60)).padStart(2, "0")}:${String(schedule.minuteOfDay % 60).padStart(2, "0")}`;
  if (schedule.kind === "monthly") {
    return zh
      ? `每月 ${schedule.dayOfMonth} 日 ${hhmm}`
      : locale === "pt-BR"
        ? `Todo mês no dia ${schedule.dayOfMonth} às ${hhmm}`
        : locale === "de"
          ? `Monatlich am ${schedule.dayOfMonth}. um ${hhmm} Uhr`
          : `Monthly on day ${schedule.dayOfMonth} ${hhmm}`;
  }
  const sorted = [...schedule.weekdays].sort((a, b) => a - b);
  const key = sorted.join(",");
  if (key === "1,2,3,4,5,6,7") {
    return zh ? `每天 ${hhmm}` : locale === "pt-BR" ? `Todos os dias às ${hhmm}` : locale === "de" ? `Täglich um ${hhmm} Uhr` : `Every day ${hhmm}`;
  }
  if (key === "1,2,3,4,5") {
    return zh ? `每个工作日 ${hhmm}` : locale === "pt-BR" ? `De segunda a sexta às ${hhmm}` : locale === "de" ? `Montag bis Freitag um ${hhmm} Uhr` : `Every weekday ${hhmm}`;
  }
  const days = sorted.map((day) => weekdayLabels[locale][day] ?? "").filter(Boolean).join(zh ? "、" : ", ");
  return zh ? `每${days} ${hhmm}` : locale === "pt-BR" ? `Toda semana: ${days} às ${hhmm}` : locale === "de" ? `Wöchentlich: ${days} um ${hhmm} Uhr` : `Every ${days} ${hhmm}`;
}

function formatScheduleTiming(
  schedule: Schedule,
  nextRunAt: Date | null,
  timeZone: string,
  promptLocale: "en" | "zh" | "pt-BR" | "de",
): string {
  if (!nextRunAt) return formatScheduleSummary(schedule, promptLocale);
  const when = new Intl.DateTimeFormat(promptLocale, {
    weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", timeZone,
  }).format(nextRunAt);
  return schedule.kind === "once"
    ? `${onceLabel[promptLocale]} · ${when} (${timeZone})`
    : `${formatScheduleSummary(schedule, promptLocale)} · ${firstRunPrefix[promptLocale]}${when} (${timeZone})`;
}

function timingSchema(minInterval: number) {
  return {
    kind: z.enum(["once", "weekly", "monthly", "interval"]),
    at: z.string().optional(),
    time: z.string().optional(),
    weekdays: z.array(z.number().int().min(1).max(7)).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
    everyMinutes: z.number().int().min(minInterval).optional(),
  };
}
const visibility = z.enum(["personal", "org"]);
const contextMode = z.enum(["conversation", "task"]);
const aisaBudgetUsd = z.number().finite().min(0);
function newTaskSchema(minInterval: number) {
  return z.object({
    ...timingSchema(minInterval),
    title: z.string(),
    instruction: z.string(),
    visibility: visibility.optional(),
    contextMode: contextMode.optional(),
    aisaBudgetUsd: aisaBudgetUsd.optional(),
  }).strict();
}
type NewTaskInput = z.infer<ReturnType<typeof newTaskSchema>>;
const taskId = z.object({ id: z.string().trim().min(1) }).strict();
function updateTaskSchema(minInterval: number) {
  return taskId.extend({
    title: z.string().optional(),
    instruction: z.string().optional(),
    status: z.enum(["paused", "active"]).optional(),
    visibility: visibility.optional(),
    contextMode: contextMode.optional(),
    schedule: z.object(timingSchema(minInterval)).strict().optional(),
    aisaBudgetUsd: aisaBudgetUsd.nullable().optional(),
  });
}
const reschedule = taskId.extend({ schedule: z.object(timingSchema(MIN_INTERVAL_MINUTES)).strict() }).strict();

function intervalFloorError(minInterval: number): string {
  const hobbyNote = minInterval > MIN_INTERVAL_MINUTES ? " (this Vercel Hobby deployment polls every 15 minutes)" : "";
  return `everyMinutes must be at least ${minInterval}${hobbyNote}.`;
}

function usdToBudgetMicros(value: number | null | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const parsed = parseAisaBudgetMicros(Math.round(value * 1_000_000));
  if (!parsed.ok) throw new Error("aisaBudgetUsd must be a non-negative number.");
  return parsed.value;
}

function sameMemberResponder({ request, response }: {
  request: { principal?: MemberAuth["current"] };
  response: { principal: MemberAuth["current"] };
}) {
  if (sameInteractiveRequester(request.principal, response.principal)) {
    return { status: "allowed" as const };
  }
  rejectedApproval(response.principal, "wrong_requester");
  return { status: "rejected" as const, reason: "Only the person who requested this scheduled task change can answer." };
}

const UPDATE_APPROVAL_REQUIRED =
  "Updating a scheduled task's instruction, schedule, visibility, active status, or raising its AIsa data budget requires the user's approval.";

function budgetIncreased(existingMicros: number | null, nextMicros: number | null): boolean {
  if (existingMicros === nextMicros) return false;
  // 0 blocks paid AIsa calls; null restores default automatic paid spending (aisaTurnLimitMicros per run).
  if (existingMicros === 0) return nextMicros !== 0;
  // Replacing the default with any positive explicit cap always asks, even one below the default.
  if (existingMicros === null) return nextMicros !== null && nextMicros > 0;
  // Moving from an explicit cap below the default back to null raises the per-run ceiling.
  if (nextMicros === null) return existingMicros < aisaTurnLimitMicros();
  return nextMicros > existingMicros;
}

/**
 * Updating a task in chat requires explicit user approval whenever paid AIsa spending authority
 * is added or raised (including clearing an explicit positive budget to default `null` on a one-off
 * task, which re-enables self-rescheduling), or when instruction, schedule, visibility, or active
 * status (resume) changes. Safe edits (pausing, renaming, lowering budget on non-self-reschedulable
 * tasks, or switching contextMode alone) run without asking.
 */
function needsUpdateApproval(
  existing: { aisaBudgetMicros: number | null; status: string; visibility: string; kind: string },
  patch: {
    aisaBudgetMicros?: number | null;
    instruction?: string;
    schedule?: unknown;
    status?: "active" | "paused";
    visibility?: "org" | "personal";
  },
): boolean {
  const effectiveBudget = patch.aisaBudgetMicros !== undefined ? patch.aisaBudgetMicros : existing.aisaBudgetMicros;
  if (budgetIncreased(existing.aisaBudgetMicros, effectiveBudget)) return true;
  if (existing.kind === "once" && hasExplicitPositiveBudget(existing) && effectiveBudget === null) return true;
  if (patch.instruction !== undefined) return true;
  if (patch.visibility !== undefined && patch.visibility !== existing.visibility) return true;
  if (patch.schedule !== undefined) return true;
  if (patch.status === "active" && existing.status !== "active") return true;
  return false;
}
const related = { chat: { columns: destinationSelect }, createdBy: { columns: { name: true } } } as const;
type Task = Awaited<ReturnType<typeof lookup>>;

const PERSONAL_TASK_DIRECT_CHAT_ERROR = 'Personal tasks require a direct chat. Use visibility "org" for a team task in a shared Slack channel.';

const PREVIEW_REQUIRES_MEMBER = "New posts require DM preview. Ask a workspace member to create this task or an admin to enable auto-send for new posts.";

async function reminderActor(auth: MemberAuth, visibility?: "org" | "personal", creating = false) {
  const scope = memberScope(auth);
  const attrs = auth.current?.attributes;
  const destination = reminderChatOf(auth.current);
  if (!scope || !destination || attrs?.scheduledOccurrenceId) throw new Error("A linked member's chat is required to manage reminders.");
  if (isExternalSlackSender(auth)) {
    const verified = await verifiedExternalSlackRoom(auth);
    if (!verified || destination.platform !== "slack") throw new Error("External Slack access is no longer available.");
    if (visibility === "personal") throw new Error(PERSONAL_TASK_DIRECT_CHAT_ERROR);
    if (creating && verified.policy.newPostsMode !== "auto") throw new Error(PREVIEW_REQUIRES_MEMBER);
    const [team, channel] = verified.room;
    const organizationId = scope.orgId;
    const installation = await db.query.slackConnection.findFirst({
      where: { organizationId, slackTeamId: team }, columns: { id: true },
      with: { organization: { columns: { timeZone: true } } },
    }).then(requireRow);
    // A team-owned destination uses the installation as its root. Reinstalling cannot inherit old tasks.
    const chat = await ensureChat({ ...destination, organizationId, threadRootId: installation.id });
    const chats = await db.query.chat.findMany({
      where: { organizationId, platform: "slack", threadRootId: installation.id, channelId: { like: channel + ":%" } },
      columns: { id: true },
    });
    return { teamOnly: true, organizationId, userId: null, slackChatIds: chats.map(c => c.id),
      timeZone: resolveTimeZone(null, installation.organization.timeZone), chatId: chat.id, installationId: installation.id };
  }
  if (!scope.userId || !scope.memberId) throw new Error("A linked member's chat is required to manage reminders.");
  const audience = await requireTeamAudience(auth);
  if (audience !== "direct" && visibility === "personal") throw new Error(PERSONAL_TASK_DIRECT_CHAT_ERROR);
  switch (destination.platform) {
    case "telegram":
      if (typeof attrs?.telegramUserId !== "string" || !await currentTelegramLink(auth.current, attrs.telegramUserId)) {
        throw new Error("Your Telegram account is no longer linked.");
      }
      break;
    case "imessage":
      if (!await currentImessageLink(auth.current)) throw new Error("Your iMessage number is no longer linked.");
      break;
    case "slack":
      await checkSlackScheduledMember(scope.orgId, scope.userId, scope.memberId);
      break;
    case "whatsapp":
      if (typeof attrs?.waUserId !== "string") throw new Error("A linked member's WhatsApp chat is required to manage reminders.");
      await checkScheduledRecipient({ ...scope, userId: scope.userId, memberId: scope.memberId, waUserId: attrs.waUserId, threadId: destination.channelId });
      break;
  }
  const member = await db.query.member
    .findFirst({
      where: { id: scope.memberId, organizationId: scope.orgId, userId: scope.userId },
      columns: { role: true },
      with: { user: { columns: { timeZone: true } }, organization: { columns: { timeZone: true } } },
    })
    .then(requireRow);
  const chat = await ensureChat({ ...destination, organizationId: scope.orgId, threadRootId: scope.memberId });
  const groupChatIds = destination.platform === "imessage" && destination.chatType === "group"
    ? await db.query.chat.findMany({
      where: { organizationId: scope.orgId, platform: "imessage", chatType: "group", channelId: destination.channelId },
      columns: { id: true },
    }).then((rows) => rows.map((row) => row.id))
    : undefined;
  return {
    teamOnly: audience !== "direct", organizationId: scope.orgId, userId: scope.userId, role: member.role,
    timeZone: resolveTimeZone(member.user.timeZone, member.organization.timeZone), chatId: chat.id, groupChatIds,
  };
}

async function lookup(actor: ReminderActor & { teamOnly?: boolean }, id: string) {
  const row = await db.query.reminder.findFirst({ where: { ...visibleReminderWhere(actor), ...(actor.teamOnly && { visibility: "org" }), id }, with: related }).then((row) => row ?? null);
  if (!row) throw new Error("Scheduled task was not found in this workspace.");
  return row;
}

function view(task: Task) {
  const schedule = scheduleFromColumns(task);
  const platform = task.chat?.platform;
  const destination = platform === "slack"
    ? (task.chat?.chatType === "p2p" || task.chat?.channelId?.startsWith("D") ? "Slack DM" : "Slack thread")
    : platform === "web" ? "creator's Web chat" :
    platform === "imessage" && task.chat?.chatType === "group" ? "iMessage group chat" :
    `creator's ${platform === "telegram" ? reminderChannelNames.telegram : platform === "imessage" ? reminderChannelNames.imessage : reminderChannelNames.whatsapp} chat`;
  return {
    id: task.id, title: task.title, instruction: task.instruction, status: task.status,
    visibility: task.visibility, contextMode: effectiveContextMode(task), timeZone: task.timeZone, creator: task.createdBy?.name ?? null,
    aisaBudgetUsd: task.aisaBudgetMicros === null ? null : task.aisaBudgetMicros / 1_000_000,
    schedule: schedule ? scheduleToInput(schedule) : null,
    nextRunAt: task.nextRunAt ? describeInstant(task.nextRunAt, task.timeZone) : null,
    destination,
  };
}

function createInput(
  input: NewTaskInput,
  timeZone: string,
  now: Date,
  minInterval: number,
  defaultVisibility: "org" | "personal" = "personal",
) {
  const title = textField(input.title, TITLE_MAX);
  const instruction = textField(input.instruction, INSTRUCTION_MAX);
  if (!title || !instruction) throw new Error(`Provide a title up to ${TITLE_MAX} characters and an instruction up to ${INSTRUCTION_MAX} characters.`);
  const visibility = input.visibility ?? defaultVisibility;
  const mode = contextModeFor(input.contextMode, visibility);
  if (!mode.ok) throw new Error("A team task always runs separately each time. Use contextMode task or omit it.");
  const aisaBudgetMicros = usdToBudgetMicros(input.aisaBudgetUsd) ?? null;
  const parsed = parseScheduleInput(input, timeZone, now, { minIntervalMinutes: minInterval });
  if (!parsed.ok) {
    if (parsed.error === "interval_too_short") throw new Error(`Invalid schedule (interval_too_short): ${intervalFloorError(minInterval)}`);
    throw new Error(`Invalid schedule (${parsed.error}). It's ${localNow(now, timeZone)} in ${timeZone}.`);
  }
  return {
    title, instruction, timeZone, schedule: parsed.schedule, nextRunAt: parsed.nextRunAt, visibility,
    contextMode: visibility === "org" ? "task" as const : (mode.mode ?? "conversation"),
    aisaBudgetMicros,
  };
}

/** How far ahead a follow-up may run, and how long a scheduled run may keep moving its own task. */
const FOLLOW_UP_WINDOW_MS = 7 * 24 * 60 * 60_000;
/** Maximum times a one-off personal follow-up may reschedule itself during its own scheduled runs. */
const MAX_SELF_RESCHEDULES = 3;
/** Active one-off personal tasks a member may have before a follow-up needs approval again. */
const FOLLOW_UP_LIMIT = 5;
export const FOLLOW_UP_LIMIT_MESSAGE = "Not saved: the limit of 5 active once tasks without approval was reached. Call schedule_task again and the user will be asked to approve it.";

const updateDescription = () => `Update a task by an id from list_scheduled_tasks. Set status to paused or active to pause or resume. Send the full new schedule when changing timing. It cannot change the delivery channel or move a task to another Slack channel or DM. contextMode switches a personal task between conversation and task; a team task stays task, and making a task a team task switches it to task. Switching a team task to personal requires supplying the full instruction so the user can review and approve it. aisaBudgetUsd sets the per-run AIsa data spend cap in USD (any non-negative amount), or null to return to the default automatic limit (up to ${formatAisaUsd(aisaTurnLimitMicros())}/run); raising or enabling budget, or changing instruction, schedule, visibility, or resuming a task, asks the user to approve. On private-chat or Slack tasks, only the creator can edit instruction; non-creator admins can edit title, schedule, contextMode, aisaBudgetUsd, pause and resume only.`;
const updateScheduledSentence = `In a scheduled run of a personal once task without an explicit positive AIsa budget, it can only move that task to a later time, up to ${MAX_SELF_RESCHEDULES} times within 7 days after the task was created, without asking.`;
const cancelDescription = "Permanently cancel a task by an id from list_scheduled_tasks after the user's approval. Use update_scheduled_task to pause it temporarily.";
const cancelScheduledSentence = "In a scheduled run of a personal task, it can cancel only that task, without asking.";

/** A task the server may save without asking: personal, one-off, due within 7 days, and with no custom AIsa budget. */
function followUpShaped(task: ReturnType<typeof createInput>, now: Date): boolean {
  return task.visibility === "personal" && task.schedule.kind === "once" && task.aisaBudgetMicros === null &&
    task.nextRunAt.getTime() - now.getTime() <= FOLLOW_UP_WINDOW_MS;
}

/**
 * The member's active one-off personal tasks in this team. Tasks saved with approval count too: nothing records how a
 * task was created yet.
 */
function activeOnceTasks(executor: Database, organizationId: string, userId: string) {
  return executor.$count(tables.reminder, and(
    eq(tables.reminder.organizationId, organizationId),
    eq(tables.reminder.createdByUserId, userId),
    eq(tables.reminder.executionMode, "turn"),
    eq(tables.reminder.visibility, "personal"),
    eq(tables.reminder.kind, "once"),
    eq(tables.reminder.status, "active"),
  ));
}

/**
 * The task a scheduled run may manage: the run's own personal task created by the run's member. Team tasks, memory
 * tasks and runs of another member's task get no task tools.
 */
async function scheduledRunTask(auth: MemberAuth) {
  const scope = memberScope(auth);
  const attrs = auth.current?.attributes;
  if (!scope?.userId || attrs?.scheduledVisibility !== "personal") return null;
  if ((await chatAudience(auth)).audience !== "direct") return null;
  const { scheduledOccurrenceId: occurrenceId, scheduledReminderId: reminderId } = attrs;
  if (typeof occurrenceId !== "string" || typeof reminderId !== "string") return null;
  const occurrence = await db.query.reminderOccurrence.findFirst({
    where: { id: occurrenceId, reminderId, status: "executed" },
    columns: {},
    with: { reminder: true },
  }).then((row) => row ?? null);
  const task = occurrence?.reminder;
  if (!task || task.organizationId !== scope.orgId || task.createdByUserId !== scope.userId || task.visibility !== "personal" ||
      task.executionMode !== "turn" || task.status === "cancelled") return null;
  return { task, actor: { organizationId: scope.orgId, userId: scope.userId } };
}

function executedOccurrences(executor: Database, reminderId: string) {
  return executor.$count(tables.reminderOccurrence, and(
    eq(tables.reminderOccurrence.reminderId, reminderId),
    eq(tables.reminderOccurrence.status, "executed"),
  ));
}

function hasExplicitPositiveBudget(row: { aisaBudgetMicros: number | null }): boolean {
  return row.aisaBudgetMicros !== null && row.aisaBudgetMicros > 0;
}

/** update and cancel for the current task of a scheduled run, without approval. A run cannot create tasks. */
export async function scheduledRunTools(ctx: DynamicContext): Promise<DynamicToolSet | null> {
  const current = await scheduledRunTask(ctx.session.auth);
  if (!current) return null;
  const { task } = current;
  const notThisTask = "In a scheduled run you can only change the task that is running now.";
  async function verified(auth: MemberAuth, id: string) {
    await requireMember(auth);
    if (id !== task.id) throw new Error(notThisTask);
    const now = await scheduledRunTask(auth);
    if (!now || now.task.id !== task.id) throw new Error("This task can no longer be changed from this run.");
    return now;
  }
  const cancel = defineTool({
      description: `${cancelDescription} ${cancelScheduledSentence} This task's id is ${task.id}.`,
      inputSchema: taskId,
      async execute(input, ctx) {
        const { id } = parseToolInput(taskId, input);
        const { task: row, actor } = await verified(ctx.session.auth, id);
        if (!await cancelTrackedReminder(actor, "agent", reminderChatOf(ctx.session.auth.current)?.platform, row.id, row.visibility)) throw new Error("This task can no longer be changed from this run.");
        return { ok: true, title: row.title };
      },
  });
  if (task.kind !== "once" || hasExplicitPositiveBudget(task) || await executedOccurrences(db, task.id) > MAX_SELF_RESCHEDULES) {
    return { cancel_scheduled_task: cancel };
  }
  return {
    cancel_scheduled_task: cancel,
    update_scheduled_task: defineTool({
      description: `${updateDescription()} ${updateScheduledSentence} This task's id is ${task.id}; send only its id and a once schedule.`,
      inputSchema: reschedule,
      async execute(input, ctx) {
        const { id, schedule } = parseToolInput(reschedule, input);
        const { actor } = await verified(ctx.session.auth, id);
        if (schedule.kind !== "once") throw new Error("A scheduled run can only move this task to a later one-off time.");
        const now = new Date();
        const parsed = parseScheduleInput(schedule, task.timeZone, now);
        if (!parsed.ok) throw new Error(`Invalid schedule (${parsed.error}). It's ${localNow(now, task.timeZone)} in ${task.timeZone}.`);
        const updated = await editTrackedReminder(actor, "agent", reminderChatOf(ctx.session.auth.current)?.platform, id, { schedule: parsed.schedule }, now, async (existing, tx) => {
          if (existing.organizationId !== actor.organizationId || existing.createdByUserId !== actor.userId ||
              existing.visibility !== "personal" || existing.executionMode !== "turn") {
            throw new Error("This task can no longer be changed from this run.");
          }
          if (hasExplicitPositiveBudget(existing)) {
            throw new Error("A scheduled run cannot reschedule a task with an explicit AIsa data budget.");
          }
          if (await executedOccurrences(tx, existing.id) > MAX_SELF_RESCHEDULES) {
            throw new Error(`A follow-up can reschedule itself at most ${MAX_SELF_RESCHEDULES} times.`);
          }
          const limit = existing.createdAt.getTime() + FOLLOW_UP_WINDOW_MS;
          const at = onceInstant(existing);
          if (existing.kind !== "once" || !at) throw new Error("A scheduled run can only move a one-off task.");
          if (parsed.nextRunAt.getTime() <= at.getTime()) throw new Error("The new time must be later than the task's current time.");
          if (parsed.nextRunAt.getTime() > limit) {
            throw new Error(`A follow-up can move to at most 7 days after it was created (${describeInstant(new Date(limit), existing.timeZone)}).`);
          }
        });
        if (!updated) throw new Error("This task was cancelled and cannot be moved.");
        return { ok: true, task: view(await lookup({ ...actor, role: "member" }, id)) };
      },
    }),
  };
}

export async function reminderTools(ctx: DynamicContext) {
  const scope = memberScope(ctx.session.auth);
  const attrs = ctx.session.auth.current?.attributes;
  const destination = reminderChatOf(ctx.session.auth.current);
  if (!scope || (!scope.userId && !isExternalSlackSender(ctx.session.auth)) || attrs?.scheduledOccurrenceId || !destination) return null;
  const { audience, teamAllowed } = await turnChatAudience(ctx);
  if (!teamAllowed) return null;
  const defaultVisibility: "org" | "personal" = audience === "direct" ? "personal" : "org";
  const channel = reminderChannelNames[destination.platform];
  const { timeZone, locale } = await memberPreferences(ctx, scope);
  const turnQuote = ctx.turn && ctx.view ? latestTurnAisaQuote(calls(ctx.view, { turnId: ctx.turn.id })) : null;
  const minInterval = minIntervalMinutesForEnv();
  const minIntervalDesc = minInterval > MIN_INTERVAL_MINUTES
    ? `at least ${minInterval} on this Vercel Hobby deployment's 15-minute scheduler cadence`
    : `at least ${minInterval}`;
  const newTask = newTaskSchema(minInterval);
  const updateTask = updateTaskSchema(minInterval);
  const cancelTargets = new Map<string, { title: string; nextRun: string | null }>();
  const updateTargets = new Map<string, {
    title: string;
    budgetMicros: number | null;
    budgetChanged: boolean;
    visibility?: "org" | "personal";
    instruction?: string;
    schedule: Schedule | null;
    nextRunAt: Date | null;
    timeZone: string;
    resumed: boolean;
  }>();
  return {
    schedule_task: defineTool({
      description: `Create a ${channel} task when the time, frequency and precise instructions are clear. Each task always delivers to the current chat (in Slack, this exact thread or DM) and cannot be retargeted to another channel or DM. Saving asks the user to approve it, except a personal once task for this chat within 7 days with no aisaBudgetUsd while the user has fewer than 5 active once tasks; that saves without asking. If the result says the limit was reached, call it again and the user will be asked. All times use the user's timezone. once needs at (YYYY-MM-DD HH:MM); weekly needs time (HH:MM) and ISO weekdays (1 Monday to 7 Sunday); monthly needs time and dayOfMonth (short months use their last day); interval needs everyMinutes (${minIntervalDesc}), optionally at for its first run. Weekly and monthly start at the next matching time. In shared Slack rooms and iMessage groups visibility defaults to org (personal tasks require a direct chat). In direct chats visibility defaults to personal. contextMode: conversation (default for personal tasks) continues this chat's context; task runs each time in a fresh session with its own task memory and recent run outcomes, and is the only mode for team (org) tasks. aisaBudgetUsd: optional per-run AIsa data spend cap in USD (any non-negative amount); pass this whenever the scheduled task will run paid AIsa data lookups (after telling the user the expected per-run cost and suggested cap), so the user approves it once here.`,
      inputSchema: newTask,
      approval: {
        // The server decides whether a call needs approval; the model cannot ask to skip it.
        async request({ toolInput, session }) {
          let task;
          try {
            const { audience: liveAudience, teamAllowed, policy } = await chatAudience(session.auth);
            if (!teamAllowed) return { type: "denied", reason: "Team resources are unavailable in this chat." };
            const parsedInput = parseToolInput(newTask, toolInput);
            if (liveAudience !== "direct" && parsedInput.visibility === "personal") {
              return { type: "denied", reason: PERSONAL_TASK_DIRECT_CHAT_ERROR };
            }
            if (isExternalSlackSender(session.auth) && policy?.newPostsMode !== "auto") {
              return { type: "denied", reason: PREVIEW_REQUIRES_MEMBER };
            }
            task = createInput(parsedInput, timeZone, ctx.now, minInterval, liveAudience === "direct" ? "personal" : "org");
          } catch (error) {
            return { type: "denied", reason: (error as Error).message };
          }
          const caller = memberScope(session.auth);
          if (!caller?.userId || session.auth.current?.attributes.scheduledOccurrenceId || !followUpShaped(task, ctx.now)) return "user-approval";
          return await activeOnceTasks(db, caller.orgId, caller.userId) < FOLLOW_UP_LIMIT ? "not-applicable" : "user-approval";
        },
        response: sameMemberResponder,
        prompt({ input }) {
          const task = createInput(input, timeZone, ctx.now, minInterval, defaultVisibility);
          const promptLocale = inferApprovalLocale(`${task.title}\n${task.instruction}`, locale);
          const timingLine = formatScheduleTiming(task.schedule, task.nextRunAt, timeZone, promptLocale);
          return [
            scheduleQuestion[promptLocale](task.title),
            timingLine,
            task.instruction,
            ...(task.aisaBudgetMicros !== null && turnQuote ? [quotePromptLine[promptLocale](turnQuote)] : []),
            ...(task.aisaBudgetMicros !== null ? [budgetPromptLine[promptLocale](task.aisaBudgetMicros)] : []),
          ].join("\n");
        },
      },
      async execute(input, ctx) {
        const actor = await reminderActor(ctx.session.auth, input.visibility, true);
        const now = new Date();
        const task = createInput(input, actor.timeZone, now, minInterval, actor.teamOnly ? "org" : "personal");
        if (task.aisaBudgetMicros !== null && !ctx.approval) {
          throw new Error("A scheduled task with an AIsa data budget requires the user's approval.");
        }
        if (!ctx.approval && !followUpShaped(task, now)) {
          throw new Error("Creating this scheduled task requires the user's approval.");
        }
        // A call that skipped approval was allowed on a count read before execution. Recheck it under a per-member lock,
        // so concurrent calls cannot all pass. A refused call saves nothing; the next call goes to the approval policy.
        const unapproved = !ctx.approval && followUpShaped(task, now);
        const created = await transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${actor.organizationId}), hashtext(${actor.userId ?? actor.installationId}))`);
          const count = await tx.$count(
            tables.reminder,
            and(
              eq(tables.reminder.organizationId, actor.organizationId),
              actor.userId === null ? inArray(tables.reminder.chatId, actor.slackChatIds) : eq(tables.reminder.createdByUserId, actor.userId),
              eq(tables.reminder.executionMode, "turn"),
              inArray(tables.reminder.status, ["active", "paused"]),
            ),
          );
          if (count >= 30) throw new Error("You already have 30 active or paused tasks. Cancel one before creating another.");
          if (unapproved && actor.userId && await activeOnceTasks(tx, actor.organizationId, actor.userId) >= FOLLOW_UP_LIMIT) return null;
          return createReminder({
            ...task, now, organizationId: actor.organizationId, createdByUserId: actor.userId, chatId: actor.chatId,
          }, tx);
        });
        if (!created) return { ok: false, error: FOLLOW_UP_LIMIT_MESSAGE } as { ok: false; error: string };
        captureReminderCreated(created, reminderChatOf(ctx.session.auth.current)?.platform, "agent", "chat");
        return { ok: true, task: view(await lookup(actor, created.id)) } as { ok: true; task: ReturnType<typeof view> };
      },
    }),
    list_scheduled_tasks: defineTool({
      description: "List tasks from this conversation and your own tasks. Use the returned ids to manage tasks.",
      inputSchema: z.object({}).strict(),
      async execute(_input, ctx) {
        const actor = await reminderActor(ctx.session.auth);
        const chatFilter = "groupChatIds" in actor && actor.groupChatIds?.length
          ? { chatId: { in: actor.groupChatIds } }
          : { chatId: actor.chatId };
        const tasks = await db.query.reminder.findMany({
          where: {
            AND: [
              visibleReminderWhere(actor),
              ...(actor.userId ? [{ OR: [chatFilter, { createdByUserId: actor.userId }] }] : []),
            ],
            ...(actor.teamOnly && { visibility: "org" }),
            status: { in: ["active", "paused"] },
          },
          with: related,
          orderBy: { nextRunAt: "asc", createdAt: "desc" },
          limit: 30,
        });
        return { tasks: tasks.map(view), now: localNow(new Date(), actor.timeZone), timeZone: actor.timeZone };
      },
    }),
    update_scheduled_task: defineTool({
      description: `${updateDescription()} ${updateScheduledSentence}`,
      inputSchema: updateTask,
      approval: {
        async request({ callId, toolInput, session }) {
          try {
            const { id, aisaBudgetUsd: budgetInput, ...rest } = parseToolInput(updateTask, toolInput);
            const actor = await reminderActor(session.auth, rest.visibility);
            const row = await lookup(actor, id);
            const aisaBudgetMicros = usdToBudgetMicros(budgetInput);
            const update = await prepareReminderUpdate(
              actor,
              row,
              { ...rest, ...(aisaBudgetMicros !== undefined ? { aisaBudgetMicros } : {}) },
              ctx.now,
              { minIntervalMinutes: minInterval },
            );
            if (!update.ok) {
              if (update.error === "forbidden") {
                return { type: "denied", reason: `This task is unchanged. Ask ${row.createdBy?.name ?? "the creator or a workspace admin"} to change it.` };
              }
              if (update.error === "context_mode_invalid") {
                return { type: "denied", reason: "This task is unchanged. A team task always runs separately each time (contextMode task)." };
              }
              if (update.error === "interval_too_short") {
                return { type: "denied", reason: `The task could not be updated (interval_too_short): ${intervalFloorError(minInterval)}` };
              }
              if (update.error === "instruction_required" && row.visibility === "org" && rest.visibility === "personal") {
                return { type: "denied", reason: "Switching a team task to personal requires supplying the full instruction so the user can review and approve it." };
              }
              return { type: "denied", reason: `The task could not be updated (${update.error}).` };
            }
            if (!needsUpdateApproval(row, update.patch)) return "not-applicable";
            const effectiveBudget = update.patch.aisaBudgetMicros !== undefined ? update.patch.aisaBudgetMicros : row.aisaBudgetMicros;
            updateTargets.set(callId ?? id, {
              title: update.patch.title ?? row.title,
              budgetMicros: effectiveBudget,
              budgetChanged: update.patch.aisaBudgetMicros !== undefined,
              visibility: update.patch.visibility,
              instruction: update.patch.instruction ?? (update.patch.visibility === "personal" ? row.instruction : undefined),
              schedule: update.patch.schedule ?? null,
              nextRunAt: update.patch.schedule ? nextSlotAfter(update.patch.schedule, row.timeZone, ctx.now) : null,
              timeZone: row.timeZone,
              resumed: (update.patch.status === "active" || (row.status === "completed" && Boolean(update.patch.schedule))) && row.status !== "active",
            });
            return "user-approval";
          } catch (error) {
            return { type: "denied", reason: (error as Error).message };
          }
        },
        response: sameMemberResponder,
        prompt({ callId, input }) {
          const target = (callId ? updateTargets.get(callId) : undefined) ?? updateTargets.get(input.id);
          const promptLocale = inferApprovalLocale(
            `${target?.title ?? input.title ?? ""}\n${target?.instruction ?? input.instruction ?? ""}`,
            locale,
          );
          if (!target) {
            const parsedSchedule = input.schedule
              ? parseScheduleInput(input.schedule, timeZone, ctx.now, { minIntervalMinutes: minInterval })
              : null;
            const fallbackScheduleLine = parsedSchedule?.ok
              ? updateScheduleLine[promptLocale](formatScheduleTiming(parsedSchedule.schedule, parsedSchedule.nextRunAt, timeZone, promptLocale))
              : input.schedule
                ? updateScheduleLine[promptLocale](input.schedule.kind)
                : null;
            return [
              updateQuestion[promptLocale](input.title ?? input.id),
              ...(input.visibility ? [updateVisibilityLine[promptLocale](input.visibility)] : []),
              ...(input.aisaBudgetUsd === null ? [defaultBudgetPromptLine[promptLocale](formatAisaUsd(aisaTurnLimitMicros()))] : []),
              ...(typeof input.aisaBudgetUsd === "number" ? [budgetPromptLine[promptLocale](Math.round(input.aisaBudgetUsd * 1_000_000))] : []),
              ...(fallbackScheduleLine ? [fallbackScheduleLine] : []),
              ...(input.status === "active" ? [updateResumeLine[promptLocale]] : []),
              ...(input.instruction ? [input.instruction] : []),
            ].join("\n");
          }
          return [
            updateQuestion[promptLocale](target.title),
            ...(target.visibility ? [updateVisibilityLine[promptLocale](target.visibility)] : []),
            ...(target.budgetMicros !== null && turnQuote ? [quotePromptLine[promptLocale](turnQuote)] : []),
            ...(target.budgetMicros !== null
              ? [budgetPromptLine[promptLocale](target.budgetMicros)]
              : target.budgetChanged
                ? [defaultBudgetPromptLine[promptLocale](formatAisaUsd(aisaTurnLimitMicros()))]
                : []),
            ...(target.schedule ? [updateScheduleLine[promptLocale](formatScheduleTiming(target.schedule, target.nextRunAt, target.timeZone, promptLocale))] : []),
            ...(target.resumed ? [updateResumeLine[promptLocale]] : []),
            ...(target.instruction ? [target.instruction] : []),
          ].join("\n");
        },
      },
      async execute({ id, aisaBudgetUsd: budgetInput, ...rest }, ctx) {
        const actor = await reminderActor(ctx.session.auth, rest.visibility);
        const row = await lookup(actor, id);
        const now = new Date();
        const aisaBudgetMicros = usdToBudgetMicros(budgetInput);
        const update = await prepareReminderUpdate(
          actor,
          row,
          { ...rest, ...(aisaBudgetMicros !== undefined ? { aisaBudgetMicros } : {}) },
          now,
          { minIntervalMinutes: minInterval },
        );
        if (!update.ok) {
          if (update.error === "forbidden") throw new Error(`This task is unchanged. Ask ${row.createdBy?.name ?? "the creator or a workspace admin"} to change it.`);
          if (update.error === "context_mode_invalid") throw new Error("This task is unchanged. A team task always runs separately each time (contextMode task).");
          if (update.error === "interval_too_short") throw new Error(`The task could not be updated (interval_too_short): ${intervalFloorError(minInterval)}`);
          if (update.error === "instruction_required" && row.visibility === "org" && rest.visibility === "personal") {
            throw new Error("Switching a team task to personal requires supplying the full instruction so the user can review and approve it.");
          }
          throw new Error(`The task could not be updated (${update.error}).`);
        }
        if (needsUpdateApproval(row, update.patch) && !ctx.approval) {
          throw new Error(UPDATE_APPROVAL_REQUIRED);
        }
        try {
          await editTrackedReminder(actor, "agent", row.chat?.platform ?? "whatsapp", id, update.patch, now, (lockedExisting) => {
            if (actor.teamOnly && lockedExisting.visibility !== "org") {
              throw new Error("Scheduled task was not found in this workspace.");
            }
            assertLockedReminderUpdateAllowed(actor, lockedExisting, update.patch);
            if (!ctx.approval && needsUpdateApproval(lockedExisting, update.patch)) {
              throw new Error(UPDATE_APPROVAL_REQUIRED);
            }
          });
        } catch (error) {
          if (error instanceof LockedReminderUpdateRejection) {
            if (error.code === "not_found") throw new Error("Scheduled task was not found in this workspace.");
            if (error.code === "forbidden") throw new Error(`This task is unchanged. Ask ${row.createdBy?.name ?? "the creator or a workspace admin"} to change it.`);
            throw new Error("Switching a team task to personal requires supplying the full instruction so the user can review and approve it.");
          }
          throw error;
        }
        const task = view(await lookup(actor, id));
        const switched = update.patch.visibility === "org" && row.visibility !== "org" && effectiveContextMode(row) !== "task";
        return { ok: true, task, ...(switched && { note: "A team task runs separately each time, so its contextMode is now task." }) };
      },
    }),
    cancel_scheduled_task: defineTool({
      description: `${cancelDescription} ${cancelScheduledSentence}`,
      inputSchema: taskId,
      approval: {
        // Check the id before asking, so the person sees which task would be cancelled and a wrong id fails without a prompt.
        async request({ callId, toolInput, session }) {
          try {
            const { id } = parseToolInput(taskId, toolInput);
            const actor = await reminderActor(session.auth);
            const row = await lookup(actor, id);
            if (!canManageReminder(actor, row)) {
              return { type: "denied", reason: `This task is unchanged. Ask ${row.createdBy?.name ?? "the creator or a workspace admin"} to cancel it.` };
            }
            cancelTargets.set(callId ?? id, { title: row.title, nextRun: row.nextRunAt ? describeInstant(row.nextRunAt, row.timeZone) : null });
            return "user-approval";
          } catch (error) {
            return { type: "denied", reason: (error as Error).message };
          }
        },
        response: sameMemberResponder,
        prompt({ callId, input }) {
          const target = (callId ? cancelTargets.get(callId) : undefined) ?? cancelTargets.get(input.id);
          const promptLocale = inferApprovalLocale(target?.title, locale);
          if (!target) return cancelQuestion[promptLocale](input.id);
          return [cancelQuestion[promptLocale](target.title), target.nextRun].filter(Boolean).join("\n");
        },
      },
      async execute({ id }, ctx) {
        const actor = await reminderActor(ctx.session.auth);
        const row = await lookup(actor, id);
        if (!canManageReminder(actor, row)) throw new Error(`This task is unchanged. Ask ${row.createdBy?.name ?? "the creator or a workspace admin"} to cancel it.`);
        if (!await cancelTrackedReminder(actor, "agent", row.chat?.platform ?? "whatsapp", id, row.visibility)) throw new Error("Scheduled task was not found in this workspace.");
        return { ok: true, title: row.title };
      },
    }),
  };
}

export default defineDynamic((ctx) => ctx.session.auth.current?.attributes.scheduledOccurrenceId ? scheduledRunTools(ctx) : reminderTools(ctx));
