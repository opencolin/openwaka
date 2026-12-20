import { captureProductEvent } from "../../lib/analytics/product-server";
import { rejectedApproval } from "../lib/product-events";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import {
  DOC_ATTACHMENT_MAX_BYTES,
  DOC_MAX_ATTACHMENTS,
  DOC_SOURCE_MAX_BYTES,
  DocError,
  applyDocReview,
  deletePrefixObjects,
  db,
  deleteDoc,
  isValidDocAttachmentName,
  listDocs,
  publishDoc,
  readDoc,
  readDocCarryForwardAttachments,
  readDocSource,
  sha256Hex,
  teamDocPublisher,
  validateDocAttachmentBytes,
  type BlobStore,
  type DocAttachment,
} from "@waka/db";
import { defineState } from "eve/context";
import type { SandboxSession } from "eve/sandbox";
import { defineDynamic, defineTool, type ToolContext } from "eve/tools";
import { z } from "zod";

import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { exportDocPdf } from "../../lib/api/doc-pdf";
import { docVersionParam } from "../../lib/api/docs-api";
import { inferApprovalLocale } from "../../lib/approval-copy";
import { docsPublicOrigin, docUrl } from "../../lib/docs-origin";
import { authBaseURL } from "../../lib/auth/origin";
import { detectDocLocale, renderDocMarkdown } from "../../lib/docs-renderer/render";
import type { Locale } from "../../lib/locale";
import { sendTelegramDocument } from "../../lib/telegram-bot";
import { chatAudience, requireTeamAudience, slackNeedsReview, teamAudience, turnChatAudience } from "../lib/chat-audience";
import { memberLocale } from "../lib/connector-sign-in";
import { docPdfDelivery } from "../lib/doc-export";
import { reminderChatOf } from "../lib/identity";
import { hasSlackReview, stageSlackDoc } from "../lib/slack-external-review";
import { currentTelegramLink } from "../lib/telegram-auth";
import { sameInteractiveRequester, type MemberAuth, isExternalSlackSender, memberScope, needsUserApproval, parseToolInput, requireMember, WRITE_UNKNOWN } from "../lib/tool-support";
import { verifyScheduledRun } from "../lib/whatsapp-auth";
import { CHAT_FILE_LIMIT, sandboxFilePath } from "../lib/whatsapp-files";
import { shellQuote, workspaceDirectory } from "../lib/workspace";

const PUBLISH_DOC_DESCRIPTION =
  "Create a new team-only Doc or publish a new version of an existing Doc from Markdown; the system renders a styled standalone HTML snapshot. " +
  "Do not write raw HTML/CSS/JS, and do not publish a Doc when the user is only asking for feedback or a review. " +
  "When using a skill, translate its headings and labels into the language of the user's latest message before publishing. " +
  "Pass either markdown (inline Markdown body) or markdownPath (workspace .md file path; prefer markdownPath for long documents or edits after read_doc). " +
  "Supports GFM headings, tables, lists, task lists, blockquotes, footnotes, syntax-highlighted fenced code blocks, links, and fenced ```mermaid diagrams and data charts: " +
  "flowcharts (flowchart), sequence (sequenceDiagram), state (stateDiagram-v2), class (classDiagram), ER (erDiagram), Gantt (gantt), mindmap, timeline, " +
  "plus data visualizations including pie charts (pie), bar/line charts (xychart-beta), Sankey flows (sankey-beta), quadrant matrices (quadrantChart), radar (radar-beta), and treemaps (treemap-beta). " +
  "Use Mermaid charts directly in reports and reviews when visualizing proportions, trends, or workflows; quote node labels containing parentheses or punctuation (e.g. A[\"Order (Paid)\"]) and quote non-ASCII x-axis labels in xychart-beta. " +
  "Images may use direct HTTPS URLs or local static PNG/JPEG/WebP files at assets/<ASCII-filename> beside the Markdown (max 32 local images, 10 MiB combined, max 20M pixels each, no animation or symlinks). Source max 2 MiB. " +
  "Companion attachments: whenever a report or Doc has generated supporting files in the workspace (e.g. XLSX workbooks, CSV exports, PDFs, DOCX; max 16 files, 10 MiB combined, unique safe basenames, no symlinks), pass their workspace paths in attachments so readers of the Doc page or shared link can download them directly (in addition to send_file when sending files in chat); " +
  "on update, omit attachments to carry forward the base version's attachments, pass [] to remove all attachments, or pass the exact replacement list. " +
  "Create: pass title (no docId or expectedVersion); new Docs are team-only. " +
  "Update: pass docId and expectedVersion (from read_doc, no title); keeps URL and sharing. Updating a publicly shared Doc waits for the requester's approval. " +
  "Unchanged source, images, and attachments adds no new version. Returns the reader URL, metadata, and any rendering warnings; link to the returned URL in the reply using a standard Markdown link (e.g. [Title](url)).";

const publishInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    markdown: z.string().min(1).optional(),
    markdownPath: z.string().trim().min(1).max(1000).optional(),
    docId: z.string().trim().min(1).max(128).optional(),
    expectedVersion: z.number().int().positive().optional(),
    attachments: z
      .array(z.string().trim().min(1).max(1000))
      .max(DOC_MAX_ATTACHMENTS)
      .optional()
      .describe(
        "Workspace paths to companion files (e.g. XLSX, CSV, PDF, DOCX) to attach as immutable downloadable snapshots on the Doc page. Whenever publishing a report alongside generated data files, pass their workspace paths here so web and shared-link readers can download them directly. On update, omit to carry forward the base version's attachments; pass [] to remove all attachments.",
      ),
  })
  .strict();

type PublishArgs = z.output<typeof publishInputSchema>;

type PublicUpdateTarget = {
  docId: string;
  title: string;
  expectedVersion: number;
  markdownPath?: string;
  attachments?: string[];
  fallbackLocale: Locale;
};

function normalizeUserLocale(value: string | null | undefined): Locale {
  if (value === "zh" || value === "pt-BR" || value === "de") return value;
  return "en";
}

function validatePublishArgs(args: PublishArgs): string | null {
  const hasInline = args.markdown !== undefined;
  const hasPath = args.markdownPath !== undefined;
  if (hasInline === hasPath) {
    return "Provide either markdown or markdownPath (not both).";
  }
  if (hasInline) {
    if (!args.markdown!.trim() || args.markdown!.includes("\0") || Buffer.byteLength(args.markdown!) > DOC_SOURCE_MAX_BYTES) {
      return "Markdown must be nonempty UTF-8 text up to 2 MiB with no NUL bytes.";
    }
  } else if (!/\.md$/i.test(args.markdownPath!) || args.markdownPath!.includes("\0")) {
    return "markdownPath must point to a .md file inside the workspace.";
  }

  const updating = args.docId !== undefined;
  if (updating) {
    if (args.title !== undefined) {
      return "Omit title when updating an existing Doc; renaming lives on the Doc's web page.";
    }
    if (!Number.isSafeInteger(args.expectedVersion) || (args.expectedVersion ?? 0) < 1) {
      return "Provide expectedVersion (the version returned by read_doc) when updating an existing Doc.";
    }
  } else {
    if (!args.title) {
      return "Provide title when creating a new Doc.";
    }
    if (args.expectedVersion !== undefined) {
      return "Omit expectedVersion when creating a new Doc.";
    }
  }
  return null;
}

function sameDocMemberResponder({ request, response }: {
  request: { principal?: MemberAuth["current"] };
  response: { principal: MemberAuth["current"] };
}) {
  if (sameInteractiveRequester(request.principal, response.principal)) {
    return { status: "allowed" as const };
  }
  rejectedApproval(response.principal, "wrong_requester");
  return { status: "rejected" as const, reason: "Only the person who requested this Doc action can answer." };
}

function formatPublicDocUpdatePrompt(target: {
  docId: string;
  title?: string;
  expectedVersion?: number;
  markdownPath?: string;
  attachments?: string[];
  fallbackLocale: Locale;
}): string {
  const displayTitle = (target.title ?? target.docId).replace(/\s+/g, " ");
  const locale = inferApprovalLocale(`${target.title ?? ""}\n${target.markdownPath ?? ""}`, target.fallbackLocale);
  const versionTag = target.expectedVersion ? `v${target.expectedVersion}` : undefined;
  const attachmentClause =
    target.attachments === undefined
      ? ""
      : target.attachments.length === 0
        ? locale === "zh"
          ? "，并移除全部附件"
          : locale === "pt-BR"
            ? ", removendo todos os anexos"
            : locale === "de"
              ? ", alle Anhänge werden entfernt"
              : ", removing all attachments"
        : locale === "zh"
          ? `，并附带 ${target.attachments.length} 个附件`
          : locale === "pt-BR"
            ? `, com ${target.attachments.length} anexo(s)`
            : locale === "de"
              ? `, mit ${target.attachments.length === 1 ? "1 Anhang" : `${target.attachments.length} Anhängen`}`
              : `, with ${target.attachments.length} attachment(s)`;

  if (locale === "zh") {
    const basePart = versionTag ? `（基于 ${versionTag}）` : "";
    return [
      `更新公开文档「${displayTitle}」？`,
      `文档 ID：${target.docId}${basePart}${attachmentClause}`,
      "公开链接会立即显示新版本内容；旧版本仍可在网页端恢复。",
    ].join("\n");
  }
  if (locale === "pt-BR") {
    const basePart = versionTag ? ` (a partir da ${versionTag})` : "";
    return [
      `Atualizar o documento público "${displayTitle}"?`,
      `ID: ${target.docId}${basePart}${attachmentClause}`,
      "O link público mostrará a nova versão imediatamente; versões anteriores continuam restauráveis na página.",
    ].join("\n");
  }
  if (locale === "de") {
    const basePart = versionTag ? ` (basierend auf ${versionTag})` : "";
    return [
      `Öffentliches Dokument „${displayTitle}“ aktualisieren?`,
      `Dokument-ID: ${target.docId}${basePart}${attachmentClause}`,
      "Der öffentliche Link zeigt die neue Version sofort an; frühere Versionen lassen sich auf der Seite wiederherstellen.",
    ].join("\n");
  }
  const basePart = versionTag ? ` (from ${versionTag})` : "";
  return [
    `Update public Doc "${displayTitle}"?`,
    `Doc ID: ${target.docId}${basePart}${attachmentClause}`,
    "Anyone with the public link will see the new version immediately; older versions remain restorable on the web page.",
  ].join("\n");
}

function mapDocError(error: unknown): Error | null {
  if (error instanceof StoredSourceVerificationError) {
    return new Error(
      "The base version's stored source or attachments failed integrity verification, so existing attachments could not be carried forward. Pass an explicit known-good attachments list to publish a recovery version, or pass attachments: [] only to remove all attachments.",
    );
  }
  if (error instanceof DocError) {
    if (error.code === "unsupported_resources") {
      return new Error("Use HTTPS URLs or local static PNG/JPEG/WebP files at assets/<ASCII-filename> for images in Markdown.");
    }
    if (error.code === "visibility_conflict") {
      return new Error(
        "This Doc's sharing visibility changed to public before publication committed, so no new version was published. Run publish_doc again so public-update approval can run against the current sharing state.",
      );
    }
    if (error.code === "version_conflict") {
      return new Error("This Doc was updated since you read it. Call read_doc for the latest version and reconcile your edits before publishing.");
    }
    if (error.code === "forbidden") {
      return new Error("Only the Doc creator or a workspace admin can update this Doc.");
    }
    if (error.code === "missing_file") {
      return new Error("A referenced workspace Markdown, image, or attachment file is missing or unreadable. Check the path and retry.");
    }
    return error;
  }
  return null;
}

async function resolveStrictWorkspaceFile(
  sandbox: Pick<SandboxSession, "run">,
  rawPath: string,
  directory: string,
  signal?: AbortSignal,
): Promise<string> {
  const resolved = sandboxFilePath(rawPath, directory);
  const check = await sandbox.run({
    command: `test ! -L ${shellQuote(resolved)} && test -f ${shellQuote(resolved)} && realpath -e -- ${shellQuote(resolved)}`,
    signal,
  });
  if (check.exitCode !== 0) {
    throw new DocError("missing_file");
  }
  const real = check.stdout.replace(/\n$/, "");
  if (real !== resolved) {
    throw new DocError("invalid_doc");
  }
  return sandboxFilePath(real, directory);
}

async function readBoundedWorkspaceFile(
  sandbox: Pick<SandboxSession, "readFile">,
  filePath: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  const stream = await sandbox.readFile({ path: filePath, signal });
  if (!stream) throw new DocError("missing_file");
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maxBytes) throw new DocError("invalid_doc");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (byteLength === 0) throw new DocError("invalid_doc");
  return Buffer.concat(chunks, byteLength);
}

class StoredSourceVerificationError extends Error {}

async function docActor(session: ToolContext["session"], action: "read" | "create" | "update" | "export" = "read") {
  const current = session.auth.current;
  const attrs = current?.attributes;
  const scheduled = !!attrs?.scheduledOccurrenceId;
  // Interactive Slack can stage a new Doc for review without access to existing Docs.
  if (action === "create" && current?.authenticator === "waka-slack" && !scheduled) {
    const { orgId, userId } = await requireMember(session.auth);
    return userId ? { organizationId: orgId, userId } : teamDocPublisher(orgId);
  }
  const audience = await requireTeamAudience(session.auth);
  const { orgId, userId } = await requireMember(session.auth);
  if ((scheduled && !teamAudience(audience)) ||
      ((audience !== "external" || action !== "read") && await hasSlackReview(session, session.turn?.id))) {
    throw new Error("Team resources are unavailable in this chat.");
  }
  if (userId) return { organizationId: orgId, userId };
  if (audience === "external" && isExternalSlackSender(session.auth)) return teamDocPublisher(orgId);
  if (!scheduled || !attrs) throw new Error("A current workspace member is required.");
  if (action === "create") return teamDocPublisher(orgId);
  const { scheduledReminderId: reminderId, scheduledOccurrenceId: occurrenceId, scheduledSegmentId: segmentId } = attrs;
  if (typeof reminderId !== "string" || typeof occurrenceId !== "string" || typeof segmentId !== "string") {
    throw new Error("The scheduled task is unavailable.");
  }
  return teamDocPublisher(orgId, { reminderId, occurrenceId, segmentId });
}

export function listDocsTool(origin = authBaseURL()) {
  return defineTool({
    description:
      "Find published Docs in this team by title. Use the permanent document ID for Doc actions because titles are not unique. Sharing, rename and version restore live on the Doc's web page.",
    inputSchema: z
      .object({
        query: z.string().max(200).optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      })
      .strict(),
    async execute(args, ctx) {
      const reader = await docActor(ctx.session);
      const publicOrigin = docsPublicOrigin();
      const result = await listDocs(reader, args);
      return {
        items: result.items.map((doc) => ({
          docId: doc.id,
          title: doc.title,
          version: doc.version?.number ?? null,
          visibility: doc.visibility,
          url: docUrl(doc.id, { visibility: doc.visibility, primaryOrigin: origin, publicOrigin }),
          canManage: doc.canManage,
        })),
        nextOffset: result.nextOffset,
        total: result.total,
      };
    },
  });
}

export function readDocTool(blobs: () => BlobStore = workspaceBlobStore, origin = authBaseURL()) {
  return defineTool({
    description:
      "Retrieve a published Doc's exact Markdown source, local images, and attached files into a unique workspace draft directory. Returns paths and version metadata, never the full body. Use read_file/edit_file for targeted edits, then publish_doc with docId, expectedVersion (the selected version returned here), and markdownPath. For a historical snapshot, read the latest version first and reconcile changes before publishing; currentVersion is informational. Omit version for latest.",
    inputSchema: z
      .object({
        docId: z.string().trim().min(1).max(128),
        version: z.number().int().positive().optional(),
      })
      .strict(),
    async execute({ docId, version }, ctx) {
      const reader = await docActor(ctx.session);
      const publicOrigin = docsPublicOrigin();
      const found = await readDocSource({
        docId,
        version,
        ...reader,
        blobs: blobs(),
      });
      const directory = await workspaceDirectory(ctx);
      const sandbox = await ctx.getSandbox();
      const draftDir = posix.join(directory, "drafts", "docs", found.doc.id, randomUUID());
      const markdownPath = posix.join(draftDir, "source.md");
      await sandbox.writeFiles({
        files: [
          { path: markdownPath, content: found.source },
          ...found.assets.map((asset) => ({ path: posix.join(draftDir, asset.path), content: asset.bytes })),
          ...found.attachments.map((attachment) => ({ path: posix.join(draftDir, attachment.path), content: attachment.bytes })),
        ],
        signal: ctx.abortSignal,
      });
      return {
        docId: found.doc.id,
        title: found.doc.title,
        path: markdownPath,
        assets: found.assets.map((asset) => ({ path: posix.join(draftDir, asset.path), size: asset.bytes.byteLength })),
        attachments: found.attachments.map((attachment) => ({
          name: posix.basename(attachment.path),
          path: posix.join(draftDir, attachment.path),
          size: attachment.bytes.byteLength,
        })),
        publicationStatus: "published" as const,
        publishedAt: found.version.createdAt.toISOString(),
        version: found.version.number,
        currentVersion: found.currentVersion,
        visibility: found.doc.visibility,
        canManage: found.canManage,
        url: docUrl(found.doc.id, { visibility: found.doc.visibility, primaryOrigin: origin, publicOrigin }),
      };
    },
  });
}

export function publishDocTool(blobs: () => BlobStore = workspaceBlobStore, origin = authBaseURL()) {
  const publicUpdateTargets = new Map<string, PublicUpdateTarget>();
  const rememberTarget = (key: string, target: PublicUpdateTarget) => {
    if (publicUpdateTargets.size >= 64) {
      const oldest = publicUpdateTargets.keys().next().value;
      if (oldest !== undefined) publicUpdateTargets.delete(oldest);
    }
    publicUpdateTargets.set(key, target);
  };

  return defineTool({
    description: PUBLISH_DOC_DESCRIPTION,
    inputSchema: publishInputSchema,
    approval: {
      async request({ callId, toolInput, session }) {
        let args: PublishArgs;
        try {
          args = parseToolInput(publishInputSchema, toolInput);
        } catch (error) {
          return { type: "denied", reason: (error as Error).message };
        }
        const validationError = validatePublishArgs(args);
        if (validationError) {
          return { type: "denied", reason: validationError };
        }
        if (args.docId === undefined) {
          return "not-applicable";
        }
        try {
          const actor = await docActor(session, "update");
          const { doc, canManage, currentVersion } = await readDoc({ ...actor, docId: args.docId });
          if (doc.visibility === "public" && session.auth.current?.attributes.scheduledOccurrenceId) {
            return needsUserApproval(session.auth);
          }
          if (!canManage) {
            return { type: "denied", reason: "Only the document creator or a workspace admin can update this document." };
          }
          if (currentVersion !== args.expectedVersion) {
            return {
              type: "denied",
              reason: "This document has a newer version. Read the latest version with read_doc and reconcile your edits before publishing.",
            };
          }
          if (doc.visibility !== "public") {
            return "not-applicable";
          }
          const { userId } = actor;
          const user = userId ? await db.query.user
            .findFirst({ where: { id: userId }, columns: { locale: true } })
            .catch(() => null) : null;
          const target: PublicUpdateTarget = {
            docId: doc.id,
            title: doc.title,
            expectedVersion: args.expectedVersion!,
            markdownPath: args.markdownPath,
            attachments: args.attachments,
            fallbackLocale: normalizeUserLocale(user?.locale),
          };
          if (callId) rememberTarget(callId, target);
          rememberTarget(doc.id, target);
          return needsUserApproval(session.auth);
        } catch (error) {
          return { type: "denied", reason: (error as Error).message };
        }
      },
      response: sameDocMemberResponder,
      prompt({ callId, input }) {
        const target = (callId ? publicUpdateTargets.get(callId) : undefined) ?? (input.docId ? publicUpdateTargets.get(input.docId) : undefined);
        return formatPublicDocUpdatePrompt({
          docId: target?.docId ?? input.docId ?? "doc",
          title: target?.title,
          expectedVersion: target?.expectedVersion ?? input.expectedVersion,
          markdownPath: target?.markdownPath ?? input.markdownPath,
          attachments: target?.attachments ?? input.attachments,
          fallbackLocale: target?.fallbackLocale ?? "en",
        });
      },
    },
    async execute(args, ctx) {
      const { auth, id: sessionId, turn } = ctx.session;
      const current = auth.current;
      const updating = args.docId !== undefined;
      const interactiveSlack = current?.authenticator === "waka-slack" && !current.attributes.scheduledOccurrenceId;

      const actor = await docActor(ctx.session, updating ? "update" : "create");
      const { organizationId: orgId, userId } = actor;

      const review =
        !updating &&
        interactiveSlack &&
        (slackNeedsReview(await chatAudience(auth)) || (await hasSlackReview(ctx.session, turn?.id)));
      if (review && (!sessionId || !turn?.id || !userId)) {
        throw new Error("Slack turn is unavailable.");
      }

      const validationError = validatePublishArgs(args);
      if (validationError) throw new Error(validationError);

      const publicOrigin = docsPublicOrigin();
      const store = blobs();

      let cachedWorkspace: { directory: string; sandbox: SandboxSession } | undefined;
      const getWorkspace = async () => {
        if (!cachedWorkspace) {
          if (typeof ctx.getSandbox !== "function") {
            throw new DocError("unsupported_resources");
          }
          const directory = await workspaceDirectory(ctx);
          const sandbox = await ctx.getSandbox();
          cachedWorkspace = { directory, sandbox };
        }
        return cachedWorkspace;
      };

      // Pre-write phase: resolve workspace inputs, carry-forward attachments, and render HTML.
      // Errors here never mutated storage and must surface directly rather than as WRITE_UNKNOWN.
      let markdown: string;
      let attachments: DocAttachment[] = [];
      let targetDocId: string;
      let bytes: Buffer;
      let assets: Awaited<ReturnType<typeof renderDocMarkdown>>["assets"];
      let warnings: string[];
      try {
        let assetBaseDir: string | undefined;
        if (args.markdownPath !== undefined) {
          const { directory, sandbox } = await getWorkspace();
          const resolvedMd = await resolveStrictWorkspaceFile(sandbox, args.markdownPath, directory, ctx.abortSignal);
          const rawMd = await readBoundedWorkspaceFile(sandbox, resolvedMd, DOC_SOURCE_MAX_BYTES, ctx.abortSignal);
          try {
            markdown = new TextDecoder("utf-8", { fatal: true }).decode(rawMd);
          } catch {
            throw new DocError("invalid_doc");
          }
          if (!markdown.trim() || markdown.includes("\0")) {
            throw new DocError("invalid_doc");
          }
          assetBaseDir = posix.dirname(resolvedMd);
        } else {
          markdown = args.markdown!;
        }

        if (args.attachments !== undefined) {
          if (args.attachments.length > 0) {
            const { directory, sandbox } = await getWorkspace();
            const seenNames = new Set<string>();
            let remaining = DOC_ATTACHMENT_MAX_BYTES;
            for (const rawAttachmentPath of args.attachments) {
              ctx.abortSignal?.throwIfAborted();
              const resolved = await resolveStrictWorkspaceFile(sandbox, rawAttachmentPath, directory, ctx.abortSignal);
              const name = posix.basename(resolved);
              const nameKey = name.toLowerCase();
              if (!isValidDocAttachmentName(name) || seenNames.has(nameKey)) {
                throw new DocError("invalid_doc");
              }
              const fileBytes = await readBoundedWorkspaceFile(sandbox, resolved, remaining, ctx.abortSignal);
              try {
                validateDocAttachmentBytes(fileBytes);
              } catch {
                throw new DocError("invalid_doc");
              }
              remaining -= fileBytes.byteLength;
              seenNames.add(nameKey);
              attachments.push({ path: `attachments/${name}`, bytes: fileBytes });
            }
            attachments.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
          }
        } else if (updating) {
          try {
            const carried = await readDocCarryForwardAttachments({
              actor,
              docId: args.docId!,
              expectedVersion: args.expectedVersion,
              title: args.title,
              blobs: store,
            });
            attachments = carried.attachments;
          } catch (error) {
            if (error instanceof DocError && error.code === "missing_file") {
              throw new StoredSourceVerificationError();
            }
            throw error;
          }
        }

        let effectiveTitle = args.title;
        if (updating) {
          const existing = await db.query.doc
            .findFirst({ where: { id: args.docId!, organizationId: orgId }, columns: { title: true } })
            .then((row) => row ?? null);
          if (!existing) throw new DocError("not_found");
          effectiveTitle = existing.title;
        }

        targetDocId = args.docId ?? randomUUID();
        const publisher = userId ? await db.query.user.findFirst({ where: { id: userId }, columns: { locale: true } }).catch(() => null) : null;
        const locale = detectDocLocale(effectiveTitle!, markdown, publisher?.locale);
        const runtimeBaseUrl = new URL("/docs-runtime", origin).href;
        const attachmentDigests = attachments.map((item) => ({
          name: posix.basename(item.path),
          size: item.bytes.byteLength,
          sha256: sha256Hex(item.bytes),
        }));

        const rendered = await renderDocMarkdown({
          title: effectiveTitle!,
          markdown,
          locale,
          runtimeBaseUrl,
          docId: targetDocId,
          attachments: attachmentDigests,
          readAsset: async (assetPath, remainingBytes) => {
            const { directory, sandbox } = await getWorkspace();
            const baseDir = assetBaseDir ?? directory;
            const resolvedAsset = await resolveStrictWorkspaceFile(sandbox, posix.join(baseDir, assetPath), directory, ctx.abortSignal);
            return readBoundedWorkspaceFile(sandbox, resolvedAsset, remainingBytes, ctx.abortSignal);
          },
        });
        bytes = rendered.bytes;
        assets = rendered.assets;
        warnings = rendered.warnings;
        ctx.abortSignal?.throwIfAborted();
      } catch (error) {
        const mapped = mapDocError(error);
        if (mapped) throw mapped;
        throw error;
      }

      // Write phase: commit snapshot bytes + metadata (and stage for external Slack DM review when applicable).
      try {
        const result = await publishDoc({
          actor,
          blobs: store,
          title: updating ? undefined : args.title,
          docId: updating ? args.docId : undefined,
          createId: updating ? undefined : targetDocId,
          expectedVersion: updating ? args.expectedVersion : undefined,
          expectedVisibility: updating && (!ctx.approval || current?.attributes.scheduledOccurrenceId) ? "team" : undefined,
          bytes,
          source: Buffer.from(markdown),
          assets,
          attachments,
          allowedRuntimeOrigin: origin,
        });
        const url = docUrl(result.doc.id, { visibility: review ? "team" : result.doc.visibility, primaryOrigin: origin, publicOrigin });
        if (review && userId) {
          const snapshot = { id: result.doc.id, version: result.version.number, title: result.doc.title, visibility: result.doc.visibility, url };
          try {
            ctx.abortSignal?.throwIfAborted();
            await stageSlackDoc(orgId, sessionId!, turn!.id, snapshot, userId);
          } catch (error) {
            await applyDocReview({ organizationId: orgId, userId }, [snapshot], "discard").then(async deleted => {
              if (deleted.length) await deletePrefixObjects(store.objects(), `${orgId}/docs/${snapshot.id}/`);
            }).catch(() => console.warn("Slack Doc staging rollback failed"));
            throw error;
          }
        }
        if (!review && !updating && result.changed && result.version.number === 1) {
          captureProductEvent("waka_artifact_created", { userId, orgId, source: "agent", key: result.doc.id, at: result.version.createdAt }, { kind: "doc", visibility: result.doc.visibility });
        }
        return {
          docId: result.doc.id,
          title: result.doc.title,
          version: result.version.number,
          changed: result.changed,
          visibility: result.doc.visibility,
          attachments: attachments.map((item) => ({ name: posix.basename(item.path), size: item.bytes.byteLength })),
          ...(warnings.length ? { warnings } : {}),
          url,
        };
      } catch (error) {
        const mapped = mapDocError(error);
        if (mapped) throw mapped;
        throw new Error(`Could not confirm Doc publication. ${WRITE_UNKNOWN}`);
      }
    },
  });
}

const deleteInputSchema = z.object({ docId: z.string().trim().min(1).max(128) }).strict();
type DeleteTarget = { docId: string; title: string; visibility: string; locale: Locale };

// Eve rechecks the request after the user answers, possibly in another process.
// Keep the original title and sharing state so a stale approval cannot break a newly public link.
const deleteTargets = defineState<{ turnId: string; calls: Record<string, DeleteTarget> }>(
  "waka.docs.deleteTargets", () => ({ turnId: "", calls: {} }),
);

function formatDeleteDocPrompt(target: DeleteTarget) {
  const title = target.title.replace(/[\s\u0085\u202a-\u202e\u2066-\u2069]+/g, " ").trim();
  const shared = target.visibility === "public";
  switch (target.locale) {
    case "zh":
      return `永久删除文档「${title}」及其所有版本？\n文档 ID：${target.docId}` +
        (shared ? "\n此文档已公开分享，删除后公开链接会立即失效。" : "");
    case "pt-BR":
      return `Excluir permanentemente o documento “${title}” e todas as versões?\nID: ${target.docId}` +
        (shared ? "\nEste documento é público. O link público deixará de funcionar imediatamente após a exclusão." : "");
    case "de":
      return `Dokument „${title}“ und alle Versionen endgültig löschen?\nDokument-ID: ${target.docId}` +
        (shared ? "\nDieses Dokument ist öffentlich freigegeben. Der öffentliche Link wird beim Löschen sofort ungültig." : "");
    case "en":
      return `Permanently delete Doc “${title}” and all its versions?\nDoc ID: ${target.docId}` +
        (shared ? "\nThis Doc is publicly shared. Deleting it will immediately invalidate its public share link." : "");
  }
}

async function deletionActor(session: ToolContext["session"]) {
  const { auth } = session;
  if (session.schedule || auth.current?.attributes.scheduledOccurrenceId || isExternalSlackSender(auth) ||
      !teamAudience(await requireTeamAudience(auth)) || await hasSlackReview(session, session.turn?.id)) {
    throw new Error("Doc deletion requires an interactive internal team chat.");
  }
  const { orgId, userId } = await requireMember(auth);
  if (!userId) throw new Error("A current workspace member is required.");
  return { organizationId: orgId, userId };
}

function deletionError(error: unknown) {
  if (!(error instanceof DocError)) return null;
  if (error.code === "not_found") return new Error("The Doc could not be found in this team.");
  if (error.code === "forbidden") return new Error("Only the Doc creator or a workspace admin can delete this Doc.");
  if (error.code === "visibility_conflict" || error.code === "version_conflict") {
    return new Error("The Doc's title or sharing changed. Request deletion again for a new confirmation.");
  }
  return error;
}

export function deleteDocTool(blobs: () => BlobStore = workspaceBlobStore) {
  return defineTool({
    description: "Permanently delete a published Doc and all versions after the requester confirms. Use the docId from /p/{id} or list_docs. If several Docs match, ask which one.",
    inputSchema: deleteInputSchema,
    availableInSubagents: false,
    approval: {
      async request({ callId, session, toolInput }) {
        try {
          const { docId } = parseToolInput(deleteInputSchema, toolInput);
          const actor = await deletionActor(session);
          const { doc, canManage } = await readDoc({ ...actor, docId });
          if (!canManage) throw new DocError("forbidden");
          const locale = inferApprovalLocale(doc.title, await memberLocale(actor.userId));
          const turnId = session.turn.id;
          deleteTargets.update(previous => {
            const calls = previous.turnId === turnId ? previous.calls : {};
            if (Object.hasOwn(calls, callId)) return previous;
            return { turnId, calls: { ...calls, [callId]: { docId, title: doc.title, visibility: doc.visibility, locale } } };
          });
          return needsUserApproval(session.auth);
        } catch (error) {
          const reason = deletionError(error)?.message ?? (error instanceof Error ? error.message : "Could not verify Doc deletion.");
          return { type: "denied", reason };
        }
      },
      response: sameDocMemberResponder,
      prompt({ callId, input }) {
        const target = deleteTargets.get().calls[callId];
        if (target?.docId !== input.docId.trim()) throw new Error("Doc deletion details are unavailable.");
        return formatDeleteDocPrompt(target);
      },
    },
    async execute({ docId }, ctx) {
      const actor = await deletionActor(ctx.session);
      if (!sameInteractiveRequester(ctx.session.auth.current, ctx.approval?.responder)) {
        throw new Error("Deleting a Doc requires the requester's approval.");
      }
      const { turnId, calls } = deleteTargets.get();
      const target = calls[ctx.callId];
      if (turnId !== ctx.session.turn.id || target?.docId !== docId) throw new Error("Doc deletion details are unavailable.");
      const store = blobs();
      try {
        const result = await deleteDoc(actor, docId, store, target);
        return { docId, title: target.title, visibility: target.visibility, ...result };
      } catch (error) {
        throw deletionError(error) ?? new Error(`Could not confirm Doc deletion. ${WRITE_UNKNOWN}`);
      }
    },
  });
}

export function exportDocPdfTool(blobs: () => BlobStore = workspaceBlobStore, pdf = exportDocPdf, origin = authBaseURL()) {
  return defineTool({
    description: "Send a published Doc as a PDF to the current chat when the requester asks for it. Resolve the Doc from its reader link, ID, or title in the current team. If multiple titles match, ask which Doc they want and suggest pasting its reader link. Never choose by order or title similarity.",
    inputSchema: z.object({ doc: z.string().trim().min(1).max(1000), version: z.number().int().min(1).max(999_999_999).optional() }).strict(),
    outputSchema: docPdfDelivery,
    endsTurn: true,
    availableInSubagents: false,
    async execute({ doc, version }, ctx) {
      const auth = ctx.session.auth.current;
      const reader = await docActor(ctx.session, "export");

      let docId: string;
      if (/^\/(?:p|docs)\//.test(doc) || /^https?:\/\//i.test(doc)) {
        const url = new URL(doc, origin);
        // Reader links are /p/{id}; links shared before the move use /docs/{id}.
        const match = /^\/(?:p|docs)\/([a-z0-9_-]+)\/?$/i.exec(url.pathname);
        if (!match) throw new DocError("not_found");
        docId = match[1];
        version ??= docVersionParam(url);
      } else if (z.uuid().or(z.cuid()).safeParse(doc).success) {
        docId = doc;
      } else {
        const { items } = await listDocs(reader, { query: doc, limit: 2 });
        if (items.length > 1) throw new Error("More than one Doc matches this title. Ask which Doc to export or request its reader link.");
        if (!items[0]) throw new DocError("not_found");
        docId = items[0].id;
      }

      const telegramChatId = ctx.channel?.metadata.chatId;
      if (auth?.authenticator === "waka-telegram" &&
          (typeof telegramChatId !== "string" || telegramChatId !== auth.attributes.telegramUserId)) {
        throw new Error("Your Telegram account is no longer linked to this chat.");
      }
      if (auth?.authenticator === "waka-web" && reader.userId === null) {
        const { webRecipientUserId, webThreadId } = auth.attributes;
        if (!webRecipientUserId || typeof webRecipientUserId !== "string" || !webThreadId ||
            webThreadId !== auth.attributes.threadId || webThreadId !== ctx.channel?.metadata.threadId) {
          throw new Error("Web chat has no verified file recipient.");
        }
      }
      const found = await pdf({ docId, ...reader, version, blobs: blobs() }, ctx.abortSignal);
      const filename = `${found.doc.title.replace(/[/\\]/g, "_")}-v${found.version.number}.pdf`;
      const selection = found.member || auth?.attributes.scheduledOccurrenceId ? { version: found.version.number } : { snapshot: found.version.sourceSha256 };
      const url = new URL(`/api/docs/${encodeURIComponent(found.doc.id)}/pdf`, origin);
      url.search = new URLSearchParams("version" in selection
        ? { version: String(selection.version) } : { snapshot: selection.snapshot }).toString();

      if (auth?.authenticator === "waka-whatsapp") {
        const threadId = ctx.channel?.metadata.threadId;
        if (typeof threadId !== "string" || threadId !== reminderChatOf(auth)?.channelId) {
          throw new Error("There is no WhatsApp chat to send this file to.");
        }
        if (found.bytes.byteLength > CHAT_FILE_LIMIT) throw new Error("The file exceeds the 25 MB WhatsApp limit.");
        const { deliverWhatsappFile } = await import("../channels/whatsapp");
        const { scheduledSegmentId, waUserId } = auth.attributes;
        const recipient = reader.userId === null && typeof scheduledSegmentId === "string" && typeof waUserId === "string"
          ? await verifyScheduledRun({ orgId: reader.organizationId, userId: null, memberId: null }, scheduledSegmentId, waUserId, threadId)
          : await requireMember(ctx.session.auth);
        await deliverWhatsappFile(threadId, {
          filename, data: Buffer.from(found.bytes), mimeType: "application/pdf",
        }, recipient, ctx.abortSignal);
      } else if (auth?.authenticator === "waka-imessage") {
        if (found.bytes.byteLength > CHAT_FILE_LIMIT) throw new Error("The file exceeds the 25 MB iMessage limit.");
        const { deliverImessage, deliverImessageFile } = await import("../channels/imessage");
        const file = { filename, data: Buffer.from(found.bytes), mimeType: "application/pdf" };
        const threadId = ctx.channel?.metadata.threadId;
        if (auth.attributes.scheduledOccurrenceId) {
          if (typeof threadId !== "string" || threadId !== auth.attributes.imessageThreadId) throw new Error("iMessage chat is unavailable.");
          await requireMember(ctx.session.auth);
          ctx.abortSignal.throwIfAborted();
          await deliverImessage(threadId, { files: [file], markdown: "" });
        } else {
          await deliverImessageFile(threadId, file, auth, ctx.abortSignal);
        }
      } else if (auth?.authenticator === "waka-telegram" && typeof telegramChatId === "string") {
        if (!await currentTelegramLink(auth, telegramChatId)) throw new Error("Your Telegram account is no longer linked to this chat.");
        await sendTelegramDocument(telegramChatId, filename, found.bytes, ctx.abortSignal);
      }
      return { docId, ...selection, filename, url: url.href };
    },
  });
}

export function docTools(allowDelete = false) {
  return {
    publish_doc: publishDocTool(),
    list_docs: listDocsTool(),
    read_doc: readDocTool(),
    export_doc_pdf: exportDocPdfTool(),
    ...(allowDelete && { delete_doc: deleteDocTool() }),
  };
}

export default defineDynamic(async (ctx) => {
  const external = isExternalSlackSender(ctx.session.auth);
  const auth = ctx.session.auth.current;
  const scope = memberScope(ctx.session.auth);
  const teamRun = scope?.userId === null && !!auth?.attributes.scheduledOccurrenceId;
  if (!external && !scope?.userId && !teamRun) return null;
  const room = await turnChatAudience(ctx);
  if (teamRun && (!teamAudience(room.audience) || !await requireMember(ctx.session.auth).catch(() => null))) return null;
  if (room.teamAllowed && room.audience === "external") {
    return {
      list_docs: listDocsTool(), read_doc: readDocTool(),
      publish_doc: publishDocTool(),
      ...(!slackNeedsReview(room) && { export_doc_pdf: exportDocPdfTool() }),
    };
  }
  if (external) return null;
  if (room.teamAllowed && !(await hasSlackReview(ctx.session, ctx.turn?.id))) {
    const interactive = !ctx.session.schedule && !auth?.attributes.scheduledOccurrenceId && teamAudience(room.audience);
    const allowDelete = interactive && await ctx.memo(["doc-member", auth?.attributes.orgId, auth?.attributes.memberId, auth?.principalId, ctx.turn?.id], () =>
      requireMember(ctx.session.auth).then(member => !!member.userId, () => false));
    return docTools(allowDelete);
  }
  return auth?.authenticator === "waka-slack" && !auth.attributes.scheduledOccurrenceId
    ? { publish_doc: publishDocTool() }
    : null;
});
