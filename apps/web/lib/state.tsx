"use client";

import { createContext, useContext } from "react";
import type { ScheduledTaskOutcome } from "@waka/db";
import type { RunStatus } from "@waka/db/turn-outcome";
import type { ChannelView } from "@/lib/channel-view";
import type { CatalogChannelId, DeliveryChannel } from "@/lib/channels-data";

export type { DeliveryChannel } from "@/lib/channels-data";
export type ReminderStatus = "active" | "paused" | "cancelled" | "completed";

/** Schedule in API format. once uses at, weekly uses time and weekdays, monthly uses time and dayOfMonth, and interval uses everyMinutes plus an optional first at. */
export interface ReminderSchedule {
  kind: "once" | "weekly" | "monthly" | "interval";
  /** Local date and time in YYYY-MM-DDTHH:MM format. */
  at?: string;
  /** Local time in HH:MM format. */
  time?: string;
  /** ISO weekday, from 1 (Monday) to 7 (Sunday). */
  weekdays?: number[];
  dayOfMonth?: number;
  everyMinutes?: number;
}

/** Person shown in the UI as creator or as the user who clicked Run now. */
export interface PersonRef {
  id: string;
  name: string;
  image: string | null;
}

export interface SimulationRecord {
  id: string;
  /** One-based run number for this task. */
  number: number;
  /** schedule means a scheduled slot. manual means someone clicked Run now. */
  trigger: "schedule" | "manual";
  triggeredBy: PersonRef | null;
  /** Turn duration, or null for an unstarted, ongoing or unknown run. */
  durationMs: number | null;
  /** Turn on the conversation page, or null if the viewer cannot open it. */
  runAt: string;
  /** One of RUN_STATUSES in @waka/db/turn-outcome, which says what each value means. Typed, so every view that maps it is compiler-checked. */
  status: RunStatus;
  taskOutcome?: ScheduledTaskOutcome;
  summary: string;
  reason?: string | null;
  /** Message bodies confirmed sent during the turn. */
  messages: string[];
  /** Names of files confirmed sent during the turn. */
  files: string[];
  channelUsed: string;
  reminderId?: string;
  reminderTitle?: string;
  reminderInstruction?: string;
  channel?: DeliveryChannel;
}

/** Write result with an error code on failure or the task ID on success. */
export type ReminderWriteResult = { error?: string | null; id?: string | null };

/** On failure, error contains the server's English code or short message. The page maps it to a toast. */
export type ActionResult = { ok: true } | { ok: false; error: string };

export interface ReminderItem {
  id: string;
  title: string;
  /** Instruction passed to Waka when the task is due. */
  instruction: string;
  /** Null if the server cannot read the schedule (unexpected). The form then uses new-task defaults. */
  schedule: ReminderSchedule | null;
  /** IANA time zone captured at task creation. Interpret scheduled wall times in this zone. */
  timeZone: string;
  /** Where the task is delivered: the creator's WhatsApp conversation with the team number. */
  channel: DeliveryChannel;
  /** The task's target chat; empty for the creator's own conversation. */
  chatId: string | null;
  /** p2p | group, for a task made in a chat. */
  chatType: string | null;
  /** org is visible to the whole team. personal is visible only to the creator. */
  visibility: "org" | "personal";
  /** conversation: runs continue the destination chat's session. task: each run starts a fresh session. Team tasks are always task. */
  contextMode: "conversation" | "task";
  /** Optional per-run AIsa data spend cap in micro-USD. null keeps the default automatic limits. */
  aisaBudgetMicros: number | null;
  /** Creator, or null for a task created in chat. */
  createdBy: PersonRef | null;
  /** Whether the current user created this task. */
  mine: boolean;
  /** Whether the creator or an admin can edit, pause, cancel or run this task now. */
  canManage: boolean;
  /** Total run count. simulationHistory includes only recent runs. */
  runCount: number;
  status: ReminderStatus;
  nextRunAt: string | null;
  createdAt: string;
  simulationHistory: SimulationRecord[];
}

/** Fields written by the form. An empty chatId targets the creator's own private chat. */
export type ReminderDraft = Pick<ReminderItem, "title" | "instruction" | "chatId" | "visibility" | "contextMode"> & {
  schedule: ReminderSchedule;
  /** Optional per-run AIsa data spend cap in micro-USD; null clears back to default. */
  aisaBudgetMicros?: number | null;
  /** Where a new task goes: the creator's web chat or their linked WhatsApp. Not sent on edit. */
  platform?: ReminderTarget;
  entryPoint?: "form" | "duplicate" | "setup";
  /** Only the setup trial supplies this marker on creation. */
  setupTemplate?: "default" | "edited";
};

/** A destination the console can create a task for (GET reminders' targets). Web chat is always one. */
export type ReminderTarget = "web" | "whatsapp" | "telegram" | "imessage";

type WorkbenchDataSource = "live" | "loading";

export interface DemoState {
  reminders: ReminderItem[];
  reminderTargets: ReminderTarget[];
  /** Whether the deployment has an AIsa API key configured. */
  aisaEnabled: boolean;
  /** Automatic AIsa spend per run for a task without its own budget; null until loaded. */
  aisaTurnLimitMicros: number | null;
  /** Minimum interval-task spacing enforced by this deployment (10 min normally; 30 min on Vercel Hobby). */
  minIntervalMinutes: number;
  /** The list left out older finished tasks (GET reminders' hasMore). */
  remindersHasMore: boolean;
}

export interface DemoContextType {
  state: DemoState;
  /** loading until the team is known and tasks, channels and skills first load successfully. Later background refreshes keep the state live. */
  dataSource: WorkbenchDataSource;
  /** Only owners and admins can change channels and connections. False for regular members. */
  canManageOrg: boolean;
  /** Error code or short English message from a failed team data read. Write errors reach the page through individual results. */
  syncError: string | null;
  /** Increment after a successful task write so the team's task list refetches. */
  tasksVersion: number;
  /** Derive from canDeliver in the current channel view, checking lastOkAt freshness at read time. */
  connectedChannels: CatalogChannelId[];
  /** The single channel view from which deliverable channels are derived. */
  channelViews: ChannelView[];
  channelsReady: boolean;
  /** Time of the failed channel refresh. Keep the last known name and stage visible with a refresh warning. */
  channelsStaleAt: string | null;
  organizationId: string | null;
  reloadWorkbench: () => void;
  refreshChannels: () => void;
  addReminder: (draft: ReminderDraft) => Promise<ReminderWriteResult>;
  updateReminder: (id: string, draft: ReminderDraft) => Promise<ReminderWriteResult>;
  toggleReminderStatus: (id: string) => Promise<ActionResult>;
  cancelReminder: (id: string) => Promise<ActionResult>;
  runReminderNow: (id: string) => Promise<{ ok: true; occurrenceId: string; status: RunStatus; reused: boolean } | { ok: false; error: string }>;
  updateWebBot: (instruction: string) => void;
}

export const DemoContext = createContext<DemoContextType | null>(null);

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) {
    throw new Error("useDemo must be used within WorkbenchState");
  }
  return context;
}
