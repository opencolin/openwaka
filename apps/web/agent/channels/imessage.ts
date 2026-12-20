import { postLinkReply } from "../lib/channel-welcome";
import { agentActor } from "../lib/product-events";
import { createPostgresState } from "@chat-adapter/state-pg";
import { readImessageSettings, type ImessageSettings, type MessagePart } from "@waka/db";
import type { FileUpload, Message, PostableMarkdown, Thread } from "chat";
import { POST, type RouteHandlerArgs } from "eve/channels";
import { chatSdkChannel, messageContentOf } from "eve/channels/chat-sdk";

import { recordAiReadiness } from "../../lib/ai-readiness";
import { withWebhookEvent } from "../../lib/event-log";
import { clearTrackedInteractions, type ApprovalUxState } from "../lib/approval-ux";
import { creditNotice } from "../lib/credit-notice";
import { deliverFinalReply } from "../lib/final-reply";
import { currentImessageLink, imessageAuth, imessageExternalAuth, verifyImessageScheduledRun } from "../lib/imessage-auth";
import {
  clearImessageGroupHandoff,
  clearImessageGroupPendingApproval,
  handleImessageDmHandoffReply,
  handleImessageLifecycleEvent,
  imessageGroupIntake,
  imessageGroupReplyTo,
  isImessageGroupDeliveryAllowed,
  recordImessageGroupBotMessage,
  setImessageGroupPendingApproval,
} from "../lib/imessage-group";
import { imessageIntake } from "../lib/imessage-intake";
import { imessageProvider } from "../lib/imessage-provider";
import { failScheduledRun, finishScheduledRun } from "../lib/scheduled-result";
import { scheduledSessionAddress } from "../lib/scheduled-run";
import { applySkillCommand } from "../lib/skill-command";
import { memberScope } from "../lib/tool-support";
import { turnFailureNotice, type TurnFailure } from "../lib/turn-failure";
import { installTypedApprovals, typedApprovalAttributes } from "../lib/typed-approvals";

async function reportFailure(failure: TurnFailure, thread: Thread | null, sessionEnded = false) {
  if (!thread) return;
  const notice = await turnFailureNotice(failure, sessionEnded);
  if (notice) await deliverImessage(thread.id, notice);
}

async function createBridge(settings: ImessageSettings) {
  const provider = imessageProvider(settings);
  const connection = await provider.connect();
  const state = createPostgresState({
    url: process.env.DATABASE_URL ?? "postgresql://localhost/openwaka",
    autoCreateSchema: false,
    keyPrefix: provider.keyPrefix,
  });
  const originalPostMessage = connection.adapter.postMessage.bind(connection.adapter) as (...args: unknown[]) => Promise<{ id?: string }>;
  (connection.adapter as unknown as { postMessage: (...args: unknown[]) => Promise<{ id?: string }> }).postMessage = async (...args) => {
    const sent = await originalPostMessage(...args);
    const threadId = typeof args[0] === "string" ? args[0] : "";
    if (threadId && sent?.id && !connection.adapter.isDM?.(threadId)) {
      await recordImessageGroupBotMessage(state, threadId, sent.id).catch(() => undefined);
    }
    return sent;
  };
  const bridge = chatSdkChannel({
    userName: "Waka",
    adapters: { [provider.adapterName]: connection.adapter },
    state,
    routes: { [provider.adapterName]: "/eve/v1/imessage" },
    // Deliver consecutive bubbles immediately so Eve can steer the running turn.
    concurrency: "concurrent",
    turnPolicy: "steer",
    // A sent iMessage cannot grow: post the reply once when the turn completes.
    streaming: false,
    events: {
      async "content.completed"({ data }, { channel, session }) {
        const thread = channel.thread;
        if (data.kind !== "text" || data.phase !== "reply" || typeof data.value !== "string" ||
            !data.value.trim() || data.interrupted || !thread) return;
        const text = data.value;
        const auth = session.auth.current;
        const segmentId = auth?.attributes.scheduledSegmentId;
        if (auth && typeof segmentId === "string") {
          if (!await verifyImessageScheduledRun(auth, segmentId) || !await isImessageGroupDeliveryAllowed(state, thread.id, auth)) {
            await finishScheduledRun(segmentId, "imessage_not_linked");
            return;
          }
          try {
            const { messageId } = await deliverFinalReply("imessage", () => deliverImessage(thread.id, { markdown: text }), undefined, agentActor(auth, session.id + ":" + data.partId));
            if (messageId && auth.attributes.imessageChatType === "group") {
              await recordImessageGroupBotMessage(state, thread.id, messageId).catch(() => undefined);
            }
            const part: MessagePart = {
              type: "tool-post_message", toolCallId: messageId, state: "output-available", input: { text }, output: { ok: true },
            };
            await finishScheduledRun(segmentId, null, [part]);
          } catch {
            await failScheduledRun(segmentId, "imessage_send_failed", async (notice) => {
              if (await verifyImessageScheduledRun(auth, segmentId, "failed") && await isImessageGroupDeliveryAllowed(state, thread.id, auth)) {
                await deliverImessage(thread.id, notice);
              }
            });
          }
          return;
        }
        // The handle may have been unlinked or moved to another team while the turn ran, or a new participant
        // may have joined a trusted group while this turn was queued.
        if (!await currentImessageLink(auth)) return;
        if (!await isImessageGroupDeliveryAllowed(state, thread.id, auth)) return;
        // Not retried and no notice: the Linq and Photon clients retry by themselves.
        const delivered = await deliverFinalReply("imessage", () => deliverImessage(thread.id, { markdown: text }), undefined, agentActor(auth, session.id + ":" + data.partId)).catch(() => undefined);
        if (delivered?.messageId && auth?.attributes.imessageChatType === "group") {
          await recordImessageGroupBotMessage(state, thread.id, delivered.messageId).catch(() => undefined);
        }
      },
      async "turn.settled"({ data }, { channel, session, view }) {
        clearTrackedInteractions(channel.state as ApprovalUxState);
        const auth = session.auth.current;
        const thread = channel.thread;
        if (thread && auth?.attributes.imessageChatType === "group" && typeof auth.attributes.memberId === "string") {
          await clearImessageGroupPendingApproval(state, thread.id, auth.attributes.memberId).catch(() => undefined);
        }
        if (data.outcome === "completed") {
          await recordAiReadiness(null).catch(() => console.warn("Could not clear AI Gateway readiness"));
          return;
        }
        if (!thread) return;
        const segmentId = auth?.attributes.scheduledSegmentId;
        if (auth && typeof segmentId === "string") {
          await failScheduledRun(segmentId, data.error?.code ?? "eve_turn_cancelled", async (notice) => {
            if (await verifyImessageScheduledRun(auth, segmentId, "failed") && await isImessageGroupDeliveryAllowed(state, thread.id, auth)) {
              await deliverImessage(thread.id, notice);
            }
          });
          return;
        }
        if (!await currentImessageLink(auth)) return;
        const notice = await creditNotice(data, memberScope({ current: auth }), { view, sessionId: session.id });
        if (notice) await deliverImessage(channel.thread.id, { markdown: notice });
        else await reportFailure(data, channel.thread);
      },
      async "session.ended"({ data }, { channel, session }) {
        clearTrackedInteractions(channel.state as ApprovalUxState);
        const auth = session.auth.current ?? session.auth.initiator;
        if (channel.thread && auth?.attributes.imessageChatType === "group" && typeof auth.attributes.memberId === "string") {
          await clearImessageGroupPendingApproval(state, channel.thread.id, auth.attributes.memberId).catch(() => undefined);
        }
        if (!auth?.attributes.scheduledOccurrenceId && await currentImessageLink(auth)) await reportFailure(data, channel.thread, true);
      },
    },
  });

  async function receiveDirectMessage(thread: Thread, message: Message) {
    if (message.author.isMe) return;
    const { handle, line } = provider.parties(message);
    // One account can hold several lines; Waka answers on the configured one only.
    if (line && line !== settings.line) return;
    // Before intake, so an empty message does not use up a stranger's daily sign-in link.
    if (!message.text.trim() && message.attachments.length === 0) return;
    const intake = await imessageIntake({
      handle, threadId: thread.id, isGroup: !provider.isDirect(thread, message), text: message.text, line: settings.line, store: state,
    });
    if (intake.kind === "ignore") return;
    await connection.markRead(thread.id, message.id).catch(() => undefined);
    if (intake.kind === "reply") {
      // Logged, not thrown: on its shared lines Photon refuses to message a number the admin has not added, which an
      // unlinked sender may be.
      await postLinkReply("imessage", intake.welcome, () => thread.post(intake.text)).catch(() => console.warn(`Could not send the iMessage ${intake.reason} reply`));
      return;
    }
    const attributes = await typedApprovalAttributes(state, {
      threadId: thread.id, memberId: intake.member.memberId, text: message.text, hasAttachments: message.attachments.length > 0,
    });
    const handoffReply = await handleImessageDmHandoffReply({
      store: state,
      dmThreadId: thread.id,
      memberId: intake.member.memberId,
      organizationId: intake.member.organizationId,
      text: message.text,
      hasPendingApproval: Object.keys(attributes).length > 0,
    });
    if (handoffReply.kind === "reply") {
      await thread.post(handoffReply.dmText).catch(() => undefined);
      return;
    }
    if (handoffReply.kind === "post_to_group") {
      const sent = await deliverImessage(handoffReply.groupThreadId, handoffReply.groupText).catch(() => undefined);
      if (sent?.messageId) {
        await clearImessageGroupHandoff(state, thread.id, handoffReply.handoffId, handoffReply.handoffCode).catch(() => undefined);
        await recordImessageGroupBotMessage(state, handoffReply.groupThreadId, sent.messageId).catch(() => undefined);
      }
      await thread.post(sent ? handoffReply.dmText : "Could not post to the group right now. Please try again.").catch(() => undefined);
      return;
    }
    await thread.startTyping().catch(() => undefined);
    await bridge.send(await applySkillCommand(messageContentOf(message), intake.member.organizationId, "imessage"), {
      thread,
      idempotencyKey: message.id,
      auth: imessageAuth(intake.member, { handle: intake.handle, threadId: thread.id }, attributes),
    });
  }

  async function receiveGroupMessage(thread: Thread, message: Message) {
    if (message.author.isMe) return;
    if (!provider.isGroup(thread, message)) return;
    const { handle, line } = provider.parties(message);
    if (line && line !== settings.line) return;
    if (!message.text.trim() && message.attachments.length === 0) return;
    const replyTo = imessageGroupReplyTo(message.raw);
    const intake = await imessageGroupIntake({
      handle,
      threadId: thread.id,
      text: message.text,
      isMention: message.isMention,
      replyToMessageId: replyTo.messageId,
      replyToIsMe: replyTo.isMe,
      store: state,
    });
    if (intake.kind === "ignore") return;
    await connection.markRead(thread.id, message.id).catch(() => undefined);
    if (intake.kind === "reply") {
      const sent = await deliverImessage(thread.id, intake.text).catch(() => undefined);
      if (sent?.messageId) await recordImessageGroupBotMessage(state, thread.id, sent.messageId).catch(() => undefined);
      return;
    }
    await thread.startTyping().catch(() => undefined);
    if (intake.kind === "external_turn") {
      await bridge.send(messageContentOf(message), {
        thread,
        idempotencyKey: message.id,
        auth: imessageExternalAuth(intake.orgId, { handle: intake.handle, threadId: thread.id }),
      });
      return;
    }
    const attributes = await typedApprovalAttributes(state, {
      threadId: thread.id, memberId: intake.member.memberId, text: message.text, hasAttachments: message.attachments.length > 0,
    });
    await bridge.send(await applySkillCommand(messageContentOf(message), intake.orgId, "imessage"), {
      thread,
      idempotencyKey: message.id,
      auth: imessageAuth(intake.member, { handle: intake.handle, threadId: thread.id, chatType: "group", trusted: intake.trusted }, attributes),
    });
  }

  bridge.bot.onDirectMessage(receiveDirectMessage);
  if (settings.provider === "linq") {
    // Chat SDK only routes group threads to mention/pattern handlers (not onDirectMessage).
    bridge.bot.onNewMention(receiveGroupMessage);
    bridge.bot.onNewMessage(/[\s\S]*/, receiveGroupMessage);
  }

  // iMessage has no buttons: an approval is its numbered text, answered by typing.
  const adapter = compiledAdapter(bridge.channel);
  installTypedApprovals({ adapter, state, label: "iMessage", renderPrompt: (localized) => localized.fallbackText });
  const prevOpened = adapter["interaction.opened"] as ((event: unknown, ctx: { thread?: Thread | null; session?: { auth?: { current?: { attributes: Record<string, unknown> } | null } } }) => Promise<void>) | undefined;
  adapter["interaction.opened"] = async (event: unknown, ctx: { thread?: Thread | null; session?: { auth?: { current?: { attributes: Record<string, unknown> } | null } } }) => {
    const auth = ctx.session?.auth?.current;
    const attrs = auth?.attributes;
    if (ctx.thread?.id && attrs?.imessageChatType === "group" && !await isImessageGroupDeliveryAllowed(state, ctx.thread.id, auth)) {
      return;
    }
    await prevOpened?.(event, ctx);
    if (ctx.thread?.id && attrs?.imessageChatType === "group" && typeof attrs.memberId === "string") {
      await setImessageGroupPendingApproval(state, ctx.thread.id, attrs.memberId).catch(() => undefined);
    }
  };
  const prevSettled = adapter["interaction.settled"] as ((event: unknown, ctx: { thread?: Thread | null; session?: { auth?: { current?: { attributes?: Record<string, unknown> } | null } } }) => Promise<void>) | undefined;
  adapter["interaction.settled"] = async (event: unknown, ctx: { thread?: Thread | null; session?: { auth?: { current?: { attributes?: Record<string, unknown> } | null } } }) => {
    await prevSettled?.(event, ctx);
    const attrs = ctx.session?.auth?.current?.attributes;
    if (ctx.thread?.id && attrs?.imessageChatType === "group" && typeof attrs.memberId === "string") {
      await clearImessageGroupPendingApproval(state, ctx.thread.id, attrs.memberId).catch(() => undefined);
    }
  };

  return { ...bridge, post: connection.post, state, line: settings.line, providerName: settings.provider };
}

type Bridge = Awaited<ReturnType<typeof createBridge>>;
let current: { key: string; bridge: Promise<Bridge> } | undefined;

export async function configuredImessage() {
  const settings = readImessageSettings();
  if (!settings) return null;
  const key = JSON.stringify(settings);
  if (current?.key !== key) current = { key, bridge: createBridge(settings) };
  const entry = current;
  let bridge: Bridge | undefined;
  try {
    bridge = await entry.bridge;
    await bridge.bot.initialize();
    return bridge;
  } catch (error) {
    // Chat SDK keeps a failed initialization for good: build the bridge again on the next call.
    if (current === entry) current = undefined;
    await bridge?.state.disconnect().catch(() => undefined);
    throw error;
  }
}

/** Blocks dispatching a scheduled run to an iMessage group that is untrusted or under a join hold. */
export async function assertImessageScheduledGroupAllowed(
  threadId: string,
  auth: { attributes: Record<string, unknown> },
) {
  if (auth.attributes.imessageChatType !== "group") return;
  const active = await configuredImessage();
  if (!active) throw new Error("imessage_not_configured");
  if (!await isImessageGroupDeliveryAllowed(active.state, threadId, auth)) {
    throw new Error("imessage_not_linked");
  }
}

/** The configured provider's Chat SDK adapter name, for a send to a stored thread ID. */
export function imessageAdapterName() {
  const settings = readImessageSettings();
  if (!settings) throw new Error("imessage_not_configured");
  return imessageProvider(settings).adapterName;
}

/** Posts to an iMessage chat through the configured provider. */
export async function deliverImessage(threadId: string, message: string | PostableMarkdown) {
  const active = await configuredImessage();
  if (!active) throw new Error("imessage_not_configured");
  const sent = await active.post(threadId, message);
  return { messageId: sent.id, state: active.state };
}

/** Sends a file to the chat a tool call runs in. `auth` is the session's; the chat must still be its member's. */
export async function deliverImessageFile(threadId: unknown, file: FileUpload, auth: { attributes: Record<string, unknown> } | null | undefined, signal: AbortSignal) {
  if (auth?.attributes.scheduledOccurrenceId || typeof threadId !== "string" || threadId !== auth?.attributes.imessageThreadId ||
      !await currentImessageLink(auth)) {
    throw new Error("There is no active iMessage chat to send this file to.");
  }
  // A participant may have joined a trusted group, or its trust may have been revoked, while the turn ran.
  const active = await configuredImessage();
  if (!active || !await isImessageGroupDeliveryAllowed(active.state, threadId, auth)) {
    throw new Error("There is no active iMessage chat to send this file to.");
  }
  signal.throwIfAborted();
  await deliverImessage(threadId, { files: [file], markdown: "" });
}

// Eve compiles the Chat SDK event shape synchronously. The real adapter, its credentials and
// its line-specific state are created only when a route or a delivery needs them.
type ImessageChannel = Bridge["channel"];
type ChannelState = ImessageChannel["routes"][number] extends import("eve/channels").RouteDefinition<infer State> ? State : never;
const template = chatSdkChannel({
  userName: "Waka",
  adapters: {},
  state: createPostgresState({ url: "postgresql://localhost/openwaka", autoCreateSchema: false }),
  turnPolicy: "steer",
}).channel;

function compiledAdapter(channel: ImessageChannel): Record<string, unknown> {
  return (channel as ImessageChannel & { adapter: Record<string, unknown> }).adapter;
}

async function handleWebhook(request: Request, args: RouteHandlerArgs<ChannelState>) {
  const active = await configuredImessage();
  const route = active?.channel.routes.find((candidate) => candidate.method === request.method);
  if (!active || !route || route.transport === "websocket") return new Response("iMessage is not configured", { status: 503 });
  const lifecycleBody = active.providerName === "linq" ? request.clone() : null;
  // The adapter checks the provider's signature before it reads the event.
  const response = await route.handler(request, {
    ...args,
    from(threadId) {
      // Direct chats use one Eve session per linked member; group chats share one trusted session per (group, org),
      // while outsiders and untrusted group turns use an isolated external session so they never inherit team history.
      const forSession = (attrs: Record<string, unknown> | undefined) => {
        if (attrs?.imessageChatType === "group") {
          const orgId = attrs.orgId;
          if (typeof orgId !== "string" || !orgId) throw new Error("iMessage group session requires an organization.");
          const isolatedGroup = attrs.imessageExternalSender === "true" || attrs.imessageGroupTrusted === "false";
          return args.from(
            isolatedGroup
              ? JSON.stringify([threadId, orgId, "group", "external"])
              : JSON.stringify([threadId, orgId, "group"]),
          );
        }
        const memberId = attrs?.memberId;
        if (typeof memberId !== "string" || !memberId) throw new Error("iMessage session requires a linked member.");
        return args.from(JSON.stringify([threadId, memberId]));
      };
      return {
        ...args.from(threadId),
        send: (message, options) => forSession(options.auth?.attributes).send(message, options),
        respond: (answers, options) => forSession(options.auth?.attributes).respond(answers, options),
      };
    },
  });
  if (lifecycleBody && response.ok) {
    const event = await lifecycleBody.json().catch(() => null);
    const action = await handleImessageLifecycleEvent({ event, line: active.line, store: active.state }).catch(() => ({ kind: "noop" as const }));
    if (action.kind === "post") {
      const sent = await deliverImessage(action.threadId, action.text).catch(() => undefined);
      if (sent?.messageId) await recordImessageGroupBotMessage(active.state, action.threadId, sent.messageId).catch(() => undefined);
    }
  }
  return response;
}

function runtimeAdapter() {
  const adapter = Object.fromEntries(Object.entries(compiledAdapter(template)).map(([name, value]) => {
    if (typeof value !== "function") return [name, value];
    // Eve calls this synchronously, before awaiting delivery and event handlers.
    if (name === "createAdapterContext") return [name, (context: unknown) => context];
    return [name, async (payload: unknown, context?: object) => {
      const active = await configuredImessage();
      if (!active) throw new Error("iMessage is not configured");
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

export const channel: ImessageChannel = {
  ...template,
  routes: [POST("/eve/v1/imessage", withWebhookEvent("imessage", handleWebhook))],
  async receive(input, context) {
    const active = await configuredImessage();
    if (!active) throw new Error("imessage_not_configured");
    const occurrence = input.auth?.attributes.scheduledOccurrenceId;
    if (typeof occurrence !== "string") return active.channel.receive!(input, context);
    // Conversation-mode scheduled turns share the member's iMessage session; task-mode runs (every team run) stay isolated.
    return active.channel.receive!(input, {
      ...context,
      from: (threadId) => context.from(scheduledSessionAddress("imessage", threadId, input.auth)),
    });
  },
  ...{ adapter: runtimeAdapter() },
};

export default channel;
