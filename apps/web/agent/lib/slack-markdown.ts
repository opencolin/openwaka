import type { SlackContact } from "./team-directory";

const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})/;
const REF_LINK_DEF_RE = /^[ ]{0,3}\[[^\]]+\]:[ \t]*(?:<[^\s>]+>|[^\s]+)/;
const AUTOLINK_RE = /^<https?:\/\/[^\s<>]+>/i;
const SLACK_ANGLE_PIPE_TAG_RE = /^<(?:@[UW][A-Z0-9]{8,14}|#[CG][A-Z0-9]{8,14}|![a-zA-Z0-9^_.-]+|https?:\/\/[^\s<>|]+)(?:\|[^>\r\n]+)?>/i;
const BARE_SLACK_USER_MENTION_RE = /^@([UW][A-Z0-9]{8,14})(?![A-Za-z0-9_])/;
const MENTION_PREV_DISALLOWED_RE = /[A-Za-z0-9_.\-/<]/;
const BARE_URL_START_RE = /^https?:\/\//i;
const ASCII_WORD_RE = /[A-Za-z0-9_]/;
const URL_STOP_RE = /[\s<>[\]{}"'`|\\^\u2000-\u206F\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
const TRAILING_PUNCT_RE = /[.,;:!?*_~]$/;
const SLACK_MARKDOWN_BLOCK_MAX_CHARS = 12_000;
const SLACK_TABLE_MAX_ROWS = 100;
const SLACK_TABLE_MAX_COLS = 20;
const SLACK_TABLE_MAX_CHARS = 10_000;
const SLACK_MAX_BLOCKS = 50;

export type SlackMentionLookup = ReadonlyArray<readonly [name: string, userId: string | null]>;
type SlackMarkdownOptions = { mentions?: SlackMentionLookup };

export function buildSlackMentionLookup(contacts: readonly Omit<SlackContact, "email">[]): SlackMentionLookup {
  const names = new Map<string, string | null>();
  for (const { slackUserId, slackDisplayName, slackRealName, slackHandle } of contacts) {
    if (!/^[UW][A-Z0-9]+$/.test(slackUserId)) continue;
    for (const value of [slackDisplayName, slackRealName, slackHandle]) {
      if (!value || /[@<>\r\n]/.test(value)) continue;
      const name = value.trim().toLowerCase();
      if (name.length < 2 || /^(channel|here|everyone)$/.test(name)) continue;
      // Keep ambiguous names as blockers so a shorter handle cannot claim the match.
      names.set(name, names.has(name) && names.get(name) !== slackUserId ? null : slackUserId);
    }
  }
  return [...names].sort(([a], [b]) => b.length - a.length);
}

function findClosingBackticks(text: string, start: number, tickLen: number): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run += 1;
      if (run === tickLen) return i + run;
      i += run;
      continue;
    }
    i += 1;
  }
  return -1;
}

function findFenceEnd(text: string, start: number, fenceChar: string, fenceLen: number): number {
  const firstNewline = text.indexOf("\n", start);
  if (firstNewline === -1) return text.length;
  let pos = firstNewline + 1;
  const closeRe = new RegExp(`^[ ]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
  while (pos < text.length) {
    const nextNewline = text.indexOf("\n", pos);
    const lineEnd = nextNewline === -1 ? text.length : nextNewline;
    const line = text.slice(pos, lineEnd).replace(/\r$/, "");
    if (closeRe.test(line)) {
      return nextNewline === -1 ? text.length : nextNewline + 1;
    }
    if (nextNewline === -1) return text.length;
    pos = nextNewline + 1;
  }
  return text.length;
}

function findInlineLinkEnd(text: string, openBracket: number): number {
  let i = openBracket + 1;
  let bracketDepth = 1;
  while (i < text.length && bracketDepth > 0) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run += 1;
      const close = findClosingBackticks(text, i + run, run);
      if (close !== -1) {
        i = close;
        continue;
      }
      i += run;
      continue;
    }
    if (ch === "\n" && text[i + 1] === "\n") return -1;
    if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth -= 1;
    i += 1;
  }
  if (bracketDepth !== 0 || text[i] !== "(") return -1;

  i += 1;
  while (i < text.length && (text[i] === " " || text[i] === "\t")) i += 1;
  if (i >= text.length) return -1;

  if (text[i] === "<") {
    i += 1;
    while (i < text.length && text[i] !== ">" && text[i] !== "\n") {
      if (text[i] === "\\" && i + 1 < text.length) {
        i += 2;
        continue;
      }
      i += 1;
    }
    if (text[i] !== ">") return -1;
    i += 1;
  } else {
    let parenDepth = 0;
    while (i < text.length) {
      const ch = text[i]!;
      if (ch === "\\" && i + 1 < text.length) {
        i += 2;
        continue;
      }
      if (ch === "\n" && text[i + 1] === "\n") return -1;
      if (ch === " " || ch === "\t" || ch === "\n") break;
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") {
        if (parenDepth === 0) return i + 1;
        parenDepth -= 1;
      }
      i += 1;
    }
  }

  // Optional title before closing `)`.
  let parenDepth = 0;
  let quote: string | null = null;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "\n" && text[i + 1] === "\n") return -1;
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      parenDepth += 1;
    } else if (ch === ")") {
      if (parenDepth === 0) return i + 1;
      parenDepth -= 1;
    }
    i += 1;
  }
  return -1;
}

function scanBareUrl(text: string, start: number): string | null {
  let end = start;
  while (end < text.length && !URL_STOP_RE.test(text[end]!)) end += 1;
  let candidate = text.slice(start, end);

  let changed = true;
  while (changed && candidate.length > 0) {
    changed = false;
    while (TRAILING_PUNCT_RE.test(candidate)) {
      candidate = candidate.slice(0, -1);
      changed = true;
    }
    while (candidate.endsWith(")")) {
      let openCount = 0;
      let closeCount = 0;
      for (const ch of candidate) {
        if (ch === "(") openCount += 1;
        else if (ch === ")") closeCount += 1;
      }
      if (closeCount > openCount) {
        candidate = candidate.slice(0, -1);
        changed = true;
      } else {
        break;
      }
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname.includes(".") && parsed.hostname !== "localhost") return null;
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Prepare Markdown before sending to Slack `markdown_text` / `markdown` blocks:
 * 1. Wrap bare `http(s)://` URLs in standard Markdown links (`[url](url)`) so
 *    URLs touching CJK punctuation stay clickable.
 * 2. Wrap bare Slack user IDs and, when supplied, unambiguous workspace names.
 */
export function linkifySlackMarkdown(markdown: string, { mentions }: SlackMarkdownOptions = {}): string {
  const hasMention = mentions?.length ? markdown.includes("@") : /@[UW][A-Z0-9]{8,14}/.test(markdown);
  if (!hasMention && !/https?:\/\//i.test(markdown)) return markdown;

  const out: string[] = [];
  let i = 0;

  while (i < markdown.length) {
    const atLineStart = i === 0 || markdown[i - 1] === "\n";

    if (atLineStart) {
      const rest = markdown.slice(i);
      const fenceMatch = FENCE_OPEN_RE.exec(rest);
      if (fenceMatch) {
        const fence = fenceMatch[1]!;
        const lineEndIdx = markdown.indexOf("\n", i);
        const firstLine = markdown.slice(i, lineEndIdx === -1 ? markdown.length : lineEndIdx);
        const info = firstLine.slice(fenceMatch[0].length);
        // CommonMark forbids backticks in a backtick fence info string.
        if (fence[0] !== "`" || !info.includes("`")) {
          const end = findFenceEnd(markdown, i, fence[0]!, fence.length);
          out.push(markdown.slice(i, end));
          i = end;
          continue;
        }
      }

      const refMatch = REF_LINK_DEF_RE.exec(rest);
      if (refMatch) {
        out.push(refMatch[0]);
        i += refMatch[0].length;
        continue;
      }
    }

    const ch = markdown[i]!;

    if (ch === "`") {
      let run = 0;
      while (i + run < markdown.length && markdown[i + run] === "`") run += 1;
      const close = findClosingBackticks(markdown, i + run, run);
      if (close !== -1) {
        out.push(markdown.slice(i, close));
        i = close;
      } else {
        out.push(markdown.slice(i, i + run));
        i += run;
      }
      continue;
    }

    if (ch === "[") {
      const linkEnd = findInlineLinkEnd(markdown, i);
      if (linkEnd !== -1) {
        out.push(markdown.slice(i, linkEnd));
        i = linkEnd;
        continue;
      }
      out.push(ch);
      i += 1;
      continue;
    }

    if (ch === "<") {
      const rest = markdown.slice(i);
      const autoMatch = AUTOLINK_RE.exec(rest) ?? SLACK_ANGLE_PIPE_TAG_RE.exec(rest);
      if (autoMatch) {
        out.push(autoMatch[0]);
        i += autoMatch[0].length;
        continue;
      }
      out.push(ch);
      i += 1;
      continue;
    }

    if (ch === "@" && (i === 0 || !MENTION_PREV_DISALLOWED_RE.test(markdown[i - 1]!))) {
      const mentionMatch = BARE_SLACK_USER_MENTION_RE.exec(markdown.slice(i));
      if (mentionMatch && /\d/.test(mentionMatch[1]!)) {
        out.push(`<@${mentionMatch[1]}>`);
        i += mentionMatch[0].length;
        continue;
      }
      if (mentions?.length) {
        const start = i + 1;
        const prefix = markdown.slice(start, start + mentions[0][0].length).toLowerCase();
        const match = mentions.find(([name]) => prefix.startsWith(name));
        if (match) {
          const [name, userId] = match;
          const end = start + name.length;
          // A partial longer name (e.g. "@Maya Linx") must not fall back to "@Maya".
          if (userId && markdown.slice(start, end).toLowerCase() === name &&
              !/^(?:[A-Za-z0-9_@]|\.[A-Za-z0-9_])/.test(markdown.slice(end))) {
            out.push(`<@${userId}>`);
            i = end;
            continue;
          }
        }
      }
    }

    if (
      (ch === "h" || ch === "H") &&
      BARE_URL_START_RE.test(markdown.slice(i)) &&
      (i === 0 || !ASCII_WORD_RE.test(markdown[i - 1]!))
    ) {
      const url = scanBareUrl(markdown, i);
      if (url) {
        const destination = url.replace(/\(/g, "%28").replace(/\)/g, "%29");
        out.push(`[${url}](${destination})`);
        i += url.length;
        continue;
      }
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

const SLACK_USER_TAG_RE = /^<@([UW][A-Z0-9]{8,14})(?:\|[^>\r\n]+)?>/;
const SLACK_LINK_TAG_RE = /^<(https?:\/\/[^\s<>|]+)(?:\|([^>\r\n]+))?>/i;

export function slackMarkdownChunks(markdown: string, options?: SlackMarkdownOptions) {
  let text = linkifySlackMarkdown(markdown, options);
  const parts: string[] = [];
  const limit = SLACK_MARKDOWN_BLOCK_MAX_CHARS;
  while (text.length > limit) {
    let end = text.lastIndexOf("\n", limit - 1) + 1;
    if (end < limit / 2) end = text.lastIndexOf(" ", limit - 1) + 1;
    if (end < limit / 2) end = /[\uD800-\uDBFF]/.test(text[limit - 1]) ? limit - 1 : limit;
    // A hard cut or a space in a display name can split a user tag.
    const start = text.lastIndexOf("<@", end - 1);
    if (start > 0) {
      const tag = SLACK_USER_TAG_RE.exec(text.slice(start));
      if (tag && start + tag[0].length > end) end = start;
    }
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  if (text) parts.push(text);
  return parts;
}

type TableAlign = "left" | "center" | "right";
type ParsedTable = {
  startLine: number;
  endLine: number;
  alignments: TableAlign[];
  rows: string[][];
};

type SlackRichTextElement =
  | { type: "text"; text: string; style?: { code?: boolean } }
  | { type: "user"; user_id: string }
  | { type: "link"; url: string; text?: string };

type SlackTableCell =
  | { type: "raw_text"; text: string }
  | { type: "rich_text"; elements: [{ type: "rich_text_section"; elements: SlackRichTextElement[] }] };

function splitTableRow(line: string): string[] | null {
  if (!line.includes("|")) return null;
  let trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < trimmed.length && trimmed[i + run] === "`") run += 1;
      const close = findClosingBackticks(trimmed, i + run, run);
      if (close !== -1) {
        current += trimmed.slice(i, close);
        i = close - 1;
        continue;
      }
      current += trimmed.slice(i, i + run);
      i += run - 1;
      continue;
    }
    if (ch === "<") {
      const tagMatch = SLACK_ANGLE_PIPE_TAG_RE.exec(trimmed.slice(i));
      if (tagMatch) {
        current += tagMatch[0];
        i += tagMatch[0].length - 1;
        continue;
      }
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells.length >= 2 ? cells : null;
}

function parseTableDelimiter(line: string, expectedCols: number): TableAlign[] | null {
  const cells = splitTableRow(line);
  if (!cells || cells.length !== expectedCols) return null;
  const alignments: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(":") && cell.endsWith(":")) alignments.push("center");
    else if (cell.endsWith(":")) alignments.push("right");
    else alignments.push("left");
  }
  return alignments;
}

function stripSimpleMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/\s+/g, " ");
}

function formatTableCellText(cell: string): string {
  const cleaned = stripSimpleMarkdown(
    cell.replace(/\[([^\]]+)\]\((?:<[^>]+>|[^)\s]+)\)/g, "$1"),
  ).trim();
  return cleaned || "—";
}

function parseHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname.includes(".") && parsed.hostname !== "localhost") return null;
    return raw;
  } catch {
    return null;
  }
}

function parseInlineMarkdownLink(text: string, openBracket: number): { end: number; label: string; url: string } | null {
  const end = findInlineLinkEnd(text, openBracket);
  if (end === -1) return null;

  let i = openBracket + 1;
  let depth = 1;
  while (i < end && depth > 0) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < end) {
      i += 2;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") depth -= 1;
    i += 1;
  }
  const label = text.slice(openBracket + 1, i - 1);
  let destStart = i + 1; // skip '('
  while (destStart < end - 1 && (text[destStart] === " " || text[destStart] === "\t")) destStart += 1;
  let rawUrl: string;
  if (text[destStart] === "<") {
    const closeAngle = text.indexOf(">", destStart + 1);
    if (closeAngle === -1 || closeAngle >= end) return null;
    rawUrl = text.slice(destStart + 1, closeAngle);
  } else {
    let destEnd = destStart;
    let parenDepth = 0;
    while (destEnd < end - 1) {
      const ch = text[destEnd]!;
      if (ch === " " || ch === "\t" || ch === "\n") break;
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") {
        if (parenDepth === 0) break;
        parenDepth -= 1;
      }
      destEnd += 1;
    }
    rawUrl = text.slice(destStart, destEnd);
  }
  const url = parseHttpUrl(rawUrl);
  if (!url) return null;
  return { end, label, url };
}

// Eve renders approval controls synchronously in a mrkdwn section. Escape user text before
// introducing Slack link syntax, so previews cannot ping users or broadcast to a channel.
export function slackPreviewMrkdwn(markdown: string) {
  const escaped = markdown.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let result = "";
  for (let i = 0; i < escaped.length;) {
    if (escaped[i] === "[") {
      const link = parseInlineMarkdownLink(escaped, i);
      if (link && !link.url.includes("|") && !link.label.includes("|")) {
        result += `<${link.url}|${link.label}>`;
        i = link.end;
        continue;
      }
    }
    result += escaped[i++];
  }
  return result.replace(/```[\s\S]*?```|`[^`\n]*`|\*\*([^*\n]+)\*\*|^([ \t]*)[-*+] /gm,
    (token, bold, indent) => bold ? `*${bold}*` : indent !== undefined ? indent + "• " : token);
}

function buildRichTextTableCell(cell: string): { cell: SlackTableCell; chars: number } | null {
  if (!/<@[UW][A-Z0-9]{8,14}/i.test(cell) && !cell.includes("](") && !/<https?:\/\//i.test(cell)) {
    return null;
  }

  const elements: SlackRichTextElement[] = [];
  let plainBuf = "";
  let hasRichToken = false;

  const flushPlain = () => {
    if (!plainBuf) return;
    const cleaned = stripSimpleMarkdown(plainBuf);
    plainBuf = "";
    if (!cleaned) return;
    const prev = elements[elements.length - 1];
    if (prev && prev.type === "text" && !prev.style) {
      prev.text += cleaned;
    } else {
      elements.push({ type: "text", text: cleaned });
    }
  };

  let i = 0;
  while (i < cell.length) {
    const ch = cell[i]!;
    if (ch === "`") {
      let run = 0;
      while (i + run < cell.length && cell[i + run] === "`") run += 1;
      const close = findClosingBackticks(cell, i + run, run);
      if (close !== -1) {
        const inner = cell.slice(i + run, close - run);
        flushPlain();
        if (inner) {
          elements.push({ type: "text", text: inner, style: { code: true } });
        }
        i = close;
        continue;
      }
      plainBuf += cell.slice(i, i + run);
      i += run;
      continue;
    }

    if (ch === "<") {
      const rest = cell.slice(i);
      const userMatch = SLACK_USER_TAG_RE.exec(rest);
      if (userMatch) {
        flushPlain();
        elements.push({ type: "user", user_id: userMatch[1]! });
        hasRichToken = true;
        i += userMatch[0].length;
        continue;
      }
      const linkMatch = SLACK_LINK_TAG_RE.exec(rest);
      if (linkMatch) {
        const url = parseHttpUrl(linkMatch[1]!);
        if (url) {
          flushPlain();
          const label = linkMatch[2]?.trim();
          elements.push(label ? { type: "link", url, text: label } : { type: "link", url });
          hasRichToken = true;
          i += linkMatch[0].length;
          continue;
        }
      }
    }

    if (ch === "[") {
      const link = parseInlineMarkdownLink(cell, i);
      if (link) {
        flushPlain();
        const label = stripSimpleMarkdown(link.label).trim();
        elements.push(label ? { type: "link", url: link.url, text: label } : { type: "link", url: link.url });
        hasRichToken = true;
        i = link.end;
        continue;
      }
    }

    plainBuf += ch;
    i += 1;
  }
  flushPlain();

  if (!hasRichToken) return null;

  // Trim outer whitespace on boundary plain-text elements and drop empty runs.
  while (elements.length > 0 && elements[0]!.type === "text" && !elements[0]!.style) {
    elements[0]!.text = elements[0]!.text.replace(/^\s+/, "");
    if (!elements[0]!.text) elements.shift();
    else break;
  }
  while (elements.length > 0) {
    const last = elements[elements.length - 1]!;
    if (last.type === "text" && !last.style) {
      last.text = last.text.replace(/\s+$/, "");
      if (!last.text) elements.pop();
      else break;
    } else {
      break;
    }
  }
  if (elements.length === 0) return null;

  let chars = 0;
  for (const el of elements) {
    if (el.type === "text") chars += el.text.length;
    else if (el.type === "user") chars += el.user_id.length + 2;
    else chars += (el.text ?? el.url).length;
  }

  return {
    cell: {
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements }],
    },
    chars,
  };
}

function findMarkdownTables(lines: string[]): { tables: ParsedTable[]; hasMalformed: boolean } {
  const tables: ParsedTable[] = [];
  let hasMalformed = false;
  let i = 0;
  while (i < lines.length) {
    const fenceMatch = FENCE_OPEN_RE.exec(lines[i]!);
    if (fenceMatch) {
      const fence = fenceMatch[1]!;
      const info = lines[i]!.slice(fenceMatch[0].length);
      if (fence[0] !== "`" || !info.includes("`")) {
        const closeRe = new RegExp(`^[ ]{0,3}${fence[0]}{${fence.length},}[ \\t]*$`);
        i += 1;
        while (i < lines.length && !closeRe.test(lines[i]!)) i += 1;
        i += 1;
        continue;
      }
    }

    if (i + 2 < lines.length) {
      const header = splitTableRow(lines[i]!);
      if (header && header.length >= 2 && header.length <= SLACK_TABLE_MAX_COLS) {
        const alignments = parseTableDelimiter(lines[i + 1]!, header.length);
        if (alignments) {
          const rows: string[][] = [header];
          let j = i + 2;
          let malformed = false;
          while (j < lines.length) {
            const nextLine = lines[j]!;
            if (!nextLine.trim() || FENCE_OPEN_RE.test(nextLine)) break;
            const bodyRow = splitTableRow(nextLine);
            if (!bodyRow || bodyRow.length !== header.length) {
              if (nextLine.includes("|")) {
                malformed = true;
                while (j < lines.length && lines[j]!.trim() && !FENCE_OPEN_RE.test(lines[j]!)) j += 1;
              }
              break;
            }
            rows.push(bodyRow);
            j += 1;
          }
          if (malformed) {
            hasMalformed = true;
            i = j;
            continue;
          }
          if (rows.length >= 2) {
            tables.push({ startLine: i, endLine: j, alignments, rows });
            i = j;
            continue;
          }
        }
      }
    }
    i += 1;
  }
  return { tables, hasMalformed };
}

export type SlackReplyBlocksPayload = {
  blocks: Record<string, unknown>[];
  markdown: string;
};

/**
 * Build a Slack Block Kit reply when the normalized Markdown contains a single
 * compact GFM table, pairing `markdown` blocks with a native Slack `table` block.
 * Returns `null` when no table is present, a table is malformed, or Slack's
 * block/table limits are exceeded, so callers fall back to plain `markdown_text`.
 */
export function buildSlackReplyPayload(markdown: string, options?: SlackMarkdownOptions): SlackReplyBlocksPayload | null {
  const normalized = linkifySlackMarkdown(markdown, options);
  if (!normalized || !normalized.includes("|")) return null;

  const lines = normalized.replace(/\r\n/g, "\n").split("\n");
  const { tables, hasMalformed } = findMarkdownTables(lines);
  if (hasMalformed || tables.length !== 1) return null;

  const table = tables[0]!;
  if (table.rows.length > SLACK_TABLE_MAX_ROWS) return null;

  let totalTableChars = 0;
  const slackRows: SlackTableCell[][] = table.rows.map((row, rowIndex) =>
    row.map((cell) => {
      if (rowIndex > 0) {
        const rich = buildRichTextTableCell(cell);
        if (rich) {
          totalTableChars += rich.chars;
          return rich.cell;
        }
      }
      const text = formatTableCellText(cell);
      totalTableChars += text.length;
      return { type: "raw_text", text };
    }),
  );
  if (totalTableChars > SLACK_TABLE_MAX_CHARS) return null;

  const blocks: Record<string, unknown>[] = [];
  const before = lines.slice(0, table.startLine).join("\n").trim();
  const after = lines.slice(table.endLine).join("\n").trim();

  if (before.length + after.length > SLACK_MARKDOWN_BLOCK_MAX_CHARS) return null;
  if (before) {
    blocks.push({ type: "markdown", text: before });
  }
  blocks.push({
    type: "table",
    column_settings: table.alignments.map((align) => ({ align, is_wrapped: true })),
    rows: slackRows,
  });
  if (after) {
    blocks.push({ type: "markdown", text: after });
  }

  if (blocks.length > SLACK_MAX_BLOCKS) return null;
  return { blocks, markdown: normalized };
}
