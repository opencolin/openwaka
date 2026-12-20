"use client";

import * as React from "react";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";

import { ChannelLogo } from "@/components/brand-icons";
import { PersonAvatar } from "@/components/person-avatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatClockIn } from "@/lib/api/reminder-view-model";
import { plainReasonKey, reasonDetail } from "@/lib/channel-view";
import { errorCopyKey } from "@/lib/error-copy";
import { useLocale, type TranslationKey } from "@/lib/i18n";
import { failingRun } from "@/lib/reminder-view-model";
import { runInProgress, type RunStatus } from "@waka/db/turn-outcome";
import { useDemo, type DeliveryChannel, type ReminderItem } from "@/lib/state";

/**
 * A task made in a private chat-app chat or Slack: only its creator can change the instruction; the web cannot
 * retarget or run it now, and run records carry no body text (the server enforces the same in isPrivateChatTask).
 * A web chat task is the member's own console conversation, so it is managed like any console task.
 */
export function isPrivateChat(item: Pick<ReminderItem, "chatId" | "chatType" | "channel">): boolean {
  if (item.chatId === null || item.channel === "web") return false;
  return item.chatType !== "group" || item.channel === "slack" || item.channel === "imessage";
}

/** Explain web limits on chat-app tasks without telling the creator it is someone else's chat or blocking instructions. */
export function privateChatNoteKey(item: Pick<ReminderItem, "mine">): TranslationKey {
  return item.mine ? "remindersOwnChatAppNote" : "remindersPrivateChatNote";
}

/** The logo of where a task delivers: the chat-app brand mark, or a plain chat icon for web chat. */
export function TaskChannelLogo({ channel, className }: { channel: DeliveryChannel; className?: string }) {
  if (channel === "web") return <MessageSquare aria-hidden strokeWidth={1.9} className={cn("text-muted-foreground", className)} />;
  return <ChannelLogo id={channel} className={className} />;
}

export function MetaDot() {
  return (
    <span aria-hidden className="text-input-hover">
      ·
    </span>
  );
}

export function statusKey(status: ReminderItem["status"]): TranslationKey {
  return status === "active"
    ? "remindersStatusActive"
    : status === "paused"
      ? "remindersStatusPaused"
      : status === "completed"
        ? "remindersStatusCompleted"
        : "remindersStatusCancelled";
}

/**
 * A Record over RunStatus instead of a switch with a default: every status needs copy before it compiles, and no value
 * falls into "Pending" by default (a stale `claimed` run used to show as Pending forever).
 */
const RUN_STATUS_KEY: Record<RunStatus, TranslationKey> = {
  pending: "remindersRunStatusPending",
  running: "remindersRunStatusRunning",
  awaiting_reply: "remindersRunStatusAwaitingReply",
  delivered: "remindersRunStatusDelivered",
  completed: "remindersRunStatusCompleted",
  failed: "remindersRunStatusFailed",
  unknown: "remindersRunStatusUnknown",
  missed: "remindersRunStatusMissed",
  skipped: "remindersRunStatusSkipped",
};

export function runStatusKey(status: RunStatus): TranslationKey {
  return RUN_STATUS_KEY[status];
}

/** Text and time formatting shared by the list, calendar and detail views. */
export function useReminderCopy() {
  const { locale, t } = useLocale();

  const formatAt = React.useCallback(
    (value: string | null, timeZone: string) => {
      if (!value) return "";
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? value : formatClockIn(date, timeZone, locale);
    },
    [locale],
  );

  /** Show the original destination or the creator's WhatsApp conversation. Telegram and iMessage tasks always come from their chat. */
  const targetLabel = (item: Pick<ReminderItem, "chatId" | "mine" | "createdBy" | "channel">) => {
    if (item.channel === "web") return t("remindersChannelWeb");
    if (item.channel === "slack") return t("remindersTargetSlack");
    if (item.channel === "telegram") return "Telegram";
    if (item.channel === "imessage") return "iMessage";
    if (item.chatId) return t("remindersTargetWhatsappP2p");
    return item.mine || !item.createdBy
      ? t("remindersTargetWhatsapp")
      : t("remindersTargetCreatorWhatsapp", { name: item.createdBy.name });
  };

  /** Reason and details for a run. Missed slots have no reason code, so explain that the service was offline. */
  const runReason = (run: { status: string; reason?: string | null }) => {
    if (run.status === "missed" && !run.reason) return { label: t("remindersRecordMissedReason"), detail: null };
    if (!run.reason || run.status === "delivered") return null;
    return { label: t(plainReasonKey(run.reason)), detail: reasonDetail(run.reason) };
  };

  /** Explains the failure shown next to the task title. */
  const lastRunProblem = (item: ReminderItem): string | null => {
    const run = failingRun(item);
    if (!run) return null;
    if (run.status === "missed") return t("remindersLastRunMissed");
    return run.reason ? t("remindersLastRunFailedReason", { reason: t(plainReasonKey(run.reason)) }) : t("remindersLastRunFailed");
  };

  return { locale, t, formatAt, targetLabel, runReason, lastRunProblem };
}

/** Show failure ahead of the schedule status on the task row. */
export function ReminderStatusPill({ item }: { item: ReminderItem }) {
  const { t } = useLocale();
  const failing = failingRun(item);
  if (item.status === "active" && !failing) return null;
  return (
    <span
      className={cn(
        "px-1.5 py-px text-[11px] font-semibold tracking-[0.04em] uppercase",
        failing ? "bg-destructive/8 text-destructive" : "bg-muted text-muted-foreground",
      )}
    >
      {failing ? t("remindersPillFailing") : t(statusKey(item.status))}
    </span>
  );
}

/** Show the creator's avatar at the start of the row, falling back to the task's channel icon. */
export function ReminderAvatar({ item, className }: { item: ReminderItem; className?: string }) {
  if (item.createdBy) return <PersonAvatar id={item.createdBy.id} label={item.createdBy.name} className={className} />;
  return (
    <span aria-hidden className={cn("flex size-[30px] shrink-0 items-center justify-center rounded-full bg-muted", className)}>
      <TaskChannelLogo channel={item.channel} className="size-4" />
    </span>
  );
}

/** The task's channel is ready: your own WhatsApp tasks need your WhatsApp linked (only yours can be judged here). */
export function useChannelReady() {
  const { connectedChannels } = useDemo();
  return (item: Pick<ReminderItem, "mine" | "channel">) => item.channel !== "whatsapp" || !item.mine || connectedChannels.includes("whatsapp");
}

/** Pause, resume, cancel and run-now actions with toasts, shared by the list and detail pages. */
export function useReminderActions() {
  const { toggleReminderStatus, cancelReminder, runReminderNow } = useDemo();
  const { t } = useLocale();
  const [submittingRunId, setSubmittingRunId] = React.useState<string | null>(null);

  const toggle = (item: ReminderItem) => {
    const pausing = item.status === "active";
    return toggleReminderStatus(item.id).then((result) => {
      if (result.ok) {
        toast.success(t(pausing ? "remindersToastPaused" : "remindersToastResumed", { title: item.title }));
        return true;
      }
      toast.error(t(pausing ? "remindersErrorPause" : "remindersErrorResume", { title: item.title }), {
        description: t(errorCopyKey(result.error)),
      });
      return false;
    });
  };

  const cancel = (item: ReminderItem) =>
    cancelReminder(item.id).then((result) => {
      if (result.ok) toast.success(t("remindersToastCancelled", { title: item.title }));
      else toast.error(t("remindersErrorCancel", { title: item.title }), { description: t(errorCopyKey(result.error)) });
      return result.ok;
    });

  const run = async (item: ReminderItem) => {
    if (submittingRunId) return null;
    setSubmittingRunId(item.id);
    const rejected = (code: string) => {
      toast.error(t("remindersErrorRun", { title: item.title }), { description: t(errorCopyKey(code)) });
      return null;
    };
    try {
      const result = await runReminderNow(item.id);
      if (!result.ok) return rejected(result.error);
      if (result.reused) {
        toast(t("remindersToastReused", { status: t(runStatusKey(result.status)) }), {
          id: result.occurrenceId,
          description: runInProgress(result.status) ? undefined : t("remindersRetryAfterMinute"),
        });
      } else {
        toast.success(t("remindersToastQueued", { title: item.title }), { id: result.occurrenceId });
      }
      return result;
    } catch {
      return rejected("rejected");
    } finally {
      setSubmittingRunId(null);
    }
  };

  return { toggle, cancel, run, submittingRunId };
}

/** Cancellation is final, so ask for confirmation. */
export function ReminderCancelDialog({
  target,
  onClose,
  onConfirm,
  finalFocus,
}: {
  target: ReminderItem | null;
  onClose: () => void;
  onConfirm: (item: ReminderItem) => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const { t } = useLocale();
  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent finalFocus={finalFocus} className="gap-4 p-6 data-[size=default]:sm:max-w-[420px]">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("remindersCancelDialogTitle", { title: target?.title ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription className="text-sm leading-normal">{t("remindersCancelDialogDesc")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("remindersCancelDialogKeep")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (target) onConfirm(target);
              onClose();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {t("remindersCancelDialogConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
