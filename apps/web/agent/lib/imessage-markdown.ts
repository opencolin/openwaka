const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})/;
const EXPANDABLE_SCHEME_RE = /^(?:https?:\/\/|mailto:)/i;

function findClosingBackticks(text: string, start: number, tickLen: number): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === "\n") {
      let j = i + 1;
      while (j < text.length && (text[j] === " " || text[j] === "\t" || text[j] === "\r")) j += 1;
      if (text[j] === "\n") return -1;
    }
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

type ParsedLink = {
  label: string;
  url: string;
  end: number;
};

function parseInlineLink(text: string, openBracket: number): ParsedLink | null {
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
    if (ch === "\n" && text[i + 1] === "\n") return null;
    if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth -= 1;
    i += 1;
  }
  if (bracketDepth !== 0 || text[i] !== "(") return null;

  const label = text.slice(openBracket + 1, i - 1);
  i += 1;
  while (i < text.length && (text[i] === " " || text[i] === "\t")) i += 1;
  if (i >= text.length) return null;

  let url = "";
  if (text[i] === "<") {
    const urlStart = i + 1;
    i = urlStart;
    while (i < text.length && text[i] !== ">" && text[i] !== "\n") {
      if (text[i] === "\\" && i + 1 < text.length) {
        i += 2;
        continue;
      }
      i += 1;
    }
    if (text[i] !== ">") return null;
    url = text.slice(urlStart, i);
    i += 1;
  } else {
    const urlStart = i;
    let parenDepth = 0;
    while (i < text.length) {
      const ch = text[i]!;
      if (ch === "\\" && i + 1 < text.length) {
        i += 2;
        continue;
      }
      if (ch === "(") {
        parenDepth += 1;
      } else if (ch === ")") {
        if (parenDepth === 0) break;
        parenDepth -= 1;
      } else if (ch === " " || ch === "\t" || ch === "\n") {
        break;
      }
      i += 1;
    }
    url = text.slice(urlStart, i);
  }

  while (i < text.length && (text[i] === " " || text[i] === "\t")) i += 1;
  if (i < text.length && (text[i] === "\"" || text[i] === "'" || text[i] === "(")) {
    const closeChar = text[i] === "(" ? ")" : text[i]!;
    i += 1;
    while (i < text.length && text[i] !== closeChar && text[i] !== "\n") {
      if (text[i] === "\\" && i + 1 < text.length) {
        i += 2;
        continue;
      }
      i += 1;
    }
    if (text[i] !== closeChar) return null;
    i += 1;
    while (i < text.length && (text[i] === " " || text[i] === "\t")) i += 1;
  }
  if (text[i] !== ")") return null;
  if (!url || !EXPANDABLE_SCHEME_RE.test(url)) return null;

  return { label, url, end: i + 1 };
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let j = index - 1; j >= 0 && text[j] === "\\"; j -= 1) slashes += 1;
  return slashes % 2 === 1;
}

function formatExpandedLink(label: string, url: string, insideParens: boolean): string {
  const displayUrl = (/^mailto:/i.test(url) ? url.slice("mailto:".length) : url).replace(/\s/g, encodeURIComponent);
  const plainLabel = label.replace(/[*_~`]/g, "").trim();
  if (!plainLabel) return displayUrl;
  if (plainLabel === displayUrl) return label;
  const bareUrl = displayUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "").toLowerCase();
  const bareLabel = plainLabel.replace(/^https?:\/\//i, "").replace(/\/$/, "").toLowerCase();
  if (bareUrl === bareLabel) return displayUrl;
  if (insideParens && plainLabel.toLowerCase() === "link") return displayUrl;
  return `${label} (${displayUrl})`;
}

/**
 * Expands Markdown links (`[label](https://...)`) so URLs remain visible and clickable
 * in iMessage. Apple Messages only auto-linkifies raw URLs, and `@linqapp/chat-sdk-adapter`
 * drops `link.url` when converting Markdown AST to decorated text.
 */
export function expandImessageMarkdownLinks(markdown: string): string {
  if (!markdown || !markdown.includes("[")) return markdown;

  const out: string[] = [];
  let i = 0;

  while (i < markdown.length) {
    const atLineStart = i === 0 || markdown[i - 1] === "\n";
    if (atLineStart) {
      const fenceMatch = FENCE_OPEN_RE.exec(markdown.slice(i));
      if (fenceMatch) {
        const fence = fenceMatch[1]!;
        const lineEndIdx = markdown.indexOf("\n", i);
        const firstLine = markdown.slice(i, lineEndIdx === -1 ? markdown.length : lineEndIdx);
        const info = firstLine.slice(fenceMatch[0].length);
        if (!(fence[0] === "`" && info.includes("`"))) {
          const end = findFenceEnd(markdown, i, fence[0]!, fence.length);
          out.push(markdown.slice(i, end));
          i = end;
          continue;
        }
      }
    }

    const ch = markdown[i]!;

    if (ch === "`" && !isEscaped(markdown, i)) {
      let run = 0;
      while (i + run < markdown.length && markdown[i + run] === "`") run += 1;
      const close = findClosingBackticks(markdown, i + run, run);
      if (close !== -1) {
        out.push(markdown.slice(i, close));
        i = close;
        continue;
      }
      out.push(markdown.slice(i, i + run));
      i += run;
      continue;
    }

    if (ch === "[" && !isEscaped(markdown, i) && !(i > 0 && markdown[i - 1] === "!" && !isEscaped(markdown, i - 1))) {
      const parsed = parseInlineLink(markdown, i);
      if (parsed) {
        const insideParens = i > 0 && markdown[i - 1] === "(" && markdown[parsed.end] === ")";
        out.push(formatExpandedLink(parsed.label, parsed.url, insideParens));
        i = parsed.end;
        continue;
      }
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}
