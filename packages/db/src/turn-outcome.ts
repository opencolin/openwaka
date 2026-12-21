/**
 * Whether a digital-employee turn reached the chat, and what a scheduled-task run shows.
 *
 * Why one file: the overview, the conversation pages, scheduled-task runs and the agent's history replay all need this
 * answer. When each computes it with its own rule, the pages disagree about the same turn. They all call this file, so a
 * rule change lands everywhere at once. It has no database import because the web client also uses it
 * (`@waka/db/turn-outcome`).
 */
import { ADD_REACTION_TOOL, isSendTool, isToolPart, scheduledTriggerOf, toolNameOf, type MessagePart, type ScheduledTaskOutcome } from "./message-parts";

/**
 * A turn's outcome, decided by what reached the chat, not by the model's text.
 * - running: a segment is still running.
 * - delivered: a post_message, send_file or add_reaction call stopped at output-available.
 * - completed: the scheduled task succeeded without attempting a send.
 * - unknown: nothing is confirmed delivered and a segment is unknown (the process stopped mid-turn).
 * - failed: the turn ended without delivering a reply, or was stopped for exhausted credits.
 * The web keys its labels and badges by this union, so a new outcome does not compile until every page handles it.
 */
type TurnOutcome = "running" | "delivered" | "completed" | "unknown" | "failed";

export type TurnRow = {
  role: string;
  status: string | null;
  /** Only the reason reads it. */
  error?: string | null;
  parts: readonly MessagePart[];
};

/** Everything the readers need from one pass over the parts, so no reader walks them with its own rule. */
export type TurnSummary = {
  outcome: TurnOutcome;
  /** What the task accomplished, separately from whether a reply reached the chat. */
  taskOutcome?: ScheduledTaskOutcome;
  /** All assistant segments finished successfully, including silent maintenance. */
  completed: boolean;
  /** post_message and send_file calls that stopped at output-available. The replay's delivery note reads it. */
  replies: number;
  /** post_message and send_file calls in any state. The replay's note says "delivery unknown" when one was attempted. */
  sendAttempts: number;
  /** add_reaction calls that stopped at output-available. */
  reactions: number;
  /** A segment ended failed or unknown. */
  unfinished: boolean;
  /** A segment ended unknown. */
  interrupted: boolean;
  /**
   * Why the run failed; runs show it. unknown: the first unknown segment's error. failed: the last segment's error
   * if it failed, else the first failed send's error (for example `whatsapp_send_failed http=502`), else the
   * last segment's error. null for running and delivered.
   */
  reason: string | null;
};

/** Reads a turn's rows (anchor first). */
export function summarizeTurn(rows: readonly TurnRow[]): TurnSummary {
  let replies = 0;
  let sendAttempts = 0;
  let reactions = 0;
  let sendError: string | null = null;
  const segments = rows.filter((row) => row.role === "assistant");
  for (const segment of segments) {
    for (const part of segment.parts) {
      if (!isToolPart(part)) continue;
      const name = toolNameOf(part);
      if (name === ADD_REACTION_TOOL) {
        // A reaction is a response: a turn answered only with a thumbs-up did not fail to send.
        if (part.state === "output-available") reactions += 1;
        continue;
      }
      if (!isSendTool(name)) continue;
      sendAttempts += 1;
      // A reply counts once the adapter confirmed it, even when its text cannot be read back for display.
      if (part.state === "output-available") replies += 1;
      else if (part.state === "output-error") sendError ??= part.errorText ?? "send_failed";
    }
  }
  const unknown = segments.find((row) => row.status === "unknown");
  const trigger = scheduledTriggerOf(rows[0]?.parts ?? []);
  const facts = {
    taskOutcome: trigger?.taskOutcome,
    completed: segments.length > 0 && segments.every((row) => row.status === "done"),
    replies,
    sendAttempts,
    reactions,
    unfinished: segments.some((row) => row.status === "failed" || row.status === "unknown"),
    interrupted: unknown !== undefined,
  };
  if (segments.some((row) => row.status === "running")) return { ...facts, outcome: "running", reason: null };
  const last = segments.at(-1);
  // The out-of-credits notice may be delivered even though the turn itself failed.
  if (last?.status === "failed" && last.error === "credits_exhausted") return { ...facts, outcome: "failed", reason: last.error };
  if (replies + reactions > 0) return { ...facts, outcome: "delivered", reason: null };
  if (unknown) return { ...facts, outcome: "unknown", reason: unknown.error ?? null };
  if (facts.completed && sendAttempts === 0 && trigger) return { ...facts, outcome: "completed", reason: null };
  return { ...facts, outcome: "failed", reason: (last?.status === "failed" ? last.error : null) ?? sendError ?? last?.error ?? null };
}

/**
 * A scheduled-task run: the occurrence until its turn starts, then that turn's outcome.
 * - completed: the scheduled run finished successfully without a notification, including silent memory maintenance.
 * - pending: due and waiting for the chat lock.
 * - awaiting_reply: WhatsApp has a result to send when the recipient next messages the business.
 * - running, delivered, unknown, failed: the turn's outcome. failed also covers an occurrence that could not start
 *   (its error is the reason). unknown also covers a started run whose messages were deleted with the chat.
 * - missed: the scheduler was unavailable at that slot.
 * - skipped: the task was paused, cancelled or completed before the slot ran.
 * Why a list: the web client checks values against it (isRunStatus), so a value it does not know shows as unknown instead
 * of falling into a default that calls it "Pending".
 */
export const WHATSAPP_AWAITING_REPLY = "whatsapp_awaiting_reply";
export const RUN_STATUSES = ["pending", "running", "awaiting_reply", "delivered", "completed", "failed", "unknown", "missed", "skipped"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export function isRunStatus(value: unknown): value is RunStatus {
  return typeof value === "string" && (RUN_STATUSES as readonly string[]).includes(value);
}

/** A run's status and reason. `turn` summarizes the turn the occurrence started; null when it has no messages. */
export function runOf(occurrence: { status: string; error: string | null }, turn: TurnSummary | null, executionMode = "turn"): { status: RunStatus; reason: string | null; taskOutcome?: ScheduledTaskOutcome } {
  if (executionMode === "memory" && turn?.completed) return { status: "completed", reason: null };
  if (turn?.reason === WHATSAPP_AWAITING_REPLY) return { status: "awaiting_reply", reason: turn.reason };
  if (turn) {
    const result = { status: turn.outcome, reason: turn.reason };
    if (!turn.taskOutcome || turn.outcome === "running" || turn.outcome === "unknown") return result;
    return { ...result, taskOutcome: turn.taskOutcome };
  }
  switch (occurrence.status) {
    case "pending":
    case "missed":
    case "skipped":
      return { status: occurrence.status, reason: null };
    case "failed":
      return { status: "failed", reason: occurrence.error };
    default:
      // executed: the turn started, then its chat (and messages) was deleted. Other values are not written any more
      // (including the former `claimed` status); showing them as unknown is honest, "Pending" was not.
      return { status: "unknown", reason: null };
  }
}

/**
 * The run did not send. One definition for the reminders' failed filter and row label, the calendar, the overview's
 * to-do list and its success rate, so they count the same runs.
 */
export function runNotSent(status: RunStatus): boolean {
  return status === "failed" || status === "missed";
}

/** The run's result can still change. The task page polls while its latest run is in progress. */
export function runInProgress(status: RunStatus): boolean {
  return status === "pending" || status === "running";
}
