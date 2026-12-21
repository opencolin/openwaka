import { slackPreviewMrkdwn } from "./slack-markdown";
import { offeredBudget } from "../../lib/aisa-choices";
import { slackBatchControls } from "./batch-channel-controls";
import { batchRows, whatsappBatchText } from "../../lib/batch-selection";
import {
  APPROVAL_COPY,
  inferApprovalLocale,
  numberedApprovalText,
  localizeApprovalOptionLabel,
  localizeApprovalOutcome,
  parseTypedApprovalDecision,
  type ApprovalDecision,
} from "../../lib/approval-copy";
import type { Locale } from "../../lib/locale";

import { memberLocale as chatLocale } from "./chat-link-copy";
import { memberLocale } from "./connector-sign-in";
import { rejectedApproval } from "./product-events";
import { sameInteractiveRequester, type MemberAuth } from "./tool-support";

/** Eve supplies a fixed English budget prompt, so use the configured reply language for these cards. */
export async function interactionLocale(
  request: { kind?: string; prompt?: string } | undefined,
  attrs?: Readonly<Record<string, unknown>>,
): Promise<Locale> {
  const userId = typeof attrs?.userId === "string" ? attrs.userId : undefined;
  if (request?.kind === "budget" && typeof attrs?.orgId === "string") {
    return await chatLocale({ organizationId: attrs.orgId, userId }) ?? "en";
  }
  const fallback = userId ? await memberLocale(userId) : "en";
  return request?.kind === "approval" ? inferApprovalLocale(request.prompt, fallback) : fallback;
}

export function sameMemberResponder({ request, response }: {
  request: { principal?: MemberAuth["current"] };
  response: { principal: MemberAuth["current"] };
}) {
  if (sameInteractiveRequester(request.principal, response.principal)) {
    return { status: "allowed" as const };
  }
  rejectedApproval(response.principal, "wrong_requester");
  return { status: "rejected" as const, reason: "Only the person who requested this action can answer." };
}

export type PendingApprovalRecord = {
  kind?: "approval" | "budget";
  interactionId: string;
  locale: Locale;
  optionIds: string[];
  options?: ApprovalOption[];
  prompt: string;
  messageId?: string;
};

export type ApprovalUxState = {
  wakaPendingApprovals?: Record<string, PendingApprovalRecord>;
  wakaOpenOtherPrompts?: string[];
  wakaPromptOrder?: string[];
};

export type ApprovalOption = {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly style?: "primary" | "danger" | "default";
};

export type TypedApprovalResolution =
  | { kind: "passthrough" }
  | { kind: "answer"; answer: { interactionId: string; optionId: string }; locale: Locale }
  | { kind: "ambiguous"; locale: Locale; hint: string };

const TELEGRAM_HITL_CALLBACK_PREFIX = "eve:";
const TELEGRAM_PROMPT_MAX_LENGTH = 4000;

export function trackOpenedInteraction(
  state: ApprovalUxState,
  input: {
    interactionId: string;
    kind?: string;
    prompt?: string;
    options?: readonly ApprovalOption[];
    messageId?: string;
  },
  locale: Locale,
) {
  if (input.kind === "sign-in") return;
  const order = state.wakaPromptOrder ?? [];
  if (!order.includes(input.interactionId)) {
    state.wakaPromptOrder = [...order, input.interactionId];
  }
  if (input.kind === "approval" || input.kind === "budget") {
    state.wakaPendingApprovals = {
      ...state.wakaPendingApprovals,
      [input.interactionId]: {
        interactionId: input.interactionId,
        kind: input.kind,
        locale,
        optionIds: (input.options ?? []).map((option) => option.id),
        options: (input.options ?? []).map((option) => ({
          id: option.id,
          label: option.label,
          ...(option.description ? { description: option.description } : {}),
          ...(option.style ? { style: option.style } : {}),
        })),
        prompt: input.kind === "budget" ? APPROVAL_COPY[locale].usageLimitPrompt : input.prompt ?? "",
        ...(input.messageId ? { messageId: input.messageId } : {}),
      },
    };
    return;
  }
  const existing = state.wakaOpenOtherPrompts ?? [];
  if (!existing.includes(input.interactionId)) {
    state.wakaOpenOtherPrompts = [...existing, input.interactionId];
  }
}

export function trackSettledInteraction(state: ApprovalUxState, interactionId: string): PendingApprovalRecord | undefined {
  const existing = state.wakaPendingApprovals?.[interactionId];
  if (existing && state.wakaPendingApprovals) {
    const rest = Object.fromEntries(
      Object.entries(state.wakaPendingApprovals).filter(([id]) => id !== interactionId),
    );
    state.wakaPendingApprovals = Object.keys(rest).length ? rest : undefined;
  }
  if (state.wakaOpenOtherPrompts?.length) {
    const next = state.wakaOpenOtherPrompts.filter((id) => id !== interactionId);
    state.wakaOpenOtherPrompts = next.length ? next : undefined;
  }
  if (state.wakaPromptOrder?.length) {
    const nextOrder = state.wakaPromptOrder.filter((id) => id !== interactionId);
    state.wakaPromptOrder = nextOrder.length ? nextOrder : undefined;
  }
  return existing;
}

export function clearTrackedInteractions(state: ApprovalUxState) {
  state.wakaPendingApprovals = undefined;
  state.wakaOpenOtherPrompts = undefined;
  state.wakaPromptOrder = undefined;
}

/** Extract plain text from a message only when it contains no file/image attachments. */
export function extractPlainMessageText(message: unknown): string | null {
  if (typeof message === "string") return message;
  if (!Array.isArray(message) || message.length === 0) return null;
  const texts: string[] = [];
  for (const part of message) {
    if (!part || typeof part !== "object" || (part as { type?: unknown }).type !== "text") return null;
    const text = (part as { text?: unknown }).text;
    if (typeof text !== "string") return null;
    texts.push(text);
  }
  return texts.join("\n");
}

const slackUserMention = /<@([A-Z0-9]+)(?:\|[^>]*)?>/gu;

/** Strip Slack bot mentions (`<@U12345>` / `<@U12345|waka>`) before checking for standalone typed approvals. */
export function stripSlackBotMention(text: string, botUserId: string): string {
  return text.replace(slackUserMention, (tag, id) => id === botUserId ? "" : tag).trim();
}

/** After the verified bot mention is removed, a decision addressed to someone else leaves the card open. */
export function isRedirectedSlackDecision(text: string): boolean {
  const words = text.replace(slackUserMention, " ");
  return words !== text && parseTypedApprovalDecision(words, "budget") !== null;
}

/** An unmentioned reply can redirect a pending request, except for casual assent or a message to others. */
export function shouldKeepSlackInteractionOpen(text: string | null | undefined, botUserId?: string): boolean {
  if (!text) return false;
  for (const [, id] of text.matchAll(slackUserMention)) {
    if (id !== botUserId) return true;
  }
  return /<!(?:here|channel|everyone|subteam\^[^>]+)>/iu.test(text) || parseTypedApprovalDecision(text, "budget") === "approve";
}

function matchDecisionOptionId(decision: ApprovalDecision, optionIds: readonly string[]): string | null {
  if (decision === "approve") {
    return optionIds.includes("approve") ? "approve" : null;
  }
  if (optionIds.includes("deny")) return "deny";
  if (optionIds.includes("stop")) return "stop";
  if (optionIds.includes("cancel")) return "cancel";
  return null;
}

/**
 * Resolve a standalone typed confirmation/cancellation against currently open approvals for this member session.
 * - `multiApproval: "ambiguous"` (default, for channels with per-card interactionId callbacks like Telegram/Slack/WhatsApp):
 *   never matches when non-approval prompts are open; resolves when 1 approval is open; returns `ambiguous` for 2+.
 * - `multiApproval: "head"` (for Web chat, which shows one FIFO prompt at a time and sends plain text on button click):
 *   resolves the head prompt when it is an approval, and passes through when an earlier non-approval prompt is at the head.
 */
export function resolveTypedApprovalInput(
  state: ApprovalUxState,
  rawText: string | null | undefined,
  options?: { multiApproval?: "ambiguous" | "head" },
): TypedApprovalResolution {
  if (!rawText) return { kind: "passthrough" };
  const pendingMap = state.wakaPendingApprovals ?? {};
  const pending = Object.values(pendingMap);
  const headId = options?.multiApproval === "head" && state.wakaPromptOrder?.[0];
  const target = headId ? pendingMap[headId] : pending[0];
  if (!target || (!headId && state.wakaOpenOtherPrompts?.length)) return { kind: "passthrough" };

  const decision = parseTypedApprovalDecision(rawText, target.kind);
  if (!decision) return { kind: "passthrough" };
  if (options?.multiApproval !== "head" && pending.length > 1) {
    const locale = pending[pending.length - 1]!.locale;
    return { kind: "ambiguous", locale, hint: APPROVAL_COPY[locale].multiplePendingHint };
  }

  const optionId = matchDecisionOptionId(decision, target.optionIds);
  if (!optionId) return { kind: "passthrough" };
  return {
    kind: "answer",
    answer: { interactionId: target.interactionId, optionId },
    locale: target.locale,
  };
}

function truncateText(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

export type TelegramHitlState = ApprovalUxState & {
  hitlCallbacks?: Record<string, { interactionId: string; optionId: string }>;
  hitlPrompts?: Record<string, { messageId: string; text: string; options: { id: string; label: string }[] }>;
  nextHitlCallbackId?: number;
};

/**
 * Render a localized Telegram approval card and register Eve-compatible `eve:<id>` callback keys in channel state.
 */
export function buildLocalizedTelegramApproval(
  state: TelegramHitlState,
  interactionId: string,
  request: { kind?: string; prompt: string; options?: readonly ApprovalOption[] },
  locale: Locale,
) {
  const options = (request.options ?? []).map((option) => ({
    id: option.id,
    label: localizeApprovalOptionLabel(option, locale, request.kind),
  }));
  const buttons: { text: string; callback_data: string }[] = [];
  const nextCallbacks = { ...state.hitlCallbacks };
  let counter = state.nextHitlCallbackId ?? 0;

  for (const option of options) {
    const key = `${TELEGRAM_HITL_CALLBACK_PREFIX}${counter.toString(36)}`;
    counter += 1;
    nextCallbacks[key] = { interactionId, optionId: option.id };
    buttons.push({ text: truncateText(option.label, 64), callback_data: key });
  }

  const offer = offeredBudget(request.prompt);
  if (offer) buttons.splice(1, 0, { text: offer.label, callback_data: `eve:a:${interactionId}:${offer.micros}` });
  state.hitlCallbacks = nextCallbacks;
  state.nextHitlCallbackId = counter;

  const rows: { text: string; callback_data: string }[][] = [];
  const width = offer ? 1 : 2;
  for (let i = 0; i < buttons.length; i += width) {
    rows.push(buttons.slice(i, i + width));
  }

  return {
    text: request.kind === "budget" ? APPROVAL_COPY[locale].usageLimitPrompt : truncateText(request.prompt, TELEGRAM_PROMPT_MAX_LENGTH),
    options,
    reply_markup: { inline_keyboard: rows },
  };
}

export function formatTelegramSettledApproval(
  promptText: string,
  outcome: string | undefined,
  locale: Locale,
  answeredBy?: string,
  kind?: string,
): string {
  const label = truncateText(localizeApprovalOutcome(outcome, locale, answeredBy, kind), 90);
  return `${promptText}\n\n${label}`;
}

type SlackBlock = Record<string, unknown>;
type SlackCardMessageLike = {
  readonly blocks: readonly SlackBlock[];
  readonly text: string;
};
type SlackInteractionCardPartsLike = {
  readonly controls: SlackCardMessageLike;
  readonly details?: SlackCardMessageLike;
};

function localizeSlackOpenBlock(node: unknown, locale: Locale, kind?: string): unknown {
  if (Array.isArray(node)) return node.map((item) => localizeSlackOpenBlock(item, locale, kind));
  if (!node || typeof node !== "object") return node;

  const record = node as Record<string, unknown>;
  const copy = APPROVAL_COPY[locale];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = localizeSlackOpenBlock(value, locale, kind);
  }

  // Eve renders options with descriptions as radio buttons. Keep the action IDs and values
  // intact for its validator, and omit the redundant English descriptions.
  if (kind === "budget") {
    if (out.type === "section") out.text = { type: "plain_text", text: copy.usageLimitPrompt };
    if (out.type === "card") out.body = { type: "mrkdwn", text: copy.usageLimitPrompt };
    if (out.type === "container") out.title = { type: "plain_text", text: copy.usageLimitPrompt };
    if (typeof out.value === "string") delete out.description;
  }
  if ((out.type === "button" || kind === "budget") && typeof out.value === "string" && out.text && typeof out.text === "object") {
    const textObj = out.text as Record<string, unknown>;
    if (typeof textObj.text === "string") {
      const label = localizeApprovalOptionLabel({ id: out.value, label: textObj.text }, locale, kind);
      out.text = { ...textObj, text: label };
    }
  }

  // Localize Eve's approval paused subtext / container subtitle.
  for (const field of ["subtext", "subtitle"] as const) {
    const sub = out[field];
    if (sub && typeof sub === "object" && typeof (sub as Record<string, unknown>).text === "string") {
      const current = (sub as Record<string, unknown>).text as string;
      if (current.includes("I've paused until someone approves or denies.")) {
        out[field] = {
          ...(sub as Record<string, unknown>),
          text: current.replace("I've paused until someone approves or denies.", copy.waitingStatus),
        };
      } else if (current.includes("Waiting for your approval")) {
        out[field] = {
          ...(sub as Record<string, unknown>),
          text: current.replace("Waiting for your approval", copy.waitingStatus),
        };
      }
    }
  }

  return out;
}

// Preserve only plain single-user (<@U...>/<@W...>) and single-channel (<#C...>/<#G...>) Slack tags
// (no pipe label spoofing, no <!channel>/<!here>/<!everyone>/<!subteam...>, no <url|text> links).
const SAFE_SLACK_ENTITY_TAG_RE = /<(?:@[UW][A-Z0-9]{6,14}|#[CG][A-Z0-9]{6,14})>/g;

function escapeSlackTextChunk(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeSlackMrkdwn(value: string): string {
  let out = "";
  let lastIndex = 0;
  for (const match of value.matchAll(SAFE_SLACK_ENTITY_TAG_RE)) {
    const index = match.index!;
    out += escapeSlackTextChunk(value.slice(lastIndex, index)) + match[0];
    lastIndex = index + match[0].length;
  }
  return out + escapeSlackTextChunk(value.slice(lastIndex));
}

function slackDmPreview(lines: string[], headerLines: number) {
  const header = escapeSlackTextChunk(lines.slice(0, headerLines).join("\n"));
  const body = slackPreviewMrkdwn(lines.slice(headerLines).join("\n"));
  return [header, body].filter(Boolean).join("\n");
}

function truncateSlackMrkdwn(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1).replace(/(?:<[@#]?[^>\s]*|&[a-z#0-9]*)$/i, "");
  return `${cut}…`;
}

function effectiveSlackOutcome(
  outcome: string | undefined,
  answer: unknown,
): string | undefined {
  if (outcome !== undefined) return outcome;
  const optionId = answer && typeof answer === "object" ? (answer as { optionId?: unknown }).optionId : undefined;
  if (optionId === "approve") return "accepted";
  if (optionId === "deny" || optionId === "cancel" || optionId === "stop") return "declined";
  return undefined;
}

function localizeSlackSettledControls(
  prompt: string,
  outcome: string | undefined,
  locale: Locale,
  answeredBy?: string,
  dm = false,
  kind?: string,
): SlackCardMessageLike {
  const mention = answeredBy ? `<@${answeredBy}>` : undefined;
  const label = localizeApprovalOutcome(outcome, locale, mention, kind);
  const icon = outcome === "accepted" ? ":white_check_mark:" : outcome === "declined" ? ":no_entry_sign:" : ":information_source:";
  const summaryLine = `${icon} *${label}*`;
  const details = dm ? slackDmPreview(prompt.split("\n"), 2) : escapeSlackMrkdwn(prompt);
  const text = `${truncateSlackMrkdwn(details, 2900)}\n${summaryLine}`;
  return {
    blocks: [{ type: "section", text: { type: "mrkdwn", text, ...(dm && { verbatim: true }) } }],
    text: label,
  };
}

function chunkPlainText(text: string, maxChars = 2900): string[] {
  if (!text) return [];
  const chunks: string[] = [];
  let current = "";
  const pushPiece = (piece: string) => {
    const chars = Array.from(piece);
    for (let start = 0; start < chars.length; start += maxChars) {
      chunks.push(chars.slice(start, start + maxChars).join(""));
    }
  };
  for (const line of text.split("\n")) {
    const candidate = current ? `${current}\n${line}` : line;
    if (Array.from(candidate).length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
      current = "";
    }
    if (Array.from(line).length <= maxChars) current = line;
    else pushPiece(line);
  }
  if (current) chunks.push(current);
  return chunks;
}

function localizeSlackOpenBlocks(blocks: readonly SlackBlock[], prompt: string, locale: Locale, structured: boolean, dm: boolean): readonly SlackBlock[] {
  const localized = localizeSlackOpenBlock(blocks, locale) as SlackBlock[];
  const offer = dm ? undefined : offeredBudget(prompt);
  const lines = dm ? prompt.split("\n") : prompt.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2 && !structured) return localized;

  const [heading, ...detailLines] = lines;
  // Keep long recipient lists visible below Slack's short container title.
  const shortHeading = (heading?.length ?? 0) <= 140;
  const title = shortHeading ? heading : { en: "Review this request", zh: "请核对这项操作", "pt-BR": "Confira esta solicitação", de: "Anfrage prüfen" }[locale];
  const details = (shortHeading ? detailLines : lines).join("\n");
  const detailBlocks: SlackBlock[] = !details ? [] : dm
    ? [{ type: "section", text: { type: "mrkdwn", verbatim: true, text: truncateSlackMrkdwn(slackDmPreview(shortHeading ? detailLines : lines, shortHeading ? 1 : 2), 2900) } }]
    : structured
      ? chunkPlainText(details, 2900).map((chunk) => ({ type: "section", text: { type: "plain_text", text: chunk } }))
      : [{ type: "section", text: { type: "mrkdwn", text: truncateSlackMrkdwn(escapeSlackMrkdwn(details), 2900) } }];
  function buttons(elements: SlackBlock[]) {
    if (!offer) return elements;
    return elements.flatMap(button => button.value === "approve" ? [button, {
      type: "button", text: { type: "plain_text", text: offer.label },
      action_id: `waka_budget:${offer.micros}:${button.action_id}`, value: "approve",
    }] : [button]);
  }
  return localized.map((block) => {
    if (block.type === "card" && Array.isArray(block.actions)) return { ...block, actions: buttons(block.actions) };
    if (block.type !== "container" || !Array.isArray(block.child_blocks)) return block;
    const childBlocks = (block.child_blocks as SlackBlock[]).flatMap((child) => {
      if (child.type === "actions" && Array.isArray(child.elements)) return [{ ...child, elements: buttons(child.elements) }];
      if (child.type !== "rich_text") return [child];
      return detailBlocks;
    });
    return {
      ...block,
      title: { type: "plain_text", text: title },
      child_blocks: childBlocks,
    };
  });
}

/**
 * Localize a Slack approval card produced by Eve's default renderer while keeping Eve's `action_id` and `value` intact.
 */
export function localizeSlackApprovalCard(
  card: {
    readonly answeredBy?: string;
    readonly interaction: {
      readonly interactionId?: string;
      readonly status: string;
      readonly call?: { readonly name: string };
      readonly outcome?: string;
      readonly answer?: unknown;
      readonly request: { readonly kind: string; readonly prompt: string };
    };
  },
  parts: SlackInteractionCardPartsLike,
  fallbackLocale: Locale = "en",
): SlackInteractionCardPartsLike {
  const { kind, prompt } = card.interaction.request;
  if (kind !== "approval" && kind !== "budget") return parts;
  const locale = kind === "budget" ? fallbackLocale : inferApprovalLocale(prompt, fallbackLocale);
  // Eve's Slack container otherwise puts the full prompt in its short title and shows raw arguments below it.
  const tool = card.interaction.call?.name;
  const dm = tool === "send_slack_dm";
  const structured = dm || tool === "connector_execute_action" || tool === "connector_execute_batch" || tool === "aisa_run" || tool === "aisa_set_budget" || tool === "delete_doc" || tool === "update_workspace_instructions";
  const scheduledTask = tool === "schedule_task" || tool === "update_scheduled_task" || tool === "cancel_scheduled_task";
  if (kind === "approval" && locale === "en" && !structured && !scheduledTask) return parts;

  if (card.interaction.status === "open" && card.interaction.answer === undefined) {
    if (kind === "budget") {
      return { controls: {
        text: APPROVAL_COPY[locale].usageLimitPrompt,
        blocks: localizeSlackOpenBlock(parts.controls.blocks, locale, kind) as SlackBlock[],
      } };
    }
    const blocks = localizeSlackOpenBlocks(parts.controls.blocks, prompt, locale, structured, dm);
    return { ...parts, controls: { ...parts.controls, blocks:
      tool === "connector_execute_batch" && card.interaction.interactionId
        ? slackBatchControls(blocks, prompt, card.interaction.interactionId, locale) : blocks } };
  }

  return {
    ...parts,
    controls: localizeSlackSettledControls(
      kind === "budget" ? APPROVAL_COPY[locale].usageLimitPrompt : prompt,
      effectiveSlackOutcome(card.interaction.outcome, card.interaction.answer),
      locale,
      card.answeredBy,
      dm,
      kind,
    ),
  };
}

function encodeChatSdkInputAction(prefix: string, interactionId: string, optionId: string): string {
  return `${prefix}${encodeURIComponent(interactionId)}:${encodeURIComponent(optionId)}`;
}

/** Extract the Eve interaction ID from a Chat SDK prompt card built with `actionPrefix` button IDs. */
export function extractChatSdkCardInteractionId(payload: unknown, actionPrefix: string): string | null {
  if (!payload || typeof payload !== "object") return null;
  const card = (payload as { card?: unknown }).card;
  if (!card || typeof card !== "object") return null;
  const children = (card as { children?: unknown }).children;
  if (!Array.isArray(children)) return null;
  for (const child of children) {
    if (!child || typeof child !== "object" || (child as { type?: unknown }).type !== "actions") continue;
    const buttons = (child as { children?: unknown }).children;
    if (!Array.isArray(buttons)) continue;
    for (const button of buttons) {
      const id = button && typeof button === "object" ? (button as { id?: unknown }).id : undefined;
      if (typeof id !== "string" || !id.startsWith(actionPrefix)) continue;
      const rest = id.slice(actionPrefix.length);
      const colon = rest.indexOf(":");
      if (colon <= 0) continue;
      try {
        return decodeURIComponent(rest.slice(0, colon));
      } catch {
        return rest.slice(0, colon);
      }
    }
  }
  return null;
}

/**
 * Build a localized Chat SDK approval payload descriptor (used by WhatsApp) with Eve's exact `eve_input:` button IDs.
 */
export function buildLocalizedChatSdkApproval(
  interaction: {
    readonly interactionId: string;
    readonly request: { readonly kind?: string; readonly prompt: string; readonly options?: readonly ApprovalOption[] };
  },
  inputActionPrefix: string,
  locale: Locale,
) {
  const { kind } = interaction.request;
  const prompt = kind === "budget" ? APPROVAL_COPY[locale].usageLimitPrompt : interaction.request.prompt;
  const batch = batchRows(prompt);
  if (batch) {
    const prompt = whatsappBatchText(batch.heading, batch.rows, locale);
    return { prompt, fallbackText: prompt, buttons: [] };
  }
  const buttons = (interaction.request.options ?? []).map((option) => ({
    id: encodeChatSdkInputAction(inputActionPrefix, interaction.interactionId, option.id),
    label: localizeApprovalOptionLabel(option, locale, kind),
    style: option.style === "primary" || option.style === "danger" ? option.style : ("default" as const),
    value: option.id,
  }));
  const offer = offeredBudget(prompt);
  if (offer) buttons.splice(1, 0, {
    id: encodeChatSdkInputAction(inputActionPrefix, interaction.interactionId, "budget-" + offer.micros),
    label: offer.label.length <= 20 ? offer.label : offer.label.replace("US$", "$"),
    style: "default", value: "approve",
  });
  const fallbackText = buttons.length > 0
    ? numberedApprovalText(prompt, buttons.map(button => button.label), locale)
    : prompt;

  return {
    prompt,
    buttons,
    fallbackText,
  };
}

/**
 * Wrap Eve's compiled `chatSdkChannel` `committed` handler so Eve performs its own `snapshotOf` + prompt-queue
 * selection on raw projection tables, while outgoing approval cards tracked on `interaction.opened` are localized.
 */
export function wrapChatSdkCommitted<
  TThread extends { post: (...args: never[]) => Promise<unknown> },
  TCtx extends { state: ApprovalUxState; thread?: TThread | null },
>(
  defaultCommitted: (event: unknown, ctx: TCtx) => Promise<void>,
  actionPrefix: string,
  renderApprovalPayload: (localized: ReturnType<typeof buildLocalizedChatSdkApproval>) => unknown,
  onPosted?: (ctx: TCtx, interactionId: string) => void,
): (event: unknown, ctx: TCtx) => Promise<void> {
  return async (event: unknown, ctx: TCtx) => {
    const thread = ctx.thread;
    if (!thread) {
      await defaultCommitted(event, ctx);
      return;
    }
    const localizedThread = new Proxy(thread, {
      get(target, prop) {
        if (prop === "post") {
          return async (payload: unknown, ...rest: unknown[]) => {
            const postFn = target.post as (message: unknown, ...args: unknown[]) => Promise<unknown>;
            const interactionId = extractChatSdkCardInteractionId(payload, actionPrefix);
            const pending = interactionId ? ctx.state.wakaPendingApprovals?.[interactionId] : undefined;
            if (pending) {
              const localized = buildLocalizedChatSdkApproval(
                { interactionId: pending.interactionId, request: { kind: pending.kind, prompt: pending.prompt, options: pending.options } },
                actionPrefix,
                pending.locale,
              );
              const posted = await postFn.call(target, renderApprovalPayload(localized), ...rest);
              onPosted?.(ctx, pending.interactionId);
              return posted;
            }
            return postFn.call(target, payload, ...rest);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await defaultCommitted(event, { ...ctx, thread: localizedThread });
  };
}
