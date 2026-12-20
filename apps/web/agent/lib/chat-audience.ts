import { db } from "@waka/db";

import { resolveSlackChannelPolicy } from "../../lib/slack-channel-policy";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import { slackThreadTarget } from "./slack-auth";
import { readSlackRoom, SLACK_VERIFICATION_MS, verifiedSlackAudience, type SlackAudience } from "./slack-channel-meta";
import { resolveSlackMember, scheduledSlackMember } from "./slack-member";
import { isExternalSlackSender, memberScope, requireMember, verifiedExternalSlackRoom, type MemberAuth } from "./tool-support";

export type SlackReviewRecipient = { userId: string; memberId: string; slackUserId: string };
type ChatAudience = {
  audience: SlackAudience;
  room?: [string, string];
  channelName?: string;
  teamAllowed: boolean;
  personalAccountsOnly?: boolean;
  policy?: Awaited<ReturnType<typeof resolveSlackChannelPolicy>>;
  recipient?: SlackReviewRecipient;
};
const unknown: ChatAudience = { audience: "unknown", teamAllowed: false };

async function slackRoom(auth: MemberAuth, signal: AbortSignal): Promise<ChatAudience> {
  const identity = memberScope(auth);
  const attrs = auth.current?.attributes;
  if (!identity || !attrs || typeof attrs.slackTeamId !== "string") return unknown;
  if (isExternalSlackSender(auth)) {
    const verified = await verifiedExternalSlackRoom(auth, signal);
    return verified ? { ...verified, audience: "external", teamAllowed: true } : unknown;
  }
  const team = attrs.slackTeamId;
  const scheduled = !!attrs.scheduledOccurrenceId;
  const thread = scheduled ? attrs.threadId : attrs.slackThreadId;
  if (typeof thread !== "string") return unknown;
  const { channelId } = slackThreadTarget(thread);
  const connection = await slackConnectionForTeam(team, true);
  if (connection?.organizationId !== identity.orgId) return unknown;
  const { botToken, botUserId } = connection;
  const room = await readSlackRoom(botToken, channelId, signal);
  if (channelId.startsWith("D") && room.audience !== "direct") return unknown;
  const verified = [botUserId];
  let reviewRecipient: SlackReviewRecipient | undefined;
  if (scheduled) {
    await requireMember(auth);
    const recipient = identity.memberId ?? attrs.scheduledRecipientMemberId;
    if (recipient === undefined && attrs.scheduledVisibility === "org" && room.audience === "external") {
      const policy = await resolveSlackChannelPolicy(identity.orgId, team, channelId);
      return { audience: "external", room: [team, channelId], policy, personalAccountsOnly: !connection.allowTeamAccountsInChannels,
        teamAllowed: policy.enabled && policy.workspaceAllowExternal && policy.allowExternalPrompt };
    }
    if (typeof recipient !== "string" || (room.audience === "direct" && !room.peer)) return unknown;
    const member = await db.query.member.findFirst({
      where: { id: recipient, organizationId: identity.orgId, ...(identity.userId && { userId: identity.userId }) },
      columns: { userId: true }, with: { user: { columns: { email: true } } },
    });
    if (!member) return unknown;
    const peer = room.audience === "direct" ? room.peer : undefined;
    const linked = await scheduledSlackMember(botToken, team, identity.orgId, member.user.email, peer, signal);
    if (linked?.id !== recipient) return unknown;
    reviewRecipient = { userId: member.userId, memberId: recipient, slackUserId: linked.slackUserId };
  } else {
    const sender = attrs.slackUserId;
    if (typeof sender !== "string" || (room.audience === "direct" && room.peer !== sender)) return unknown;
    const linked = await resolveSlackMember(sender, team, false, true, signal);
    if (!linked || linked.memberId !== identity.memberId || linked.userId !== identity.userId || linked.orgId !== identity.orgId) return unknown;
    verified.push(sender);
  }
  const audience = await verifiedSlackAudience(room.audience, botToken, team, channelId, verified, signal);
  const policy = audience === "external" ? await resolveSlackChannelPolicy(identity.orgId, team, channelId) : undefined;
  const teamAllowed = teamAudience(audience) || !!(policy?.enabled && policy.workspaceAllowExternal);
  return { audience, room: [team, channelId], ...(room.channelName ? { channelName: room.channelName } : {}), teamAllowed, policy, recipient: reviewRecipient,
    personalAccountsOnly: audience !== "direct" && !connection.allowTeamAccountsInChannels };
}

const TURN_CACHE_TTL_MS = 10 * 60_000;
const MAX_TURN_CACHE_ENTRIES = 512;

export function principalCacheKey(principal: NonNullable<MemberAuth["current"]>): string {
  const attrs = principal.attributes ?? {};
  return JSON.stringify([
    principal.authenticator,
    principal.principalType,
    principal.principalId,
    attrs.orgId ?? null,
    attrs.memberId ?? null,
    attrs.userId ?? null,
    attrs.slackTeamId ?? null,
    attrs.slackUserId ?? null,
    attrs.slackThreadId ?? null,
    attrs.imessageThreadId ?? null,
    attrs.imessageChatType ?? null,
    attrs.imessageGroupTrusted ?? null,
    attrs.imessageExternalSender ?? null,
    attrs.threadId ?? null,
    attrs.slackExternalSender ?? null,
    attrs.scheduledOccurrenceId ?? null,
    attrs.scheduledVisibility ?? null,
    attrs.scheduledRecipientMemberId ?? null,
  ]);
}

function readTurnCache(key: string): Promise<ChatAudience> | undefined {
  const entry = turnReads.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    turnReads.delete(key);
    return undefined;
  }
  // Refresh LRU recency.
  turnReads.delete(key);
  turnReads.set(key, entry);
  return entry.promise;
}

function writeTurnCache(key: string, promise: Promise<ChatAudience>): void {
  turnReads.delete(key);
  if (turnReads.size >= MAX_TURN_CACHE_ENTRIES) {
    const oldest = turnReads.keys().next().value;
    if (oldest !== undefined) turnReads.delete(oldest);
  }
  turnReads.set(key, { promise, expiresAt: Date.now() + TURN_CACHE_TTL_MS });
}

// Share directory reads for one principal and turn across concurrent and sequential evaluations.
// Execution and delivery omit the cache key so live writes always perform a fresh check
// (coalescing only simultaneous in-flight lookups for the exact same principal).
const signalReads = new WeakMap<AbortSignal, Map<string, Promise<ChatAudience>>>();
const turnReads = new Map<string, { promise: Promise<ChatAudience>; expiresAt: number }>();
const inFlightReads = new Map<string, Promise<ChatAudience>>();

function withAbortSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

function readSlackRoomOnce(auth: MemberAuth, principalKey: string, signal?: AbortSignal): Promise<ChatAudience> {
  let pending = inFlightReads.get(principalKey);
  if (!pending) {
    const deadline = AbortSignal.timeout(SLACK_VERIFICATION_MS);
    pending = withAbortSignal(slackRoom(auth, deadline), deadline).catch(() => {
      console.warn("Slack audience lookup failed; falling back to restricted mode");
      return unknown;
    }).finally(() => {
      if (inFlightReads.get(principalKey) === pending) inFlightReads.delete(principalKey);
    });
    inFlightReads.set(principalKey, pending);
  }
  return signal ? withAbortSignal(pending, signal) : pending;
}

export async function chatAudience(auth: MemberAuth, readScope?: AbortSignal | { id: string } | null): Promise<ChatAudience> {
  const principal = auth.current;
  if (!principal) return unknown;
  if (principal.authenticator !== "waka-slack") {
    if (principal.authenticator === "waka-imessage" && principal.attributes?.imessageChatType === "group") {
      const threadId = principal.attributes.imessageThreadId;
      if (typeof threadId !== "string" || !threadId) return unknown;
      const isExternal = principal.attributes.imessageExternalSender === "true";
      const trusted = !isExternal && principal.attributes.imessageGroupTrusted !== "false";
      return trusted
        ? { audience: "private", room: ["imessage", threadId], teamAllowed: true }
        : { audience: "external", room: ["imessage", threadId], teamAllowed: false };
    }
    return ["waka-web", "waka-telegram", "waka-whatsapp", "waka-imessage"].includes(principal.authenticator) ? { audience: "direct", teamAllowed: true } : unknown;
  }
  const key = principalCacheKey(principal);
  if (readScope instanceof AbortSignal) {
    readScope.throwIfAborted();
    let cache = signalReads.get(readScope);
    if (!cache) signalReads.set(readScope, cache = new Map());
    let result = cache.get(key);
    if (!result) cache.set(key, result = readSlackRoomOnce(auth, key, readScope));
    return result;
  }
  if (readScope && typeof readScope.id === "string" && readScope.id) {
    const turnKey = `${readScope.id}\0${key}`;
    const cached = readTurnCache(turnKey);
    if (cached) return cached;
    const result = readSlackRoomOnce(auth, key);
    writeTurnCache(turnKey, result);
    return result;
  }
  return readSlackRoomOnce(auth, key);
}

type TurnAudienceContext = {
  session: { auth: MemberAuth };
  turn?: { id: string } | null;
  memo?: <T>(key: unknown, read: () => Promise<T>) => Promise<T>;
};

/**
 * Resolve Slack room audience once per turn for `defineDynamic` assembly.
 * Uses Eve's durable `ctx.memo` (surviving serverless step boundaries) plus string-keyed
 * single-flight deduplication in `chatAudience` so all dynamic tools, instructions, skills,
 * and MCP definitions share a single Slack directory lookup and keep the prompt prefix stable.
 */
export async function turnChatAudience(ctx: TurnAudienceContext): Promise<ChatAudience> {
  const principal = ctx.session.auth.current;
  if (!principal || principal.authenticator !== "waka-slack" || !ctx.turn?.id || !ctx.memo) {
    return chatAudience(ctx.session.auth, ctx.turn);
  }
  const turn = ctx.turn;
  return ctx.memo(
    ["chat-audience", principalCacheKey(principal), turn.id],
    () => chatAudience(ctx.session.auth, turn),
  );
}

export function teamAudience(audience: SlackAudience) {
  return audience === "direct" || audience === "public" || audience === "private" || audience === "group";
}

export async function requireTeamAudience(auth: MemberAuth) {
  const { audience, teamAllowed } = await chatAudience(auth);
  if (!teamAllowed) throw new Error("Team resources are unavailable in this chat.");
  return audience;
}

export function slackNeedsReview(room: ChatAudience, scheduled = false) {
  return !room.teamAllowed || (room.audience === "external" &&
    (scheduled ? room.policy?.newPostsMode : room.policy?.threadReplyMode) !== "auto");
}

export async function requireScheduledSlackAudience(auth: MemberAuth, room?: ChatAudience) {
  const current = room ?? await chatAudience(auth);
  const { audience, policy, teamAllowed, recipient } = current;
  if (policy?.enabled && !policy.workspaceAllowExternal) throw new Error("slack_external_paused");
  if (!teamAllowed || (auth.current?.attributes.scheduledVisibility !== "org" && audience !== "direct")) {
    throw new Error("slack_task_audience_unavailable");
  }
  if (slackNeedsReview(current, true)) {
    if (!recipient) throw new Error("slack_preview_requires_member");
    return recipient;
  }
}
