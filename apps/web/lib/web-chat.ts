import { offeredBudget } from "./aisa-choices";
import { APPROVAL_COPY, isApprovalOptionPair, localizeApprovalOptionLabel, parseTypedApprovalDecision } from "./approval-copy";
import { webBatchCard } from "./batch-selection";
import type { Locale } from "./locale";

/**
 * The hidden first message the chat page sends when a member's web conversation is empty. The web channel
 * (agent/channels/web.ts) answers it once with Waka's self-introduction; the page and the history never show it.
 */
export const WEB_CHAT_INTRO = "[waka:intro]";

/**
 * Hidden markers around streamed text (agent/channels/web.ts replyText). Each text part opens with narrationStart. Eve
 * reports whether a part is narration (what Waka writes before it calls a tool) or reply only once the part is
 * complete, so a narration part is then closed with narrationEnd and the page drops it (withoutNarration), as
 * history, which keeps the reply only, does.
 */
export function narrationStart(partId: string) {
  return `<!--waka-text:${encodeURIComponent(partId)}-->`;
}

export function narrationEnd(partId: string) {
  return `<!--waka-narration:${encodeURIComponent(partId)}-->`;
}

const NARRATION_END = /<!--waka-narration:([^>]*?)-->/g;
const TEXT_START = /<!--waka-text:[^>]*?-->(?:\n\n)?/g;

/** A rejected send can return automatically only if it cannot displace a newer draft. */
export function canRestoreDraft(text: string, attachments: number, skipped: number) {
  return !text && attachments === 0 && skipped === 0;
}

/** A 409 can precede delivery consumption. Never retry an uncertain transport outcome. */
export async function stopWebSend(messageId: string, isCurrent: () => boolean, send = fetch) {
  const url = `/eve/v1/web?messageId=${encodeURIComponent(messageId)}`;
  for (const delay of [0, 150, 300, 500, 750, 1000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (!isCurrent()) return false;
    const response = await send(url, { method: "DELETE" });
    if (response.ok) return true;
    if (response.status !== 409) throw new Error(String(response.status));
  }
  throw new Error("Stop unavailable");
}

/** A streamed reply without its narration parts and markers. Text without markers comes back unchanged. */
export function withoutNarration(text: string): string {
  if (!text.includes("<!--waka-text:")) return text;
  let out = text;
  for (const [end, id] of text.matchAll(NARRATION_END)) {
    const at = out.indexOf(end);
    let start = out.lastIndexOf(`<!--waka-text:${id}-->`, at);
    if (start === -1) start = at;
    // Take the blank line that separated the part from the one before, so the reply keeps single blank lines.
    if (out.slice(start - 2, start) === "\n\n") start -= 2;
    out = out.slice(0, start) + out.slice(at + end.length);
  }
  return out.replace(TEXT_START, "").trim();
}

/** Matches a durable assistant reply to the browser message that requested it. */
export function webReplyPrefix(messageId: string) {
  return `reply:${encodeURIComponent(messageId)}:`;
}

/**
 * The line above a scheduled task's result in web chat (agent/lib/web-scheduled.ts), in the member's language.
 * The chat page finds it again with scheduledReply.
 */
export const SCHEDULED_HEADING = {
  en: (title: string) => `Scheduled task “${title}”`,
  zh: (title: string) => `定时任务「${title}」`,
  "pt-BR": (title: string) => `Tarefa agendada “${title}”`,
  de: (title: string) => `Geplante Aufgabe „${title}“`,
} as const;

/** A history reply split into its scheduled-task heading and the reply under it; null for any other reply. */
export function scheduledReply(text: string): { heading: string; body: string } | null {
  const end = text.indexOf("\n");
  const line = end === -1 ? text : text.slice(0, end);
  const scheduled = Object.values(SCHEDULED_HEADING).some((heading) => {
    const [before, after] = heading("\0").split("\0");
    return line.length > before.length + after.length && line.startsWith(before) && line.endsWith(after);
  });
  if (!scheduled) return null;
  // The heading went through markdown, which escapes punctuation in the title.
  return { heading: line.replace(/\\([!-/:-@[-`{-~])/g, "$1"), body: end === -1 ? "" : text.slice(end + 1).trimStart() };
}

const SKILL_NAME_MAX = 64;
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SkillCommandParts = {
  /** Leading slash token, e.g. `"/ad-library-spy"`. */
  command: string;
  /** Matched skill name without the leading slash, e.g. `"ad-library-spy"`. */
  name: string;
  /** Remaining message text including any whitespace right after the command. */
  rest: string;
};

/**
 * Split a chat message into a leading `/<skill>` command and the remaining text when `<skill>` is one of the
 * team's available skill names. Matches the agent's dispatch rule (`agent/lib/skill-command.ts`): message start only,
 * exact lowercase name, bounded by whitespace or end-of-string.
 */
export function splitLeadingSkillCommand(
  text: string,
  knownSkills: ReadonlySet<string> | readonly string[],
): SkillCommandParts | null {
  const match = /^\/([^\s]+)(?=\s|$)/.exec(text);
  if (!match) return null;
  const name = match[1]!;
  if (name.length > SKILL_NAME_MAX || !SKILL_NAME_PATTERN.test(name)) return null;
  const known = "has" in knownSkills ? knownSkills.has(name) : knownSkills.includes(name);
  if (!known) return null;
  const command = match[0];
  return { command, name, rest: text.slice(command.length) };
}

type ChatPromptOptionTone = "primary" | "recommended" | "default";

export type ChatPromptOption = {
  /** 1-based option index as rendered in the numbered list. */
  index: number;
  /** Option label shown on the button and sent as the user's reply. */
  label: string;
  budget?: { budgetInteraction: string; budgetMicros: string };
  batch?: { interactionId: string; selection: string; preview: string };
  /** Visual emphasis for known confirmation pairs or recommended choices. */
  tone: ChatPromptOptionTone;
};

export type ChatPromptParts = {
  /** Whether this prompt is an approval confirmation (rendered as a card) or a general choice question. */
  kind: "approval" | "choice";
  /** Prompt markdown preceding the numbered option list. */
  body: string;
  /** Clickable choices parsed from the trailing numbered list. */
  options: ChatPromptOption[];
};

export type ApprovalCardContent = {
  /** Optional assistant narration preceding the approval prompt block. */
  intro: string;
  /** Main approval question or heading (first non-empty line of the approval block). */
  heading: string;
  /** Remaining detail lines inside the approval block, unescaped for plain-text display. */
  details: string[];
};

const MAX_PROMPT_OPTIONS = 5;
const MAX_OPTION_LABEL_LENGTH = 100;
const NUMBERED_OPTION_LINE = /^(\d+)\.\s+(.+)$/;
const FENCE_LINE = /^\s*(`{3,}|~{3,})/;
const QUESTION_ENDING = /[?？]["'”’）)\]]*$/;
const RECOMMENDED_MARKER = /(?:\((?:recommended|recomendado|推荐)\)|（(?:推荐|recommended)）)\s*$/i;
const DISALLOWED_OPTION_MARKDOWN = /\]\(|`{3}|~~|\*\*|__|^#+\s/;

function unescapeMarkdownPunctuation(value: string) {
  return value.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

function stripMarkdownHardBreak(line: string) {
  return line.replace(/(?:(?<!\\)\\| {2,})$/, "").trim();
}

/**
 * Split an approval prompt body into optional leading narration (`intro`), card `heading`, and stacked `details`.
 * Single-newline and hard-break (`  \n` / `\\\n`) lines stay together inside the card block, while earlier
 * paragraphs separated by a blank line (`\n\n`) render above the card as normal assistant prose.
 */
export function parseApprovalCardContent(body: string): ApprovalCardContent {
  const normalized = body.replace(/\r\n/g, "\n").trim();
  const paragraphs = normalized.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const cardBlock = paragraphs.pop() ?? normalized;
  const intro = paragraphs.join("\n\n");
  const lines = cardBlock
    .split("\n")
    .map((line) => unescapeMarkdownPunctuation(stripMarkdownHardBreak(line)))
    .filter(Boolean);
  const [heading = unescapeMarkdownPunctuation(stripMarkdownHardBreak(cardBlock)), ...details] = lines;
  return { intro, heading, details };
}

/** Keep live and reloaded continuation prompts in the same numbered format as other binary approvals. */
export function usageLimitText(options: readonly { id: string; label: string }[], locale: Locale) {
  return [
    APPROVAL_COPY[locale].usageLimitPrompt,
    ...options.map((option, i) => `${i + 1}. ${localizeApprovalOptionLabel(option, locale, "budget")}`),
  ].join("\n");
}

function isConfirmationPair(labels: readonly string[]): boolean {
  return isApprovalOptionPair(labels);
}

/**
 * Parse a trailing "prompt + numbered options" block from an assistant reply (the format `agent/channels/web.ts`
 * emits for Eve approvals, usage-limit prompts, and questions because `@chat-adapter/web` has no interactive card
 * protocol). Returns null for ordinary prose numbered lists, fenced code blocks, or non-trailing lists.
 */
export function parseChatPromptOptions(text: string): ChatPromptParts | null {
  const normalized = text.replace(/\r\n/g, "\n").trimEnd();
  if (!normalized) return null;

  const lines = normalized.split("\n");
  // Track which lines sit inside fenced code blocks so code examples never become buttons.
  const insideFence = new Array<boolean>(lines.length).fill(false);
  let activeFence: { char: string; length: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const fence = FENCE_LINE.exec(lines[i]!);
    if (activeFence) {
      insideFence[i] = true;
      if (
        fence &&
        fence[1]![0] === activeFence.char &&
        fence[1]!.length >= activeFence.length &&
        lines[i]!.trim().length === fence[1]!.length
      ) {
        activeFence = null;
      }
    } else if (fence) {
      insideFence[i] = true;
      activeFence = { char: fence[1]![0]!, length: fence[1]!.length };
    }
  }
  if (insideFence[lines.length - 1]) return null;

  const reversed: { index: number; label: string }[] = [];
  let splitAt = lines.length;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (insideFence[i]) break;
    const match = NUMBERED_OPTION_LINE.exec(lines[i]!);
    if (!match) break;
    const index = Number(match[1]);
    const rawLabel = match[2]!.trim();
    if (!Number.isInteger(index) || !rawLabel || DISALLOWED_OPTION_MARKDOWN.test(rawLabel)) return null;
    const label = unescapeMarkdownPunctuation(rawLabel);
    if (!label || label.length > MAX_OPTION_LABEL_LENGTH) return null;
    reversed.push({ index, label });
    splitAt = i;
  }

  if (reversed.length < 2 || reversed.length > MAX_PROMPT_OPTIONS) return null;
  const items = reversed.reverse();
  if (items.some((item, i) => item.index !== i + 1)) return null;

  let bodyEnd = splitAt;
  while (bodyEnd > 0 && lines[bodyEnd - 1]!.trim() === "") bodyEnd--;
  if (bodyEnd === 0) return null;

  const body = lines.slice(0, bodyEnd).join("\n").trimEnd();
  if (!body) return null;

  const labels = items.map((item) => item.label);
  const marker = /<!--waka-aisa:([\w-]+\.[\w-]+)--> *\n/.exec(body);
  const offer = marker && offeredBudget(body);
  const budget = marker && offer && labels.length === 3 && labels[1] === offer.label && isConfirmationPair([labels[0]!, labels[2]!])
    ? { budgetInteraction: marker[1]!, budgetMicros: String(offer.micros) } : null;
  if (budget || isConfirmationPair(labels)) {
    return {
      kind: "approval",
      body: budget ? body.replace(marker![0], "") : body,
      options: items.map((item, i) => ({
        index: item.index,
        label: item.label,
        tone: i === 0 ? "primary" : "default",
        ...(budget && i === 1 && { budget }),
      })),
    };
  }

  if (insideFence[bodyEnd - 1]) return null;

  let paragraphStart = bodyEnd - 1;
  while (paragraphStart > 0 && lines[paragraphStart - 1]!.trim() !== "") paragraphStart--;
  const lastParagraph = lines.slice(paragraphStart, bodyEnd).join("\n").trim();
  const asksQuestion = QUESTION_ENDING.test(lastParagraph);
  const hasRecommended = items.some((item) => RECOMMENDED_MARKER.test(item.label));
  if (!asksQuestion && !hasRecommended) return null;

  return {
    kind: "choice",
    body,
    options: items.map((item) => ({
      index: item.index,
      label: item.label,
      tone: RECOMMENDED_MARKER.test(item.label) ? "recommended" : "default",
    })),
  };
}

/** Match a typed user reply (option number, label, or localized confirmation word) against parsed prompt options. */
export function matchTypedPromptOption(text: string, options: readonly ChatPromptOption[]): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const byLabel = options.find((option) => option.label.toLowerCase() === lower);
  if (byLabel) return byLabel.label;
  if (/^\d+$/.test(trimmed)) {
    const byIndex = options.find((option) => option.index === Number(trimmed));
    if (byIndex) return byIndex.label;
  }
  if (options[1]?.budget || isApprovalOptionPair(options.map((option) => option.label))) {
    const stop = Object.values(APPROVAL_COPY).some(copy => options.at(-1)?.label === copy.stop);
    const decision = parseTypedApprovalDecision(trimmed, stop ? "budget" : "approval");
    if (decision === "approve") return options[0]!.label;
    if (decision === "deny") return options.at(-1)!.label;
  }
  return null;
}

export type PromptHistoryEntry = {
  /** Option label clicked by the user, or null if shown without a button click. */
  selectedLabel: string | null;
};

export type ResolvedMessagePrompt = {
  prompt: ChatPromptParts;
  /** True once clicked or once the conversation moves past this message. */
  disabled: boolean;
  /** Option label chosen by button click or matching typed follow-up reply, if any. */
  selectedLabel: string | null;
};

/**
 * Resolve clickable prompt buttons or settled approval cards for a visible message in web chat.
 * Only the latest assistant message while idle (`!busy && !waiting`) is interactive.
 * Binary approval cards remain rendered in their settled state even after history refresh or page reload
 * (inferring the outcome from the following user reply) so they never collapse back into a raw numbered list;
 * general choice prompts and batch approvals keep session-only locking while older loaded history stays markdown.
 */
export function resolveChatMessagePrompt(input: {
  messages: readonly { id: string; role: string; text: string }[];
  index: number;
  busy: boolean;
  waiting: boolean;
  promptHistory: Readonly<Record<string, PromptHistoryEntry>>;
}): ResolvedMessagePrompt | null {
  const { messages, index, busy, waiting, promptHistory } = input;
  const message = messages[index];
  if (!message || message.role !== "assistant") return null;
  if (scheduledReply(message.text)) return null;

  const prompt = parseChatPromptOptions(message.text);
  if (!prompt) return null;

  const record = promptHistory[message.id];
  const isLast = index === messages.length - 1;
  const isAwaiting = isLast && !busy && !waiting && !record?.selectedLabel;
  const isApprovalCard = prompt.kind === "approval" && !webBatchCard(prompt.body);
  if (!isAwaiting && !record) {
    // Keep settled approval cards rendered after history refresh / reload, but never flash a
    // settled card on the last message while it is still streaming or waiting.
    if (!isApprovalCard || isLast) return null;
  }

  const next = messages.slice(index + 1).find((candidate) => candidate.role === "user" || !scheduledReply(candidate.text));
  const inferredSelected =
    !isAwaiting && !record?.selectedLabel && next?.role === "user"
      ? matchTypedPromptOption(next.text, prompt.options)
      : null;

  return {
    prompt,
    disabled: !isAwaiting,
    selectedLabel: isAwaiting ? null : (record?.selectedLabel ?? inferredSelected),
  };
}

type OriginConstructor = {
  from(value: URL | string): { isSameOrigin(other: unknown): boolean };
};

const SYNTHETIC_ORIGIN = "https://same-origin.invalid";

function compareSameOrigin(resolved: URL, base: URL): boolean {
  const OriginApi = (globalThis as { Origin?: OriginConstructor }).Origin;
  if (OriginApi && typeof OriginApi.from === "function") {
    try {
      return OriginApi.from(resolved).isSameOrigin(OriginApi.from(base));
    } catch {
      return false;
    }
  }
  return resolved.origin !== "null" && resolved.origin === base.origin;
}

/**
 * Whether a link href points to the current site's exact origin (including relative paths such as `/billing` or
 * `/api/orgs/.../files/...`), rejecting external origins, protocol-relative URLs, scheme mismatches, and non-HTTP(S)
 * schemes. Uses the `Origin` API when available with a `URL` origin comparison fallback.
 */
export function isSameOriginUrl(href: string, currentOrigin?: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || trimmed === "streamdown:incomplete-link") return false;

  const browserOrigin =
    currentOrigin ?? (typeof window !== "undefined" && window.location?.origin ? window.location.origin : undefined);

  if (!browserOrigin) {
    // Without a runtime origin (SSR/Node), only strictly relative path/fragment URLs can be verified same-origin.
    if (!trimmed.startsWith("/") && !trimmed.startsWith("#")) return false;
    try {
      const base = new URL(SYNTHETIC_ORIGIN);
      const resolved = new URL(trimmed, base);
      return (resolved.protocol === "http:" || resolved.protocol === "https:") && compareSameOrigin(resolved, base);
    } catch {
      return false;
    }
  }

  try {
    const base = new URL(browserOrigin);
    if (base.protocol !== "http:" && base.protocol !== "https:") return false;
    const resolved = new URL(trimmed, base);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return false;
    return compareSameOrigin(resolved, base);
  } catch {
    return false;
  }
}

/** The path of a chat sign-in link (`/connect/<token>`, see lib/connect-link.ts). */
const CONNECT_LINK_PATH = /^\/connect\/[A-Za-z0-9_-]+$/;
const SIGN_IN_LINK_LINE = /^\[((?:\\.|[^\\\]\n])+)\]\((\S+)\)$/;
const SIGN_IN_SETTLED_MARKER = /\n<!--waka-sign-in-settled:(\{[^\n]*\})-->$/;

export type ChatSignInEnding = "connected" | "cancelled" | "expired" | "failed";

export type ChatSignInSettled = {
  ending: ChatSignInEnding;
  account?: string;
  scope?: "personal" | "team";
};

function parseChatSignInSettled(raw: string): ChatSignInSettled | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const ending = parsed.ending;
    if (ending !== "connected" && ending !== "cancelled" && ending !== "expired" && ending !== "failed") return null;
    const account = typeof parsed.account === "string" && parsed.account.trim() ? parsed.account.trim() : undefined;
    const scope = parsed.scope === "personal" || parsed.scope === "team" ? parsed.scope : undefined;
    return { ending, ...(account ? { account } : {}), ...(scope ? { scope } : {}) };
  } catch {
    return null;
  }
}

/**
 * How the web channel writes a connect request: its instructions, then one line linking the service's name to the
 * sign-in page. The chat page finds that line again with parseChatSignIn and shows it as a card.
 */
export function chatSignInMarkdown(instructions: string, service: string, url: string): string {
  const label = service.replace(/[\\[\]]/g, "\\$&");
  return [instructions.trim(), `[${label}](${url})`].filter(Boolean).join("\n\n");
}

/** Mark a stored web chat sign-in card as settled so history renders its final state instead of an active button. */
export function chatSignInSettledMarkdown(markdown: string, settled: ChatSignInSettled): string {
  const clean = markdown.replace(/\r\n/g, "\n").trimEnd().replace(SIGN_IN_SETTLED_MARKER, "");
  return `${clean}\n<!--waka-sign-in-settled:${JSON.stringify(settled)}-->`;
}

export type ChatSignIn = {
  /** The instructions shown above the card. */
  body: string;
  /** The service's display name. */
  service: string;
  /** The sign-in page. */
  url: string;
  /** Settled state once the sign-in finished, cancelled, expired, or failed; null while still open. */
  settled: ChatSignInSettled | null;
};

/**
 * A reply that ends with a chat sign-in link (plus an optional settled marker), split into its text, link, and state;
 * null for any other reply. Only a link to this site becomes a card: a card hides the domain and skips the external-link prompt.
 */
export function parseChatSignIn(text: string, currentOrigin?: string): ChatSignIn | null {
  let normalized = text.replace(/\r\n/g, "\n").trimEnd();
  let settled: ChatSignInSettled | null = null;
  const settledMatch = SIGN_IN_SETTLED_MARKER.exec(normalized);
  if (settledMatch) {
    settled = parseChatSignInSettled(settledMatch[1]!);
    normalized = normalized.slice(0, settledMatch.index).trimEnd();
  }
  const start = normalized.lastIndexOf("\n") + 1;
  const match = SIGN_IN_LINK_LINE.exec(normalized.slice(start));
  if (!match) return null;
  let url: URL;
  try {
    url = new URL(match[2]!);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol) || !CONNECT_LINK_PATH.test(url.pathname) || url.search || url.hash) return null;
  if (!isSameOriginUrl(url.toString(), currentOrigin)) return null;
  const service = unescapeMarkdownPunctuation(match[1]!).trim();
  if (!service) return null;
  return { body: normalized.slice(0, start).trimEnd(), service, url: url.toString(), settled };
}
