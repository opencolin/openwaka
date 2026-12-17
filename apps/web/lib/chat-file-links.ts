import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { chatFileLink, chatMediaLink, isChatDocLink } from "./chat-media";

/** A Waka Doc or a sent file that a reply links, as web chat lists it under the reply and in the conversation's file list. */
export type ChatFileRef =
  | { kind: "doc"; href: string; title: string }
  | { kind: "file"; href: string; filename: string; ext: string };

type MdNode = { type: string; url?: string; value?: string; children?: MdNode[] };

const parser = unified().use(remarkParse).use(remarkGfm);

function textOf(node: MdNode): string {
  return node.value ?? node.children?.map(textOf).join("") ?? "";
}

/**
 * Whether a link is a Doc or a sent file that web chat shows as a card. Images and videos are not: they show inline.
 * The decision the inline link and the card make together, so a link gets an icon exactly when it gets a card.
 */
export function chatFileRef(href: string, label: string, docsOrigin: string | null, currentOrigin?: string): ChatFileRef | null {
  if (isChatDocLink(href, currentOrigin, docsOrigin)) return { kind: "doc", href, title: label.trim() || href };
  const file = chatFileLink(href, currentOrigin);
  if (!file || chatMediaLink(href, currentOrigin)) return null;
  return { kind: "file", href, filename: file.filename, ext: file.ext };
}

/** One key per Doc or file, so the same one linked twice, or once relative and once absolute, counts once. */
function refKey(ref: ChatFileRef, currentOrigin?: string): string {
  const base = currentOrigin ?? (typeof window !== "undefined" ? window.location.origin : "https://waka.invalid");
  const url = URL.parse(ref.href.trim(), base);
  return url ? `${url.origin}${url.pathname.replace(/\/$/, "")}${url.search}` : ref.href.trim();
}

/**
 * The Docs and files a reply links, in the order they first appear, each once. Links inside code are not links, so
 * they are not counted.
 */
export function chatFileRefs(markdown: string, docsOrigin: string | null, currentOrigin?: string): ChatFileRef[] {
  if (!markdown.includes("/")) return [];
  const refs: ChatFileRef[] = [];
  const seen = new Set<string>();
  const visit = (node: MdNode) => {
    if (node.type === "link" && node.url) {
      const ref = chatFileRef(node.url, textOf(node), docsOrigin, currentOrigin);
      const key = ref && refKey(ref, currentOrigin);
      if (ref && key && !seen.has(key)) {
        seen.add(key);
        refs.push(ref);
      }
      return;
    }
    node.children?.forEach(visit);
  };
  visit(parser.parse(markdown) as MdNode);
  return refs;
}

/** Every Doc and file Waka linked in a conversation, newest reply first, each once. */
export function conversationFileRefs(replies: string[], docsOrigin: string | null, currentOrigin?: string): ChatFileRef[] {
  const refs: ChatFileRef[] = [];
  const seen = new Set<string>();
  for (const reply of [...replies].reverse()) {
    for (const ref of chatFileRefs(reply, docsOrigin, currentOrigin)) {
      const key = refKey(ref, currentOrigin);
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push(ref);
    }
  }
  return refs;
}
