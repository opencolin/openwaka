import { db } from "@waka/db";
import { sql } from "drizzle-orm";
import { callSlackApi, type SlackApiResponse, type SlackFetch } from "eve/channels/slack";

import type { Locale } from "../../lib/locale";
import { SLACK_ACTIVE_PREFIX } from "./slack-thread-cache";
import { fetchSlack } from "./slack-webhook";

type SlackAgentSessionStatus = "active" | "processing" | "suspended" | "closed";

type SlackAgentSessionAuth = {
  attributes?: Record<string, unknown>;
} | null | undefined;

type EveAgentSessionStatus = {
  atMs: number;
  status: "processing" | "suspended" | "unsupported" | "failed";
  failedAtMs?: number;
};

export type SlackAgentSessionState = {
  channelId?: string;
  threadTs?: string;
  triggeringUserId?: string;
  wakaTypedText?: string;
  wakaIsDm?: boolean;
  wakaAgentSessionActive?: boolean;
  wakaActiveTurnKey?: string;
  wakaAgentSessionTitled?: boolean;
  agentSessionStatus?: EveAgentSessionStatus | null;
  quietStatus?: boolean | null;
};

const UNSUPPORTED_SESSION_ERRORS = new Set([
  "feature_disabled",
  "feature_not_enabled",
  "missing_scope",
  "not_agent_app",
  "not_authorized",
  "unknown_method",
]);

type SessionStatusOutcome = "ok" | "unsupported" | "failed" | "skipped";

type SlackAgentSessionStoppedEvent = {
  channelId: string;
  threadTs: string;
  userId: string;
};

type SlackApiRequest = (operation: string, body: Record<string, unknown>) => Promise<SlackApiResponse>;

const MAX_AGENT_SESSION_TITLE_CHARS = 80;

export function isScheduledSlackTurn(auth: SlackAgentSessionAuth): boolean {
  return typeof auth?.attributes?.scheduledSegmentId === "string";
}

// Slack Stop names only the thread, which can also have isolated requester sessions.
// Keep exact live session/turn pairs so a late Stop can never cancel a later scheduled turn.
export async function trackSlackReply(auth: SlackAgentSessionAuth, thread: string, sessionId: string, turnId: string) {
  const attrs = auth?.attributes;
  if (!attrs || isScheduledSlackTurn(auth) || attrs.scheduledOccurrenceId || attrs.slackThreadId !== thread ||
      typeof attrs.slackTeamId !== "string" || typeof attrs.orgId !== "string" || typeof attrs.slackUserId !== "string") return;
  const [row] = await db.execute<{ cache_key: string }>(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    SELECT ${SLACK_ACTIVE_PREFIX}, id || ':' || ${thread} || ':' || ${sessionId} || ':' || ${turnId},
      ${JSON.stringify({ sessionId, turnId, userId: attrs.slackUserId })}, now() + interval '24 hours'
    FROM slack_connection WHERE "organizationId" = ${attrs.orgId} AND "slackTeamId" = ${attrs.slackTeamId} FOR KEY SHARE
    ON CONFLICT (key_prefix, cache_key) DO NOTHING
    RETURNING cache_key
  `, "objects");
  return row?.cache_key;
}

export async function currentSlackReply(connectionId: string, thread: string) {
  // A standalone DM command has its own timestamp. Only that case supplies a DM channel without a root.
  const [row] = await db.execute<{ value: string; root: string }>(sql`
    SELECT value, split_part(cache_key, ':', 3) AS root FROM chat_state_cache WHERE key_prefix = ${SLACK_ACTIVE_PREFIX}
      AND starts_with(cache_key, ${`${connectionId}:${thread}:`}) AND expires_at > now()
    ORDER BY updated_at DESC LIMIT 1
  `, "objects");
  return row ? { ...JSON.parse(row.value) as { sessionId: string; turnId: string; userId: string }, threadTs: row.root } : null;
}

export async function postSlackStoppedNote(botToken: string, event: SlackAgentSessionStoppedEvent, locale: Locale) {
  const who = `<@${event.userId}>`;
  const text = { en: `Stopped by ${who}`, zh: `${who} 已停止回复`, "pt-BR": `Interrompido por ${who}`, de: `Gestoppt von ${who}` };
  await callSlackApi({ botToken, api: { fetch: fetchSlack }, operation: "chat.postMessage",
    body: { channel: event.channelId, thread_ts: event.threadTs, text: text[locale] } });
}

function isTrackedSlackAgentTurn(auth: SlackAgentSessionAuth): boolean {
  return !isScheduledSlackTurn(auth) && auth?.attributes?.slackFollow !== "true";
}

type RawStoppedEvent = {
  type?: unknown;
  channel?: unknown;
  thread_ts?: unknown;
  user?: unknown;
};

/** Parse a signed Slack `agent_session_stopped` event for a thread-based agent session. */
export function parseAgentSessionStoppedEvent(payload: unknown): SlackAgentSessionStoppedEvent | null {
  const envelope = payload as { type?: unknown; event?: RawStoppedEvent } | null;
  if (envelope?.type !== "event_callback") return null;
  const event = envelope.event;
  if (event?.type !== "agent_session_stopped") return null;
  if (
    typeof event.channel !== "string" || !event.channel ||
    typeof event.thread_ts !== "string" || !event.thread_ts ||
    typeof event.user !== "string" || !event.user
  ) {
    return null;
  }
  return { channelId: event.channel, threadTs: event.thread_ts, userId: event.user };
}

/** Derive a concise title for a new Slack agent session from the opening user message. */
export function formatAgentSessionTitle(text: string | undefined): string | undefined {
  if (typeof text !== "string") return undefined;
  // Slack rejects pipe/vertical-bar separators in agents.sessions.rename with invalid_name.
  const normalized = text.replace(/[|｜¦]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (!normalized) return undefined;
  const chars = Array.from(normalized);
  if (chars.length <= MAX_AGENT_SESSION_TITLE_CHARS) return normalized;
  return `${chars.slice(0, MAX_AGENT_SESSION_TITLE_CHARS - 1).join("").trimEnd()}…`;
}

function buildStatusBody(input: {
  channelId: string;
  threadTs: string;
  status: SlackAgentSessionStatus;
  initiatorUserId?: string | null;
  title?: string;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    channel_id: input.channelId,
    thread_ts: input.threadTs,
    status: input.status,
  };
  if (input.status === "processing") {
    if (typeof input.initiatorUserId === "string" && input.initiatorUserId) {
      body.initiator_user_id = input.initiatorUserId;
    }
    if (typeof input.title === "string" && input.title) {
      body.title = input.title;
    }
  }
  return body;
}

function reportStatusResponse(
  response: SlackApiResponse & { warning?: unknown },
  channelId: string,
  status: SlackAgentSessionStatus,
): "ok" | "unsupported" | "failed" {
  if (response.ok !== true) {
    console.warn("Slack agents.sessions.setStatus returned not-ok", {
      channelId,
      status,
      error: response.error,
    });
    return typeof response.error === "string" && UNSUPPORTED_SESSION_ERRORS.has(response.error)
      ? "unsupported"
      : "failed";
  }
  if (typeof response.warning === "string" && response.warning.includes("missing_agent_session_stopped_event_subscription")) {
    console.warn("Slack agents.sessions.setStatus warning: subscribe to agent_session_stopped for native stop button", {
      channelId,
      warning: response.warning,
    });
  }
  return "ok";
}

async function requestSlackAgentSessionStatus(input: {
  request: (operation: string, body: Record<string, unknown>) => Promise<SlackApiResponse>;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
  status: SlackAgentSessionStatus;
  initiatorUserId?: string | null;
  title?: string;
}): Promise<SessionStatusOutcome> {
  if (!input.channelId || !input.threadTs) return "skipped";
  const body = buildStatusBody({
    channelId: input.channelId,
    threadTs: input.threadTs,
    status: input.status,
    initiatorUserId: input.initiatorUserId,
    title: input.title,
  });
  try {
    const response = await input.request("agents.sessions.setStatus", body);
    return reportStatusResponse(response as SlackApiResponse & { warning?: unknown }, input.channelId, input.status);
  } catch (error) {
    console.warn("Slack agents.sessions.setStatus failed", {
      channelId: input.channelId,
      status: input.status,
      error: error instanceof Error ? error.message : String(error),
    });
    return "failed";
  }
}

function syncEveAgentSessionStatus(
  state: SlackAgentSessionState,
  target: "processing" | "suspended",
  outcome: SessionStatusOutcome,
): void {
  if (outcome === "skipped") return;
  const now = Date.now();
  if (outcome === "ok") {
    state.agentSessionStatus = { atMs: now, status: target };
  } else if (outcome === "unsupported") {
    state.agentSessionStatus = { atMs: now, status: "unsupported" };
  } else {
    const prev = state.agentSessionStatus;
    state.agentSessionStatus = prev?.status === "processing" || prev?.status === "suspended"
      ? { ...prev, failedAtMs: now }
      : { atMs: now, failedAtMs: now, status: "failed" };
  }
}

/**
 * Best-effort update of a thread-based Slack agent session lifecycle status (`agents.sessions.setStatus`).
 * Never throws: workspaces or apps without Agent mode log a warning and continue normal messaging.
 */
export async function setSlackAgentSessionStatus(input: {
  request: (operation: string, body: Record<string, unknown>) => Promise<SlackApiResponse>;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
  status: SlackAgentSessionStatus;
  initiatorUserId?: string | null;
  title?: string;
}): Promise<boolean> {
  return (await requestSlackAgentSessionStatus(input)) === "ok";
}

/**
 * Best-effort `agents.sessions.setStatus` call when only a bot token is in hand
 * (e.g., webhook `agent_session_stopped` or sign-in `interaction.opened`).
 */
export async function setSlackAgentSessionStatusWithToken(input: {
  botToken: string;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
  status: SlackAgentSessionStatus;
  initiatorUserId?: string | null;
  title?: string;
  fetchFn?: SlackFetch;
}): Promise<boolean> {
  if (!input.botToken || !input.channelId || !input.threadTs) return false;
  return setSlackAgentSessionStatus({
    request: (operation, body) => callSlackApi({
      api: { fetch: input.fetchFn ?? fetchSlack },
      botToken: input.botToken,
      operation,
      body,
    }),
    channelId: input.channelId,
    threadTs: input.threadTs,
    status: input.status,
    initiatorUserId: input.initiatorUserId,
    title: input.title,
  });
}

/**
 * Best-effort rename of a thread-based Slack agent session (`agents.sessions.rename`).
 * Used for the opening DM turn because Eve's default `received` hook calls
 * `assistant.threads.setStatus` before `turn.started`, which can auto-create the session
 * before `agents.sessions.setStatus` runs.
 */
async function renameSlackAgentSession(input: {
  request: SlackApiRequest;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
  title: string | undefined;
}): Promise<boolean> {
  if (!input.channelId || !input.threadTs || !input.title) return false;
  try {
    const response = await input.request("agents.sessions.rename", {
      channel_id: input.channelId,
      thread_ts: input.threadTs,
      title: input.title,
    });
    if (response.ok !== true) {
      if (response.error === "invalid_name") {
        console.debug("Slack agents.sessions.rename skipped invalid_name; keeping Slack auto-title", {
          channelId: input.channelId,
        });
      } else {
        console.warn("Slack agents.sessions.rename returned not-ok", {
          channelId: input.channelId,
          error: response.error,
        });
      }
      return false;
    }
    return true;
  } catch (error) {
    console.warn("Slack agents.sessions.rename failed", {
      channelId: input.channelId,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** Mark an interactive (non-scheduled, non-follow) Slack turn as `processing` in Slack's Agent session UI. */
export async function startSlackAgentSessionTurn(input: {
  auth: SlackAgentSessionAuth;
  state: SlackAgentSessionState;
  request: SlackApiRequest;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
}): Promise<boolean> {
  if (!isTrackedSlackAgentTurn(input.auth)) return false;
  if (input.state.agentSessionStatus?.status === "unsupported") return false;
  const slackUserId = typeof input.auth?.attributes?.slackUserId === "string"
    ? input.auth.attributes.slackUserId
    : input.state.triggeringUserId;
  const isDm = input.state.wakaIsDm === true || Boolean(input.channelId?.startsWith("D"));
  const title = !input.state.wakaAgentSessionTitled && isDm
    ? formatAgentSessionTitle(input.state.wakaTypedText)
    : undefined;
  if (title) input.state.wakaAgentSessionTitled = true;
  const outcome = await requestSlackAgentSessionStatus({
    request: input.request,
    channelId: input.channelId,
    threadTs: input.threadTs,
    status: "processing",
    initiatorUserId: slackUserId,
    title,
  });
  syncEveAgentSessionStatus(input.state, "processing", outcome);
  if (outcome !== "unsupported" && outcome !== "skipped") {
    input.state.wakaAgentSessionActive = true;
  }
  if (outcome === "ok" && title) {
    await renameSlackAgentSession({
      request: input.request,
      channelId: input.channelId,
      threadTs: input.threadTs,
      title,
    });
  }
  return outcome === "ok";
}

/** Mark a Slack agent session as `suspended` while the turn is parked waiting for user input. */
export async function suspendSlackAgentSession(input: {
  auth: SlackAgentSessionAuth;
  state: SlackAgentSessionState;
  request: SlackApiRequest;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
}): Promise<boolean> {
  if (isScheduledSlackTurn(input.auth)) return false;
  if (input.state.agentSessionStatus?.status === "unsupported") return false;
  if (input.state.agentSessionStatus?.status === "suspended") {
    input.state.wakaAgentSessionActive = true;
    return true;
  }
  input.state.wakaAgentSessionActive = true;
  const outcome = await requestSlackAgentSessionStatus({
    request: input.request,
    channelId: input.channelId,
    threadTs: input.threadTs,
    status: "suspended",
  });
  syncEveAgentSessionStatus(input.state, "suspended", outcome);
  return outcome === "ok";
}

/** Transition a suspended Slack agent session back to `processing` once user input or sign-in settles. */
export async function resumeSlackAgentSession(input: {
  auth: SlackAgentSessionAuth;
  state: SlackAgentSessionState;
  request: SlackApiRequest;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
  requireActive?: boolean;
}): Promise<boolean> {
  if (isScheduledSlackTurn(input.auth)) return false;
  if (input.requireActive && !input.state.wakaAgentSessionActive) return false;
  if (input.state.agentSessionStatus?.status === "unsupported") return false;
  if (input.state.agentSessionStatus?.status === "processing") {
    input.state.wakaAgentSessionActive = true;
    return true;
  }
  input.state.wakaAgentSessionActive = true;
  const outcome = await requestSlackAgentSessionStatus({
    request: input.request,
    channelId: input.channelId,
    threadTs: input.threadTs,
    status: "processing",
  });
  syncEveAgentSessionStatus(input.state, "processing", outcome);
  return outcome === "ok";
}

/** Reset an active Slack agent session back to `active` when a turn settles or the session ends. */
export async function finishSlackAgentSessionTurn(input: {
  state: SlackAgentSessionState;
  request: SlackApiRequest;
  channelId: string | null | undefined;
  threadTs: string | null | undefined;
}): Promise<boolean> {
  if (input.state.wakaActiveTurnKey) {
    await db.execute(sql`DELETE FROM chat_state_cache
      WHERE key_prefix = ${SLACK_ACTIVE_PREFIX} AND cache_key = ${input.state.wakaActiveTurnKey}`)
      .catch(() => console.warn("Could not clear the Slack Stop target"));
    input.state.wakaActiveTurnKey = undefined;
  }
  if (!input.state.wakaAgentSessionActive) return false;
  input.state.wakaAgentSessionActive = false;
  // Eve's default clearStatus sets agentSessionStatus = null after resetting to "active".
  if (input.state.agentSessionStatus === null || input.state.agentSessionStatus?.status === "unsupported") {
    return false;
  }
  input.state.agentSessionStatus = null;
  return (await requestSlackAgentSessionStatus({
    request: input.request,
    channelId: input.channelId,
    threadTs: input.threadTs,
    status: "active",
  })) === "ok";
}
