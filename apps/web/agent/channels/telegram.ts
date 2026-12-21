import { postLinkReply } from "../lib/channel-welcome";
import { captureProductEvent } from "../../lib/analytics/product-server";
import { agentActor, approvalPresentation } from "../lib/product-events";
import { db, telegramMemberOf, type MessagePart } from "@waka/db";
import { sql } from "drizzle-orm";
import { POST, type ChannelEventContext, type RouteHandlerArgs } from "eve/channels";
import { telegramChannel, type TelegramChannelContext, type TelegramChannelState, type TelegramHandle } from "eve/channels/telegram";
import { call } from "eve/events";

import { offeredBudget } from "../../lib/aisa-choices";
import { recordAiReadiness } from "../../lib/ai-readiness";
import { withWebhookEvent } from "../../lib/event-log";
import { TELEGRAM_WEBHOOK_PATH, telegramBotToken, telegramWebhookSecret, validTelegramWebhook } from "../../lib/telegram-bot";
import { inferApprovalLocale } from "../../lib/approval-copy";
import {
  buildLocalizedTelegramApproval,
  clearTrackedInteractions,
  extractPlainMessageText,
  formatTelegramSettledApproval,
  interactionLocale,
  resolveTypedApprovalInput,
  trackOpenedInteraction,
  trackSettledInteraction,
  type ApprovalOption,
  type TelegramHitlState,
} from "../lib/approval-ux";
import { telegramBatchClick, telegramBatchControls, telegramBudgetSelection } from "../lib/batch-channel-controls";
import { batchRows, selectedIndices } from "../../lib/batch-selection";
import { creditNotice } from "../lib/credit-notice";
import { deliverFinalReply, fetchFinalReply } from "../lib/final-reply";
import { failScheduledRun, finishScheduledRun } from "../lib/scheduled-result";
import { scheduledSessionAddress } from "../lib/scheduled-run";
import { currentTelegramLink, telegramAuth, verifyTelegramScheduledRun } from "../lib/telegram-auth";
import {
  clearTelegramProgress, handleTelegramCallProgress, handleTelegramCallRequested, handleTelegramContentCompleted,
  handleTelegramContentDelta, handleTelegramTurnStarted, isScheduledTelegramTurn, resetTelegramProgressForInteraction,
  type TelegramProgressState,
} from "../lib/telegram-progress";
import { telegramIntake } from "../lib/telegram-intake";
import { instructionsLocale } from "../lib/connector-sign-in";
import {
  connectedAccountLabel, parseConnectorSignIn, signInCard, signInEndedCard, signInEnding, signInLocale, signInMember, type SignInMember,
} from "../lib/telegram-sign-in";
import type { Locale } from "../../lib/locale";
import { memberScope, record } from "../lib/tool-support";
import { applySkillCommand } from "../lib/skill-command";
import { turnFailureNotice } from "../lib/turn-failure";

type ChannelState = TelegramChannelState & TelegramHitlState & {
  telegramProgress?: TelegramProgressState;
  callbackMessageId?: string;
  /** Connector sign-in cards Waka posted, by eve interaction ID (see telegram-sign-in.ts). */
  connectorSignIns?: Record<string, {
    messageId: string; provider: string; serviceName: string; scope: "personal" | "team"; connectionId?: string; openedAt: string;
    locale: Locale; member: SignInMember | null;
  }>;
};

function progressContext({ channel, session }: ChannelEventContext<TelegramChannelContext>) {
  const auth = session.auth.current;
  return {
    state: channel.state as ChannelState, telegram: channel.telegram, auth,
    isLinked: () => currentTelegramLink(auth, channel.telegram.chatId),
  };
}

const bridge = telegramChannel({
  credentials: {
    botToken() {
      const token = telegramBotToken();
      if (!token) throw new Error("Telegram is not configured");
      return token;
    },
    webhookVerifier: (request) => validTelegramWebhook(request),
  },
  api: {
    async fetch(input, init) {
      try {
        return await fetchFinalReply(input, init);
      } catch {
        throw new Error("Telegram Bot API request failed");
      }
    },
  },
  turnPolicy: "steer",
  async onMessage({ telegram }, message) {
    const intake = await telegramIntake(message);
    if (!intake) return null;
    if ("reply" in intake) {
      await postLinkReply("telegram", intake.welcome, () => telegram.post(intake.reply));
      return null;
    }
    await telegram.startTyping().catch(() => undefined);
    return { auth: telegramAuth(intake.member, intake.telegramUserId) };
  },
  events: {
    async "turn.started"(_, ctx) {
      const progress = progressContext(ctx);
      const locale = isScheduledTelegramTurn(progress.auth) ? "en" : await signInLocale(signInMember(progress.auth?.attributes));
      await handleTelegramTurnStarted(progress, locale);
    },
    "call.requested": (event, ctx) => handleTelegramCallRequested(event, progressContext(ctx)),
    "call.progress": (event, ctx) => handleTelegramCallProgress(event, {
      ...progressContext(ctx), call: call(ctx.view, event.data.callId),
    }),
    "content.delta": (event, ctx) => handleTelegramContentDelta(event, progressContext(ctx)),
    async "content.completed"(event, ctx) {
      await handleTelegramContentCompleted(event, progressContext(ctx));
      const { data } = event;
      const { channel, session } = ctx;
      if (data.kind !== "text" || data.phase !== "reply" || typeof data.value !== "string" ||
          !data.value.trim() || data.interrupted) return;
      const text = data.value;
      const auth = session.auth.current;
      const segmentId = auth?.attributes.scheduledSegmentId;
      const chatId = channel.telegram.chatId;
      if (auth && typeof segmentId === "string") {
        if (!await verifyTelegramScheduledRun(auth, chatId, segmentId)) {
          await finishScheduledRun(segmentId, "telegram_not_linked");
          return;
        }
        try {
          const { id } = await deliverFinalReply("telegram", async () => {
            const sent = await channel.telegram.post(text);
            if (!sent.id) throw new Error("Telegram returned no message ID");
            return sent;
          }, undefined, agentActor(auth, session.id + ":" + data.partId));
          const part: MessagePart = {
            type: "tool-post_message", toolCallId: id, state: "output-available", input: { text }, output: { ok: true },
          };
          await finishScheduledRun(segmentId, null, [part]);
        } catch {
          await failScheduledRun(segmentId, "telegram_send_failed", async (text) => {
            if (await verifyTelegramScheduledRun(auth, chatId, segmentId, "failed")) await channel.telegram.post(text);
          });
        }
      } else if (await currentTelegramLink(auth, chatId)) {
        await deliverFinalReply("telegram", () => channel.telegram.post(text), {
          userId: auth?.attributes.userId,
          post: async (notice) => {
            if (await currentTelegramLink(auth, chatId)) await channel.telegram.post(notice);
          },
        }, agentActor(auth, session.id + ":" + data.partId));
      }
    },
    async "turn.settled"({ data }, { channel, session, view }) {
      clearTelegramProgress(channel.state as ChannelState);
      clearTrackedInteractions(channel.state as ChannelState);
      if (data.outcome === "completed") {
        await recordAiReadiness(null).catch(() => console.warn("Could not clear AI Gateway readiness"));
        return;
      }
      const auth = session.auth.current;
      const segmentId = auth?.attributes.scheduledSegmentId;
      const chatId = channel.telegram.chatId;
      if (auth && typeof segmentId === "string") {
        await failScheduledRun(segmentId, data.error?.code ?? "eve_turn_cancelled", async (text) => {
          if (await verifyTelegramScheduledRun(auth, chatId, segmentId, "failed")) await channel.telegram.post(text);
        });
      } else if (await currentTelegramLink(auth, chatId)) {
        const notice = await creditNotice(data, memberScope({ current: auth }), { view, sessionId: session.id }) ??
          await turnFailureNotice(data);
        if (notice) await channel.telegram.post(notice);
      }
    },
    async "session.ended"({ data }, { channel, session }) {
      clearTelegramProgress(channel.state as ChannelState);
      clearTrackedInteractions(channel.state as ChannelState);
      const auth = session.auth.current ?? session.auth.initiator;
      if (auth?.attributes.scheduledOccurrenceId || !await currentTelegramLink(auth, channel.telegram.chatId)) return;
      const notice = await turnFailureNotice(data, true);
      if (notice) await channel.telegram.post(notice);
    },
  },
});

const route = bridge.routes.find((candidate) => candidate.transport !== "websocket");
if (!route) throw new Error("Eve Telegram webhook route is missing");
const handleUpdate = route.handler;

async function webhook(request: Request, args: RouteHandlerArgs<TelegramChannelState>) {
  if (!telegramWebhookSecret()) return new Response("Telegram is not configured", { status: 503 });
  if (!validTelegramWebhook(request)) return new Response("unauthorized", { status: 401 });
  const update = record(await request.clone().json().catch(() => null));
  const callback = record(update?.callback_query);
  let callbackAuth: ReturnType<typeof telegramAuth> | undefined;
  let callbackMessageId: string | undefined;
  if (callback) {
    const message = record(callback.message);
    const chat = record(message?.chat);
    const sender = record(callback.from);
    if (chat?.type !== "private" || typeof sender?.id !== "number" || sender.id !== chat.id ||
        sender.is_bot === true || typeof message?.message_id !== "number") return new Response("ok");
    const userId = String(sender.id);
    const member = await telegramMemberOf(userId);
    if (!member) return new Response("ok");
    const click = telegramBatchClick(callback.data);
    callbackAuth = telegramAuth(member, userId, click ? { batchInteraction: click.interactionId, batchSelection: click.selected.join(",") || "NONE" } : telegramBudgetSelection(callback.data) ?? {});
    callbackMessageId = String(message.message_id);
  }

  return handleUpdate(request, {
    ...args,
    from(address) {
      return {
        ...args.from(address),
        async send(message, options) {
          return args.from(linkAddress(address, options.auth)).send(await applySkillCommand(message, options.auth?.attributes.orgId, "telegram"), {
            ...options, idempotencyKey: typeof update?.update_id === "number" ? String(update.update_id) : undefined,
          });
        },
        respond(answers, options) {
          if (!callbackAuth) throw new Error("Telegram callback requires a linked member");
          const state = { ...options.state, callbackMessageId };
          return args.from(linkAddress(address, callbackAuth)).respond(answers, { ...options, auth: callbackAuth, state });
        },
      };
    },
    resolveSession: (address) => callbackAuth
      ? args.resolveSession(linkAddress(address, callbackAuth))
      : Promise.resolve(undefined),
  });
}

function linkAddress(address: string, auth: { attributes: Record<string, unknown> } | null) {
  const attrs = auth?.attributes;
  if (typeof attrs?.memberId !== "string" || typeof attrs.telegramBoundAt !== "string") {
    throw new Error("Telegram session requires a linked member");
  }
  return JSON.stringify([address, attrs.memberId, attrs.telegramBoundAt]);
}

// Eve assigns short button IDs within each session. Match the original Telegram message too,
// so a button from an old session cannot answer a new prompt with the same short ID.
// Standalone localized confirmation/cancellation messages ("同意", "取消", "yes", "sim", etc.) also resolve
// a single open approval directly instead of steering and withdrawing it.
type TelegramAdapter = {
  deliver(
    payload: { answers?: readonly { interactionId: string }[]; message?: unknown; context?: readonly string[]; state?: Partial<ChannelState> },
    ctx: { state: ChannelState; telegram?: TelegramHandle },
  ): unknown;
};
const adapter = (bridge as typeof bridge & { adapter: TelegramAdapter }).adapter;
const originalDeliver = adapter.deliver;
adapter.deliver = async (payload, ctx) => {
  const answer = payload.answers?.[0]?.interactionId;
  const prefix = "telegram_callback:";
  // Eve delivers the synthetic callback first (`telegram_callback:<messageId>:<callbackData>`)
  // and its resolved interaction answer again.
  if (answer?.startsWith(prefix)) {
    const rest = answer.slice(prefix.length);
    const sep = rest.indexOf(":");
    if (sep <= 0) return;
    const embeddedMessageId = rest.slice(0, sep);
    const callbackData = rest.slice(sep + 1);
    const webhookMessageId = payload.state?.callbackMessageId;
    if (webhookMessageId && webhookMessageId !== embeddedMessageId) return;
    const messageId = webhookMessageId ?? embeddedMessageId;
    const budget = telegramBudgetSelection(callbackData);
    if (budget) {
      const pending = ctx.state.wakaPendingApprovals?.[budget.budgetInteraction];
      if (!messageId || pending?.messageId !== messageId || offeredBudget(pending.prompt)?.micros !== Number(budget.budgetMicros)) return;
      return { answers: [{ interactionId: pending.interactionId, optionId: "approve" }], context: payload.context };
    }
    const click = telegramBatchClick(callbackData);
    if (click) {
      const pending = ctx.state.wakaPendingApprovals?.[click.interactionId];
      const card = pending && batchRows(pending.prompt);
      if (!pending || !card || !messageId || pending.messageId !== messageId) return;
      if (!ctx.telegram || click.selected.some(index => index > card.rows.length)) return;
      const key = JSON.stringify([ctx.telegram.chatId, messageId]);
      const current = click.selected;
      const value = current.join(",");
      // Eve may replay a deliver hook or ignore a delivery that only toggles a button.
      // Serialize clicks against the last keyboard we showed, including across workflow resumes.
      if (click.op === "send" || click.op === "deny") {
        const row = await db.execute(sql`SELECT 1 FROM chat_state_cache
          WHERE key_prefix = 'telegram-batch-selection' AND cache_key = ${key} AND value = ${value}`, "objects");
        if (!row.length || click.op === "send" && !current.length) return;
        return { answers: [{ interactionId: pending.interactionId, optionId: click.op === "send" ? "approve" : "deny" }], context: payload.context };
      }
      const index = Number(click.op);
      if (index > card.rows.length) return;
      const selected = current.includes(index) ? current.filter(i => i !== index) : [...current, index].sort((a, b) => a - b);
      const updated = telegramBatchControls(pending.prompt, pending.interactionId, pending.locale, selected)!;
      const telegram = ctx.telegram;
      await db.transaction(async tx => {
        const rows = await tx.execute(sql`UPDATE chat_state_cache SET value = ${selected.join(",")}
          WHERE key_prefix = 'telegram-batch-selection' AND cache_key = ${key} AND value = ${value} RETURNING cache_key`, "objects");
        if (rows.length) await telegram.editMessageText({ messageId, text: updated.text, replyMarkup: updated.reply_markup });
      });
      return;
    }
    const interactionId = ctx.state.hitlCallbacks?.[callbackData]?.interactionId;
    if (!messageId || !interactionId || ctx.state.hitlPrompts?.[interactionId]?.messageId !== messageId) return;
  }
  if (!payload.answers?.length && payload.message !== undefined) {
    const typed = resolveTypedApprovalInput(ctx.state, extractPlainMessageText(payload.message));
    if (typed.kind === "answer") {
      return { answers: [typed.answer], context: payload.context };
    }
    if (typed.kind === "ambiguous") {
      await ctx.telegram?.post(typed.hint).catch(() => console.error("Telegram multi-approval hint delivery failed"));
      return undefined;
    }
  }
  return originalDeliver(payload, ctx);
};

// Connector sign-ins and approvals get Waka's localized cards; every other interaction keeps eve's rendering.
type InteractionEvent = {
  data: {
    interactionId: string;
    outcome?: string;
    subject?: object;
    request?: {
      kind?: string;
      prompt?: string;
      options?: readonly ApprovalOption[];
      signIn?: { name?: string; displayName?: string; url?: string; instructions?: string; waitsOn?: unknown };
    };
  };
};
type InteractionContext = {
  state: ChannelState;
  session?: { auth?: { current?: { attributes: Record<string, unknown> } | null } };
  telegram: TelegramHandle;
};
type InteractionHandler = (event: InteractionEvent, ctx: InteractionContext) => Promise<void>;
const handlers = adapter as unknown as Record<"interaction.opened" | "interaction.settled", InteractionHandler | undefined>;
const defaultOpened = handlers["interaction.opened"];
const defaultSettled = handlers["interaction.settled"];
handlers["interaction.opened"] = async (event, ctx) => {
  resetTelegramProgressForInteraction(ctx.state);
  const { interactionId, request, subject } = event.data;
  if (request?.kind === "budget" && isScheduledTelegramTurn(ctx.session?.auth?.current)) return;
  if ((request?.kind === "approval" || request?.kind === "budget") && typeof request.prompt === "string") {
    if (ctx.state.wakaPendingApprovals?.[interactionId]) return;
    const attrs = ctx.session?.auth?.current?.attributes;
    const locale = request.kind === "budget"
      ? await interactionLocale(request, attrs)
      : inferApprovalLocale(request.prompt, await signInLocale(signInMember(attrs)));
    const card = buildLocalizedTelegramApproval(
      ctx.state,
      interactionId,
      { kind: request.kind, prompt: request.prompt, options: request.options },
      locale,
    );
    const batch = batchRows(request.prompt);
    const rendered = batch ? telegramBatchControls(request.prompt, interactionId, locale, selectedIndices("ALL", batch.rows.length)!)! : card;
    let messageId: string | undefined;
    try {
      const sent = await ctx.telegram.post({ text: rendered.text, reply_markup: rendered.reply_markup });
      if (sent.id) {
        messageId = sent.id;
        approvalPresentation(ctx.session?.auth?.current?.attributes, "telegram", interactionId);
        if (batch) {
          const key = JSON.stringify([ctx.telegram.chatId, messageId]);
          await db.execute(sql`INSERT INTO chat_state_cache (key_prefix, cache_key, value)
            VALUES ('telegram-batch-selection', ${key}, ${selectedIndices("ALL", batch.rows.length)!.join(",")})
            ON CONFLICT DO NOTHING`);
        }
        ctx.state.hitlPrompts = {
          ...ctx.state.hitlPrompts,
          [interactionId]: { messageId: sent.id, text: card.text, options: card.options },
        };
      }
    } catch {
      console.error("Telegram approval card delivery failed");
    }
    trackOpenedInteraction(
      ctx.state,
      { interactionId, kind: request.kind, prompt: card.text, options: request.options, messageId },
      locale,
    );
    return;
  }

  const signIn = request?.kind === "sign-in" ? request.signIn : undefined;
  const target = parseConnectorSignIn(signIn?.name);
  if (!signIn?.url || !target || ctx.telegram.chatType !== "private" || signIn.waitsOn !== undefined ||
      (subject && "responseId" in subject)) {
    trackOpenedInteraction(
      ctx.state,
      { interactionId, kind: request?.kind, prompt: request?.prompt, options: request?.options },
      "en",
    );
    return defaultOpened?.(event, ctx);
  }
  if (ctx.state.connectorSignIns?.[interactionId]) return;
  // Kept with the card: the turn that settles it may run under another auth (the web callback resumes it).
  const member = signInMember(ctx.session?.auth?.current?.attributes);
  const serviceName = signIn.displayName ?? target.service;
  // The instructions are already in the chat's language; the account setting is only a fallback.
  const locale = instructionsLocale(signIn.instructions, serviceName, target.scope) ?? await signInLocale(member);
  const openedAt = new Date().toISOString();
  try {
    const { id } = await ctx.telegram.post(signInCard({ locale, scope: target.scope, service: serviceName, url: signIn.url }));
    if (member) captureProductEvent("waka_connection_prompt_presented", { ...member, source: "agent", key: interactionId }, {
      kind: "connector", provider_class: "catalog", source_surface: "telegram",
    });
    ctx.state.connectorSignIns = {
      ...ctx.state.connectorSignIns, [interactionId]: {
        messageId: id, provider: target.service, serviceName, scope: target.scope, ...(target.connectionId && { connectionId: target.connectionId }),
        openedAt, locale, member,
      },
    };
  } catch {
    console.error("Telegram connector sign-in card delivery failed");
  }
};
handlers["interaction.settled"] = async (event, ctx) => {
  const { interactionId, outcome } = event.data;
  const approval = trackSettledInteraction(ctx.state, interactionId);
  if (approval) {
    if (ctx.state.hitlPrompts?.[interactionId]) {
      const rest = Object.fromEntries(Object.entries(ctx.state.hitlPrompts).filter(([id]) => id !== interactionId));
      ctx.state.hitlPrompts = Object.keys(rest).length ? rest : undefined;
    }
    if (approval.messageId) {
      if (batchRows(approval.prompt)) {
        await db.execute(sql`DELETE FROM chat_state_cache WHERE key_prefix = 'telegram-batch-selection'
          AND cache_key = ${JSON.stringify([ctx.telegram.chatId, approval.messageId])}`);
      }
      const text = formatTelegramSettledApproval(approval.prompt, outcome, approval.locale, undefined, approval.kind);
      await ctx.telegram.editMessageText({
        messageId: approval.messageId,
        replyMarkup: { inline_keyboard: [] },
        text,
      }).catch(() => console.warn("Telegram approval status edit failed"));
    }
    return;
  }
  const card = ctx.state.connectorSignIns?.[interactionId];
  if (!card) {
    // Eve resumes typing after a native sign-in. Scheduled runs may still need the card edit.
    const scheduled = isScheduledTelegramTurn(ctx.session?.auth?.current);
    return defaultSettled?.(event, scheduled ? { ...ctx, telegram: { ...ctx.telegram, startTyping: async () => {} } } : ctx);
  }
  ctx.state.connectorSignIns = Object.fromEntries(Object.entries(ctx.state.connectorSignIns ?? {}).filter(([id]) => id !== interactionId));
  const { member, locale } = card;
  const ending = signInEnding(outcome ?? "failed");
  const account = ending === "connected" && member
    ? await connectedAccountLabel(member, { service: card.provider, scope: card.scope, connectionId: card.connectionId }, new Date(card.openedAt))
    : null;
  const ended = signInEndedCard({ locale, scope: card.scope, service: card.serviceName, ending, account });
  try {
    if (!card.messageId) throw new Error("no message");
    const edited = await ctx.telegram.request("editMessageText", { chat_id: ctx.telegram.chatId, message_id: Number(card.messageId), ...ended });
    if (!edited.ok) throw new Error("edit failed");
  } catch {
    await ctx.telegram.post(ended).catch(() => console.error("Telegram connector sign-in status delivery failed"));
  }
  if (ending === "connected" && !isScheduledTelegramTurn(ctx.session?.auth?.current)) {
    await ctx.telegram.startTyping().catch(() => undefined);
  }
};

export default {
  ...bridge,
  routes: [POST(TELEGRAM_WEBHOOK_PATH, withWebhookEvent("telegram", webhook))],
  async receive(input, ctx) {
    const occurrence = input.auth?.attributes.scheduledOccurrenceId;
    if (typeof occurrence !== "string" || !telegramWebhookSecret()) throw new Error("telegram_not_configured");
    // Conversation-mode scheduled turns share the linked member's Telegram session; task-mode runs (every team run) stay isolated.
    return bridge.receive!(input, {
      ...ctx,
      from: (address) => ctx.from(scheduledSessionAddress("telegram", address, input.auth)),
    });
  },
} satisfies typeof bridge;
