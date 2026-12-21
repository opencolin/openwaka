import {
  db,
  describeInstant,
  pollDueReminders,
  scheduledTriggerParts,
  startScheduledTurn,
  tables,
  imessageMemberOf,
  telegramMemberOf,
  type RecentRunOutcome,
  type ScheduledRunJob,
} from "@waka/db";
import { and, eq } from "drizzle-orm";
import { formatAisaUsd } from "../tools/aisa";
import { reminderChannelNames } from "./identity";
import { requireScheduledSlackAudience } from "./chat-audience";
import { checkSlackScheduledMember, slackSessionAddress, type SlackSessionConnection } from "./slack-auth";
import { telegramAuth } from "./telegram-auth";
import { checkScheduledRecipient, memberAuth } from "./whatsapp-auth";

export function isSharedScheduledAuth(auth: {
  principalType?: string;
  attributes?: Record<string, unknown>;
} | null | undefined): boolean {
  return auth?.principalType === "user" && typeof auth.attributes?.memberId === "string" && auth.attributes.memberId.length > 0;
}

/**
 * A scheduled run in its own Eve session, ended when the turn settles: every team run (service identity) and every
 * personal run of a task set to run separately (task mode).
 */
export function isIsolatedScheduledAuth(auth: {
  principalType?: string;
  attributes?: Record<string, unknown>;
} | null | undefined): boolean {
  if (typeof auth?.attributes?.scheduledOccurrenceId !== "string") return false;
  return auth.attributes.scheduledContextMode === "task" || !isSharedScheduledAuth(auth);
}

/**
 * Maps a scheduled delivery's channel address to its Eve session address.
 * Conversation-mode runs use the destination's interactive session. Task-mode runs (every team run, and
 * personal tasks set to run separately) stay isolated per occurrence.
 */
export function scheduledSessionAddress(
  platform: ScheduledRunJob["target"]["platform"],
  address: string,
  auth: { principalType?: string; attributes?: Record<string, unknown> } | null | undefined,
  slackConnection?: SlackSessionConnection,
): string {
  const attrs = auth?.attributes;
  const occurrenceId = typeof attrs?.scheduledOccurrenceId === "string" ? attrs.scheduledOccurrenceId : null;
  if (!occurrenceId) return address;
  if (isIsolatedScheduledAuth(auth)) return JSON.stringify([address, occurrenceId]);
  const memberId = String(attrs!.memberId);
  switch (platform) {
    case "web":
      return address;
    case "slack":
      if (!slackConnection) throw new Error("slack_not_configured");
      return slackSessionAddress(address, slackConnection, attrs);
    case "whatsapp":
    case "imessage":
      return JSON.stringify([address, memberId]);
    case "telegram": {
      const boundAt = attrs?.telegramBoundAt;
      if (typeof boundAt !== "string" || !boundAt) throw new Error("Telegram session requires a linked member");
      return JSON.stringify([address, memberId, boundAt]);
    }
  }
}

const RUN_REASON_CHARS = 120;

/** Recent run outcomes for a task-mode run: status, time and reason code only. */
export function recentRunsText(runs: RecentRunOutcome[], timeZone: string): string {
  if (runs.length === 0) return "Recent runs of this task: none finished yet.";
  const lines = runs.map((run) => {
    const reason = run.reason ? ` (${Array.from(run.reason.replace(/\s+/g, " ")).slice(0, RUN_REASON_CHARS).join("")})` : "";
    return `- ${describeInstant(run.runAt, timeZone)}: ${run.outcome}${reason}`;
  });
  return ["Recent runs of this task, newest first (this run excluded):", ...lines].join("\n");
}

export function scheduledTriggerText(job: ScheduledRunJob): string {
  const when = describeInstant(job.scheduledAt, job.timeZone);
  const channel = reminderChannelNames[job.target.platform];
  const budgetNote = job.aisaBudgetMicros === null
    ? ""
    : job.aisaBudgetMicros === 0
      ? " Pre-approved AIsa data budget for this run: US$0.00 (paid or uncapped AIsa calls are blocked on this task; use confirmed free calls or existing data only)."
      : ` Pre-approved AIsa data budget for this run: up to ${formatAisaUsd(job.aisaBudgetMicros)}. Paid AIsa calls within this total run automatically; stay within this cap and deliver with available data if reached.`;
  const common = `Your reply goes to this ${channel} conversation. For a periodic check, review current data first. Use no_reply only after a successful check establishes that no notification is needed. Report any unresolved checks with report_problem and explain them in your reply.${budgetNote} If an action needs human approval, ask the owner to request it in chat and skip it on this run.`;
  if (job.contextMode === "conversation") {
    return [
      `[Scheduled task “${job.title}” is due at ${when}. Continue in the language of the original ${channel} conversation. For a follow-up, begin even the final handoff with a short localized follow-up label. ${common}]`,
      `Instruction: ${job.instruction}`,
    ].join("\n");
  }
  return [
    `[Scheduled task “${job.title}” is due at ${when}. This run starts in a new session without earlier chat history. Follow the instruction below, using this task's memory and its recent run outcomes (recalled with task memory) for context. Record unit conventions as conditional conversion rules in words, without examples or observed values. When a new unit appears, keep previous rules intact and add only missing guidance. Use authorized history for previous readings and bash for calculations. ${common}]`,
    `Instruction: ${job.instruction}`,
  ].join("\n");
}

type Dispatch = (input: {
  occurrenceId: string;
  text: string;
  title: string;
  target: ScheduledRunJob["target"];
  auth: ReturnType<typeof memberAuth>;
}) => Promise<unknown>;

/**
 * Claim and dispatch due runs. The schedule passes no reminderIds and dispatches every due task; tests name their own
 * tasks (pollDueReminders' reminderIds) so files sharing a database cannot claim each other's runs.
 */
export async function dispatchDueReminders(send: Dispatch, now = new Date(), { reminderIds }: { reminderIds?: string[] } = {}) {
  const jobs: ScheduledRunJob[] = [];
  await pollDueReminders({ now, reminderIds, dispatch: (job) => jobs.push(job) });
  for (const job of jobs) {
    const { occurrenceId, target } = job;
    const turn = await startScheduledTurn({
      occurrenceId,
      organizationId: target.organizationId,
      chatId: target.chatRowId,
      createdByUserId: job.createdByUserId,
      parts: scheduledTriggerParts(job),
      now,
    });
    if (!turn) continue;
    try {
      const extra = {
        ...(target.memberId && { scheduledRecipientMemberId: target.memberId }),
        scheduledOccurrenceId: occurrenceId, scheduledTurnId: turn.turnId, scheduledSegmentId: turn.segmentId, threadId: target.threadId,
        scheduledReminderId: job.reminderId, scheduledContextMode: job.contextMode, scheduledVisibility: job.visibility,
        scheduledTrigger: job.trigger, scheduledKind: job.scheduleKind, scheduledAt: job.scheduledAt.toISOString(),
        scheduledChatId: target.chatRowId, scheduledPlatform: target.platform,
      };
      const memberIdentity = {
        orgId: target.organizationId,
        userId: job.visibility === "personal" ? target.userId : null,
        memberId: job.visibility === "personal" ? target.memberId : null,
      };
      let auth;
      if (target.platform === "telegram") {
        const member = await telegramMemberOf(target.telegramUserId);
        if (!member || member.orgId !== target.organizationId || member.memberId !== target.memberId || member.userId !== target.userId) {
          throw new Error("telegram_not_linked");
        }
        auth = telegramAuth(member, target.telegramUserId, extra, job.visibility === "org");
      } else if (target.platform === "imessage") {
        const member = await imessageMemberOf(target.handle);
        const isGroup = target.chatType === "group";
        if (!member || member.organizationId !== target.organizationId || member.memberId !== target.memberId ||
            member.userId !== target.userId || (!isGroup && member.threadId !== target.threadId)) {
          throw new Error("imessage_not_linked");
        }
        auth = memberAuth("waka-imessage", memberIdentity, {
          ...extra,
          imessageHandle: target.handle,
          imessageThreadId: target.threadId,
          ...(isGroup ? { imessageChatType: "group", imessageGroupTrusted: "true" } : {}),
        });
      } else if (target.platform === "slack") {
        const slackTeamId = target.memberId === null ? target.slackTeamId
          : await checkSlackScheduledMember(target.organizationId, target.userId, target.memberId);
        auth = memberAuth("waka-slack", memberIdentity, { ...extra, slackTeamId });
        await requireScheduledSlackAudience({ current: auth });
      } else if (target.platform === "web") {
        auth = memberAuth("waka-web", memberIdentity, { ...extra, webThreadId: target.threadId, webRecipientUserId: target.userId });
      } else {
        await checkScheduledRecipient({ ...target, orgId: target.organizationId });
        auth = memberAuth("waka-whatsapp", memberIdentity, { ...extra, waUserId: target.waUserId });
      }
      await send({ occurrenceId, target, title: job.title, text: scheduledTriggerText(job), auth });
    } catch (error) {
      const reason = error instanceof Error && /^(whatsapp|telegram|slack|imessage)_[a-z_]+$/.test(error.message) ? error.message : null;
      // An admission without a receipt is ambiguous. Keep the existing unknown outcome and never dispatch it again.
      if (reason) {
        await db
          .update(tables.message)
          .set({ status: "failed", error: reason, finishedAt: new Date() })
          .where(and(eq(tables.message.id, turn.segmentId), eq(tables.message.status, "unknown")));
      } else {
        console.error("Eve could not confirm scheduled dispatch", { occurrenceId });
      }
    }
  }
}
