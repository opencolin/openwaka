import { AsyncLocalStorage } from "node:async_hooks";
import { captureProductEvent } from "../../lib/analytics/product-server";
import { agentActor, approvalPresentation } from "../lib/product-events";
import { chatAudience, requireScheduledSlackAudience, slackNeedsReview, teamAudience } from "../lib/chat-audience";
import { db, teamDocReader } from "@waka/db";
import {
  postCompletedSlackReply, slackChannel, slackContinuationToken, type SlackUserInfo,
  type SlackChannelState, type SlackEventContext, type SlackHandle, type SlackThread, type SlackInboundMessageContext, type SlackMentionResult, type SlackMessage, type SlackRenderHandler,
} from "eve/channels/slack";
import type { ChannelEventContext, RouteHandlerArgs } from "eve/channels";
import { call } from "eve/events";
import type { SessionReader } from "eve/sessions";

import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { exportDocPdf } from "../../lib/api/doc-pdf";
import { recordAiReadiness } from "../../lib/ai-readiness";
import { withWebhookEvent } from "../../lib/event-log";
import { resolveSlackChannelPolicy } from "../../lib/slack-channel-policy";
import { readSlackRoom, verifiedSlackAudience } from "../lib/slack-channel-meta";
import { loadTopLevelSlackChannelContext } from "../lib/slack-channel-history";
import { SLACK_EXTERNAL_NOTICE } from "../lib/slack-refusal";
import { isSlackExternalPermissionsEnabled, isSlackExternalUxEnabled } from "../../lib/feature-flags";
import { resolveSlackBotToken } from "../../lib/slack-connection";
import {
  clearTrackedInteractions,
  extractPlainMessageText,
  interactionLocale,
  isRedirectedSlackDecision,
  localizeSlackApprovalCard,
  resolveTypedApprovalInput,
  shouldKeepSlackInteractionOpen,
  stripSlackBotMention,
  trackOpenedInteraction,
  trackSettledInteraction,
  type ApprovalUxState,
} from "../lib/approval-ux";
import { slackBatchSelection, slackBudgetSelection } from "../lib/batch-channel-controls";
import {
  SLACK_SIGN_IN_CANCEL_ACTION_ID,
  SLACK_SIGN_IN_OPEN_ACTION_ID,
  consumeSlackSignInResponseUrl,
  deliverSlackSignInResponseUrl,
  parseSignInTarget,
  parseSlackSignInCancelPayload,
  postSlackDmSignInCard,
  readSlackSignInSettled,
  resolveSignInLocale,
  signInEnding,
  slackSignInEndedCard,
  slackSignInOpenCard,
  slackSignInResumingStatus,
  storeSlackSignInResponseUrl,
  storeSlackSignInSettled,
  type SlackSignInState,
} from "../lib/slack-sign-in";
import { connectedAccountLabel, signInMember } from "../lib/telegram-sign-in";
import { downloadLink, publishedDocPdf } from "../lib/doc-export";
import { creditNotice } from "../lib/credit-notice";
import { deliverFinalReply } from "../lib/final-reply";
import { sessionIdentity } from "../lib/identity";
import { failScheduledRun, finishScheduledRun, scheduledDeliveryParts } from "../lib/scheduled-result";
import { scheduledSessionAddress } from "../lib/scheduled-run";
import { sharedSlackThread, slackDeliveryTarget, slackSessionAddress, verifySlackScheduledRun } from "../lib/slack-auth";
import {
  discardSlackTurn, handleSlackReviewAction, isExternalSlackTurn, markExternalSlackTurn, privateSlackNotice, reviewSlackReply,
  SLACK_EXT_REVIEW_ACTION_IDS,
} from "../lib/slack-external-review";
import {
  currentSlackReply,
  finishSlackAgentSessionTurn,
  postSlackStoppedNote,
  trackSlackReply,
  isScheduledSlackTurn,
  parseAgentSessionStoppedEvent,
  resumeSlackAgentSession,
  setSlackAgentSessionStatusWithToken,
  startSlackAgentSessionTurn,
  suspendSlackAgentSession,
  type SlackAgentSessionState,
} from "../lib/slack-agent-session";
import {
  followsSlackThread,
  greetJoinedChannel,
  isSlackChannelJoinMessage,
  isSlackHelp,
  isWakaChannelJoin,
  parseSlackChannelJoinMessage,
  reactToSlackMessage,
  slackTextControl,
  slackHelp,
  slackModelFooter,
  SLACK_REFUSAL,
  slackTeamLocale,
} from "../lib/slack-follow";
import { parseModelCommand, turnModel } from "../lib/model-selection";
import { buildSlackReplyPayload, linkifySlackMarkdown } from "../lib/slack-markdown";
import { resolveSlackMember, resolveSlackSender } from "../lib/slack-member";
import { claimPublicSlackRefusal, muteSlackThread, recordSlackInboundEvent, recordWakaSlackEcho, slackThreadActivity, unmuteSlackThread } from "../lib/slack-thread-cache";
import { fetchSlack, slackWebhookContext, slackWebhookPayload, verifySlackWebhook, type SlackWebhookConnection } from "../lib/slack-webhook";
import { slackMentionLookup } from "../lib/team-directory";
import { applySkillCommand, availableSkillNames } from "../lib/skill-command";
import { isExternalSlackSender, memberScope, record, requireMember, sameInteractiveRequester, type MemberAuth } from "../lib/tool-support";
import { turnFailureNotice } from "../lib/turn-failure";
import { memberAuth } from "../lib/whatsapp-auth";
import { SLACK_FILE_LIMIT } from "../lib/whatsapp-files";

function slackMemberAuth(connection: SlackWebhookConnection, member: NonNullable<Awaited<ReturnType<typeof resolveSlackMember>>>,
  slackUserId: string, slackThreadId: string, extra?: Record<string, string>) {
  const auth = memberAuth("waka-slack", member, { slackTeamId: connection.slackTeamId, slackUserId, slackThreadId, ...extra });
  // Eve persists the principal (including issuer), but not its attributes, on delivery.admitted.
  // Bind a shared caller to the exact Slack account and membership even after relinking.
  if (sharedSlackThread(slackThreadId, connection)) auth.issuer = `slack:${connection.id}:${member.memberId}:${slackUserId}`;
  return auth;
}

function externalAuth(orgId: string, slackTeamId: string, slackUserId: string, slackThreadId: string) {
  const store = slackWebhookContext.getStore();
  return { auth: memberAuth("waka-slack", { orgId, userId: null, memberId: null }, {
    slackTeamId, slackUserId, slackThreadId, slackExternalSender: "true", ...store?.batch, ...store?.budget,
  }) };
}

// Save only the command and exact trigger timestamp, never the surrounding thread text.
function slackModelTrigger(message: SlackMessage, botUserId: string): Record<string, string> {
  const text = stripSlackBotMention(message.text ?? "", botUserId).replace(/^([ \t]*)&gt;/gm, "$1>");
  const command = parseModelCommand(text);
  return command ? { slackMessageTs: message.ts, slackModelCommand: command } : {};
}

// A DM or @mention. Channel refusals stay private unless the team has public notices enabled.
async function authenticate(ctx: SlackInboundMessageContext, message: SlackMessage) {
  const userId = message.author?.userId;
  const store = slackWebhookContext.getStore();
  const connection = store?.connection;
  if (!connection || !userId || message.author?.isBot) return null;
  const { channelId, threadTs } = ctx.slack;
  const isDirectMessage = message.raw.channel_type === "im" || channelId.startsWith("D");
  const slackTeamId = message.installationTeamId ?? message.teamId;
  const orgId = connection.organizationId;
  const policy = isDirectMessage ? undefined : await resolveSlackChannelPolicy(orgId, connection.slackTeamId, channelId);
  // One observation per organization's refusal reason and audience each hour across workers.
  const refused = (reason: "workspace_policy" | "guest" | "unknown" | "external") => {
    const hour = Math.floor(Date.now() / 3_600_000);
    const audience = isDirectMessage ? "direct" : "room";
    captureProductEvent("waka_channel_access_refused", {
      orgId, source: "slack", key: [orgId, reason, audience, hour].join("/"), at: new Date(hour * 3_600_000),
    }, { channel: "slack", reason, audience_class: audience });
  };
  function recordRefusal(rule: "external_paused" | "membership_required") {
    if (ctx.edit) return;
    const timestamp = Number(message.ts);
    captureProductEvent("waka_policy_blocked", {
      orgId, source: "slack", key: channelId + ":" + message.ts,
      at: Number.isFinite(timestamp) ? new Date(timestamp * 1000) : undefined,
    }, { channel: "slack", chat_type: isDirectMessage ? "p2p" : "group", rule_class: rule });
  }
  if (policy?.enabled && !policy.workspaceAllowExternal &&
      (await readSlackRoom(connection.botToken, channelId)).audience === "external") {
    recordRefusal("external_paused");
    if (!ctx.edit) refused("workspace_policy");
    if (!ctx.edit) await ctx.thread.postEphemeral(userId, { text: SLACK_EXTERNAL_NOTICE.paused[await slackTeamLocale(orgId)] });
    return null;
  }
  const sender = await resolveSlackSender(userId, slackTeamId, !ctx.edit, policy?.enabled ? "external" : false);
  const withHistory = async (result: NonNullable<SlackMentionResult>) => {
    store.sender = result.auth?.attributes;
    if (isDirectMessage && !ctx.edit && !message.attachments?.length && isSlackHelp(message.text, connection.botUserId)) {
      await ctx.thread.post({ text: slackHelp(await slackTeamLocale(orgId)) });
      captureProductEvent("waka_help_opened", { userId: sender && "member" in sender ? sender.member.userId : null, orgId, source: "slack", key: JSON.stringify([orgId, channelId, message.ts]) }, { surface: "direct_message", channel: "slack" });
      return null;
    }
    if (ctx.edit || isDirectMessage || slackTeamId !== connection.slackTeamId ||
        (message.threadTs && message.threadTs !== message.ts)) return result;
    const channelContext = await loadTopLevelSlackChannelContext({
      botToken: connection.botToken, slackTeamId: connection.slackTeamId, channelId, triggerTs: message.ts,
    });
    return channelContext ? { ...result, context: [channelContext] } : result;
  };
  if (sender && "external" in sender && !ctx.edit && slackTeamId === connection.slackTeamId &&
      policy?.enabled && policy.workspaceAllowExternal && policy.allowExternalPrompt &&
      (await readSlackRoom(connection.botToken, channelId)).audience === "external") {
    const result = externalAuth(orgId, slackTeamId, userId, slackContinuationToken({ channelId, threadTs }));
    Object.assign(result.auth.attributes, slackModelTrigger(message, connection.botUserId));
    return withHistory(result);
  }
  const member = sender && "member" in sender ? sender.member : null;
  if (!member) {
    recordRefusal("membership_required");
    if (!ctx.edit) {
      refused(sender && "guest" in sender ? "guest" : sender && "external" in sender ? "external" : "unknown");
      const upgraded = await isSlackExternalUxEnabled({ team: { id: connection.organizationId } });
      const text = SLACK_REFUSAL[sender && "guest" in sender ? "guest" : upgraded ? "unknown" : "legacy"][await slackTeamLocale(connection.organizationId)];
      await ctx.thread.startTyping();
      if (isDirectMessage || (upgraded && await claimPublicSlackRefusal(connection.organizationId, channelId, threadTs))) {
        await ctx.thread.post({ text });
      } else {
        await ctx.thread.postEphemeral(userId, { text });
      }
    }
    return null;
  }
  if (!ctx.edit && !isDirectMessage && message.threadTs && message.threadTs !== message.ts &&
      ctx.isBotMentioned() && await slackThreadActivity(connection, channelId, threadTs) === "muted") {
    const verified = await resolveSlackMember(userId, slackTeamId, false, true);
    if (verified?.orgId === orgId && verified.userId === member.userId &&
        await unmuteSlackThread(connection.id, channelId, threadTs, message.ts)) {
      captureProductEvent("waka_slack_thread_control", { orgId, userId: member.userId, source: "slack", key: channelId + ":" + message.ts },
        { action: "unmute" });
    }
  }
  if (!ctx.edit && !message.attachments?.length && typeof message.text === "string") {
    store.typedText = stripSlackBotMention(message.text, connection.botUserId);
    store.isDirectMessage = isDirectMessage;
  }
  const auth = slackMemberAuth(connection, member, userId, slackContinuationToken(ctx.slack),
    slackModelTrigger(message, connection.botUserId));
  if (auth.issuer && (ctx.edit || threadTs !== message.ts)) {
    store.sender = auth.attributes;
    const session = await ctx.resolveSession();
    if (session && (await slackSessionState(session, auth)).blocked) {
      // Don't leave a bystander's "yes" queued as a new request after the owner responds.
      if (!ctx.edit) await ctx.thread.postEphemeral(userId, { text: {
        en: "Someone else has an open request in this thread. Please try again after they respond.",
        zh: "这个话题里有人在等回复。请等对方处理完再试。",
        "pt-BR": "Outra pessoa tem uma solicitação em aberto nesta conversa. Tente novamente depois que ela responder.",
        de: "Eine andere Person hat hier eine offene Anfrage. Bitte versuche es nach ihrer Antwort erneut.",
      }[await slackTeamLocale(orgId)] });
      return null;
    }
  }
  return withHistory({ auth });
}

// A reply in a followed thread that doesn't mention Waka. The model decides whether it is meant for Waka.
// Only the missing Slack @mention is a fact here; whether the reply is for Waka is left to the model, which may be named
// in plain text or asked without a name.
const FOLLOW_GUIDANCE = "You are part of this Slack thread, so you see replies people send each other. This reply has " +
  "no Slack @mention of you, but people also address you by name or ask you without naming you. Read the thread first. " +
  "Answer when it's meant for you: a question or request to you, or a follow-up to something you said. Call `no_reply` " +
  "when people are talking to each other, and once your part is done, don't join their conversation again.";

// Eve 1.18 keeps the caller on a retained turn. Later delivery.admitted events
// (including a teammate steering) do not own it. Rebuild ownership from its
// opening delivery on every webhook, including DM-routed cards and cold starts.
async function slackSessionState(session: SessionReader, auth: { principalId: string; principalType: string; issuer?: string }) {
  let active = true; // A session may exist before its first turn.started.
  const deliveries = new Set<string>();
  const interactions = new Map<string, string | undefined>();
  let ownedTurn: string | undefined;
  for await (const event of session.stream({ follow: false })) {
    if (event.type === "delivery.admitted") {
      const { principal, deliveryId } = event.data;
      if (principal?.id === auth.principalId && principal.type === auth.principalType && principal.issuer === auth.issuer) {
        deliveries.add(deliveryId);
      }
    } else if (event.type === "delivery.settled") {
      deliveries.delete(event.data.deliveryId);
    } else if (event.type === "turn.started") {
      active = true;
      const { cause, turnId } = event.data;
      ownedTurn = "deliveryId" in cause && deliveries.has(cause.deliveryId) ? turnId : undefined;
    } else if (event.type === "turn.settled" || event.type === "session.ended") {
      active = false;
      ownedTurn = undefined;
      interactions.clear();
    } else if (event.type === "interaction.opened") {
      const turnId = event.scope?.turnId;
      interactions.set(event.data.interactionId, turnId === ownedTurn ? ownedTurn : undefined);
    } else if (event.type === "interaction.settled") interactions.delete(event.data.interactionId);
  }
  return { interactions, active, blocked: [...interactions.values()].includes(undefined) };
}

/**
 * Replies in a followed thread or during an active initial mention reach the agent
 * as the sender's own member, quietly: no status until a tool runs, and nothing at all when the turn ends with
 * no_reply. Only senders who resolve to a full workspace member of the team without creating one get through; guests,
 * unknown senders, bots, top-level channel messages and unfollowed threads are dropped without a reply. Mentions and
 * DMs keep their own handlers.
 */
async function followThread(ctx: SlackInboundMessageContext, message: SlackMessage) {
  const userId = message.author?.userId;
  const store = slackWebhookContext.getStore();
  const connection = store?.connection;
  if (!connection || !userId || message.author?.isBot !== false || ctx.isBotMentioned() ||
      message.raw.channel_type === "im") return null;
  const { channelId, threadTs } = ctx.slack;
  // A top-level message starts no conversation; an edit reaches only a thread that already has a session.
  if (!ctx.edit && (!message.threadTs || message.threadTs === message.ts)) return null;
  if (!threadTs) return null;
  const slackTeamId = message.installationTeamId ?? message.teamId;
  if (slackTeamId !== connection.slackTeamId) return null;
  const activity = await slackThreadActivity(connection, channelId, threadTs, userId);
  if (!activity || activity === "muted") return null;
  const member = await resolveSlackMember(userId, slackTeamId, false, true);
  if (!member) return null;
  const policy = await resolveSlackChannelPolicy(member.orgId, connection.slackTeamId, channelId);
  if (policy.enabled && !policy.workspaceAllowExternal &&
      (await readSlackRoom(connection.botToken, channelId)).audience === "external") return null;
  const auth = slackMemberAuth(connection, member, userId, slackContinuationToken(ctx.slack), {
    ...slackModelTrigger(message, connection.botUserId), slackFollow: "true",
  });
  store.sender = auth.attributes;
  const session = await ctx.resolveSession();
  const state = session && await slackSessionState(session, auth);
  if (state?.blocked) return null;
  // Evaluate the original mrkdwn before Eve wraps the text in thread context and guidance.
  store.keepInteractionOpen = shouldKeepSlackInteractionOpen(message.text, connection.botUserId);
  if (state?.interactions.size && store.keepInteractionOpen) return null;
  // The first reply may have landed while resolving the member and reading the session.
  if (activity === "mentioned" && !state?.active && !await followsSlackThread(connection, channelId, threadTs)) return null;
  return {
    auth,
    status: "deferred" as const,
    guidance: FOLLOW_GUIDANCE,
  };
}

export const uploadDocPdf: SlackRenderHandler<"call.settled"> = async (event, ctx, next) => {
  const file = publishedDocPdf(event.data, call(ctx.view, event.data.callId)?.name);
  if (!file) return next();
  const { orgId, userId } = await requireMember({ current: ctx.session.auth.current });
  const principal = ctx.session.auth.current;
  const attrs = principal?.attributes;
  const target = slackDeliveryTarget(attrs, ctx.channel.slack);
  if (principal?.authenticator !== "waka-slack" || !target || attrs?.slackTeamId !== ctx.channel.state.installationTeamId) return next();
  const canDeliver = async () => {
    const room = await chatAudience({ current: principal });
    if (attrs?.scheduledOccurrenceId) {
      return teamAudience(room.audience) && !await requireScheduledSlackAudience({ current: principal }, room) &&
        !await isExternalSlackTurn(orgId, ctx.session.id, ctx.session.turn.id);
    }
    return !!(userId || isExternalSlackSender(ctx.session.auth)) && !slackNeedsReview(room);
  };
  if (!await canDeliver()) return next();
  const { bytes } = await exportDocPdf({
    docId: file.docId, ...(userId ? { organizationId: orgId, userId } : teamDocReader(orgId)), version: file.version, snapshot: file.snapshot, blobs: workspaceBlobStore(),
  });
  if (attrs?.scheduledOccurrenceId && !await canDeliver()) return next();
  try {
    await ctx.channel.slack.uploadFiles([{ filename: file.filename, data: Buffer.from(bytes), mimeType: "application/pdf" }]);
  } catch {
    if (await canDeliver()) {
      await postCompletedSlackReply(ctx.channel, linkifySlackMarkdown(downloadLink(file)));
    }
  }
  await next();
};

type ReviewState = SlackChannelState & {
  wakaExternal?: boolean;
  wakaReviewId?: string;
  wakaModelReaction?: { timestamp: string; name: string };
  wakaInternal?: boolean;
};

function externalTurn(ctx: { channel: { state: ReviewState } }) {
  return ctx.channel.state.wakaExternal;
}

async function scheduledDelivery(ctx: ChannelEventContext<SlackEventContext>, segmentId: string) {
  const auth = ctx.session.auth.current;
  const target = slackDeliveryTarget(auth?.attributes, ctx.channel.slack);
  if (!auth || !target || auth.attributes.slackTeamId !== ctx.channel.state.installationTeamId) throw new Error("slack_thread_unavailable");
  await verifySlackScheduledRun(sessionIdentity({ current: auth }), segmentId, target.id, ctx.channel.state.installationTeamId);
  const room = await chatAudience({ current: auth });
  return { recipient: await requireScheduledSlackAudience({ current: auth }, room), internal: teamAudience(room.audience) };
}

async function postScheduledFailure(ctx: ChannelEventContext<SlackEventContext>, segmentId: string, text: string) {
  if (!(await scheduledDelivery(ctx, segmentId)).recipient) {
    await postCompletedSlackReply(ctx.channel, linkifySlackMarkdown(text));
  }
}

// Once a turn requires review, a subsequent directory lookup cannot make its output public.
async function checkReplyAudience(ctx: ChannelEventContext<SlackEventContext>, turnId?: string) {
  const auth = ctx.session.auth.current ?? ctx.session.auth.initiator;
  if (auth?.attributes.scheduledSegmentId) {
    // Scheduled text is delivered separately after a second check. Suppress public tool events for previews.
    const orgId = auth.attributes.orgId;
    if (typeof orgId === "string" && await isSlackExternalPermissionsEnabled({ team: { id: orgId } })) {
      const room = await chatAudience({ current: auth });
      (ctx.channel.state as ReviewState).wakaExternal = slackNeedsReview(room, true);
    }
    return { review: false, internal: false };
  }
  const state = ctx.channel.state as ReviewState;
  state.wakaExternal ||= auth?.authenticator !== "waka-slack" ||
    auth.attributes.slackTeamId !== state.installationTeamId ||
    auth.attributes.slackThreadId !== slackContinuationToken(ctx.channel.slack);
  if (!state.wakaExternal) {
    const room = await chatAudience({ current: auth });
    state.wakaInternal = teamAudience(room.audience);
    state.wakaExternal = slackNeedsReview(room);
  }
  const scope = memberScope({ current: auth });
  const activeTurn = turnId ?? ctx.session.turn.id;
  if (scope && ctx.session.id && activeTurn) {
    // A Doc may have been staged during a transient audience lookup failure.
    if (!state.wakaExternal && !turnId) state.wakaExternal = await isExternalSlackTurn(scope.orgId, ctx.session.id, activeTurn);
    if (state.wakaExternal) await markExternalSlackTurn(scope.orgId, ctx.session.id, activeTurn, scope.userId).catch(() => undefined);
  }
  return { review: state.wakaExternal, internal: !state.wakaExternal && state.wakaInternal === true };
}

async function slackReplyMarkdown(ctx: ChannelEventContext<SlackEventContext>, value: string, internal: boolean, footer = "") {
  const { orgId, slackTeamId } = ctx.session.auth.current?.attributes ?? {};
  // Slack Connect can allow automatic delivery without granting directory access.
  const mentions = internal && !externalTurn(ctx) && !isExternalSlackSender(ctx.session.auth) &&
    !ctx.channel.slack.channelId.startsWith("D") && value.includes("@") &&
    typeof orgId === "string" && typeof slackTeamId === "string"
    ? await slackMentionLookup(orgId, slackTeamId) : undefined;
  const text = linkifySlackMarkdown(value, { mentions }) + footer;
  return { text, table: text.includes("|") ? buildSlackReplyPayload(text) : null };
}

// A custom Eve resolver bypasses its profile cache. Share raw lookups across requests, never room permissions.
const senderProfiles = new Map<string, { profile: Promise<SlackUserInfo | undefined>; expiresAt: number }>();

function senderProfile(key: string, lookup: () => Promise<SlackUserInfo>) {
  const cached = senderProfiles.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.profile;
  const entry = {
    expiresAt: Date.now() + 60 * 60_000,
    profile: lookup().catch(() => {
      entry.expiresAt = Date.now() + 60_000;
      return undefined;
    }),
  };
  senderProfiles.delete(key);
  if (senderProfiles.size >= 1_000) senderProfiles.delete(senderProfiles.keys().next().value!);
  senderProfiles.set(key, entry);
  return entry.profile;
}

function internalSlackRoom(botToken: string, teamId: string, botUserId: string, channelId: string) {
  // Preserve names if room verification stalls past Eve's two-second user lookup budget.
  const signal = AbortSignal.timeout(1_500);
  const verified = readSlackRoom(botToken, channelId, signal)
    .then(room => verifiedSlackAudience(room.audience, botToken, teamId, channelId, [botUserId], signal))
    .then(teamAudience).catch(() => false);
  return Promise.race([verified, new Promise<boolean>(resolve => signal.addEventListener("abort", () => resolve(false), { once: true }))]);
}

// Eve's synchronous card renderer receives a session view but no channel state. Scope the
// pending locales to each render, including answer previews and settlement after a replay.
const renderingApprovals = new AsyncLocalStorage<ApprovalUxState["wakaPendingApprovals"]>();

const slack = slackChannel({
  botName: "Waka",
  uploadPolicy: { maxBytes: SLACK_FILE_LIMIT },
  turnPolicy: "steer",
  messageContext: { users: {
    name: true,
    email: true,
    async resolve({ teamId, userId }, lookup) {
      const scope = slackWebhookContext.getStore();
      const connection = scope?.connection;
      if (!connection || connection.slackTeamId !== teamId) {
        const { displayName, realName } = await lookup();
        return { displayName, realName };
      }
      const channel = scope.channelId;
      const allowEmail = channel && (channel.startsWith("D") || scope.channelType === "im" ||
        (scope.allowSenderEmail ??= internalSlackRoom(connection.botToken, teamId, connection.botUserId, channel)));
      const profile = await senderProfile(JSON.stringify([connection.botTokenSealed, userId]), lookup);
      if (!profile || await allowEmail) return profile;
      return { displayName: profile.displayName, realName: profile.realName };
    },
  } },
  threadContext: { since: "thread-root" },
  api: { fetch: fetchSlack },
  credentials: {
    // The HTTP wrapper verifies the signature before dispatching connected workspace events to Eve.
    webhookVerifier: () => Boolean(slackWebhookContext.getStore()?.connection),
    botToken: ({ teamId }) => {
      const verified = slackWebhookContext.getStore()?.connection;
      if (!verified) return resolveSlackBotToken({ teamId });
      if (verified.slackTeamId !== teamId) throw new Error("slack_not_configured");
      return verified.botToken;
    },
  },
  onAppMention: authenticate,
  onDirectMessage: authenticate,
  onMessage: followThread,
  approvalChannel: (_request, ctx) => externalTurn(ctx as ChannelEventContext<SlackEventContext>) ? "direct-message" : "thread",
  async onAnswers(ctx, submission) {
    const { channelId, threadTs, teamId } = ctx.slack;
    const store = slackWebhookContext.getStore();
    const connection = store?.connection;
    if (!connection) return null;
    const strict = await isSlackExternalPermissionsEnabled({ team: { id: connection.organizationId } });
    if (strict && teamId !== connection.slackTeamId) return null;
    const slackUserId = submission.user.id;
    const member = await resolveSlackMember(slackUserId, teamId, false, strict);
    const slackThreadId = slackContinuationToken({ channelId, threadTs });
    // Return null before Eve can respond or retire the original controls.
    const ownsRequest = async (auth: ReturnType<typeof memberAuth>) => {
      const session = await store.resolveSession?.(slackSessionAddress(slackThreadId, connection, auth.attributes));
      const state = session && await slackSessionState(session, auth);
      if (state && submission.answers.length && submission.answers.every(answer => state.interactions.get(answer.interactionId))) return true;
      const locale = await slackTeamLocale(connection.organizationId);
      await ctx.thread.postEphemeral(slackUserId, { text: {
        en: "Only the person who requested this can respond to an open request.",
        zh: "只有发起人能回复这项待处理的请求。",
        "pt-BR": "Só quem fez a solicitação pode responder enquanto ela estiver aberta.",
        de: "Nur wer die Anfrage gestellt hat, kann darauf antworten, solange sie offen ist.",
      }[locale] });
      return false;
    };
    if (member) {
      const auth = slackMemberAuth(connection, member, slackUserId, slackThreadId, { ...store.batch, ...store.budget });
      return await ownsRequest(auth) ? { auth } : null;
    }
    if (!strict || !teamId || channelId.startsWith("D")) return null;
    const policy = await resolveSlackChannelPolicy(connection.organizationId, teamId, channelId);
    if (!policy.enabled || !policy.workspaceAllowExternal || !policy.allowExternalPrompt ||
        (await readSlackRoom(connection.botToken, channelId)).audience !== "external") return null;
    const sender = await resolveSlackSender(slackUserId, teamId, false, "external");
    if (!sender || !("external" in sender)) return null;
    const result = externalAuth(connection.organizationId, teamId, slackUserId, slackThreadId);
    return await ownsRequest(result.auth) ? result : null;
  },
  renderers: [{
    interactionCard(card, next) {
      const pending = renderingApprovals.getStore()?.[card.interaction.interactionId];
      return localizeSlackApprovalCard(card, next(card), pending?.locale) as ReturnType<typeof next>;
    },
    events: {
      async "turn.started"(event, ctx, next) {
        const state = ctx.channel.state as ReviewState & SlackAgentSessionState;
        state.wakaExternal = false;
        state.wakaInternal = false;
        state.wakaReviewId = undefined;
        state.wakaModelReaction = undefined;
        await checkReplyAudience(ctx, event.data.turnId);
        state.wakaActiveTurnKey = await trackSlackReply(
          ctx.session.auth.current, slackContinuationToken(ctx.channel.slack), ctx.session.id, event.data.turnId,
        ).catch(() => { console.warn("Could not register the Slack Stop target"); return undefined; });
        // Scheduled runs must stay quiet and must not call agents.sessions.setStatus or typing indicators.
        if (isScheduledSlackTurn(ctx.session.auth.current)) {
          state.quietStatus = true;
        }
        // Create/mark the Slack agent session before Eve's default turn.started sends
        // assistant.threads.setStatus, which auto-creates the session and would cause
        // Slack to ignore title and initiator_user_id on a later setStatus call.
        await startSlackAgentSessionTurn({
          auth: ctx.session.auth.current,
          state: ctx.channel.state as SlackApprovalState & SlackAgentSessionState,
          request: ctx.channel.slack.request,
          channelId: ctx.channel.slack.channelId,
          threadTs: ctx.channel.slack.threadTs,
        });
        await next();
      },
      async "turn.paused"(_event, ctx, next) {
        // Eve's default turn.paused calls assistant.threads.setStatus("") to hide the typing
        // text, which Slack translates to agent status "active". Re-apply "suspended" after
        // next() so Slack continues showing that user input is required.
        await next();
        await suspendSlackAgentSession({
          auth: ctx.session.auth.current,
          state: ctx.channel.state as SlackChannelState & SlackAgentSessionState,
          request: ctx.channel.slack.request,
          channelId: ctx.channel.slack.channelId,
          threadTs: ctx.channel.slack.threadTs,
        });
      },
      async "interaction.opened"(event, ctx, next) {
        const attrs = ctx.session.auth.current?.attributes;
        if (attrs?.scheduledOccurrenceId && event.data.request.kind === "budget") return;
        const request = event.data.request;
        const fallback = await interactionLocale(request, attrs);
        const signIn = request.kind === "sign-in" ? request.signIn : undefined;
        const subject = event.data.subject;
        const target = signIn ? parseSignInTarget(signIn.name) : null;
        if (signIn?.url && target && signIn.waitsOn === undefined && !(subject && "responseId" in subject) && "postEphemeral" in ctx.channel) {
          const state = ctx.channel.state as SlackChannelState & SlackSignInState;
          if (state.wakaSignIns?.[event.data.interactionId]) return;
          const channelId = state.channelId ?? "";
          const threadTs = state.threadTs ?? "";
          const slackUserId = typeof attrs?.slackUserId === "string" ? attrs.slackUserId : state.triggeringUserId;
          if (slackUserId && channelId) {
            const isDm = channelId.startsWith("D");
            const serviceName = signIn.displayName ?? (target.kind === "connector" ? target.service : target.channel);
            const locale = resolveSignInLocale(signIn.instructions, target, serviceName, fallback);
            const turnId = event.scope?.turnId ?? ctx.session.turn.id;
            const cancel = turnId
              ? { channelId, ...(threadTs ? { threadTs } : {}), turnId, interactionId: event.data.interactionId, userId: slackUserId }
              : undefined;
            const card = slackSignInOpenCard({
              locale,
              scope: target.scope,
              service: serviceName,
              instructions: signIn.instructions,
              url: signIn.url,
              interactionId: event.data.interactionId,
              cancel,
            });
            const openedAt = new Date().toISOString();
            const member = signInMember(attrs);
            const presented = () => {
              if (member) captureProductEvent("waka_connection_prompt_presented", {
                ...member, source: "slack", key: event.data.interactionId,
              }, { kind: target.kind === "connector" ? "connector" : "channel", provider_class: target.kind === "connector" ? "catalog" : target.channel, source_surface: "slack" });
            };
            if (isDm || externalTurn(ctx)) {
              const teamId = typeof attrs?.slackTeamId === "string" ? attrs.slackTeamId : state.installationTeamId;
              const verified = slackWebhookContext.getStore()?.connection;
              const botToken = verified && (!teamId || verified.slackTeamId === teamId)
                ? verified.botToken
                : teamId
                  ? await resolveSlackBotToken({ teamId }).catch(() => null)
                  : null;
              const posted = botToken
                ? await postSlackDmSignInCard({
                  botToken,
                  channelId: isDm ? channelId : slackUserId,
                  threadTs: isDm ? threadTs || undefined : undefined,
                  card,
                  fetchFn: fetchSlack,
                  env: process.env,
                })
                : null;
              if (posted?.ts) {
                presented();
                state.wakaSignIns = {
                  ...state.wakaSignIns,
                  [event.data.interactionId]: {
                    mode: "dm",
                    channelId: posted.channelId,
                    ts: posted.ts,
                    kind: target.kind,
                    provider: target.kind === "connector" ? target.service : target.channel,
                    serviceName,
                    scope: target.scope,
                    ...(target.kind === "connector" && target.connectionId ? { connectionId: target.connectionId } : {}),
                    openedAt,
                    locale,
                    member,
                    slackUserId,
                  },
                };
                return;
              }
            }
            await ctx.channel.postEphemeral(slackUserId, { blocks: card.blocks, text: card.text });
            presented();
            state.wakaSignIns = {
              ...state.wakaSignIns,
              [event.data.interactionId]: {
                mode: "ephemeral",
                channelId,
                kind: target.kind,
                provider: target.kind === "connector" ? target.service : target.channel,
                serviceName,
                scope: target.scope,
                ...(target.kind === "connector" && target.connectionId ? { connectionId: target.connectionId } : {}),
                openedAt,
                locale,
                member,
                slackUserId,
              },
            };
            return;
          }
        }
        const state = ctx.channel.state as SlackChannelState & ApprovalUxState;
        trackOpenedInteraction(
          state,
          {
            interactionId: event.data.interactionId,
            kind: request.kind,
            prompt: request.prompt,
            options: request.options,
          },
          fallback,
        );
        await renderingApprovals.run(state.wakaPendingApprovals, next);
        const cards = (ctx.channel.state as { interactionCards?: { ts: string; requests: { interactionId: string }[] }[] }).interactionCards;
        if ((request.kind === "approval" || request.kind === "budget") && cards?.some(card => card.ts && card.requests.some(item => item.interactionId === event.data.interactionId))) {
          approvalPresentation(attrs, "slack", event.data.interactionId);
        }
      },
      "response.admitted"(_event, ctx, next) {
        return renderingApprovals.run((ctx.channel.state as ApprovalUxState).wakaPendingApprovals, next);
      },
      "response.settled"(_event, ctx, next) {
        return renderingApprovals.run((ctx.channel.state as ApprovalUxState).wakaPendingApprovals, next);
      },
      async "interaction.settled"(event, ctx, next) {
        const state = ctx.channel.state as SlackChannelState & ApprovalUxState & SlackSignInState;
        const trackedSignIn = state.wakaSignIns?.[event.data.interactionId];
        if (trackedSignIn) {
          const rest = Object.fromEntries(
            Object.entries(state.wakaSignIns ?? {}).filter(([id]) => id !== event.data.interactionId),
          );
          state.wakaSignIns = Object.keys(rest).length ? rest : undefined;
          const ending = signInEnding(event.data.outcome ?? "failed");
          const account = ending === "connected" && trackedSignIn.kind === "connector" && trackedSignIn.member
            ? await connectedAccountLabel(
              trackedSignIn.member,
              { service: trackedSignIn.provider, scope: trackedSignIn.scope, connectionId: trackedSignIn.connectionId },
              new Date(trackedSignIn.openedAt),
            )
            : null;
          const ended = slackSignInEndedCard({
            locale: trackedSignIn.locale,
            scope: trackedSignIn.scope,
            service: trackedSignIn.serviceName,
            ending,
            account,
          });
          if (trackedSignIn.mode === "dm") {
            if (trackedSignIn.ts) {
              await ctx.channel.slack.request("chat.update", {
                channel: trackedSignIn.channelId,
                ts: trackedSignIn.ts,
                blocks: ended.blocks,
                text: ended.text,
              }).catch(() => console.warn("Slack DM sign-in card update failed"));
            }
          } else {
            await storeSlackSignInSettled(event.data.interactionId, ended).catch(() => undefined);
            const responseUrl = await consumeSlackSignInResponseUrl(event.data.interactionId).catch(() => null);
            const replaced = responseUrl
              ? await deliverSlackSignInResponseUrl(responseUrl, ended, fetchSlack)
              : false;
            if (!replaced && trackedSignIn.slackUserId) {
              await ctx.channel.thread.postEphemeral(trackedSignIn.slackUserId, { blocks: ended.blocks, text: ended.text })
                .catch(() => console.warn("Slack ephemeral sign-in fallback notice failed"));
            }
          }
          if (ending === "connected") {
            await ctx.channel.thread.startTyping(slackSignInResumingStatus(trackedSignIn.locale, trackedSignIn.serviceName))
              .catch(() => undefined);
            if (!state.wakaPromptOrder?.length && !state.wakaSignIns) {
              await resumeSlackAgentSession({
                auth: ctx.session.auth.current,
                state: state as SlackChannelState & SlackAgentSessionState,
                request: ctx.channel.slack.request,
                channelId: ctx.channel.slack.channelId,
                threadTs: ctx.channel.slack.threadTs,
              });
            }
          }
          return;
        }
        const pending = state.wakaPendingApprovals;
        trackSettledInteraction(state, event.data.interactionId);
        await renderingApprovals.run(pending, next);
        if (event.data.outcome !== "withdrawn" && !state.wakaPromptOrder?.length && !state.wakaSignIns) {
          await resumeSlackAgentSession({
            auth: ctx.session.auth.current,
            state: state as SlackChannelState & SlackAgentSessionState,
            request: ctx.channel.slack.request,
            channelId: ctx.channel.slack.channelId,
            threadTs: ctx.channel.slack.threadTs,
            requireActive: true,
          });
        }
      },
      async "call.requested"(_event, ctx, next) {
        if (!externalTurn(ctx)) await next();
      },
      async "call.progress"(_event, ctx, next) {
        if (!externalTurn(ctx)) await next();
      },
      async "call.settled"(event, ctx, next) {
        if (isScheduledSlackTurn(ctx.session.auth.current)) {
          (ctx.channel.state as SlackAgentSessionState).quietStatus = true;
        }
        if (!externalTurn(ctx)) await uploadDocPdf(event, ctx, next);
      },
      // The first model.started is the first point at which the turn's memoized decision exists.
      async "model.started"(_event, ctx, next) {
        const state = ctx.channel.state as ReviewState;
        const timestamp = ctx.session.auth.current?.attributes.slackMessageTs;
        if (!state.wakaModelReaction && !state.wakaExternal && state.wakaInternal && typeof timestamp === "string") {
          const model = turnModel.get();
          if (model?.turnId === ctx.session.turn.id && model.internal && model.commandApplied) {
            const reaction = { timestamp, name: model.command === "fast" ? "zap" : "brain" };
            state.wakaModelReaction = reaction;
            await ctx.channel.slack.request("reactions.add", { channel: ctx.channel.slack.channelId, ...reaction }).catch(() => {});
          }
        }
        await next();
      },
      async "model.settled"(_event, ctx, next) {
        if (!externalTurn(ctx)) await next();
      },
      async "content.delta"(event, ctx, next) {
        // A scheduled reply is sent only after its delivery recipient has been rechecked.
        if (!externalTurn(ctx) && !ctx.session.auth.current?.attributes.scheduledOccurrenceId) await next();
      },
      async "content.completed"(event, ctx, next) {
        const { data, scope } = event;
        const auth = ctx.session.auth.current;
        const segmentId = auth?.attributes.scheduledSegmentId;
        const scheduled = auth && typeof segmentId === "string";
        if (data.kind !== "text" || data.phase !== "reply" || typeof data.value !== "string" ||
            data.value === "") {
          // Non-posting events (reasoning/narration/empty) only update typing status;
          // reuse turn.started's audience check instead of hitting Slack directory APIs every step.
          if (!scheduled && !externalTurn(ctx)) await next();
          return;
        }
        if (data.interrupted) {
          // Eve posts any nonempty reply. Clear the status without publishing a cut-off answer.
          if (!scheduled && !externalTurn(ctx)) await next({ ...event, data: { ...data, value: "" } });
          return;
        }
        if (!data.value.trim()) {
          if (!scheduled && !(await checkReplyAudience(ctx)).review) await next();
          return;
        }
        if (!scheduled) {
          const { review, internal } = await checkReplyAudience(ctx);
          if (review) {
            const turnId = scope?.turnId ?? ctx.session.turn.id;
            if (turnId) (ctx.channel.state as ReviewState).wakaReviewId = await reviewSlackReply(ctx, turnId, data.value);
            return;
          }
          const state = ctx.channel.state as ReviewState;
          const model = state.wakaInternal && state.wakaModelReaction ? turnModel.get() : null;
          const footer = model && model.turnId === (scope?.turnId ?? ctx.session.turn.id) ? slackModelFooter(model) : "";
          const { text: linkedValue, table: tablePayload } = await slackReplyMarkdown(ctx, data.value, internal, footer);
          await deliverFinalReply(
            "slack",
            async () => {
              if (tablePayload) {
                await postCompletedSlackReply(ctx.channel, tablePayload);
                await next({ ...event, data: { ...data, value: "" } });
                return;
              }
              await (linkedValue === data.value ? next() : next({ ...event, data: { ...data, value: linkedValue } }));
            },
            {
              userId: auth?.attributes.userId,
              post: async (notice) => {
                if (auth?.attributes.slackFollow !== "true") await ctx.channel.thread.post({ text: notice });
              },
            },
            agentActor(auth, ctx.session.id + ":" + data.partId),
          );
          return;
        }
        try {
          const { recipient, internal } = await scheduledDelivery(ctx, segmentId);
          if (recipient) {
            const turnId = scope?.turnId ?? ctx.session.turn.id;
            if (!turnId || !await reviewSlackReply(ctx, turnId, data.value, recipient)) throw new Error("slack_preview_failed");
          } else {
            const { text, table } = await slackReplyMarkdown(ctx, data.value, internal);
            await deliverFinalReply("slack", () => postCompletedSlackReply(ctx.channel, table ?? text), undefined, agentActor(auth, ctx.session.id + ":" + data.partId));
          }
          await finishScheduledRun(segmentId, null, recipient ? [] : scheduledDeliveryParts(segmentId, data.value, []));
        } catch (error) {
          const reason = error instanceof Error && /^slack_[a-z_]+$/.test(error.message) ? error.message : "slack_send_failed";
          if (reason === "slack_send_failed") {
            await failScheduledRun(segmentId, reason, text => postScheduledFailure(ctx, segmentId, text));
          } else {
            await finishScheduledRun(segmentId, reason);
          }
        }
      },
      async "turn.settled"(event, ctx, next) {
        const state = ctx.channel.state as ReviewState & ApprovalUxState & SlackAgentSessionState;
        clearTrackedInteractions(state);
        try {
          const { data } = event;
          const auth = ctx.session.auth.current;
          const segmentId = auth?.attributes.scheduledSegmentId;
          if (data.outcome === "completed") {
            await recordAiReadiness(null).catch(() => console.warn("Could not clear AI Gateway readiness"));
            // A turn with only files or Docs has no content.completed event. Drain even if the audience has since changed.
            if (typeof segmentId === "string" && state.wakaExternal) {
              try {
                const { recipient } = await scheduledDelivery(ctx, segmentId);
                if (recipient) await reviewSlackReply(ctx, data.turnId, "", recipient);
              } catch (error) {
                await discardSlackTurn(ctx, data.turnId).catch(() => undefined);
                const reason = error instanceof Error && error.message === "slack_external_paused" ? error.message : "slack_preview_failed";
                await finishScheduledRun(segmentId, reason);
              }
            } else if (typeof segmentId !== "string") {
              await reviewSlackReply(ctx, data.turnId);
              const orgId = memberScope({ current: auth ?? ctx.session.auth.initiator })?.orgId;
              if (orgId && ctx.session.id) {
                await discardSlackTurn(ctx, data.turnId).catch(() => undefined);
              }
            }
            state.wakaReviewId = undefined;
            return await next();
          }
          if (auth && typeof segmentId === "string") {
            if (state.wakaExternal) await discardSlackTurn(ctx, data.turnId);
            await failScheduledRun(segmentId, data.error?.code ?? "eve_turn_cancelled", text => postScheduledFailure(ctx, segmentId, text));
            return;
          }
          await discardSlackTurn(ctx, data.turnId, state.wakaReviewId);
          if ((await checkReplyAudience(ctx)).review || isExternalSlackSender({ current: auth })) {
            if (auth?.attributes.slackFollow !== "true") {
              const notice = await creditNotice(data, memberScope({ current: auth }), { view: ctx.view }) ??
                await turnFailureNotice(data);
              await privateSlackNotice(ctx, notice);
            }
            return await next({ ...event, data: { ...data, outcome: "cancelled", error: undefined } });
          }
          // A reply that reached Waka without a mention may not have been meant for it, so a failed or blocked turn stays
          // silent instead of posting a credits or failure notice to the thread.
          // Hand eve's default a quiet outcome so it clears any status a tool already showed, without posting an error.
          if (auth?.attributes.slackFollow === "true") return await next({ ...event, data: { ...data, outcome: "cancelled", error: undefined } });
          const credits = await creditNotice(data, memberScope({ current: auth }), { view: ctx.view, sessionId: ctx.session.id });
          if (credits) {
            await postCompletedSlackReply(ctx.channel, linkifySlackMarkdown(credits));
            return await next();
          }
          const notice = await turnFailureNotice(data);
          if (!notice) return await next();
          await ctx.channel.thread.startTyping();
          await ctx.channel.thread.post({ text: notice });
        } finally {
          if (state.wakaModelReaction) {
            const reaction = state.wakaModelReaction;
            state.wakaModelReaction = undefined;
            await ctx.channel.slack.request("reactions.remove", { channel: ctx.channel.slack.channelId, ...reaction }).catch(() => {});
          }
          await finishSlackAgentSessionTurn({
            state,
            request: ctx.channel.slack.request,
            channelId: ctx.channel.slack.channelId,
            threadTs: ctx.channel.slack.threadTs,
          });
        }
      },
      async "session.ended"(event, ctx, next) {
        const state = ctx.channel.state as ReviewState & ApprovalUxState & SlackAgentSessionState;
        clearTrackedInteractions(state);
        try {
          if (event.data.outcome === "failed" && (await checkReplyAudience(ctx)).review) {
            const cause = event.data.cause;
            const turnId = cause && "turnId" in cause ? cause.turnId : ctx.session.turn.id;
            if (turnId) await discardSlackTurn(ctx, turnId, state.wakaReviewId);
            await privateSlackNotice(ctx, await turnFailureNotice(event.data, true));
            return await next({ ...event, data: { ...event.data, outcome: "completed", error: undefined } });
          }
          await next();
        } finally {
          await finishSlackAgentSessionTurn({
            state,
            request: ctx.channel.slack.request,
            channelId: ctx.channel.slack.channelId,
            threadTs: ctx.channel.slack.threadTs,
          });
        }
      },
    },
  }],
});

type SlackApprovalState = SlackChannelState & ApprovalUxState & SlackSignInState & {
  wakaTypedText?: string;
  wakaKeepInteractionOpen?: boolean;
  wakaIsDm?: boolean;
  botUserId?: string;
};
type SlackAdapter = {
  committed(line: unknown, ctx: { state: ReviewState }): unknown;
  "interaction.opened"(event: unknown, ctx: {
    state: ReviewState & { interactionCards?: { channelId: string }[] };
    thread: SlackThread;
    slack: SlackHandle;
  }): unknown;
  deliver(
    payload: {
      answers?: readonly { interactionId: string }[];
      message?: unknown;
      context?: readonly string[];
      auth?: MemberAuth["current"];
      state?: Partial<SlackApprovalState>;
    },
    ctx: {
      state: SlackApprovalState;
      session: { auth: MemberAuth };
      thread: {
        post(input: { text: string }): Promise<unknown>;
        postEphemeral(userId: string, input: { text: string }): Promise<unknown>;
      };
    },
  ): unknown;
};
const slackAdapter = (slack as typeof slack & { adapter: SlackAdapter }).adapter;
// Eve writes task cards after the event renderers and announces even private requests publicly.
// Keep the native status and private controls, without either thread message.
const renderTaskCards = slackAdapter.committed;
slackAdapter.committed = (line, ctx) => {
  if (!ctx.state.wakaExternal) return renderTaskCards(line, ctx);
};
const openInteraction = slackAdapter["interaction.opened"];
slackAdapter["interaction.opened"] = async (event, ctx) => {
  if (!ctx.state.wakaExternal) return openInteraction(event, ctx);
  const thread = { ...ctx.thread, post: async () => ({ id: "", raw: { ok: true } }) };
  // Eve opens the DM with im:write. With chat:write alone Slack resolves the user on the first post.
  let fallbackUserId: string | undefined;
  let resolvedDmChannelId: string | undefined;
  const request: SlackHandle["request"] = async (operation, body) => {
    const fields = record(body);
    const toReviewer = fallbackUserId && fields?.channel === fallbackUserId;
    if (toReviewer && resolvedDmChannelId && (operation === "chat.postMessage" || operation === "chat.delete" || operation === "chat.update")) {
      return ctx.slack.request(operation, { ...fields, channel: resolvedDmChannelId });
    }
    const response = await ctx.slack.request(operation, body);
    if (operation === "conversations.open" && response.ok === false && response.error === "missing_scope") {
      const users = fields?.users;
      if (typeof users === "string" && /^[UW][A-Z0-9]+$/.test(users)) {
        fallbackUserId = users;
        return { ok: true, channel: { id: users } };
      }
    }
    if (toReviewer && operation === "chat.postMessage" && response.ok === true &&
        typeof response.channel === "string" && response.channel.startsWith("D")) {
      resolvedDmChannelId = response.channel;
    }
    return response;
  };
  try {
    return await openInteraction(event, { ...ctx, thread, slack: { ...ctx.slack, request } });
  } finally {
    // Eve saves the conversations.open ID for later edits and deletes. Keep each card's original button route.
    if (fallbackUserId && resolvedDmChannelId) {
      for (const card of ctx.state.interactionCards ?? []) {
        if (card.channelId === fallbackUserId) card.channelId = resolvedDmChannelId;
      }
    }
  }
};
const originalSlackDeliver = slackAdapter.deliver;
slackAdapter.deliver = async (payload, ctx) => {
  // Check before the native adapter or typed-input resolver can transform a
  // late message into an answer. A retained turn still runs as its original caller.
  if (payload.message !== undefined && !payload.answers?.length && (ctx.state.wakaPromptOrder?.length || ctx.state.wakaSignIns) &&
      ctx.session?.auth.current?.issuer?.startsWith("slack:") &&
      !sameInteractiveRequester(ctx.session.auth.current, payload.auth)) return;
  if (payload.auth?.attributes?.slackFollow === "true") {
    // A card can open after followThread reads the session but before Eve admits the message.
    if ((ctx.state.wakaPromptOrder?.length || ctx.state.wakaSignIns) &&
        (payload.state?.wakaKeepInteractionOpen ?? shouldKeepSlackInteractionOpen(
          extractPlainMessageText(payload.message), ctx.state.botUserId ?? slackWebhookContext.getStore()?.connection?.botUserId,
        ))) return;
    // Unmentioned messages can steer the session but never answer a card as typed input.
    return originalSlackDeliver(payload, ctx);
  }
  const base = await originalSlackDeliver(payload, ctx);
  if (!payload.answers?.length && !Array.isArray(payload.message) && payload.state?.wakaTypedText) {
    // Forwarding a decision addressed to a colleague would withdraw the request in Eve.
    if (ctx.state.wakaPendingApprovals && !ctx.state.wakaOpenOtherPrompts?.length &&
        isRedirectedSlackDecision(payload.state.wakaTypedText)) return;
    const typed = resolveTypedApprovalInput(ctx.state, payload.state.wakaTypedText);
    if (typed.kind === "answer") {
      return { answers: [typed.answer], context: payload.context };
    }
    if (typed.kind === "ambiguous") {
      const slackUserId = typeof payload.auth?.attributes?.slackUserId === "string"
        ? payload.auth.attributes.slackUserId
        : undefined;
      if (payload.state.wakaIsDm || !slackUserId) {
        await ctx.thread.post({ text: typed.hint }).catch(() => console.error("Slack multi-approval hint failed"));
      } else {
        await ctx.thread.postEphemeral(slackUserId, { text: typed.hint }).catch(() => console.error("Slack multi-approval hint failed"));
      }
      return undefined;
    }
  }
  return base;
};

async function handleThreadControl(
  args: RouteHandlerArgs<SlackChannelState>,
  connection: SlackWebhookConnection,
  event: { channelId: string; threadTs: string; userId: string; name?: "!mute" | "!stop"; ts?: string; dmRoot?: boolean },
) {
  const { channelId, userId } = event;
  const member = await resolveSlackMember(userId, connection.slackTeamId, false, true);
  if (member?.orgId !== connection.organizationId) return;
  const actor = { orgId: member.orgId, userId: member.userId, source: "slack" as const };
  if (event.name === "!mute") {
    // A command in an unrelated thread must not start collecting that thread's replies.
    if (!event.ts || !await slackThreadActivity(connection, channelId, event.threadTs, userId)) return;
    const policy = await resolveSlackChannelPolicy(member.orgId, connection.slackTeamId, channelId);
    if (policy.enabled && !policy.workspaceAllowExternal) {
      const { audience } = await readSlackRoom(connection.botToken, channelId);
      if (audience === "external" || audience === "unknown") return;
    }
    if (await muteSlackThread(connection.id, channelId, event.threadTs, event.ts)) {
      captureProductEvent("waka_slack_thread_control", { ...actor, key: channelId + ":" + event.ts }, { action: "mute" });
      await reactToSlackMessage(connection, channelId, event.ts, "mute");
    }
    return;
  }

  const dm = channelId.startsWith("D");
  const token = dm && event.dmRoot ? channelId : slackContinuationToken(event);
  const target = await currentSlackReply(connection.id, token);
  if (dm && target && target.userId !== userId) return;
  let cancelled = false;
  if (target) {
    const delivery = await args.attachSession(target.sessionId).cancel({ turnId: target.turnId });
    const settled = await delivery.result({ signal: AbortSignal.timeout(15_000) });
    cancelled = settled.outcome === "applied" || settled.outcome === "handled";
  }
  const threadTs = target?.threadTs ?? event.threadTs;
  if (cancelled || (dm && !event.name)) {
    await setSlackAgentSessionStatusWithToken({ botToken: connection.botToken, channelId, threadTs, status: "active" });
  }
  if (cancelled && target) {
    captureProductEvent("waka_slack_thread_control", { ...actor, key: target.sessionId + ":" + target.turnId },
      { action: event.name ? "stop_text" : "stop_button" });
    await postSlackStoppedNote(connection.botToken, { channelId, threadTs, userId }, await slackTeamLocale(member.orgId));
  }
}

const routes = slack.routes.map((route) => {
  if (route.transport === "websocket") return route;
  return {
    ...route,
    handler: withWebhookEvent("slack", async (request: Request, args: RouteHandlerArgs<SlackChannelState>) => {
      const body = await request.text();
      return slackWebhookContext.run({ resolveSession: address => args.resolveSession(address) }, async () => {
        if (!await verifySlackWebhook(request, body)) return new Response("unauthorized", { status: 401 });
        const { payload, form, userId, teamId } = slackWebhookPayload(body, request.headers.get("content-type"));
        if (!form && payload?.type === "url_verification" && typeof payload.challenge === "string") {
          return new Response(payload.challenge, { headers: { "content-type": "text/plain" } });
        }
        // Eve can look up bot credentials and open sessions before it calls authenticate.
        const connection = slackWebhookContext.getStore()?.connection;
        if (!connection) return new Response("ok");
        let routedBody = body;
        if (form && payload?.type === "block_actions") {
          const action = payload.actions?.[0];
          if (action?.action_id && SLACK_EXT_REVIEW_ACTION_IDS.has(action.action_id)) {
            if (slackWebhookContext.getStore()?.connection && action.value && userId && teamId) {
              args.waitUntil(handleSlackReviewAction(action.value, action.action_id, userId, teamId)
                .catch(() => console.warn("Slack review action failed")));
            }
            return new Response("ok");
          }
          if (action?.action_id === "waka_batch_pick") return new Response("ok");
          if (action?.action_id === SLACK_SIGN_IN_OPEN_ACTION_ID) {
            const interactionId = action.value;
            const responseUrl = payload.response_url;
            if (interactionId && responseUrl) {
              const settled = await readSlackSignInSettled(interactionId).catch(() => null);
              if (settled) {
                await deliverSlackSignInResponseUrl(responseUrl, settled, fetchSlack);
              } else {
                await storeSlackSignInResponseUrl(interactionId, responseUrl).catch(() => false);
              }
            }
            return new Response("ok");
          }
          if (action?.action_id === SLACK_SIGN_IN_CANCEL_ACTION_ID) {
            const cancel = parseSlackSignInCancelPayload(action.value);
            const responseUrl = payload.response_url;
            if (cancel && userId === cancel.userId) {
              const settled = await readSlackSignInSettled(cancel.interactionId).catch(() => null);
              if (settled && responseUrl) {
                await deliverSlackSignInResponseUrl(responseUrl, settled, fetchSlack);
                return new Response("ok");
              }
              if (responseUrl) {
                await storeSlackSignInResponseUrl(cancel.interactionId, responseUrl).catch(() => false);
              }
              const member = await resolveSlackMember(userId, teamId, false);
              if (member) {
                const token = slackContinuationToken({ channelId: cancel.channelId, threadTs: cancel.threadTs ?? "" });
                const auth = slackMemberAuth(connection, member, userId, token);
                const address = slackSessionAddress(token, connection, auth.attributes);
                const session = await args.resolveSession(address);
                if (session && (await slackSessionState(session, auth)).interactions.get(cancel.interactionId) === cancel.turnId) {
                  await args.from(address).cancel({ turnId: cancel.turnId }).catch(() => undefined);
                }
              }
            }
            return new Response("ok");
          }
          const selection = slackBatchSelection(payload);
          const store = slackWebhookContext.getStore();
          if (store && selection) store.batch = selection;
          const budget = slackBudgetSelection(action);
          if (store && action && budget) {
            store.budget = budget.attributes;
            action.action_id = budget.actionId;
            const params = new URLSearchParams(body);
            params.set("payload", JSON.stringify(payload));
            routedBody = params.toString();
          }
        }
        if (!form) {
          const control = slackTextControl(payload, connection.botUserId);
          const stopped = parseAgentSessionStoppedEvent(payload);
          if (control || stopped) {
            if (control === "ignore" || request.headers.has("x-slack-retry-num")) return new Response("ok");
            const event = control || stopped!;
            args.waitUntil(handleThreadControl(args, connection, event)
              .catch(err => console.warn("Could not handle Slack thread control", err)));
            return new Response("ok");
          }
        }
        if (!form && payload) {
          await recordSlackInboundEvent(connection, payload)
            .catch((err) => console.warn("Could not cache inbound Slack event", err));
          await recordWakaSlackEcho(connection, payload)
            .catch((err) => console.warn("Could not record Waka's Slack post", err));
        }
        if (!form && isWakaChannelJoin(connection, payload)) {
          // Slack redelivers an event it thinks timed out; the first delivery already greeted the channel.
          if (!request.headers.get("x-slack-retry-num")) {
            const channel = payload.event.channel;
            const inviter = typeof payload.event.inviter === "string" && payload.event.inviter ? payload.event.inviter : undefined;
            args.waitUntil((async () => {
              const policy = await resolveSlackChannelPolicy(connection.organizationId, connection.slackTeamId, channel);
              if (policy.enabled && !policy.workspaceAllowExternal &&
                  (await readSlackRoom(connection.botToken, channel)).audience === "external") return;
              await greetJoinedChannel(connection, channel, inviter);
            })().catch((err) => console.warn("Could not greet the Slack channel", err)));
          }
          return new Response("ok");
        }
        if (!form && isSlackChannelJoinMessage(payload)) {
          const joined = parseSlackChannelJoinMessage(connection, payload);
          if (joined && !request.headers.get("x-slack-retry-num")) {
            const reactTask = (async () => {
              const policy = await resolveSlackChannelPolicy(connection.organizationId, connection.slackTeamId, joined.channel);
              if (policy.enabled && !policy.workspaceAllowExternal &&
                  (await readSlackRoom(connection.botToken, joined.channel)).audience === "external") return;
              await reactToSlackMessage(connection, joined.channel, joined.ts);
            })().catch((err) => console.warn("Could not react to the Slack channel join", err));
            args.waitUntil(reactTask);
          }
          return new Response("ok");
        }
        let actor: ReturnType<typeof resolveSlackMember> | undefined;
        const resolveActor = () => slackWebhookContext.getStore()?.sender ??
          (userId ? actor ??= resolveSlackMember(userId, teamId, false) : undefined);
        const raw = new Request(request.url, { method: request.method, headers: request.headers, body: routedBody });
        return route.handler(raw, {
          ...args,
          async resolveSession(address) {
            const sender = await resolveActor();
            return sender ? args.resolveSession(slackSessionAddress(address, connection, sender)) : undefined;
          },
          from(address) {
            const sessionAddress = (attrs?: Record<string, unknown>) => slackSessionAddress(address, connection, attrs);
            const source = args.from(address);
            return {
              ...source,
              // Slack's webhook awaits send without reading a receipt. A suppressed reply has no delivery.
              send: (async (message, options) => {
                const destination = sessionAddress(options.auth?.attributes);
                const store = slackWebhookContext.getStore();
                const follow = options.auth?.attributes.slackFollow === "true";
                const inputState = follow
                  ? { wakaKeepInteractionOpen: store?.keepInteractionOpen }
                  : store?.typedText && { wakaTypedText: store.typedText, wakaIsDm: store.isDirectMessage };
                const input = await applySkillCommand(message, options.auth?.attributes.orgId, "slack", async orgId =>
                  availableSkillNames(orgId, undefined, (await chatAudience({ current: options.auth })).teamAllowed));
                // A workflow question can be interrupted before Eve calls deliver. Recheck after file and profile lookups.
                if (follow && store?.keepInteractionOpen) {
                  const session = await args.resolveSession(destination);
                  if (session && options.auth && (await slackSessionState(session, options.auth)).interactions.size) return;
                }
                // Plain "steer" queues other principals in Eve 1.18. "retain" joins
                // a running turn without replacing its caller or telemetry. If a card
                // opens during dispatch, Eve holds other principals until it closes.
                return args.from(destination).send(input, {
                  ...options,
                  ...(options.auth?.issuer?.startsWith("slack:") && { turnPolicy: { mode: "steer", principal: "retain" } as const }),
                  ...(inputState && { state: { ...options.state, ...inputState } }),
                });
              }) as typeof source.send,
              respond: (answers, options) => args.from(sessionAddress(options.auth?.attributes)).respond(answers, options),
              async cancel(options) {
                const sender = await resolveActor();
                return args.from(sessionAddress(sender ?? undefined)).cancel(options);
              },
            };
          },
        });
      });
    }),
  };
});

export default {
  ...slack,
  routes,
  async receive(input, ctx) {
    const { scheduledOccurrenceId, orgId, slackTeamId } = input.auth?.attributes ?? {};
    if (typeof scheduledOccurrenceId !== "string" || typeof orgId !== "string" || typeof slackTeamId !== "string") {
      throw new Error("Slack scheduled delivery is unavailable.");
    }
    const connection = await db.query.slackConnection.findFirst({ where: { organizationId: orgId }, columns: { id: true, slackTeamId: true, allowTeamAccountsInChannels: true } }).then((row) => row ?? null);
    if (connection?.slackTeamId !== slackTeamId) throw new Error("slack_not_configured");
    const target = slackDeliveryTarget(input.auth?.attributes, input.target);
    if (!target || (!target.threadTs && input.target.threadTs)) throw new Error("slack_thread_unavailable");
    return slack.receive!({ ...input, target: { ...input.target, installationTeamId: slackTeamId } }, {
      ...ctx,
      // Conversation mode follows interactive routing. Task mode stays isolated.
      from: (address) => ctx.from(scheduledSessionAddress("slack", address, input.auth, connection)),
    });
  },
} satisfies typeof slack;
