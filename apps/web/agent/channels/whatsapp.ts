import { createPostgresState } from "@chat-adapter/state-pg";
import { createWhatsAppAdapter } from "@chat-adapter/whatsapp";
import { readWhatsappSettings, whatsappKeyPrefix, whatsappLinkedMemberOf, whatsappMemberOf, whatsappSenderAiChatAvailable, type WhatsappSettings } from "@waka/db";
import { Actions, Button, Card, CardText, NotImplementedError, ThreadImpl, type FileUpload, type Message, type PostableMarkdown, type Thread } from "chat";
import { GET, POST, type RouteHandlerArgs } from "eve/channels";
import { chatSdkChannel, messageContentOf } from "eve/channels/chat-sdk";

import { offeredBudget } from "../../lib/aisa-choices";
import { batchCopy, batchRows, selectedIndices } from "../../lib/batch-selection";
import { inferApprovalLocale, parseTypedApprovalDecision } from "../../lib/approval-copy";
import { recordAiReadiness } from "../../lib/ai-readiness";
import { withWebhookEvent } from "../../lib/event-log";
import {
  clearTrackedInteractions,
  extractPlainMessageText,
  resolveTypedApprovalInput,
  trackOpenedInteraction,
  trackSettledInteraction,
  wrapChatSdkCommitted,
  type ApprovalOption,
  type ApprovalUxState,
} from "../lib/approval-ux";
import { whatsappBudgetSelection } from "../lib/batch-channel-controls";
import { memberLocale } from "../lib/connector-sign-in";
import { creditNotice } from "../lib/credit-notice";
import { deliverFinalReply, fetchFinalReply } from "../lib/final-reply";
import type { SessionIdentity } from "../lib/identity";
import { deliverPendingScheduledResults, notifyWhatsappScheduledFailure, recordScheduledReply, recordWindowClosedStatuses } from "../lib/scheduled-delivery";
import { scheduledSessionAddress } from "../lib/scheduled-run";
import { memberScope } from "../lib/tool-support";
import { applySkillCommand } from "../lib/skill-command";
import { turnFailureNotice, type TurnFailure } from "../lib/turn-failure";
import { resolveWhatsappInputAuth, whatsappAuth } from "../lib/whatsapp-auth";
import { whatsappIntake } from "../lib/whatsapp-intake";

async function reportFailure(failure: TurnFailure, thread: Thread | null, sessionEnded = false) {
  if (!thread) return;
  const notice = await turnFailureNotice(failure, sessionEnded);
  if (notice) await deliverWhatsapp(thread.id, notice);
}

function createBridge(settings: WhatsappSettings) {
  const whatsapp = createWhatsAppAdapter({ ...settings, fetch: fetchFinalReply });
  // Eve handles unsupported edits by retiring approval cards and posting sign-in results as new messages.
  const editMessage = whatsapp.editMessage.bind(whatsapp);
  whatsapp.editMessage = async (...args) => {
    try {
      return await editMessage(...args);
    } catch (error) {
      if (error instanceof Error && error.message === "WhatsApp does not support editing messages. Use postMessage to send a new message instead.") {
        throw new NotImplementedError(error.message, "editMessage", error);
      }
      throw error;
    }
  };
  const state = createPostgresState({
    url: process.env.DATABASE_URL ?? "postgresql://localhost/openwaka",
    autoCreateSchema: false,
    keyPrefix: whatsappKeyPrefix(settings.phoneNumberId),
  });
  const scheduledDelivery = {
    state, phoneNumberId: settings.phoneNumberId, templateName: settings.scheduledTemplate,
    sendTemplate: whatsapp.sendTemplate.bind(whatsapp),
  };
  const bridge = chatSdkChannel({
    userName: "Waka",
    adapters: { whatsapp },
    state,
    // People send several messages in a row: handle each as it arrives and let Eve queue the turns.
    concurrency: "concurrent",
    turnPolicy: "queue",
    // WhatsApp cannot edit a sent message: post the reply once when the turn completes.
    streaming: false,
    async resolveInputAuth(event) {
      const auth = await resolveWhatsappInputAuth(event);
      const budget = whatsappBudgetSelection(event.actionId, event.value);
      return auth && budget ? { ...auth, attributes: { ...auth.attributes, ...budget } } : auth;
    },
    events: {
      async "content.completed"({ data }, { channel, session }) {
        const thread = channel.thread;
        if (data.kind !== "text" || data.phase !== "reply" || typeof data.value !== "string" ||
            !data.value.trim() || data.interrupted || !thread) return;
        const text = data.value;
        const auth = session.auth.current;
        if (auth?.attributes.scheduledOccurrenceId) {
          await recordScheduledReply(
            auth, thread.id, text,
            (text, authorize) => deliverFinalReply("whatsapp", () => deliverWhatsapp(thread.id, { markdown: text }, authorize)),
            scheduledDelivery,
          );
        } else {
          await deliverFinalReply("whatsapp", () => deliverWhatsapp(thread.id, { markdown: text }), {
            userId: auth?.attributes.userId,
            post: (notice) => deliverWhatsapp(thread.id, notice),
          });
        }
      },
      async "turn.settled"({ data }, { channel, session, view }) {
        clearTrackedInteractions(channel.state as ApprovalUxState);
        if (data.outcome === "completed") {
          await recordAiReadiness(null).catch(() => console.warn("Could not clear AI Gateway readiness"));
          return;
        }
        const auth = session.auth.current;
        if (!channel.thread) return;
        const threadId = channel.thread.id;
        if (auth?.attributes.scheduledOccurrenceId) {
          await notifyWhatsappScheduledFailure(auth, threadId, data.error?.code ?? "eve_turn_cancelled",
            (text, authorize) => deliverWhatsapp(threadId, text, authorize), scheduledDelivery);
          return;
        }
        const notice = await creditNotice(data, memberScope({ current: auth }), { view, sessionId: session.id });
        if (notice) await deliverWhatsapp(channel.thread.id, { markdown: notice });
        else await reportFailure(data, channel.thread);
      },
      async "session.ended"({ data }, { channel, session }) {
        clearTrackedInteractions(channel.state as ApprovalUxState);
        const auth = session.auth.current ?? session.auth.initiator;
        if (!auth?.attributes.scheduledOccurrenceId) await reportFailure(data, channel.thread, true);
      },
    },
  });

  async function handle(thread: Thread, message: Message) {
    const intake = await whatsappIntake({
      waUserId: message.author.userId,
      text: message.text,
      displayNumber: settings.displayNumber,
    });
    const member = intake.kind === "turn" ? intake.member
      : intake.kind === "reply" && (intake.reason === "linked" || intake.reason === "link_invalid")
        ? await whatsappLinkedMemberOf(message.author.userId) : null;
    if (member && whatsappSenderAiChatAvailable(message.author.userId, { organizationId: member.organizationId })) {
      await deliverPendingScheduledResults(member, message.author.userId, thread.id,
        (text) => deliverWhatsapp(thread.id, { markdown: text }), state);
    }
    if ((!message.text.trim() && message.attachments.length === 0) || intake.kind === "ignore") return;
    if (intake.kind === "reply") {
      await thread.post(intake.text);
      return;
    }
    const { member: linkedMember } = intake;
    const reply = message.text.trim();
    const selection = /^(?:[\d,，\s]+|all|none)$/i.test(reply) && !message.attachments.length
      ? await state.get<string | { budgetInteraction: string; budgetMicros: string }>(`batch:${thread.id}:${linkedMember.memberId}`) : null;
    await bridge.send(await applySkillCommand(messageContentOf(message), linkedMember.organizationId, "whatsapp"), {
      thread,
      idempotencyKey: message.id,
      auth: whatsappAuth({ ...linkedMember, orgId: linkedMember.organizationId }, {
        waUserId: message.author.userId,
        ...(typeof selection === "string" ? { batchInteraction: selection, batchSelection: reply } : reply === "2" && selection),
      }),
    });
  }

  bridge.bot.onNewMention(async (thread, message) => {
    await thread.subscribe();
    await handle(thread, message);
  });
  bridge.bot.onSubscribedMessage(handle);

  type WhatsappAdapterState = ApprovalUxState & {
    shownPromptId?: string;
    pendingInputCards?: Record<string, { requests: unknown[]; resolved: Record<string, unknown> }>;
  };
  type WhatsappDeliverCtx = { state: WhatsappAdapterState; thread?: Thread | null };
  type WhatsappEventCtx = {
    state: WhatsappAdapterState;
    thread?: Thread | null;
    session?: { auth?: { current?: { attributes: Record<string, unknown> } | null } };
  };
  const adapter = compiledAdapter(bridge.channel);
  const originalDeliver = adapter.deliver as ((payload: { answers?: readonly unknown[]; message?: unknown; context?: readonly string[] }, ctx: WhatsappDeliverCtx) => unknown) | undefined;
  if (originalDeliver) {
    adapter.deliver = async (
      payload: { auth?: { attributes: Record<string, unknown> }; answers?: readonly unknown[]; message?: unknown; context?: readonly string[] },
      ctx: WhatsappDeliverCtx,
    ) => {
      if (!payload.answers?.length && payload.message !== undefined) {
        const text = extractPlainMessageText(payload.message);
        const shown = ctx.state.shownPromptId && ctx.state.wakaPendingApprovals?.[ctx.state.shownPromptId];
        const offer = shown && offeredBudget(shown.prompt);
        if (shown && offer && text && /^[123]$/.test(text.trim())) {
          const attrs = payload.auth?.attributes;
          if (text.trim() === "2" && (attrs?.budgetInteraction !== shown.interactionId || attrs.budgetMicros !== String(offer.micros))) return;
          return { answers: [{ interactionId: shown.interactionId, optionId: text.trim() === "3" ? "deny" : "approve" }], context: payload.context };
        }
        const batch = shown && batchRows(shown.prompt);
        if (shown && batch && text !== null) {
          const indices = selectedIndices(text, batch.rows.length);
          if (indices && payload.auth?.attributes.batchInteraction === shown.interactionId) {
            return { answers: [{ interactionId: shown.interactionId, optionId: indices.length ? "approve" : "deny" }], context: payload.context };
          }
          if (/^\s*(?:[\d,，]|all\b|none\b)/i.test(text) || parseTypedApprovalDecision(text)) {
            await ctx.thread?.post(batchCopy[shown.locale].hint);
            return;
          }
        }
        const typed = resolveTypedApprovalInput(ctx.state, extractPlainMessageText(payload.message));
        if (typed.kind === "answer") {
          return { answers: [typed.answer], context: payload.context };
        }
        if (typed.kind === "ambiguous") {
          await ctx.thread?.post(typed.hint).catch(() => console.error("WhatsApp multi-approval hint failed"));
          return undefined;
        }
      }
      return originalDeliver(payload, ctx);
    };
  }

  const defaultOpened = adapter["interaction.opened"] as ((event: { data: { interactionId: string; request?: { kind?: string; prompt?: string; options?: readonly ApprovalOption[] } } }, ctx: WhatsappEventCtx) => Promise<void>) | undefined;
  adapter["interaction.opened"] = async (
    event: { data: { interactionId: string; request?: { kind?: string; prompt?: string; options?: readonly ApprovalOption[] } } },
    ctx: WhatsappEventCtx,
  ) => {
    const userId = ctx.session?.auth?.current?.attributes.userId;
    const fallback = typeof userId === "string" ? await memberLocale(userId) : "en";
    const locale = inferApprovalLocale(event.data.request?.prompt, fallback);
    trackOpenedInteraction(
      ctx.state,
      {
        interactionId: event.data.interactionId,
        kind: event.data.request?.kind,
        prompt: event.data.request?.prompt,
        options: event.data.request?.options,
      },
      locale,
    );
    await defaultOpened?.(event, ctx);
  };

  const defaultSettled = adapter["interaction.settled"] as ((event: { data: { interactionId: string } }, ctx: WhatsappEventCtx) => Promise<void>) | undefined;
  adapter["interaction.settled"] = async (
    event: { data: { interactionId: string } },
    ctx: WhatsappEventCtx,
  ) => {
    trackSettledInteraction(ctx.state, event.data.interactionId);
    await defaultSettled?.(event, ctx);
  };

  const defaultCommitted = adapter["committed"] as ((event: unknown, ctx: WhatsappEventCtx) => Promise<void>) | undefined;
  if (defaultCommitted) {
    const postPrompt = wrapChatSdkCommitted(
      defaultCommitted,
      "eve_input:",
      (localized) => localized.buttons.length ? {
        card: Card({ children: [CardText(localized.prompt), Actions(localized.buttons.map(button => Button(button)))] }),
        fallbackText: localized.fallbackText,
      } : localized.fallbackText,
    );
    adapter["committed"] = async (event: unknown, ctx: WhatsappEventCtx) => {
      const previous = ctx.state.shownPromptId;
      await postPrompt(event, ctx);
      const shown = ctx.state.shownPromptId;
      const memberId = ctx.session?.auth?.current?.attributes.memberId;
      if (shown === previous || !ctx.thread || typeof memberId !== "string") return;
      const key = `batch:${ctx.thread.id}:${memberId}`;
      const prompt = shown && ctx.state.wakaPendingApprovals?.[shown]?.prompt;
      const offer = prompt && offeredBudget(prompt);
      if (shown && offer) await state.set(key, { budgetInteraction: shown, budgetMicros: String(offer.micros) }, 2 * 60 * 60 * 1000);
      else if (shown && prompt && batchRows(prompt)) await state.set(key, shown);
      else await state.delete(key);
    };
  }

  return { ...bridge, whatsapp, state, phoneNumberId: settings.phoneNumberId, scheduledDelivery };
}

let current: { key: string; bridge: ReturnType<typeof createBridge> } | undefined;

export async function configuredWhatsapp() {
  const settings = readWhatsappSettings();
  if (!settings) return null;
  const key = JSON.stringify(settings);
  if (current?.key !== key) current = { key, bridge: createBridge(settings) };
  const { bridge } = current;
  await bridge.bot.initialize();
  return bridge;
}

export async function deliverWhatsapp(
  threadId: string,
  message: string | PostableMarkdown,
  authorize?: (waUserId: string) => Promise<void>,
) {
  const active = await configuredWhatsapp();
  if (!active) throw new Error("whatsapp_not_paired");
  const { phoneNumberId, userWaId } = active.whatsapp.decodeThreadId(threadId);
  if (phoneNumberId !== active.phoneNumberId) throw new Error("whatsapp_not_paired");
  await authorize?.(userWaId);
  const thread = new ThreadImpl({
    adapter: active.whatsapp,
    channelId: threadId,
    id: threadId,
    isDM: true,
    stateAdapter: active.state,
  });
  const sent = await thread.post(message);
  return { messageId: sent.id, state: active.state };
}

export async function deliverWhatsappFile(threadId: string, file: FileUpload, identity: SessionIdentity, signal: AbortSignal) {
  await deliverWhatsapp(threadId, { files: [file], markdown: "" }, async (waUserId) => {
    const binding = await whatsappMemberOf(waUserId);
    if (!binding || binding.memberId !== identity.memberId || binding.organizationId !== identity.orgId || binding.userId !== identity.userId) {
      throw new Error("The WhatsApp account is no longer linked to this workspace.");
    }
    signal.throwIfAborted();
  });
}

// Eve compiles the Chat SDK event shape synchronously. The real adapter, its credentials and
// its phone-specific state are created only when a route or a delivery needs them.
type WhatsappChannel = ReturnType<typeof createBridge>["channel"];
type ChannelState = WhatsappChannel["routes"][number] extends import("eve/channels").RouteDefinition<infer State> ? State : never;
const template = chatSdkChannel({
  userName: "Waka",
  adapters: {},
  state: createPostgresState({ url: "postgresql://localhost/openwaka", autoCreateSchema: false }),
  turnPolicy: "queue",
}).channel;

function compiledAdapter(channel: WhatsappChannel): Record<string, unknown> {
  return (channel as WhatsappChannel & { adapter: Record<string, unknown> }).adapter;
}

async function handleWebhook(request: Request, args: RouteHandlerArgs<ChannelState>) {
  const active = await configuredWhatsapp();
  const route = active?.channel.routes.find((candidate) => candidate.method === request.method);
  if (!active || !route || route.transport === "websocket") return new Response("WhatsApp is not configured", { status: 503 });
  const webhook = request.method === "POST" ? request.clone() : null;
  try {
    const response = await route.handler(request, {
      ...args,
      from(threadId) {
        const forMember = (memberId: unknown) => {
          if (typeof memberId !== "string" || !memberId) throw new Error("WhatsApp session requires a linked member.");
          return args.from(JSON.stringify([threadId, memberId]));
        };
        return {
          ...args.from(threadId),
          send: (message, options) => forMember(options.auth?.attributes.memberId).send(message, options),
          respond: (answers, options) => forMember(options.auth?.attributes.memberId).respond(answers, options),
        };
      },
    });
    // Only process delivery statuses after Chat SDK verifies the signed payload.
    if (webhook && response.ok) await recordWindowClosedStatuses(await webhook.json(), active.scheduledDelivery);
    return response;
  } finally {
    if (webhook && !webhook.bodyUsed) await webhook.body?.cancel();
  }
}

function runtimeAdapter() {
  const adapter = Object.fromEntries(Object.entries(compiledAdapter(template)).map(([name, value]) => {
    if (typeof value !== "function") return [name, value];
    // Eve calls this synchronously, before awaiting delivery and event handlers.
    if (name === "createAdapterContext") return [name, (context: unknown) => context];
    return [name, async (payload: unknown, context?: object) => {
      const active = await configuredWhatsapp();
      if (!active) throw new Error("WhatsApp is not configured");
      const adapter = compiledAdapter(active.channel);
      const handler = adapter[name];
      if (typeof handler !== "function") return;
      if (!context || name === "fetchFile" || typeof adapter.createAdapterContext !== "function") {
        return handler(payload, context);
      }
      // Rebuild the thread with the current adapter and retain Eve's event metadata.
      return handler(payload, { ...context, ...adapter.createAdapterContext(context) });
    }];
  }));
  return adapter;
}

export const channel: WhatsappChannel = {
  ...template,
  routes: [GET("/eve/v1/whatsapp", withWebhookEvent("whatsapp", handleWebhook)), POST("/eve/v1/whatsapp", withWebhookEvent("whatsapp", handleWebhook))],
  async receive(input, context) {
    const active = await configuredWhatsapp();
    if (!active) throw new Error("whatsapp_not_paired");
    const occurrence = input.auth?.attributes.scheduledOccurrenceId;
    if (typeof occurrence !== "string") return active.channel.receive!(input, context);
    // Conversation-mode scheduled turns share the member's WhatsApp session; task-mode runs (every team run) stay isolated.
    return active.channel.receive!(input, {
      ...context,
      from: (threadId) => context.from(scheduledSessionAddress("whatsapp", threadId, input.auth)),
    });
  },
  ...{ adapter: runtimeAdapter() },
};

export default channel;
