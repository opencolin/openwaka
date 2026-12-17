import { chatAudience, requireScheduledSlackAudience, slackNeedsReview } from "../lib/chat-audience";
import { db, teamDocReader } from "@waka/db";
import {
  postCompletedSlackReply, slackChannel, slackContinuationToken,
  type SlackChannelState, type SlackEventContext, type SlackHandle, type SlackThread, type SlackInboundMessageContext, type SlackMentionResult, type SlackMessage, type SlackRenderHandler,
} from "eve/channels/slack";
import type { ChannelEventContext, RouteHandlerArgs } from "eve/channels";
import { call } from "eve/events";

import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { exportDocPdf } from "../../lib/api/doc-pdf";
import { recordAiReadiness } from "../../lib/ai-readiness";
import { withWebhookEvent } from "../../lib/event-log";
import { resolveSlackChannelPolicy } from "../../lib/slack-channel-policy";
import { readSlackRoom } from "../lib/slack-channel-meta";
import { loadTopLevelSlackChannelContext } from "../lib/slack-channel-history";
import { SLACK_EXTERNAL_NOTICE } from "../lib/slack-refusal";
import { isSlackExternalPermissionsEnabled, isSlackExternalUxEnabled } from "../../lib/feature-flags";
import { resolveSlackBotToken } from "../../lib/slack-connection";
import { inferApprovalLocale } from "../../lib/approval-copy";
import {
  clearTrackedInteractions,
  localizeSlackApprovalCard,
  resolveTypedApprovalInput,
  stripSlackBotMention,
  trackOpenedInteraction,
  trackSettledInteraction,
  type ApprovalUxState,
} from "../lib/approval-ux";
import { slackBatchSelection, slackBudgetSelection } from "../lib/batch-channel-controls";
import { memberLocale } from "../lib/connector-sign-in";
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
import { failScheduledRun, finishScheduledRun } from "../lib/scheduled-result";
import { scheduledSessionAddress } from "../lib/scheduled-run";
import { verifySlackScheduledRun } from "../lib/slack-auth";
import {
  discardSlackTurn, handleSlackReviewAction, isExternalSlackTurn, markExternalSlackTurn, privateSlackNotice, reviewSlackReply,
  SLACK_EXT_REVIEW_POST_ACTION_ID, SLACK_EXT_REVIEW_REJECT_ACTION_ID,
} from "../lib/slack-external-review";
import {
  finishSlackAgentSessionTurn,
  isScheduledSlackTurn,
  parseAgentSessionStoppedEvent,
  resumeSlackAgentSession,
  setSlackAgentSessionStatusWithToken,
  startSlackAgentSessionTurn,
  suspendSlackAgentSession,
  type SlackAgentSessionState,
} from "../lib/slack-agent-session";
import { followsSlackThread, greetJoinedChannel, isWakaChannelJoin, SLACK_REFUSAL, slackTeamLocale } from "../lib/slack-follow";
import { linkifySlackMarkdown } from "../lib/slack-markdown";
import { resolveSlackMember, resolveSlackSender } from "../lib/slack-member";
import { claimPublicSlackRefusal, recordSlackInboundEvent, recordWakaSlackEcho } from "../lib/slack-thread-cache";
import { fetchSlack, slackWebhookContext, slackWebhookPayload, verifySlackWebhook } from "../lib/slack-webhook";
import { applySkillCommand, availableSkillNames } from "../lib/skill-command";
import { isExternalSlackSender, memberScope, record, requireMember } from "../lib/tool-support";
import { turnFailureNotice } from "../lib/turn-failure";
import { memberAuth } from "../lib/whatsapp-auth";

function externalAuth(orgId: string, slackTeamId: string, slackUserId: string, slackThreadId: string) {
  const store = slackWebhookContext.getStore();
  return { auth: memberAuth("waka-slack", { orgId, userId: null, memberId: null }, {
    slackTeamId, slackUserId, slackThreadId, slackExternalSender: "true", ...store?.batch, ...store?.budget,
  }) };
}

// A DM or @mention. Channel refusals stay private unless the team has public notices enabled.
async function authenticate(ctx: SlackInboundMessageContext, message: SlackMessage) {
  const userId = message.author?.userId;
  const connection = slackWebhookContext.getStore()?.connection;
  if (!connection || !userId || message.author?.isBot) return null;
  const { channelId, threadTs } = ctx.slack;
  const isDirectMessage = message.raw.channel_type === "im" || channelId.startsWith("D");
  const slackTeamId = message.installationTeamId ?? message.teamId;
  const orgId = connection.organizationId;
  const policy = isDirectMessage ? undefined : await resolveSlackChannelPolicy(orgId, connection.slackTeamId, channelId);
  if (policy?.enabled && !policy.workspaceAllowExternal &&
      (await readSlackRoom(connection.botToken, channelId)).audience === "external") {
    if (!ctx.edit) await ctx.thread.postEphemeral(userId, { text: SLACK_EXTERNAL_NOTICE.paused[await slackTeamLocale(orgId)] });
    return null;
  }
  const sender = await resolveSlackSender(userId, slackTeamId, !ctx.edit, policy?.enabled ? "external" : false);
  const withHistory = async (result: NonNullable<SlackMentionResult>) => {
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
    return withHistory(externalAuth(orgId, slackTeamId, userId, slackContinuationToken({ channelId, threadTs })));
  }
  const member = sender && "member" in sender ? sender.member : null;
  if (!member) {
    if (!ctx.edit) {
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
  if (!ctx.edit && !message.attachments?.length && typeof message.text === "string") {
    const store = slackWebhookContext.getStore();
    if (store) {
      store.typedText = stripSlackBotMention(message.text);
      store.isDirectMessage = isDirectMessage;
    }
  }
  return withHistory({ auth: memberAuth("waka-slack", member, {
    ...(slackTeamId && { slackTeamId }), slackUserId: userId, slackThreadId: slackContinuationToken({ channelId, threadTs }),
  }) });
}

// A reply in a followed thread that doesn't mention Waka. The model decides whether it is meant for Waka.
// Only the missing Slack @mention is a fact here; whether the reply is for Waka is left to the model, which may be named
// in plain text or asked without a name.
const FOLLOW_GUIDANCE = "You are part of this Slack thread, so you see replies people send each other. This reply has " +
  "no Slack @mention of you, but people also address you by name or ask you without naming you. Read the thread first. " +
  "Answer when it's meant for you: a question or request to you, or a follow-up to something you said. Call `no_reply` " +
  "when people are talking to each other, and once your part is done, don't join their conversation again.";

/**
 * Whether a session has a turn that has not settled or an interaction (approval, question, sign-in) that is still open.
 * Reads the recorded stream to its current tail without following it, so it changes nothing. A turn that starts after
 * this read is still steered by the message; that window is between this check and the message's delivery.
 */
export async function sessionBusy(session: { stream(options?: { follow?: boolean }): AsyncIterable<{ type: string; data?: unknown }> }) {
  const turns = new Set<string>();
  const interactions = new Set<string>();
  for await (const event of session.stream({ follow: false })) {
    const data = (event.data ?? {}) as { turnId?: unknown; interactionId?: unknown };
    const turn = typeof data.turnId === "string" ? data.turnId : "";
    const interaction = typeof data.interactionId === "string" ? data.interactionId : "";
    if (event.type === "turn.started") turns.add(turn);
    else if (event.type === "turn.settled") turns.delete(turn);
    else if (event.type === "interaction.opened") interactions.add(interaction);
    else if (event.type === "interaction.settled") interactions.delete(interaction);
  }
  return turns.size > 0 || interactions.size > 0;
}

/**
 * Replies without a mention in a thread Waka follows (it posted there within 7 days, see slack-follow.ts) reach the agent
 * as the sender's own member, quietly: no status until a tool runs, and nothing at all when the turn ends with
 * no_reply. Only senders who resolve to a full workspace member of the team without creating one get through; guests,
 * unknown senders, bots, top-level channel messages and unfollowed threads are dropped without a reply. Mentions and
 * DMs keep their own handlers.
 */
async function followThread(ctx: SlackInboundMessageContext, message: SlackMessage) {
  const userId = message.author?.userId;
  const connection = slackWebhookContext.getStore()?.connection;
  if (!connection || !userId || message.author?.isBot !== false || ctx.isBotMentioned() ||
      message.raw.channel_type === "im" || message.raw.channel_type === "mpim") return null;
  const { channelId, threadTs } = ctx.slack;
  // A top-level message starts no conversation; an edit reaches only a thread that already has a session.
  if (!ctx.edit && (!message.threadTs || message.threadTs === message.ts)) return null;
  if (!threadTs || !await followsSlackThread(connection, channelId, threadTs)) return null;
  const slackTeamId = message.installationTeamId ?? message.teamId;
  const member = await resolveSlackMember(userId, slackTeamId, false, true);
  if (!member) return null;
  const policy = await resolveSlackChannelPolicy(member.orgId, connection.slackTeamId, channelId);
  if (policy.enabled && !policy.workspaceAllowExternal &&
      (await readSlackRoom(connection.botToken, channelId)).audience === "external") return null;
  // The sender's session in this thread (resolveSession is bound to the sender's member). A message from the person a
  // running or paused turn serves steers that turn and withdraws its open approvals and questions, so chatter without a
  // mention must not reach a session that is busy for them; a mention still does.
  const session = await ctx.resolveSession();
  if (session && await sessionBusy(session)) return null;
  return {
    auth: memberAuth("waka-slack", member, {
      ...(slackTeamId && { slackTeamId }), slackUserId: userId, slackThreadId: slackContinuationToken({ channelId, threadTs }),
      slackFollow: "true",
    }),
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
  const thread = attrs?.scheduledOccurrenceId ? attrs.threadId : attrs?.slackThreadId;
  if ((!userId && !isExternalSlackSender(ctx.session.auth)) || principal?.authenticator !== "waka-slack" || thread !== slackContinuationToken(ctx.channel.slack) ||
      attrs?.slackTeamId !== ctx.channel.state.installationTeamId ||
      slackNeedsReview(await chatAudience({ current: principal }), !!attrs?.scheduledOccurrenceId)) return next();
  const { bytes } = await exportDocPdf({
    docId: file.docId, ...(userId ? { organizationId: orgId, userId } : teamDocReader(orgId)), version: file.version, snapshot: file.snapshot, blobs: workspaceBlobStore(),
  });
  try {
    await ctx.channel.slack.uploadFiles([{ filename: file.filename, data: Buffer.from(bytes), mimeType: "application/pdf" }]);
  } catch {
    if (!slackNeedsReview(await chatAudience({ current: principal }), !!attrs?.scheduledOccurrenceId)) {
      await postCompletedSlackReply(ctx.channel, linkifySlackMarkdown(downloadLink(file)));
    }
  }
  await next();
};

type ReviewState = SlackChannelState & { wakaExternal?: boolean; wakaReviewId?: string };

function externalTurn(ctx: { channel: { state: ReviewState } }) {
  return ctx.channel.state.wakaExternal;
}

// Once a turn requires review, a subsequent directory lookup cannot make its output public.
async function needsReview(ctx: ChannelEventContext<SlackEventContext>, turnId?: string) {
  const auth = ctx.session.auth.current ?? ctx.session.auth.initiator;
  if (auth?.attributes.scheduledSegmentId) {
    // Scheduled text is delivered separately after a second check. Suppress public tool events for previews.
    const orgId = auth.attributes.orgId;
    if (typeof orgId === "string" && await isSlackExternalPermissionsEnabled({ team: { id: orgId } })) {
      const room = await chatAudience({ current: auth });
      (ctx.channel.state as ReviewState).wakaExternal = slackNeedsReview(room, true);
    }
    return false;
  }
  const state = ctx.channel.state as ReviewState;
  state.wakaExternal ||= auth?.authenticator !== "waka-slack" ||
    auth.attributes.slackTeamId !== state.installationTeamId ||
    auth.attributes.slackThreadId !== slackContinuationToken(ctx.channel.slack) ||
    slackNeedsReview(await chatAudience({ current: auth }));
  const scope = memberScope({ current: auth });
  const activeTurn = turnId ?? ctx.session.turn.id;
  if (scope && ctx.session.id && activeTurn) {
    // A Doc may have been staged during a transient audience lookup failure.
    if (!state.wakaExternal && !turnId) state.wakaExternal = await isExternalSlackTurn(scope.orgId, ctx.session.id, activeTurn);
    if (state.wakaExternal) await markExternalSlackTurn(scope.orgId, ctx.session.id, activeTurn, scope.userId).catch(() => undefined);
  }
  return state.wakaExternal;
}

const slack = slackChannel({
  botName: "Waka",
  turnPolicy: "queue",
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
    const connection = slackWebhookContext.getStore()?.connection;
    const strict = connection && await isSlackExternalPermissionsEnabled({ team: { id: connection.organizationId } });
    if (strict && teamId !== connection.slackTeamId) return null;
    const slackUserId = submission.user.id;
    const member = await resolveSlackMember(slackUserId, teamId, false, strict);
    const slackThreadId = slackContinuationToken({ channelId, threadTs });
    if (member) {
      return { auth: memberAuth("waka-slack", member, {
        ...(teamId && { slackTeamId: teamId }), slackUserId, slackThreadId,
        ...slackWebhookContext.getStore()?.batch, ...slackWebhookContext.getStore()?.budget,
      }) };
    }
    if (!strict || !connection || !teamId || channelId.startsWith("D")) return null;
    const policy = await resolveSlackChannelPolicy(connection.organizationId, teamId, channelId);
    if (!policy.enabled || !policy.workspaceAllowExternal || !policy.allowExternalPrompt ||
        (await readSlackRoom(connection.botToken, channelId)).audience !== "external") return null;
    const sender = await resolveSlackSender(slackUserId, teamId, false, "external");
    return sender && "external" in sender ? externalAuth(connection.organizationId, teamId, slackUserId, slackThreadId) : null;
  },
  renderers: [{
    interactionCard(card, next) {
      return localizeSlackApprovalCard(card, next(card)) as ReturnType<typeof next>;
    },
    events: {
      async "turn.started"(event, ctx, next) {
        const state = ctx.channel.state as ReviewState & SlackAgentSessionState;
        state.wakaExternal = false;
        state.wakaReviewId = undefined;
        await needsReview(ctx, event.data.turnId);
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
        const userId = attrs?.userId;
        const fallback = typeof userId === "string" ? await memberLocale(userId) : "en";
        const request = event.data.request;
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
        const locale = inferApprovalLocale(request.prompt, fallback);
        trackOpenedInteraction(
          ctx.channel.state as SlackChannelState & ApprovalUxState,
          {
            interactionId: event.data.interactionId,
            kind: request.kind,
            prompt: request.prompt,
            options: request.options,
          },
          locale,
        );
        await next();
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
        trackSettledInteraction(state, event.data.interactionId);
        await next();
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
        if (!data.value.trim() || data.interrupted) {
          // Non-empty reply payloads (including interrupted partial replies) can post via Eve's default handler, so verify live.
          if (!scheduled && !await needsReview(ctx)) await next();
          return;
        }
        if (!scheduled) {
          if (await needsReview(ctx)) {
            const turnId = scope?.turnId ?? ctx.session.turn.id;
            if (turnId) (ctx.channel.state as ReviewState).wakaReviewId = await reviewSlackReply(ctx, turnId, data.value);
            return;
          }
          const linkedValue = linkifySlackMarkdown(data.value);
          await deliverFinalReply(
            "slack",
            () => (linkedValue === data.value ? next() : next({ ...event, data: { ...data, value: linkedValue } })),
            {
              userId: auth?.attributes.userId,
              post: (notice) => ctx.channel.thread.post({ text: notice }),
            },
          );
          return;
        }
        const text = linkifySlackMarkdown(data.value);
        const threadId = slackContinuationToken(ctx.channel.slack);
        try {
          await verifySlackScheduledRun(sessionIdentity({ current: auth }), segmentId, threadId, ctx.channel.state.installationTeamId);
          const recipient = await requireScheduledSlackAudience({ current: auth });
          if (recipient) {
            const turnId = scope?.turnId ?? ctx.session.turn.id;
            if (!turnId || !await reviewSlackReply(ctx, turnId, data.value, recipient)) throw new Error("slack_preview_failed");
          } else {
            await deliverFinalReply("slack", () => postCompletedSlackReply(ctx.channel, text));
          }
          await finishScheduledRun(segmentId, null);
        } catch (error) {
          const reason = error instanceof Error && /^slack_[a-z_]+$/.test(error.message) ? error.message : "slack_send_failed";
          if (reason === "slack_send_failed") {
            await failScheduledRun(segmentId, reason, async (failureText) => {
              await verifySlackScheduledRun(sessionIdentity({ current: auth }), segmentId, threadId, ctx.channel.state.installationTeamId);
              if (!await requireScheduledSlackAudience({ current: auth })) {
                await postCompletedSlackReply(ctx.channel, linkifySlackMarkdown(failureText));
              }
            });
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
                const recipient = await requireScheduledSlackAudience({ current: auth });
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
            await failScheduledRun(segmentId, data.error?.code ?? "eve_turn_cancelled", async (failureText) => {
              await verifySlackScheduledRun(sessionIdentity({ current: auth }), segmentId, slackContinuationToken(ctx.channel.slack), ctx.channel.state.installationTeamId);
              if (!await requireScheduledSlackAudience({ current: auth })) {
                await postCompletedSlackReply(ctx.channel, linkifySlackMarkdown(failureText));
              }
            });
            return;
          }
          await discardSlackTurn(ctx, data.turnId, state.wakaReviewId);
          if (await needsReview(ctx) || isExternalSlackSender({ current: auth })) {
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
          if (event.data.outcome === "failed" && await needsReview(ctx)) {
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

type SlackApprovalState = SlackChannelState & ApprovalUxState & {
  wakaTypedText?: string;
  wakaIsDm?: boolean;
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
      auth?: { attributes?: Record<string, unknown> } | null;
      state?: Partial<SlackApprovalState>;
    },
    ctx: {
      state: SlackApprovalState;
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
  const base = await originalSlackDeliver(payload, ctx);
  if (!payload.answers?.length && !Array.isArray(payload.message) && payload.state?.wakaTypedText) {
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

// A shared Slack thread can contain several OpenWaka members. Bind continuation lookups to
// the member so private session history and pending input stay with their owner.
function memberAddress(address: string, memberId: unknown) {
  if (typeof memberId !== "string" || !memberId) throw new Error("Slack session requires a workspace member.");
  return JSON.stringify([address, memberId]);
}

const routes = slack.routes.map((route) => {
  if (route.transport === "websocket") return route;
  return {
    ...route,
    handler: withWebhookEvent("slack", async (request: Request, args: RouteHandlerArgs<SlackChannelState>) => {
      const body = await request.text();
      return slackWebhookContext.run({}, async () => {
        if (!await verifySlackWebhook(request, body)) return new Response("unauthorized", { status: 401 });
        const { payload, form, userId, teamId } = slackWebhookPayload(body, request.headers.get("content-type"));
        let routedBody = body;
        if (form && payload?.type === "block_actions") {
          const action = payload.actions?.[0];
          if (action?.action_id === SLACK_EXT_REVIEW_POST_ACTION_ID || action?.action_id === SLACK_EXT_REVIEW_REJECT_ACTION_ID) {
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
                await args.from(memberAddress(token, member.memberId)).cancel({ turnId: cancel.turnId }).catch(() => undefined);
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
        if (!form && payload?.type === "url_verification" && typeof payload.challenge === "string") {
          return new Response(payload.challenge, { headers: { "content-type": "text/plain" } });
        }
        // Eve can look up bot credentials and open sessions before it calls authenticate.
        const connection = slackWebhookContext.getStore()?.connection;
        if (!connection) return new Response("ok");
        if (!form && payload) {
          await recordSlackInboundEvent(connection.id, payload)
            .catch((err) => console.warn("Could not cache inbound Slack event", err));
          await recordWakaSlackEcho(connection, payload)
            .catch((err) => console.warn("Could not record Waka's Slack post", err));
        }
        if (!form && isWakaChannelJoin(connection, payload)) {
          // Slack redelivers an event it thinks timed out; the first delivery already greeted the channel.
          if (!request.headers.get("x-slack-retry-num")) {
            const channel = payload.event.channel;
            const policy = await resolveSlackChannelPolicy(connection.organizationId, connection.slackTeamId, channel);
            if (policy.enabled && !policy.workspaceAllowExternal &&
                (await readSlackRoom(connection.botToken, channel)).audience === "external") return new Response("ok");
            await greetJoinedChannel(connection, channel)
              .catch((err) => console.warn("Could not greet the Slack channel", err));
          }
          return new Response("ok");
        }
        const stopped = !form ? parseAgentSessionStoppedEvent(payload) : null;
        if (stopped) {
          if (!request.headers.get("x-slack-retry-num")) {
            const stopTask = (async () => {
              const member = await resolveSlackMember(stopped.userId, teamId, false);
              if (!member) return;
              const token = slackContinuationToken({ channelId: stopped.channelId, threadTs: stopped.threadTs });
              let cancelled = false;
              try {
                const delivery = await args.from(memberAddress(token, member.memberId)).cancel();
                const settled = delivery && typeof delivery.result === "function"
                  ? await delivery.result({ signal: AbortSignal.timeout(5_000) }).catch(() => undefined)
                  : undefined;
                cancelled = settled !== undefined && settled.outcome !== "ignored";
              } catch {
                cancelled = false;
              }
              if (cancelled || stopped.channelId.startsWith("D")) {
                await setSlackAgentSessionStatusWithToken({
                  botToken: connection.botToken,
                  channelId: stopped.channelId,
                  threadTs: stopped.threadTs,
                  status: "active",
                });
              }
            })().catch((err) => console.warn("Could not handle Slack agent_session_stopped", err));
            args.waitUntil(stopTask);
          }
          return new Response("ok");
        }

        let actor: ReturnType<typeof resolveSlackMember> | undefined;
        const resolveActor = () => userId ? actor ??= resolveSlackMember(userId, teamId, false) : undefined;
        const raw = new Request(request.url, { method: request.method, headers: request.headers, body: routedBody });
        return route.handler(raw, {
          ...args,
          async resolveSession(address) {
            const member = await resolveActor();
            return member ? args.resolveSession(memberAddress(address, member.memberId)) : undefined;
          },
          from(address) {
            const sessionAddress = (attrs?: Record<string, unknown>) => attrs?.slackExternalSender === "true"
              ? JSON.stringify([address, "external", connection.id, attrs.slackUserId])
              : memberAddress(address, attrs?.memberId);
            return {
              ...args.from(address),
              async send(message, options) {
                const target = args.from(sessionAddress(options.auth?.attributes));
                const store = slackWebhookContext.getStore();
                const typedState = store?.typedText && options.auth?.attributes.slackFollow !== "true"
                  ? { ...options.state, wakaTypedText: store.typedText, wakaIsDm: store.isDirectMessage } as typeof options.state
                  : options.state;
                return target.send(await applySkillCommand(message, options.auth?.attributes.orgId, "slack", async orgId =>
                  availableSkillNames(orgId, undefined, (await chatAudience({ current: options.auth })).teamAllowed)), {
                  ...options,
                  ...(typedState !== undefined && { state: typedState }),
                });
              },
              respond: (answers, options) => args.from(sessionAddress(options.auth?.attributes)).respond(answers, options),
              async cancel(options) {
                const member = await resolveActor();
                return args.from(memberAddress(address, member?.memberId)).cancel(options);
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
    const connection = await db.query.slackConnection.findFirst({ where: { organizationId: orgId }, columns: { slackTeamId: true } }).then((row) => row ?? null);
    if (connection?.slackTeamId !== slackTeamId) throw new Error("slack_not_configured");
    return slack.receive!({ ...input, target: { ...input.target, installationTeamId: slackTeamId } }, {
      ...ctx,
      // Conversation-mode scheduled turns share the member's Slack thread session; task-mode runs (every team run) stay isolated.
      from: (address) => ctx.from(scheduledSessionAddress("slack", address, input.auth)),
    });
  },
} satisfies typeof slack;
