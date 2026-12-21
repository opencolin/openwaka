import { approvalPresentation } from "./product-events";
import type { Thread } from "chat";

import { offeredBudget } from "../../lib/aisa-choices";
import { inferApprovalLocale, parseTypedApprovalDecision } from "../../lib/approval-copy";
import { batchCopy, batchRows, selectedIndices } from "../../lib/batch-selection";
import {
  buildLocalizedChatSdkApproval,
  extractPlainMessageText,
  resolveTypedApprovalInput,
  trackOpenedInteraction,
  trackSettledInteraction,
  wrapChatSdkCommitted,
  type ApprovalOption,
  type ApprovalUxState,
} from "./approval-ux";
import { memberLocale } from "./connector-sign-in";

type AdapterState = ApprovalUxState & {
  shownPromptId?: string;
  pendingInputCards?: Record<string, { requests: unknown[]; resolved: Record<string, unknown> }>;
};
type DeliverCtx = { state: AdapterState; thread?: Thread | null };
type EventCtx = {
  state: AdapterState;
  thread?: Thread | null;
  session?: { auth?: { current?: { attributes: Record<string, unknown> } | null } };
};

type PromptState = {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlMs?: number): Promise<unknown>;
  delete(key: string): Promise<unknown>;
};

/** The key under which a channel remembers the batch prompt or budget offer a member is looking at. */
const promptKey = (threadId: string, memberId: string) => `batch:${threadId}:${memberId}`;

/**
 * The auth attributes a typed reply carries: a selection such as "1,3", ALL or NONE answers the batch prompt the member
 * is looking at, and "2" takes the conversation budget offered on the approval they are looking at.
 */
export async function typedApprovalAttributes(
  state: PromptState,
  input: { threadId: string; memberId: string; text: string; hasAttachments: boolean },
): Promise<Record<string, string>> {
  const reply = input.text.trim();
  const selection = /^(?:[\d,，\s]+|all|none)$/i.test(reply) && !input.hasAttachments
    ? await state.get<string | { budgetInteraction: string; budgetMicros: string }>(promptKey(input.threadId, input.memberId)) : null;
  if (typeof selection === "string") return { batchInteraction: selection, batchSelection: reply };
  return reply === "2" && selection ? selection : {};
}

/**
 * Lets a member answer Eve's approval prompts by typing, on a Chat SDK channel whose buttons are optional or
 * missing: a number or a word for one approval, a selection such as "1,3", ALL or NONE for a batch.
 * `adapter` is the compiled adapter of the channel; `renderPrompt` turns a localized prompt into what is posted.
 */
export function installTypedApprovals(input: {
  adapter: Record<string, unknown>;
  state: PromptState;
  label: string;
  renderPrompt: (localized: ReturnType<typeof buildLocalizedChatSdkApproval>) => unknown;
}) {
  const { adapter, state, label, renderPrompt } = input;
  const originalDeliver = adapter.deliver as ((payload: { answers?: readonly unknown[]; message?: unknown; context?: readonly string[] }, ctx: DeliverCtx) => unknown) | undefined;
  if (originalDeliver) {
    adapter.deliver = async (
      payload: { auth?: { attributes: Record<string, unknown> }; answers?: readonly unknown[]; message?: unknown; context?: readonly string[] },
      ctx: DeliverCtx,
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
          await ctx.thread?.post(typed.hint).catch(() => console.error(`${label} multi-approval hint failed`));
          return undefined;
        }
      }
      return originalDeliver(payload, ctx);
    };
  }

  const defaultOpened = adapter["interaction.opened"] as ((event: { data: { interactionId: string; request?: { kind?: string; prompt?: string; options?: readonly ApprovalOption[] } } }, ctx: EventCtx) => Promise<void>) | undefined;
  adapter["interaction.opened"] = async (
    event: { data: { interactionId: string; request?: { kind?: string; prompt?: string; options?: readonly ApprovalOption[] } } },
    ctx: EventCtx,
  ) => {
    if (ctx.session?.auth?.current?.attributes.scheduledOccurrenceId && event.data.request?.kind === "budget") {
      // The SDK checks its prompt queue on every commit until cancellation. Suppress this prompt throughout.
      ctx.state.shownPromptId = event.data.interactionId;
      return;
    }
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

  const defaultSettled = adapter["interaction.settled"] as ((event: { data: { interactionId: string } }, ctx: EventCtx) => Promise<void>) | undefined;
  adapter["interaction.settled"] = async (
    event: { data: { interactionId: string } },
    ctx: EventCtx,
  ) => {
    trackSettledInteraction(ctx.state, event.data.interactionId);
    await defaultSettled?.(event, ctx);
  };

  const defaultCommitted = adapter["committed"] as ((event: unknown, ctx: EventCtx) => Promise<void>) | undefined;
  if (defaultCommitted) {
    const postPrompt = wrapChatSdkCommitted(
      defaultCommitted,
      "eve_input:",
      renderPrompt,
      (ctx, id) => approvalPresentation(ctx.session?.auth?.current?.attributes, label.toLowerCase(), id),
    );
    adapter["committed"] = async (event: unknown, ctx: EventCtx) => {
      const previous = ctx.state.shownPromptId;
      await postPrompt(event, ctx);
      const shown = ctx.state.shownPromptId;
      const memberId = ctx.session?.auth?.current?.attributes.memberId;
      if (shown === previous || !ctx.thread || typeof memberId !== "string") return;
      const key = promptKey(ctx.thread.id, memberId);
      const prompt = shown && ctx.state.wakaPendingApprovals?.[shown]?.prompt;
      const offer = prompt && offeredBudget(prompt);
      if (shown && offer) await state.set(key, { budgetInteraction: shown, budgetMicros: String(offer.micros) }, 2 * 60 * 60 * 1000);
      else if (shown && prompt && batchRows(prompt)) await state.set(key, shown);
      else await state.delete(key);
    };
  }
}
