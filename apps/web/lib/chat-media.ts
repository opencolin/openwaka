import { isSameOriginUrl } from "./web-chat";

/**
 * Files Waka sends to web chat that the browser may show in the page. Only raster images and common video
 * containers: SVG and HTML can carry scripts, so they, like every other type, stay `attachment` downloads.
 */
const MEDIA_TYPES: Record<string, { kind: "image" | "video"; contentType: string }> = {
  png: { kind: "image", contentType: "image/png" },
  jpg: { kind: "image", contentType: "image/jpeg" },
  jpeg: { kind: "image", contentType: "image/jpeg" },
  gif: { kind: "image", contentType: "image/gif" },
  webp: { kind: "image", contentType: "image/webp" },
  mp4: { kind: "video", contentType: "video/mp4" },
  m4v: { kind: "video", contentType: "video/mp4" },
  webm: { kind: "video", contentType: "video/webm" },
  mov: { kind: "video", contentType: "video/quicktime" },
};

type ChatMedia = { kind: "image" | "video"; contentType: string };

/** The inline media type of a sent file, by its extension, or null when it must stay a download. */
export function chatMediaType(filename: string): ChatMedia | null {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return null;
  return MEDIA_TYPES[filename.slice(dot + 1).toLowerCase()] ?? null;
}

/** `/api/orgs/<org>/files/<sha256>/<filename>`, the link shareChatFile gives web chat. */
const CHAT_FILE_PATH = /^\/api\/orgs\/[^/]+\/files\/[a-f0-9]{64}\/([^/]+)$/;

/** A same-origin link to a file Waka sent (`/api/orgs/<org>/files/<sha256>/<filename>`), with its decoded filename. */
export function chatFileLink(href: string, currentOrigin?: string): { filename: string; ext: string } | null {
  if (!isSameOriginUrl(href, currentOrigin)) return null;
  let url: URL;
  try {
    url = new URL(href.trim(), currentOrigin ?? (typeof window !== "undefined" ? window.location.origin : "https://waka.invalid"));
  } catch {
    return null;
  }
  const match = CHAT_FILE_PATH.exec(url.pathname);
  if (!match || url.search || url.hash) return null;
  let filename: string;
  try {
    filename = decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
  const dot = filename.lastIndexOf(".");
  return { filename, ext: dot > 0 ? filename.slice(dot + 1).toLowerCase() : "" };
}

/** A same-origin chat file link that web chat shows as an image or video, with its decoded filename. */
export function chatMediaLink(href: string, currentOrigin?: string): (ChatMedia & { filename: string }) | null {
  const file = chatFileLink(href, currentOrigin);
  const media = file && chatMediaType(file.filename);
  return media && { ...media, filename: file.filename };
}

/** The Doc reader's path, `/p/{docId}`, optionally pinned to `?version=N` (see docReaderPath). */
const DOC_READER_PATH = /^\/p\/[A-Za-z0-9_-]+\/?$/;

/**
 * A link to a Waka Doc: the reader path on this origin, or on the public Docs origin that publish_doc uses for public
 * Docs. Other paths and hosts are not Docs.
 */
export function isChatDocLink(href: string, currentOrigin?: string, publicOrigin?: string | null): boolean {
  const base = currentOrigin ?? (typeof window !== "undefined" ? window.location.origin : undefined);
  const url = URL.parse(href.trim(), base ?? "https://waka.invalid");
  if (!url || !DOC_READER_PATH.test(url.pathname) || url.hash) return false;
  if ([...url.searchParams.keys()].some((key) => key !== "version")) return false;
  if (isSameOriginUrl(href, currentOrigin)) return true;
  return Boolean(publicOrigin) && url.origin === URL.parse(publicOrigin!)?.origin;
}
