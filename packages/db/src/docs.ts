import { transaction, db as database, requireRow, type Database, type Where, whereSql } from "./client";
import * as tables from "./schema";

import { and, eq, sql } from "drizzle-orm";
import {
  docSourceFingerprint,
  DOC_SOURCE_MAX_BYTES,
  DOC_ASSET_MAX_BYTES,
  DOC_MAX_ASSETS,
  DOC_ATTACHMENT_MAX_BYTES,
  DOC_MAX_ATTACHMENTS,
  DOC_SNAPSHOT_SHA256,
  isHttpsDocImage,
  isValidDocAttachmentName,
  isValidDocAttachmentPath,
  DOC_ASSET_PATH,
  type DocAsset,
  type DocAttachment,
  type DocAttachmentMeta,
} from "./doc-source";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { randomUUID } from "node:crypto";

import { sha256Hex, type BlobStore } from "./blob-store";


export type DocActor = {
  organizationId: string;
  userId: string;
};
// A server-verified team service can read this team's publications without impersonating a member.
// A symbol keeps the grant out of serialized request bodies and out of write APIs (DocActor).
const teamRead = Symbol("teamDocReader");
export function teamDocReader(organizationId: string) {
  return { organizationId, userId: null, [teamRead]: true } as const;
}

// Only server code can issue this publication grant. It carries no member or sharing privileges.
const teamPublish = Symbol("teamDocPublisher");
const teamTask = Symbol("teamTask");
type ScheduledEdit = { reminderId: string; occurrenceId: string; segmentId: string };
export function teamDocPublisher(organizationId: string, run?: ScheduledEdit) {
  return { ...teamDocReader(organizationId), [teamPublish]: true, [teamTask]: run } as const;
}
type Publisher = DocActor | ReturnType<typeof teamDocPublisher>;

export class DocError extends Error {
  constructor(public readonly code: "not_found" | "forbidden" | "invalid_doc" | "missing_file" | "version_conflict" | "visibility_conflict" | "unsupported_resources") { super(code); }
}
export const DOC_MAX_BYTES = 20 * 1024 * 1024;

async function authority(actor: Publisher, db: Database = database) {
  if (actor.userId === null) {
    if (!actor[teamPublish]) throw new DocError("not_found");
    const run = actor[teamTask];
    if (run) {
      // Bind the creator to this assistant segment. Recheck task and role under the Doc lock at commit.
      const { reminder, reminderOccurrence: occurrence, message, member } = tables;
      const [task] = await db.select({ creator: reminder.createdByUserId }).from(reminder)
        .innerJoin(occurrence, eq(occurrence.reminderId, reminder.id))
        .innerJoin(message, eq(message.turnId, occurrence.messageId))
        .where(and(
          eq(reminder.id, run.reminderId), eq(reminder.organizationId, actor.organizationId), eq(reminder.visibility, "org"),
          eq(occurrence.id, run.occurrenceId), eq(occurrence.status, "executed"),
          eq(message.id, run.segmentId), eq(message.organizationId, actor.organizationId), eq(message.role, "assistant"),
        )).for("share");
      if (!task) throw new DocError("forbidden");
      const [creator] = task.creator ? await db.select({ userId: member.userId, role: member.role }).from(member).where(and(
        eq(member.organizationId, actor.organizationId), eq(member.userId, task.creator),
      )).for("share") : [];
      return { owner: creator?.userId ?? null, admin: creator?.role === "admin", scheduled: true };
    }
    return { owner: null, admin: false };
  }
  const own = await db.query.member.findFirst({ where: { organizationId: actor.organizationId, userId: actor.userId } }).then((row) => row ?? null);
  if (!own) throw new DocError("not_found");
  return { owner: own.userId, admin: own.role === "admin" };
}
function mayManage(auth: Awaited<ReturnType<typeof authority>>, doc: { createdByUserId: string | null; visibility: string }) {
  if (auth.scheduled && doc.visibility !== "team") return false;
  return auth.admin || auth.owner === doc.createdByUserId || !!(auth.scheduled && doc.createdByUserId === null);
}
function prefix(org: string, id: string) { return `${org}/docs/${id}/`; }
function key(org: string, id: string, version: string) { return `${prefix(org, id)}${version}/index.html`; }
function validTitle(title: string) {
  const value = title.trim();
  if (!value || value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) throw new DocError("invalid_doc");
  return value;
}
export function validateDocHtml(bytes: Uint8Array, options?: { allowedRuntimeOrigin?: string }) {
  if (!bytes.byteLength || bytes.byteLength > DOC_MAX_BYTES) throw new DocError("invalid_doc");
  let html: string;
  try { html = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new DocError("invalid_doc"); }
  if (!/<html[\s>]/i.test(html) || !/<\/html\s*>/i.test(html) || html.includes("\0")) throw new DocError("invalid_doc");
  const allowedOrigin = options?.allowedRuntimeOrigin?.replace(/\/+$/, "");
  const trustedRuntimeScript = (value: string) => {
    const trimmed = value.trim();
    if (/^\/docs-runtime\/v1\/(?:mermaid\.min|ui)\.js$/.test(trimmed)) return true;
    if (allowedOrigin && (trimmed === `${allowedOrigin}/docs-runtime/v1/mermaid.min.js` || trimmed === `${allowedOrigin}/docs-runtime/v1/ui.js`)) return true;
    return false;
  };
  // Parse HTML rather than scanning strings: comments and script text are not markup.
  const root = parse(html);
  const external = (value: string) => !/^(?:data:|#|$)/i.test(value.trim());
  // Do not require a closing parenthesis: retrying a failed match at each url( is quadratic.
  const cssExternal = (value: string) => {
    if (/@import\b/i.test(value)) return true;
    for (const match of value.matchAll(/url\(\s*["']?([^"')]*)/gi)) if (external(match[1]!)) return true;
    return false;
  };
  const pending: DefaultTreeAdapterMap["node"][] = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if ("tagName" in node) {
      const attr = (name: string) => node.attrs.find(a => a.name === name)?.value;
      const scriptSrc = node.tagName === "script" ? attr("src") : undefined;
      const isTrustedScript = scriptSrc !== undefined && trustedRuntimeScript(scriptSrc);
      const resource = ["script", "img", "source", "video", "audio", "input", "image", "use"].includes(node.tagName);
      if ((!isTrustedScript && resource && ["src", "href", "poster"].some(name => {
        const value = attr(name);
        if (value === undefined || !external(value)) return false;
        return !(name === "src" && node.tagName === "img" && isHttpsDocImage(value));
      }))
        || (node.tagName === "script" && (!isTrustedScript || node.namespaceURI !== "http://www.w3.org/1999/xhtml" || node.childNodes.length > 0))
        || node.attrs.some(a => /^on/i.test(a.name))
        || (attr("srcset") !== undefined)
        || (["iframe", "object", "embed", "form", "base"].includes(node.tagName))
        || (node.tagName === "link" && /stylesheet|preload|modulepreload/i.test(attr("rel") ?? ""))
        || cssExternal(attr("style") ?? "")
        || (node.tagName === "style" && cssExternal(node.childNodes.map(n => "value" in n ? n.value : "").join("")))) {
        throw new DocError("unsupported_resources");
      }
      if (node.tagName === "template" && "content" in node) pending.push(node.content);
    }
    if ("childNodes" in node) for (const child of node.childNodes) pending.push(child);
  }
  return { size: bytes.byteLength, sha256: sha256Hex(bytes) };
}
async function authorizeDocEdit(actor: Publisher, docId: string) {
  const auth = await authority(actor);
  const doc = await database.query.doc.findFirst({ where: { id: docId, organizationId: actor.organizationId } }).then((row) => row ?? null);
  if (!doc) throw new DocError("not_found");
  if (!mayManage(auth, doc)) throw new DocError("forbidden");
  return doc;
}
async function lockDoc(tx: Database, actor: Publisher, id: string) {
  await tx.execute(sql`SELECT id FROM doc WHERE id = ${id} AND "organizationId" = ${actor.organizationId} FOR UPDATE`, "objects");
  const doc = await tx.query.doc.findFirst({ where: { id, organizationId: actor.organizationId } }).then((row) => row ?? null);
  if (!doc) throw new DocError("not_found");
  return doc;
}

async function lockedEdit(tx: Database, actor: Publisher, id: string) {
  const doc = await lockDoc(tx, actor, id);
  const auth = await authority(actor, tx);
  if (!mayManage(auth, doc)) throw new DocError("forbidden");
  return { doc, editor: auth.scheduled && doc.createdByUserId === null ? null : auth.owner };
}

async function managed(tx: Database, actor: DocActor, id: string) {
  return (await lockedEdit(tx, actor, id)).doc;
}

/** Upload immutable bytes before committing metadata; unknown commits are never blindly replayed. */
type PublicationInput = {
  actor: Publisher; blobs: BlobStore; bytes: Uint8Array; source: Uint8Array; assets: DocAsset[]; attachments?: DocAttachment[];
  title?: string; docId?: string; createId?: string; expectedVersion?: number; expectedVisibility?: "team" | "public";
  forceVersion?: boolean; allowedRuntimeOrigin?: string;
};
export async function publishDoc(input: PublicationInput) {
  let sourceSha256: string;
  try { sourceSha256 = docSourceFingerprint(input.source, input.assets, input.attachments ?? []); } catch { throw new DocError("invalid_doc"); }
  return publishValidatedDoc(input, { ...validateDocHtml(input.bytes, { allowedRuntimeOrigin: input.allowedRuntimeOrigin }), sourceSha256 });
}
async function publishValidatedDoc(input: PublicationInput, meta: { size: number; sha256: string; sourceSha256: string }) {
  const updating = input.docId !== undefined;
  if (updating
    ? (!input.docId || input.createId !== undefined || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion! < 1 || input.title !== undefined
      || (input.expectedVisibility !== undefined && input.expectedVisibility !== "team" && input.expectedVisibility !== "public"))
    : (input.expectedVersion !== undefined || input.expectedVisibility !== undefined || typeof input.title !== "string" || (input.createId !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(input.createId)))) {
    throw new DocError("invalid_doc");
  }
  const title = updating ? undefined : validTitle(input.title!);
  if (updating) {
    await authorizeDocEdit(input.actor, input.docId!);
  } else {
    await authority(input.actor);
  }
  const id = updating ? input.docId! : (input.createId ?? randomUUID()), versionId = randomUUID();
  const objectKey = key(input.actor.organizationId, id, versionId);
  const objects = input.blobs.objects();
  const versionPrefix = objectKey.slice(0, -"index.html".length);
  const uploads = [
    { path: "index.html", bytes: input.bytes },
    { path: "source.md", bytes: input.source },
    ...input.assets,
    ...(input.attachments ?? []),
  ];
  const uploadedKeys = uploads.map(a => versionPrefix + a.path);
  try {
    for (const asset of uploads) await objects.put(versionPrefix + asset.path, asset.bytes, { metadata: { sha256: sha256Hex(asset.bytes) } });
    const result = await transaction(async tx => {
      const edit = updating ? await lockedEdit(tx, input.actor, id) : undefined;
      const doc = edit ? edit.doc : await tx
          .insert(tables.doc)
          .values({
            id,
            organizationId: input.actor.organizationId,
            createdByUserId: input.actor.userId,
            title: title!,
          })
          .returning()
          .then(([row]) => requireRow(row));
      if (!updating) await authority(input.actor, tx);
      const latest = await tx.query.docVersion.findFirst({ where: { docId: id }, orderBy: { number: "desc" } }).then((row) => row ?? null);
      if (updating && latest?.number !== input.expectedVersion) throw new DocError("version_conflict");
      if (updating && input.expectedVisibility !== undefined && doc.visibility !== input.expectedVisibility) throw new DocError("visibility_conflict");
      if (latest && latest.sourceSha256 === meta.sourceSha256 && !input.forceVersion) return { doc, version: latest, changed: false };
      const version = await tx
        .insert(tables.docVersion)
        .values({
          id: versionId,
          docId: id,
          number: (latest?.number ?? 0) + 1,
          ...meta,
          createdByUserId: edit ? edit.editor : input.actor.userId,
        })
        .returning()
        .then(([row]) => requireRow(row));
      return { doc, version, changed: true };
    });
    if (!result.changed) await objects.deleteMany(uploadedKeys).catch(() => {});
    return result;
  } catch (error) {
    // Only domain failures prove the transaction rolled back. An unknown commit may become visible later.
    if (error instanceof DocError) await objects.deleteMany(uploadedKeys).catch(() => {});
    throw error;
  }
}
export async function listDocs(actor: Publisher | ReturnType<typeof teamDocReader>, options: { query?: string; offset?: number; limit?: number; sort?: string; visibility?: string; creator?: string } = {}) {
  const auth = actor.userId !== null || teamPublish in actor ? await authority(actor) : null;
  if (actor.userId === null && !actor[teamRead]) throw new DocError("not_found");
  const offset = options.offset ?? 0, limit = options.limit ?? 30;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || (options.query?.length ?? 0) > 200
    || (options.sort !== undefined && !["created", "updated"].includes(options.sort))
    || (options.visibility !== undefined && !["team", "public"].includes(options.visibility))) throw new DocError("invalid_doc");
  const where: Where<"doc"> = { organizationId: actor.organizationId,
    ...(options.query ? { title: { ilike: "%" + options.query.replace(/[\\%_]/g, "\\$&") + "%" } } : {}),
    ...(options.visibility ? { visibility: options.visibility } : {}),
    ...(options.creator ? { createdByUserId: options.creator === "deleted" ? { isNull: true } : options.creator } : {}) };
  // The latest publication time is derived from versions, never persisted twice.
  const ordered = options.sort === "updated" ? await database.execute<{ id: string }>(sql`
    SELECT d.id FROM doc d JOIN doc_version v ON v."docId" = d.id
    WHERE d."organizationId" = ${actor.organizationId}
      AND (${options.query ?? ""} = '' OR strpos(lower(d.title), lower(${options.query ?? ""})) > 0)
      AND (${options.visibility ?? ""} = '' OR d.visibility = ${options.visibility ?? ""})
      AND (${options.creator ?? ""} = '' OR d."createdByUserId" = ${options.creator ?? ""}
        OR (${options.creator ?? ""} = 'deleted' AND d."createdByUserId" IS NULL))
    GROUP BY d.id ORDER BY max(v."createdAt") DESC, d.id DESC OFFSET ${offset} LIMIT ${limit + 1}`, "objects") : null;
  const [rows, total, creators] = await Promise.all([
    database.query.doc.findMany({
      where: ordered ? { ...where, id: { in: ordered.map((d) => d.id) } } : where,
      orderBy: { createdAt: "desc", id: "desc" },
      ...(ordered ? {} : { offset, limit: limit + 1 }),
      with: { creator: { columns: { name: true } }, versions: { orderBy: { number: "desc" }, limit: 1 } },
    }),
    database.$count(tables.doc, whereSql("doc", where)),
    database.selectDistinct({ id: tables.doc.createdByUserId, name: tables.user.name }).from(tables.doc).leftJoin(tables.user, eq(tables.doc.createdByUserId, tables.user.id)).where(eq(tables.doc.organizationId, actor.organizationId)),
  ]);
  if (ordered) { const positions = new Map(ordered.map((d, i) => [d.id, i])); rows.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!); }
  return { items: rows.slice(0, limit).map(({ versions, creator, ...doc }) => ({ ...doc, creatorName: creator?.name ?? null, canManage: !!auth && mayManage(auth, doc), version: versions[0] ?? null })),
    nextOffset: (ordered?.length ?? rows.length) > limit ? offset + limit : null, total,
    creators: creators.map(d => ({ id: d.id ?? "deleted", name: d.name })) };
}
export async function readDoc(input: { [teamRead]?: true; [teamPublish]?: true; [teamTask]?: ScheduledEdit; docId: string; userId?: string | null; version?: number; organizationId?: string }) {
  const doc = await database.query.doc.findFirst({ where: { id: input.docId } }).then((row) => row ?? null);
  if (!doc || (input.organizationId && doc.organizationId !== input.organizationId)) throw new DocError("not_found");
  const member = input.userId ? await database.query.member.findFirst({ where: { organizationId: doc.organizationId, userId: input.userId } }).then((row) => row ?? null) : null;
  const teamReader = input[teamRead] && input.organizationId === doc.organizationId && input.userId === null;
  if (!member && !teamReader && (input.organizationId || doc.visibility !== "public" || input.version !== undefined)) throw new DocError("not_found");
  if (input.version !== undefined && (!Number.isSafeInteger(input.version) || input.version < 1)) throw new DocError("invalid_doc");
  const current = await database.query.docVersion.findFirst({ where: { docId: doc.id }, orderBy: { number: "desc" } }).then((row) => row ?? null);
  const version = input.version === undefined || input.version === current?.number ? current
    : await database.query.docVersion.findFirst({ where: { docId: doc.id, number: input.version } }).then((row) => row ?? null);
  if (!version || !current) throw new DocError("not_found");
  const auth = member ? await authority({ organizationId: doc.organizationId, userId: member.userId })
    : teamReader && input[teamPublish] ? await authority(teamDocPublisher(doc.organizationId, input[teamTask])) : null;
  return { doc, version, currentVersion: current.number, member: Boolean(member), canManage: !!auth && mayManage(auth, doc) };
}
type DocHtmlInput = Parameters<typeof readDoc>[0] & { blobs: BlobStore; snapshot?: string };

async function readDocHtmlVersion(input: DocHtmlInput) {
  const found = await readDoc(input);
  if (input.snapshot !== undefined && found.version.sourceSha256 !== input.snapshot) throw new DocError("not_found");
  return found;
}

export async function openDocHtml(input: DocHtmlInput & { signal?: AbortSignal }) {
  const found = await readDocHtmlVersion(input);
  const object = await input.blobs.objects().openStream(key(found.doc.organizationId, found.doc.id, found.version.id), input.signal);
  if (!object || object.size !== found.version.size) {
    await object?.body.cancel();
    throw new DocError("missing_file");
  }
  return { ...found, body: object.body };
}

async function verifiedDocHtml(blobs: BlobStore, found: Awaited<ReturnType<typeof readDoc>>) {
  const stored = await blobs.objects().get(key(found.doc.organizationId, found.doc.id, found.version.id));
  if (!stored || stored.bytes.byteLength !== found.version.size || sha256Hex(stored.bytes) !== found.version.sha256) throw new DocError("missing_file");
  return stored.bytes;
}

export async function readDocHtml(input: DocHtmlInput) {
  const found = await readDocHtmlVersion(input);
  return { ...found, bytes: await verifiedDocHtml(input.blobs, found) };
}

export async function readDocPdf(input: DocHtmlInput, render: (html: Uint8Array) => Promise<Uint8Array>) {
  const found = await readDocHtmlVersion(input);
  const { blobs } = input;
  const objects = blobs.objects();
  // Published artifacts live outside the team and member filesystem prefixes.
  const pdfKey = `${prefix(found.doc.organizationId, found.doc.id)}${found.version.id}/index.pdf`;
  const cached = await objects.get(pdfKey);
  if (cached) return { ...found, bytes: cached.bytes };
  const bytes = await render(await verifiedDocHtml(blobs, found));
  await objects.put(pdfKey, bytes, { contentType: "application/pdf" });
  return { ...found, bytes };
}
async function readVerifiedVersionSource(
  blobs: BlobStore,
  target: { organizationId: string; docId: string; versionId: string; sourceSha256: string },
) {
  const objects = blobs.objects();
  const base = key(target.organizationId, target.docId, target.versionId).replace(/index\.html$/, "");
  const readBounded = async (path: string, max: number) => {
    const meta = await objects.head(base + path);
    if (!meta || meta.size <= 0 || meta.size > max) throw new DocError("missing_file");
    const stored = await objects.get(base + path);
    if (!stored || stored.bytes.byteLength !== meta.size || stored.bytes.byteLength > max) throw new DocError("missing_file");
    return stored.bytes;
  };
  const source = await readBounded("source.md", DOC_SOURCE_MAX_BYTES);
  const assets: DocAsset[] = [];
  let remaining = DOC_ASSET_MAX_BYTES;
  for await (const item of objects.list(base + "assets/", { limit: DOC_MAX_ASSETS + 1 })) {
    const path = item.key.slice(base.length);
    if (assets.length >= DOC_MAX_ASSETS || !DOC_ASSET_PATH.test(path) || item.size > remaining) throw new DocError("missing_file");
    const bytes = await readBounded(path, remaining);
    remaining -= bytes.byteLength;
    assets.push({ path, bytes });
  }
  const attachments: DocAttachment[] = [];
  let attachmentRemaining = DOC_ATTACHMENT_MAX_BYTES;
  for await (const item of objects.list(base + "attachments/", { limit: DOC_MAX_ATTACHMENTS + 1 })) {
    const path = item.key.slice(base.length);
    if (attachments.length >= DOC_MAX_ATTACHMENTS || !isValidDocAttachmentPath(path) || item.size > attachmentRemaining) throw new DocError("missing_file");
    const bytes = await readBounded(path, attachmentRemaining);
    attachmentRemaining -= bytes.byteLength;
    attachments.push({ path, bytes });
  }
  attachments.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  try { if (docSourceFingerprint(source, assets, attachments) !== target.sourceSha256) throw new Error("corrupt"); }
  catch { throw new DocError("missing_file"); }
  return { source, assets, attachments };
}
/** Source drafts require team access even when the rendered snapshot is public. */
export async function readDocSource(input: Parameters<typeof readDocHtml>[0]) {
  const found = await readDoc(input);
  if (!found.member && !input[teamRead]) throw new DocError("not_found");
  const verified = await readVerifiedVersionSource(input.blobs, {
    organizationId: found.doc.organizationId,
    docId: found.doc.id,
    versionId: found.version.id,
    sourceSha256: found.version.sourceSha256,
  });
  return { ...found, ...verified };
}
/**
 * Reuses centralized edit authorization before carrying forward attachments on an omitted-attachments update:
 * checks input validity, org membership/existence (`not_found`), manage authority (`forbidden`, even for
 * nonexistent/stale `expectedVersion`), and latest version match (`version_conflict`) before reading blobs.
 */
export async function readDocCarryForwardAttachments(input: {
  actor: Publisher;
  docId: string;
  expectedVersion?: number;
  title?: string;
  blobs: BlobStore;
}) {
  if (!input.docId || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion! < 1 || input.title !== undefined) {
    throw new DocError("invalid_doc");
  }
  const doc = await authorizeDocEdit(input.actor, input.docId);
  const latest = await database.query.docVersion.findFirst({ where: { docId: doc.id }, orderBy: { number: "desc" } }).then((row) => row ?? null);
  if (!latest || latest.number !== input.expectedVersion) throw new DocError("version_conflict");
  const verified = await readVerifiedVersionSource(input.blobs, {
    organizationId: doc.organizationId,
    docId: doc.id,
    versionId: latest.id,
    sourceSha256: latest.sourceSha256,
  });
  return { doc, version: latest, attachments: verified.attachments };
}
export async function listDocVersionAttachments(
  blobs: BlobStore,
  target: { organizationId: string; docId: string; versionId: string },
): Promise<DocAttachmentMeta[]> {
  const base = key(target.organizationId, target.docId, target.versionId).replace(/index\.html$/, "");
  const attachments: DocAttachmentMeta[] = [];
  for await (const item of blobs.objects().list(base + "attachments/", { limit: DOC_MAX_ATTACHMENTS + 1 })) {
    const rel = item.key.slice(base.length);
    if (attachments.length >= DOC_MAX_ATTACHMENTS || !isValidDocAttachmentPath(rel) || item.size <= 0 || item.size > DOC_ATTACHMENT_MAX_BYTES) {
      throw new DocError("missing_file");
    }
    attachments.push({ name: rel.slice("attachments/".length), size: item.size });
  }
  attachments.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return attachments;
}
export async function listDocAttachments(input: Parameters<typeof readDoc>[0] & { blobs: BlobStore }): Promise<DocAttachmentMeta[]> {
  const found = await readDoc(input);
  return listDocVersionAttachments(input.blobs, {
    organizationId: found.doc.organizationId,
    docId: found.doc.id,
    versionId: found.version.id,
  });
}
export async function openDocAttachment(input: Parameters<typeof readDoc>[0] & { name: string; snapshot?: string; blobs: BlobStore; signal?: AbortSignal }) {
  if (!isValidDocAttachmentName(input.name)) throw new DocError("invalid_doc");
  if (input.snapshot !== undefined && !DOC_SNAPSHOT_SHA256.test(input.snapshot)) throw new DocError("invalid_doc");
  const found = await readDoc(input);
  let targetVersion = found.version;
  if (input.snapshot !== undefined && found.version.sourceSha256 !== input.snapshot) {
    // Public anonymous readers may only download from the current latest snapshot; if the open page became stale, deny with 404.
    if (!found.member || input.version !== undefined) throw new DocError("not_found");
    const matched = await database.query.docVersion
      .findFirst({ where: { docId: found.doc.id, sourceSha256: input.snapshot }, orderBy: { number: "desc" } })
      .then((row) => row ?? null);
    if (!matched) throw new DocError("not_found");
    targetVersion = matched;
  }
  const base = key(found.doc.organizationId, found.doc.id, targetVersion.id).replace(/index\.html$/, "");
  const object = await input.blobs.objects().openStream(`${base}attachments/${input.name}`, input.signal);
  if (!object) throw new DocError("not_found");
  if (typeof object.size !== "number" || object.size <= 0 || object.size > DOC_ATTACHMENT_MAX_BYTES) {
    await object.body.cancel();
    throw new DocError("missing_file");
  }
  return { ...found, version: targetVersion, name: input.name, size: object.size, body: object.body };
}
export async function listDocVersions(actor: DocActor, docId: string) {
  await readDoc({ docId, userId: actor.userId, organizationId: actor.organizationId });
  return database.query.docVersion.findMany({ where: { docId }, orderBy: { number: "desc" }, with: { publisher: { columns: { name: true } } } });
}
/** Publish the entire reviewed set atomically. Cleanup can only touch unchanged originals. */
export async function applyDocReview(
  actor: DocActor, snapshots: { id: string; version: number; title: string; visibility: string }[],
  action: "publish" | "rollback" | "discard",
) {
  return transaction(async tx => {
    const changed: string[] = [];
    // All Doc writers lock the parent before checking versions. Take locks in stable order.
    for (const snapshot of [...snapshots].sort((a, b) => a.id.localeCompare(b.id))) {
      const doc = action === "publish" ? await managed(tx, actor, snapshot.id)
        : await lockDoc(tx, actor, snapshot.id).catch(error => {
          if (error instanceof DocError && error.code === "not_found") return null;
          throw error;
        });
      const latest = doc && await tx.query.docVersion.findFirst({
        where: { docId: doc.id }, orderBy: { number: "desc" }, columns: { number: true },
      });
      if (!doc || !latest || doc.createdByUserId !== actor.userId || snapshot.visibility !== "team" ||
          doc.visibility !== (action === "rollback" ? "public" : "team") ||
          doc.title !== snapshot.title || latest.number !== snapshot.version) {
        if (action === "publish") throw new DocError("version_conflict");
        continue;
      }
      if (action === "discard") await tx.delete(tables.doc).where(eq(tables.doc.id, doc.id));
      else await tx.update(tables.doc).set({ visibility: action === "publish" ? "public" : "team" }).where(eq(tables.doc.id, doc.id));
      changed.push(doc.id);
    }
    return changed;
  });
}

export async function updateDoc(actor: DocActor, docId: string, patch: { title?: string; visibility?: "team" | "public" }) {
  return (await updateDocWithPreviousVisibility(actor, docId, patch)).doc;
}
export async function updateDocWithPreviousVisibility(actor: DocActor, docId: string, patch: { title?: string; visibility?: "team" | "public" }) {
  if (patch.title === undefined && patch.visibility === undefined) throw new DocError("invalid_doc");
  const title = patch.title === undefined ? undefined : validTitle(patch.title);
  if (patch.visibility !== undefined && !["team", "public"].includes(patch.visibility)) throw new DocError("invalid_doc");
  return transaction(async tx => {
    const previous = await managed(tx, actor, docId);
    const [row] = await tx.update(tables.doc).set({ title, visibility: patch.visibility }).where(eq(tables.doc.id, docId)).returning();
    return { doc: requireRow(row), previousVisibility: previous.visibility };
  });
}
export async function restoreDoc(actor: DocActor, docId: string, version: number, expectedVersion: number, blobs: BlobStore) {
  const source = await readDocSource({ docId, version, userId: actor.userId, organizationId: actor.organizationId, blobs });
  if (!source.canManage) throw new DocError("forbidden");
  const html = await readDocHtml({ docId, version, userId: actor.userId, organizationId: actor.organizationId, blobs });
  // Restore the verified immutable snapshot even if publication preflight rules have since changed.
  return publishValidatedDoc({ actor, blobs, docId, expectedVersion, bytes: html.bytes, source: source.source, assets: source.assets, attachments: source.attachments, forceVersion: true }, { size: source.version.size, sha256: source.version.sha256, sourceSha256: source.version.sourceSha256 });
}
export async function deleteDoc(actor: DocActor, docId: string, blobs: BlobStore, confirmed?: { title: string; visibility: string }) {
  await transaction(async tx => {
    const doc = await managed(tx, actor, docId);
    if (confirmed && doc.visibility !== confirmed.visibility) throw new DocError("visibility_conflict");
    if (confirmed && doc.title !== confirmed.title) throw new DocError("version_conflict");
    await tx.delete(tables.doc).where(eq(tables.doc.id, docId)).returning().then(([row]) => requireRow(row));
  });
  try {
    let keys: string[] = [];
    for await (const object of blobs.objects().list(prefix(actor.organizationId, docId))) {
      keys.push(object.key);
      if (keys.length >= 256) { await blobs.objects().deleteMany(keys); keys = []; }
    }
    await blobs.objects().deleteMany(keys);
    return { deleted: true, cleanupPending: false };
  } catch { return { deleted: true, cleanupPending: true }; }
}

/**
 * Collect doc-owned bytes after doc/team deletion or interrupted publication.
 * A 24-hour grace exceeds the two-hour turn limit, so an upload not yet committed is not collected.
 * No state table is needed: immutable keys carry the version ID and its FK determines retention.
 */
export async function pruneDocArtifacts(blobs: BlobStore, options: { now?: Date; signal?: AbortSignal } = {}) {
  const objects = blobs.objects();
  const cutoff = (options.now ?? new Date()).getTime() - 24 * 60 * 60 * 1000;
  let removed = 0;
  const roots = await objects.listDirectory("");
  for (const root of roots.prefixes) {
    if (options.signal?.aborted) break;
    // List only the doc namespace, never traverse personal workspaces or skill blobs.
    const organizationId = root.slice(0, -1);
    const pending: { key: string; docId: string; versionId: string }[] = [];
    async function flush() {
      if (!pending.length || options.signal?.aborted) return;
      const live = await database.query.docVersion.findMany({
        where: { id: { in: [...new Set(pending.map((item) => item.versionId))] }, doc: { organizationId } },
        columns: { id: true, docId: true },
      });
      const docByVersion = new Map(live.map((version) => [version.id, version.docId]));
      const orphanKeys = pending.filter((item) => docByVersion.get(item.versionId) !== item.docId).map((item) => item.key);
      if (orphanKeys.length) await objects.deleteMany(orphanKeys);
      removed += orphanKeys.length;
      pending.length = 0;
    }
    for await (const object of objects.list(`${root}docs/`)) {
      if (options.signal?.aborted) return { removed };
      if (object.mtime.getTime() > cutoff) continue;
      const relative = object.key.slice(`${root}docs/`.length).split("/");
      const subPath = relative.slice(2).join("/");
      if (!(relative.length === 3 && ["index.html", "index.pdf", "source.md"].includes(relative[2]!))
        && !(relative.length === 4 && (DOC_ASSET_PATH.test(subPath) || isValidDocAttachmentPath(subPath)))) continue;
      const [docId, versionId] = relative;
      pending.push({ key: object.key, docId: docId!, versionId: versionId! });
      // Bound both the database query and the retained listing buffer.
      if (pending.length >= 256) await flush();
    }
    await flush();
  }
  return { removed };
}
