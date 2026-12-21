/**
 * Shape of message.parts (a subset of AI SDK 7.0.142 UIMessage.parts) and helpers that read one row at a time.
 * Pass all writes through boundRow. Remove null characters and lone surrogates for jsonb, replace binary data with
 * placeholders, and redact and cap each tool input, output and error at the 2 KB replay limit.
 * Keep reply text up to the 4,000-code-point send limit and cap each row at 512 KB. No SQL query, join or
 * constraint depends on the contents. The overview and replay select rows first and read parts in the app.
 */

type TextPart = { type: "text"; text: string };
type StepStartPart = { type: "step-start" };

/**
 * Attachment saved in chat storage. mediaType is detected on write and distinguishes images from files on the
 * overview.
 * `transcript` is what a voice file from elsewhere in the chat says (one the sender posted just before @-ing
 * Waka); a message's own voice has its transcript as the message's text instead, and a quoted one as the quote's.
 */
type AttachmentData = { path: string; filename: string; mediaType: string | null; transcribed?: boolean; transcript?: string };
type AttachmentPart = { type: "data-attachment"; data: AttachmentData };

/** Unsaved attachment. reason is a stable code rendered as model-facing text during projection. */
type AttachmentRejectedData = { kind: string; filename?: string; reason: string };
type AttachmentRejectedPart = { type: "data-attachment-rejected"; data: AttachmentRejectedData };

/**
 * Metadata recorded immediately before remote connector execution. The overview's frequently used services and the
 * catalog's Popular section read only this metadata.
 * connectionId identifies the selected account row.
 */
export type ConnectorCallData = {
  toolCallId: string;
  service: string;
  connectionId: string;
  actionId: string;
  operationType: string;
};
type ConnectorCallPart = { type: "data-connector-call"; data: ConnectorCallData };

/**
 * A batch of built-in AIsa calls (aisa_run). fingerprint hashes the tool name and canonical arguments;
 * the arguments themselves stay in the tool part's input. quotedMicrosUsd is the worst known quoted price (micro-USD).
 * data-aisa-call is recorded just before the calls are sent (billed). The Usage page counts AIsa calls and quoted cost
 * from it, and the chat page labels the service with it.
 */
type AisaCallData = {
  toolCallId: string;
  calls: Array<{ tool: string; fingerprint: string; quotedMicrosUsd: number }>;
  /** Set when this call was reserved/billed under a single-report budget. */
  budgetId?: string;
  /** Pre-flight reserved micro-USD committed before sending to AIsa. */
  budgetReservedMicros?: number;
  /** Actual micro-USD reported by AIsa, including the known portion of a partial result. */
  budgetSettledMicros?: number;
  /** Reserved micro-USD for calls whose actual charge is still unknown in a partial result. */
  budgetUnknownMicros?: number;
  /** Accounting lifecycle for the shared report budget. */
  budgetStatus?: "in_flight" | "settled" | "failed" | "unknown";
  /** True only when every call's reserved cost came from a guaranteed ceiling rather than an uncapped estimate. */
  budgetPriceIsCeiling?: boolean;
  /** ISO timestamp of the latest budget accounting update for this call. */
  budgetRecordedAt?: string;
};
type AisaCallPart = { type: "data-aisa-call"; data: AisaCallData };

/**
 * Single-report AIsa budget lifecycle event stored in the parent conversation's assistant segment parts.
 * Reuses existing message.parts storage (no schema change): automatically scoped to the chat and removed
 * with organization/chat deletion. Updating the budget always replaces the TOTAL cap (`capMicrosUsd`).
 */
type AisaReportBudgetEvent = "proposed" | "authorized" | "declined" | "closed";
type AisaReportBudgetData = {
  budgetId: string;
  toolCallId: string;
  event: AisaReportBudgetEvent;
  capMicrosUsd: number;
  title: string;
  requesterKey: string;
  recordedAt: string;
  /** Closing an older budget when a new budget is authorized does not close the current report turn. */
  superseded?: boolean;
};
type AisaReportBudgetPart = { type: "data-aisa-budget"; data: AisaReportBudgetData };

/**
 * Sole part of a scheduled task's trigger message (a user anchor with no inbound message). Snapshot the task when
 * due.
 * renderUserText uses it to produce identical model text on replay. scheduledAt is an ISO timestamp and timeZone
 * is the task's zone.
 */
/**
 * Who a task-mode run was delivered to, recorded once from the run's own authorization when its task memory is first
 * recalled: the task's visibility, the platform, the audience type (direct, or the Slack room's public, private, group or
 * external) and the destination chat. Recent run outcomes are shown only for runs with the same audience.
 */
export type RunAudience = { visibility: "personal" | "org"; platform: string; audience: string; chatId: string };

export type ScheduledTaskOutcome = "completed" | "partial" | "blocked";

export type ScheduledTriggerData = {
  /** Work accomplished independently of transport. Absent on older or unfinished runs. */
  taskOutcome?: ScheduledTaskOutcome;
  reminderId: string;
  title: string;
  instruction: string;
  scheduledAt: string;
  timeZone: string;
  /** Automatic memory maintenance: an execution snapshot, never a request to send a message. */
  executionMode?: "memory";
  /** Absent on conversation-mode runs, runs before this snapshot existed, and runs whose audience could not be confirmed. */
  audience?: RunAudience;
};
type ScheduledTriggerPart = { type: "data-scheduled-trigger"; data: ScheduledTriggerData };

/**
 * Stored background agent event on a user row:
 * - task: what its parent asked of it, the first row of the sub-agent's own conversation. parentChatId is the
 *   conversation that started it.
 * - message: a later message from its parent, in the sub-agent's conversation.
 * - notification: in the parent's conversation, that the sub-agent's run ended, with its answer or why it stopped.
 * The model reads the text renderUserText renders from it, the same on replay.
 */
type AgentEventData =
  | {
      kind: "task";
      agentId: string;
      name: string;
      text: string;
      parentChatId: string;
      model?: "lite" | "standard" | "pro";
      budgetId?: string;
      /** The parent's turn that called spawn_agent: provenance for tracing only (the sub-agent's trace metadata). */
      parentTurnId?: string;
    }
  | {
      kind: "message";
      agentId: string;
      name: string;
      text: string;
      model?: "lite" | "standard" | "pro";
      /** The parent's turn that wrote it (send_message): provenance for tracing only. */
      parentTurnId?: string;
    }
  | {
      kind: "notification";
      agentId: string;
      name: string;
      status: "completed" | "failed" | "aborted";
      text: string;
      tookMs: number;
      modelCalls: number;
      toolCalls: number;
    };
type AgentEventPart = { type: "data-agent-event"; data: AgentEventData };

/**
 * The message the user quoted or replied to. Its content is stored at intake: text is null when the message quotes
 * something whose content cannot be found; fromWaka means the quoted message is one Waka sent. reason is a stable code
 * for a quote that could not be read. The text the model sees is rendered by renderUserText in front of the user's own words, the same on replay.
 */
type QuoteData = { text: string | null; messageId?: string; reason?: string; fromWaka?: true };
type QuotePart = { type: "data-quote"; data: QuoteData };

type ToolState = "input-streaming" | "input-available" | "output-available" | "output-error";
/** tool-<tool name>. output is the raw execute() result before toModelOutput. */
export type ToolPart = {
  type: `tool-${string}`;
  toolCallId: string;
  state: ToolState;
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

/** Original scheduled reply for recovery after an immediate or delayed WhatsApp rejection. */
type WhatsappScheduledResultPart = {
  type: "data-whatsapp-scheduled-result";
  data: { text: string; messageId?: string; failureNotice?: true };
};

export type MessagePart =
  | TextPart
  | StepStartPart
  | AttachmentPart
  | AttachmentRejectedPart
  | ConnectorCallPart
  | AisaCallPart
  | AisaReportBudgetPart
  | ScheduledTriggerPart
  | WhatsappScheduledResultPart
  | AgentEventPart
  | QuotePart
  | ToolPart;

/**
 * Model-facing reply tools use snake_case names. post_message is Chat SDK createChatTools' postMessage under a new
 * key. send_file belongs to the agent.
 * Store parts as tool-<name>.
 */
export const POST_MESSAGE_TOOL = "post_message";
export const SEND_FILE_TOOL = "send_file";
/**
 * Chat SDK createChatTools' addReaction under its model-facing name.
 * successfulSends and replay delivery notices exclude reactions, but attempting one still suppresses the
 * final-text fallback.
 */
export const ADD_REACTION_TOOL = "add_reaction";

export function isToolPart(part: unknown): part is ToolPart {
  const record = asRecord(part);
  return typeof record?.type === "string" && record.type.startsWith("tool-") && typeof record.toolCallId === "string";
}

export function toolNameOf(part: ToolPart): string {
  return part.type.slice("tool-".length);
}

export function readParts(value: unknown): MessagePart[] {
  if (!Array.isArray(value)) return [];
  return value.filter((part): part is MessagePart => typeof asRecord(part)?.type === "string");
}

/** Messages sent to the user include text and files. Exclude reactions. */
export function isSendTool(name: string): boolean {
  return name === POST_MESSAGE_TOOL || name === SEND_FILE_TOOL;
}

export function scheduledTriggerOf(parts: readonly MessagePart[]): ScheduledTriggerData | null {
  for (const part of parts) if (part.type === "data-scheduled-trigger") return part.data;
  return null;
}

export function connectorCallsOf(parts: readonly MessagePart[]): ConnectorCallData[] {
  return parts.flatMap((part) => (part.type === "data-connector-call" ? [part.data] : []));
}

// ---- Storage limits ----

/** Maximum serialized size of each tool input, output and errorText. Match the replay limit because nothing reads more. */
const TOOL_VALUE_STORE_BYTES = 2 * 1024;
/** Maximum post_message body length in code points. The tool rejects longer replies so storage and replay can retain the full text. */
const REPLY_TEXT_MAX_CHARS = 4000;
/** Maximum total size of parts in one row. */
const ROW_STORE_BYTES = 512 * 1024;
/** Treat base64-like strings or data URLs above this length as binary and omit their contents. */
const BINARY_STRING_BYTES = 256;

const DATA_URL = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)?(;[a-z0-9=.+-]+)*;base64,/i;
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * Strip binary data regardless of field name. Replace Uint8Array values, data URLs and base64-like strings over
 * 256 bytes with { omitted: "binary", bytes, mediaType? }.
 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** jsonb cannot store null characters or lone surrogates. Clean every string before writing it to parts. */
function wellFormed(text: string): string {
  return text.replace(/\u0000/g, "").replace(LONE_SURROGATE, "\uFFFD");
}

/** Deep-copy the value and sanitize every string for jsonb. */
function sanitizeDeep(value: unknown, depth = 0): unknown {
  if (depth > 40) return null;
  if (typeof value === "string") return wellFormed(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeDeep(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (child === undefined || typeof child === "function") continue;
      out[wellFormed(key)] = sanitizeDeep(child, depth + 1);
    }
    return out;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  return value;
}

function stripBinary(value: unknown, depth = 0): unknown {
  if (depth > 32) return null;
  if (value instanceof Uint8Array) return { omitted: "binary", bytes: value.byteLength };
  if (value instanceof ArrayBuffer) return { omitted: "binary", bytes: value.byteLength };
  if (typeof value === "string") {
    if (value.length <= BINARY_STRING_BYTES) return value;
    const dataUrl = DATA_URL.exec(value);
    if (dataUrl) {
      const body = value.slice(dataUrl[0].length);
      return { omitted: "binary", bytes: Math.floor((body.length * 3) / 4), ...(dataUrl[1] ? { mediaType: dataUrl[1] } : {}) };
    }
    const compact = value.replace(/\s+/g, "");
    if (compact.length > BINARY_STRING_BYTES && BASE64.test(compact) && /[0-9]/.test(compact) && /[A-Z]/.test(compact)) {
      return { omitted: "binary", bytes: Math.floor((compact.length * 3) / 4) };
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => stripBinary(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (child === undefined || typeof child === "function") continue;
      out[key] = stripBinary(child, depth + 1);
    }
    return out;
  }
  if (typeof value === "bigint") return value.toString();
  return value;
}

/** If the serialized value exceeds limit, replace it with a truncation notice and a text prefix. */
function capValue(value: unknown, limit = TOOL_VALUE_STORE_BYTES): unknown {
  let text: string;
  try {
    text = typeof value === "string" ? value : (JSON.stringify(value) ?? "null");
  } catch {
    return { omitted: "unserializable" };
  }
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes <= limit) return value;
  return { truncated: true, originalBytes: bytes, preview: cutUtf8(text, Math.max(0, limit - 128)) };
}

function cutUtf8(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (Buffer.byteLength(chars.slice(0, mid).join(""), "utf8") <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join("");
}

/**
 * Redact tool input, output and errors, remove binary data and cap each at 2 KB for storage.
 * Keep post_message input in full so replay preserves what the user saw. The tool already limits it to 4,000 code
 * points.
 */
function boundToolPart(part: ToolPart): ToolPart {
  const out: ToolPart = { type: part.type, toolCallId: part.toolCallId, state: part.state };
  const reply = toolNameOf(part) === POST_MESSAGE_TOOL;
  if (part.input !== undefined) {
    const input = stripBinary(redactValue(part.input));
    out.input = reply ? capReplyInput(input) : capValue(input);
  }
  if (part.output !== undefined) out.output = capValue(stripBinary(redactValue(part.output)));
  if (part.errorText !== undefined) out.errorText = cutUtf8(redactSensitiveText(part.errorText), TOOL_VALUE_STORE_BYTES);
  return out;
}

function capReplyInput(input: unknown): unknown {
  const record = asRecord(input);
  const text = replyTextOf(input);
  if (!record || text === null) return capValue(input);
  const capped = Array.from(text).slice(0, REPLY_TEXT_MAX_CHARS).join("");
  if (record.message === undefined && typeof record.text === "string") {
    return { ...record, text: capped };
  }
  return { ...record, message: capped };
}

/** post_message body from a string, { markdown }, { raw }, or web/telegram { text } input. */
export function replyTextOf(input: unknown): string | null {
  const record = asRecord(input);
  const message = record?.message;
  if (typeof message === "string") return message;
  const nested = asRecord(message);
  if (typeof nested?.markdown === "string") return nested.markdown;
  if (typeof nested?.raw === "string") return nested.raw;
  if (typeof record?.text === "string") return record.text;
  return null;
}

/**
 * Cap stored parts at 512 KB per row. Replace tool outputs with truncation notices, oldest first, until the row
 * fits.
 * This bounds write amplification and TOAST rewrites. Text and attachments already have their own limits.
 */
export function boundRow(parts: readonly MessagePart[], limit = ROW_STORE_BYTES): MessagePart[] {
  const out = parts.map((part) => sanitizeDeep(isToolPart(part) ? boundToolPart(part) : part) as MessagePart);
  let size = Buffer.byteLength(JSON.stringify(out), "utf8");
  for (let index = 0; index < out.length && size > limit; index += 1) {
    const part = out[index];
    if (!part || !isToolPart(part) || part.output === undefined) continue;
    const before = Buffer.byteLength(JSON.stringify(part.output), "utf8");
    part.output = { truncated: true, originalBytes: before, reason: "row_limit" };
    size -= before - Buffer.byteLength(JSON.stringify(part.output), "utf8");
  }
  return out;
}

// ---- Redaction before storage ----

const SENSITIVE_KEY = /token|secret|password|api[_-]?key|authorization|cookie/i;

/** Redact complete values before serialization so nested objects, escaped quotes and multiword values do not leak suffixes. */
function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 32) return null;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (value && typeof value === "object" && !(value instanceof Uint8Array)) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? "[redacted]" : redactValue(child, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return redactSensitiveText(value);
  return value;
}

function redactSensitiveText(text: string): string {
  const trimmed = text.trim();
  if ((trimmed.startsWith("{") || trimmed.startsWith("[")) && trimmed.length < 1_000_000) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object") return JSON.stringify(redactValue(parsed));
    } catch {
      // Redact non-JSON input as plain text.
    }
  }
  return redactBearer(redactAssignments(text));
}

function redactBearer(text: string): string {
  return text.replace(/bearer\s+(?:"(?:\\.|[^"\\])*"|[^\n,"}]+)/gi, "bearer [redacted]");
}

function redactAssignments(text: string): string {
  const re = /(["']?(?:token|secret|password|api[_-]?key)["']?\s*[:=]\s*)/gi;
  let out = "";
  let last = 0;
  for (const match of text.matchAll(re)) {
    const start = match.index ?? 0;
    if (start < last) continue;
    const prefix = match[1] ?? "";
    const valueStart = start + prefix.length;
    const end = endOfSensitiveValue(text, valueStart);
    out += text.slice(last, start);
    out += prefix;
    out += "[redacted]";
    last = end;
  }
  return out + text.slice(last);
}

function endOfSensitiveValue(text: string, start: number): number {
  const quote = text[start];
  if (quote === '"' || quote === "'") {
    let index = start + 1;
    while (index < text.length) {
      if (text[index] === "\\") {
        index += 2;
        continue;
      }
      if (text[index] === quote) return index + 1;
      index += 1;
    }
    return text.length;
  }
  let index = start;
  while (index < text.length && text[index] !== "," && text[index] !== "}" && text[index] !== "]" && text[index] !== "\n") {
    index += 1;
  }
  return index;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
