"use client";

import { ArrowUpRight, Check, Copy, Download, File, Files, FileArchive, FileCode, FileSpreadsheet, FileText, Presentation, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { WakaDocIcon } from "@/components/waka-doc-icon";
import type { ChatFileRef } from "@/lib/chat-file-links";
import { DICTIONARY, useOptionalLocale, type TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Copy for parts of a reply, which also render outside the console's locale provider (tests, shared pages). */
function useReplyCopy() {
  const locale = useOptionalLocale();
  const dict: Record<string, string> = DICTIONARY[locale] ?? DICTIONARY.en;
  return (key: TranslationKey, values: Record<string, string> = {}) =>
    Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), dict[key] ?? DICTIONARY.en[key]);
}

type FileKind = { label?: string; labelKey?: TranslationKey; tone: string; Icon: LucideIcon };

const SHEET: FileKind = { tone: "bg-success/10 text-success", Icon: FileSpreadsheet };
const FILE_KINDS: Record<string, FileKind> = {
  csv: { ...SHEET, label: "CSV" },
  tsv: { ...SHEET, label: "TSV" },
  xlsx: { ...SHEET, label: "Excel" },
  xls: { ...SHEET, label: "Excel" },
  pdf: { label: "PDF", tone: "bg-destructive/10 text-destructive", Icon: FileText },
  docx: { label: "Word", tone: "bg-primary/10 text-primary", Icon: FileText },
  doc: { label: "Word", tone: "bg-primary/10 text-primary", Icon: FileText },
  pptx: { label: "PowerPoint", tone: "bg-warning-bg text-warning", Icon: Presentation },
  ppt: { label: "PowerPoint", tone: "bg-warning-bg text-warning", Icon: Presentation },
  zip: { label: "ZIP", tone: "bg-muted text-muted-foreground", Icon: FileArchive },
  md: { label: "Markdown", tone: "bg-muted text-muted-foreground", Icon: FileText },
  txt: { labelKey: "chatFileText", tone: "bg-muted text-muted-foreground", Icon: FileText },
  json: { label: "JSON", tone: "bg-muted text-muted-foreground", Icon: FileCode },
  html: { label: "HTML", tone: "bg-muted text-muted-foreground", Icon: FileCode },
  svg: { label: "SVG", tone: "bg-muted text-muted-foreground", Icon: FileCode },
};

const CARD = "my-1 flex w-full max-w-sm items-center gap-3 rounded-xl border border-border bg-card py-2.5 pr-2.5 pl-3 not-italic";
const TILE = "flex size-10 shrink-0 items-center justify-center rounded-md";
const COPY_BUTTON = "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** A file Waka sent that the page cannot show inline: one download link with a type tile, the name and the type. */
export function ChatFileCard({ href, filename, ext }: { href: string; filename: string; ext: string }) {
  const t = useReplyCopy();
  const kind = FILE_KINDS[ext];
  const label = kind?.label ?? (kind?.labelKey ? t(kind.labelKey) : ext ? ext.toUpperCase() : t("chatFileGeneric"));
  const { tone, Icon } = chatFileKind(ext);
  return (
    <a className={cn(CARD, "group transition-colors hover:border-input-hover")} data-chat-card="file" download={filename} href={href} title={filename}>
      <span aria-hidden className={cn(TILE, tone)}>
        <Icon className="size-5" strokeWidth={1.7} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm leading-5 font-medium text-foreground">{filename}</span>
        <span className="text-xs leading-5 text-muted-foreground">{label}</span>
      </span>
      <Download aria-hidden className="mr-1.5 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
    </a>
  );
}

/** The type tile's colours and icon for a file extension; also used by the conversation's file list. */
function chatFileKind(ext: string): { tone: string; Icon: LucideIcon } {
  const kind = FILE_KINDS[ext];
  return { tone: kind?.tone ?? "bg-muted text-muted-foreground", Icon: kind?.Icon ?? File };
}

/** A Waka Doc: its title as the reply named it, opening the reader in a new tab. */
export function ChatDocCard({ href, children }: { href: string; children?: ReactNode }) {
  const t = useReplyCopy();
  return (
    <a className={cn(CARD, "group transition-colors hover:border-input-hover")} data-chat-card="doc" href={href} rel="noopener" target="_blank">
      <span aria-hidden className={cn(TILE, "bg-primary/10 text-primary")}>
        <WakaDocIcon className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm leading-5 font-medium text-foreground">{children}</span>
        <span className="text-xs leading-5 text-muted-foreground">{t("chatDocCard")}</span>
      </span>
      <ArrowUpRight aria-hidden className="mr-1.5 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
    </a>
  );
}

/**
 * A Doc or file linked inside the text of a reply: the link with the icon its card carries, so it reads as a file.
 * It opens or downloads the same way as the card at the end of the reply.
 */
export function ChatFileLink({ href, kind, ext = "", filename, className, children }: {
  href: string;
  kind: "doc" | "file";
  ext?: string;
  filename?: string;
  className?: string;
  children?: ReactNode;
}) {
  const Icon = kind === "file" ? chatFileKind(ext).Icon : null;
  return (
    <a
      className={cn("chat-file-link wrap-anywhere text-primary underline", className)}
      data-chat-link={kind}
      data-streamdown="link"
      href={href}
      {...(kind === "doc" ? { rel: "noopener", target: "_blank" } : { download: filename ?? true })}
    >
      {Icon ? <Icon aria-hidden className="chat-file-link-icon" strokeWidth={1.8} /> : <WakaDocIcon className="chat-file-link-icon" />}
      {children}
    </a>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** An email address in a reply reads as text. Clicking copies it; nothing opens a mail app. */
export function ChatEmail({ address, children }: { address: string; children?: ReactNode }) {
  const t = useReplyCopy();
  return (
    <button
      aria-label={t("chatCopyEmail", { email: address })}
      className="chat-email"
      data-streamdown="email"
      onClick={async () => {
        if (await copyText(address)) toast.success(t("chatCopied"));
        else toast.error(t("chatCopyFailed"));
      }}
      title={t("chatCopyEmail", { email: address })}
      type="button"
    >
      {children}
    </button>
  );
}

/** The address of a `mailto:` link, or null for anything else. */
export function mailtoAddress(href: string | undefined): string | null {
  if (!href?.toLowerCase().startsWith("mailto:")) return null;
  try {
    const address = decodeURIComponent(href.slice(7).split("?")[0]!).trim();
    return address.includes("@") ? address : null;
  } catch {
    return null;
  }
}

/** Copies a whole reply as Markdown. The icon turns into a check for a moment. */
export function ChatCopyReply({ text }: { text: string }) {
  const t = useReplyCopy();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const label = t(copied ? "chatCopied" : "chatCopyReply");
  return (
    <div className="mt-1.5 -ml-1.5 flex items-center">
      <button
        aria-label={label}
        className={COPY_BUTTON}
        onClick={async () => {
          if (await copyText(text)) setCopied(true);
          else toast.error(t("chatCopyFailed"));
        }}
        title={label}
        type="button"
      >
        {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      </button>
      <span aria-live="polite" className="sr-only">{copied ? label : ""}</span>
    </div>
  );
}

/**
 * Every Doc and file Waka linked in the conversation, behind a small pill above the composer. A row opens or
 * downloads like the card in its reply. Nothing shows while there are none.
 */
export function ChatFilesMenu({ refs }: { refs: ChatFileRef[] }) {
  const t = useReplyCopy();
  if (refs.length === 0) return null;
  const count = t(refs.length === 1 ? "chatFilesOne" : "chatFilesMany", { count: String(refs.length) });
  return (
    <div className="mb-2.5 flex justify-center">
      <DropdownMenu>
        <DropdownMenuTrigger
          className="flex items-center gap-1.5 rounded-2xl bg-muted px-3 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-popup-open:bg-accent data-popup-open:text-foreground"
          data-slot="chat-files-trigger"
        >
          <Files aria-hidden className="size-3.5" strokeWidth={1.8} />
          {count}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" aria-label={t("chatFilesTitle")} className="w-[min(24rem,calc(100vw-2rem))] p-1.5" side="top" sideOffset={6}>
          <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{t("chatFilesTitle")}</p>
          {refs.map((ref) => {
            const { tone, Icon } = ref.kind === "file" ? chatFileKind(ref.ext) : { tone: "bg-primary/10 text-primary", Icon: null };
            return (
              <DropdownMenuItem
                className="min-h-10 gap-2.5 rounded-md px-2"
                key={ref.href}
                render={
                  ref.kind === "doc"
                    ? <a data-chat-file-item="doc" href={ref.href} rel="noopener" target="_blank" />
                    : <a data-chat-file-item="file" download={ref.filename} href={ref.href} />
                }
              >
                <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", tone)}>
                  {Icon ? <Icon className="size-4 text-current" strokeWidth={1.7} /> : <WakaDocIcon className="size-4 text-current" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{ref.kind === "doc" ? ref.title : ref.filename}</span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
