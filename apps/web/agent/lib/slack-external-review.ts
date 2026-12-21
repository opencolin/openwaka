import { randomUUID } from "node:crypto";
import type { SlackApiOptions } from "@chat-adapter/slack/api";
import { applyDocReview, db, deletePrefixObjects, DocError } from "@waka/db";
import { sql, type SQL } from "drizzle-orm";
import type { ChannelEventContext } from "eve/channels";
import type { SlackEventContext } from "eve/channels/slack";

import { captureProductEvent } from "../../lib/analytics/product-server";
import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { docsPublicOrigin } from "../../lib/docs-origin";
import { docReaderPath } from "../../lib/doc-path";
import { isSlackExternalPermissionsEnabled, isSlackExternalUxEnabled } from "../../lib/feature-flags";
import type { Locale } from "../../lib/locale";
import { isOrgAdminRole } from "../../lib/api/org-role";
import { appBaseURL } from "../../lib/auth/origin";
import { resolveSlackChannelPolicy, saveSlackChannelPolicies } from "../../lib/slack-channel-policy";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import type { SlackReviewRecipient } from "./chat-audience";
import { memberLocale } from "./connector-sign-in";
import { slackDeliveryTarget } from "./slack-auth";
import { readSlackRoom, slackChannelHasMember, SLACK_VERIFICATION_MS } from "./slack-channel-meta";
import { buildSlackReplyPayload, linkifySlackMarkdown } from "./slack-markdown";
import { teamAdminsForOrg } from "./runtime-capabilities";
import { resolveSlackMember } from "./slack-member";
import { fetchSlack, slackWebhookContext } from "./slack-webhook";
import { memberScope, record, type MemberAuth } from "./tool-support";

export const SLACK_EXT_REVIEW_POST_ACTION_ID = "waka_ext_review_post";
export const SLACK_EXT_REVIEW_REJECT_ACTION_ID = "waka_ext_review_reject";
export const SLACK_EXT_REVIEW_POST_AUTO_ACTION_ID = "waka_ext_review_post_auto";
export const SLACK_EXT_REVIEW_ACTION_IDS = new Set([
  SLACK_EXT_REVIEW_POST_ACTION_ID, SLACK_EXT_REVIEW_POST_AUTO_ACTION_ID, SLACK_EXT_REVIEW_REJECT_ACTION_ID,
]);

type Context = ChannelEventContext<SlackEventContext>;
type FileRef = { key: string; filename: string };
type DocRef = { id: string; title: string; version: number; visibility: string; url: string };
type Review = {
  connectionId: string;
  orgId: string;
  memberId: string;
  userId: string;
  teamId: string;
  slackUserId: string;
  channelId: string;
  threadTs: string; // Empty for a top-level channel post.
  post?: true; // An explicitly targeted post, including replies outside the original thread.
  locale: Locale;
  text: string;
  files: FileRef[];
  docs: DocRef[];
  dmChannelId: string;
  messages: string[];
  previews: string[];
};

function reviewActor(review: Review, key: string) {
  return { orgId: review.orgId, userId: review.userId, key, source: "agent" as const };
}

const copy = {
  en: {
    legacyWarning: (channel: string) => `The thread in <#${channel}> may include external people. Review before posting.`,
    legacyDocWarning: (channel: string) => `Approval makes these Docs public. Anyone with the link can view them. Waka will post the links in <#${channel}>.`,
    newPost: (channel: string) => `Once you approve, Waka will publish a new post in <#${channel}>.`,
    legacyPost: "Post here",
    warning: (channel: string, link?: string) =>
      `Posts in <#${channel}>${link ? ` as a reply in <${link}|this thread>` : ""} once you approve.`,
    note: "External channels need a review by default, so internal info isn't shared by mistake.",
    docWarning: "Approval makes these Docs public. Anyone with the link can view them.",
    post: (name?: string) => name ? `Post to #${name}` : "Post to thread", reject: "Reject",
    failed: "I couldn't send the review to your DM. Nothing was posted. Please try again.",
    stale: "A Doc changed after the preview. Nothing was posted. Please request a fresh review.",
    retry: "I couldn't post the draft. You can retry from the review card.",
    partial: "Only part of the draft was posted. Check the thread before sending anything else.",
    adminHint: (admins: string) => `To post directly, ask an admin (${admins}).`,
    postAuto: "Post and stop asking here",
    autoConfirmTitle: "Post directly from now on?",
    autoConfirm: (channel?: string) => `Waka will post replies and new messages in ${channel ? "#" + channel : "this channel"} without asking you first. Email, scheduled tasks and paid lookups still need approval. You can switch back any time by telling Waka.`,
    autoConfirmYes: "Post directly", autoConfirmNo: "Cancel",
    autoOn: (channel: string, settings?: string) => `Posted. From now on Waka replies in <#${channel}> directly. To review replies first again, tell Waka in a DM, or change it in ${settings ? `<${settings}|Chat apps>` : "Chat apps"}.`,
    autoFailed: "Posted, but the channel setting didn't change. Waka will keep asking you first. Try again from Chat apps.",
    autoNotAdmin: "Posted. Only team admins can turn on direct posting, so Waka will keep asking you first here.",
  },
  zh: {
    legacyWarning: (channel: string) => `<#${channel}> 的原消息串中可能有外部人员，请确认后再发送。`,
    legacyDocWarning: (channel: string) => `确认后，这些文档将公开，任何有链接的人都能查看。Waka 会把链接发到 <#${channel}> 的原消息串。`,
    newPost: (channel: string) => `确认后，Waka 会在 <#${channel}> 发布一条新消息。`,
    legacyPost: "发送到群里",
    warning: (channel: string, link?: string) =>
      `确认后将以回复形式发送到 <#${channel}> 的${link ? `<${link}|原消息串>` : "原消息串"}。`,
    note: "外部频道默认先确认，以防误发内部信息。",
    docWarning: "确认后，这些文档将公开，任何有链接的人都能查看。",
    post: (name?: string) => name ? `发送到 #${name}` : "发送到群里", reject: "拒绝",
    failed: "无法私信你审核草稿，群里没有发送任何内容。请重试。",
    stale: "文档在预览后有改动，未发送。请重新发起审核。",
    retry: "草稿发送失败，请在审核卡片上重试。",
    partial: "草稿只发送了一部分。请先查看原消息串，再决定是否补发。",
    adminHint: (admins: string) => `想直接发送，请找管理员（${admins}）开启。`,
    postAuto: "发送，以后这个群直接发",
    autoConfirmTitle: "以后直接发送？",
    autoConfirm: (channel?: string) => `以后 Waka 在${channel ? " #" + channel + " " : "这个频道"}的回复和新消息都会直接发出，不再先给你确认。发邮件、定时任务、付费查询仍需批准。随时可以跟 Waka 说改回来。`,
    autoConfirmYes: "直接发送", autoConfirmNo: "取消",
    autoOn: (channel: string, settings?: string) => `已发送。以后 Waka 在 <#${channel}> 会直接回复。想改回先确认，私聊 Waka 说一声，或在${settings ? ` <${settings}|聊天应用> ` : "聊天应用里"}修改。`,
    autoFailed: "已发送，但频道设置没有改成功，Waka 仍会先给你确认。请在聊天应用里再试一次。",
    autoNotAdmin: "已发送。只有团队管理员能改成直接发送，所以这里 Waka 仍会先给你确认。",
  },
  "pt-BR": {
    legacyWarning: (channel: string) => `A conversa em <#${channel}> pode incluir pessoas externas. Revise antes de publicar.`,
    legacyDocWarning: (channel: string) => `Ao aprovar, você torna estes documentos públicos. Qualquer pessoa com o link poderá vê-los. A Waka publicará os links em <#${channel}>.`,
    newPost: (channel: string) => `Quando você aprovar, a Waka publicará uma nova mensagem em <#${channel}>.`,
    legacyPost: "Publicar aqui",
    warning: (channel: string, link?: string) =>
      `Ao aprovar, a Waka publica a resposta em <#${channel}>${link ? ` <${link}|nesta conversa>` : ""}.`,
    note: "Canais externos passam por revisão por padrão, para evitar compartilhar dados internos.",
    docWarning: "Ao aprovar, você torna estes documentos públicos. Qualquer pessoa com o link poderá vê-los.",
    post: (name?: string) => name ? `Publicar em #${name}` : "Publicar no canal", reject: "Rejeitar",
    failed: "Não consegui enviar a prévia por mensagem direta. Nada foi publicado. Tente de novo.",
    stale: "Um documento mudou após a prévia. Nada foi publicado. Peça uma nova revisão.",
    retry: "Não consegui publicar o rascunho. Tente novamente pelo cartão de revisão.",
    partial: "Só parte do rascunho foi publicada. Confira a conversa antes de enviar mais conteúdo.",
    adminHint: (admins: string) => `Para publicar direto, peça a um admin (${admins}).`,
    postAuto: "Publicar e não perguntar mais aqui",
    autoConfirmTitle: "Publicar direto daqui em diante?",
    autoConfirm: (channel?: string) => `A Waka vai publicar respostas e novas mensagens ${channel ? "em #" + channel : "neste canal"} sem perguntar antes. E-mails, tarefas agendadas e consultas pagas ainda precisam de aprovação. Você pode voltar atrás a qualquer momento falando com a Waka.`,
    autoConfirmYes: "Publicar direto", autoConfirmNo: "Cancelar",
    autoOn: (channel: string, settings?: string) => `Publicado. Daqui em diante a Waka responde direto em <#${channel}>. Para voltar a revisar antes, peça à Waka por mensagem direta ou altere em ${settings ? `<${settings}|Apps de mensagem>` : "Apps de mensagem"}.`,
    autoFailed: "Publicado, mas a configuração do canal não mudou. A Waka continuará perguntando antes. Tente de novo em Apps de mensagem.",
    autoNotAdmin: "Publicado. Só admins da equipe podem ativar a publicação direta, então a Waka continuará perguntando antes aqui.",
  },
  de: {
    legacyWarning: (channel: string) => `Der Thread in <#${channel}> kann externe Personen enthalten. Prüfen Sie den Entwurf vor dem Veröffentlichen.`,
    legacyDocWarning: (channel: string) => `Mit der Freigabe werden diese Dokumente öffentlich. Jeder mit dem Link kann sie ansehen. Waka veröffentlicht die Links in <#${channel}>.`,
    newPost: (channel: string) => `Nach Ihrer Freigabe veröffentlicht Waka einen neuen Beitrag in <#${channel}>.`,
    legacyPost: "Hier veröffentlichen",
    warning: (channel: string, link?: string) =>
      `Wird nach Ihrer Freigabe in <#${channel}>${link ? ` als Antwort in <${link}|diesem Thread>` : ""} veröffentlicht.`,
    note: "Externe Kanäle werden standardmäßig vorher geprüft, damit keine internen Daten geteilt werden.",
    docWarning: "Mit der Freigabe werden diese Dokumente öffentlich. Jeder mit dem Link kann sie ansehen.",
    post: (name?: string) => name ? `In #${name} veröffentlichen` : "Im Thread veröffentlichen", reject: "Ablehnen",
    failed: "Ich konnte den Entwurf nicht zur Prüfung per Direktnachricht senden. Es wurde nichts veröffentlicht. Bitte versuchen Sie es erneut.",
    stale: "Ein Dokument wurde seit der Vorschau geändert. Es wurde nichts gepostet. Bitte fordern Sie eine neue Prüfung an.",
    retry: "Ich konnte den Entwurf nicht veröffentlichen. Sie können es über die Vorschaukarte erneut versuchen.",
    partial: "Nur ein Teil des Entwurfs wurde veröffentlicht. Prüfen Sie den Thread, bevor Sie weitere Inhalte senden.",
    adminHint: (admins: string) => `Für direktes Posten einen Admin fragen (${admins}).`,
    postAuto: "Posten und hier nicht mehr fragen",
    autoConfirmTitle: "Ab jetzt direkt posten?",
    autoConfirm: (channel?: string) => `Waka postet Antworten und neue Nachrichten ${channel ? "in #" + channel : "in diesem Kanal"} ohne vorherige Rückfrage. E-Mails, geplante Aufgaben und kostenpflichtige Abfragen brauchen weiter eine Freigabe. Sie können das jederzeit bei Waka zurückstellen.`,
    autoConfirmYes: "Direkt posten", autoConfirmNo: "Abbrechen",
    autoOn: (channel: string, settings?: string) => `Gepostet. Ab jetzt antwortet Waka in <#${channel}> direkt. Um Antworten wieder vorher zu prüfen, sagen Sie es Waka per Direktnachricht oder ändern Sie es unter ${settings ? `<${settings}|Chat-Apps>` : "Chat-Apps"}.`,
    autoFailed: "Gepostet, aber die Kanaleinstellung wurde nicht geändert. Waka fragt weiterhin vorher. Versuchen Sie es unter Chat-Apps erneut.",
    autoNotAdmin: "Gepostet. Nur Team-Admins können direktes Posten einschalten, daher fragt Waka hier weiterhin vorher.",
  },
};

const filePrefix = (orgId: string) => `openwaka:slack-review-files:${orgId}`;
const docPrefix = (orgId: string) => `openwaka:slack-review-docs:${orgId}`;
const reviewPrefix = (orgId: string) => `openwaka:slack-review:${orgId}`;
const turnPrefix = (orgId: string) => `openwaka:slack-review-turn:${orgId}`;
const expires = () => new Date(Date.now() + 24 * 60 * 60_000).toISOString();

// Eve can number turns locally to a session, including separate sessions in the same Slack thread.
const turnKey = (sessionId: string, turnId: string) => JSON.stringify([sessionId, turnId]);

export async function markExternalSlackTurn(orgId: string, sessionId: string, turnId: string, userId: string | null) {
  await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    VALUES (${turnPrefix(orgId)}, ${turnKey(sessionId, turnId)}, ${JSON.stringify({ userId })}, ${expires()})
    ON CONFLICT (key_prefix, cache_key) DO UPDATE SET expires_at = EXCLUDED.expires_at
  `);
}

export async function isExternalSlackTurn(orgId: string, sessionId: string, turnId: string) {
  const [row] = await db.execute<{ value: string }>(sql`
    SELECT value FROM chat_state_cache
    WHERE key_prefix IN (${turnPrefix(orgId)}, ${docPrefix(orgId)}) AND cache_key = ${turnKey(sessionId, turnId)} AND expires_at > now()
  `, "objects");
  return Boolean(row);
}

export async function hasSlackReview(session: { id: string; auth: MemberAuth }, turnId?: string) {
  if (session.auth.current?.authenticator !== "waka-slack" || !session.id || !turnId) return false;
  const scope = memberScope(session.auth);
  return !!scope && isExternalSlackTurn(scope.orgId, session.id, turnId);
}

async function clearExternalSlackTurn(orgId: string, sessionId: string, turnId: string) {
  await db.execute(sql`
    DELETE FROM chat_state_cache WHERE key_prefix = ${turnPrefix(orgId)} AND cache_key = ${turnKey(sessionId, turnId)}
  `);
}

// Staged items retain the requester until a Review owns them, including turns that never settle.
async function stage(prefix: string, sessionId: string, turnId: string, item: FileRef | DocRef, userId: string) {
  await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    VALUES (${prefix}, ${turnKey(sessionId, turnId)}, ${JSON.stringify([{ ...item, userId }])}, ${expires()})
    ON CONFLICT (key_prefix, cache_key) DO UPDATE
    SET value = (chat_state_cache.value::jsonb || EXCLUDED.value::jsonb)::text, expires_at = EXCLUDED.expires_at
  `);
}

export function stageSlackDoc(orgId: string, sessionId: string, turnId: string, doc: DocRef, userId: string) {
  return stage(docPrefix(orgId), sessionId, turnId, doc, userId);
}

export async function stageSlackFile(
  orgId: string, sessionId: string, turnId: string, upload: { filename: string; data: Uint8Array }, signal: AbortSignal, userId: string,
) {
  const blobs = workspaceBlobStore(process.env, orgId);
  const key = `${orgId}/slack-external-review/${randomUUID()}`;
  try {
    await blobs.put(key, upload.data);
    signal.throwIfAborted();
    await stage(filePrefix(orgId), sessionId, turnId, { key, filename: upload.filename }, userId);
  } catch (error) {
    await blobs.delete(key);
    throw error;
  }
}

async function takeStaged(orgId: string, sessionId: string, turnId: string) {
  const rows = await db.execute<{ key_prefix: string; value: string }>(sql`
    DELETE FROM chat_state_cache WHERE key_prefix IN (${filePrefix(orgId)}, ${docPrefix(orgId)})
      AND cache_key = ${turnKey(sessionId, turnId)} RETURNING key_prefix, value
  `, "objects");
  const staged: Pick<Review, "files" | "docs"> = { files: [], docs: [] };
  for (const row of rows) {
    if (row.key_prefix === filePrefix(orgId)) staged.files = JSON.parse(row.value);
    else staged.docs = JSON.parse(row.value);
  }
  return staged;
}

async function removeDocs(orgId: string, userId: string, docs: DocRef[]) {
  if (!docs.length) return;
  const blobs = workspaceBlobStore(process.env, orgId);
  try {
    const deleted = await applyDocReview({ organizationId: orgId, userId }, docs, "discard");
    for (const id of deleted) await deletePrefixObjects(blobs.objects(), `${orgId}/docs/${id}/`);
  } catch {
    console.warn("Slack review Doc cleanup failed");
  }
}

async function removeFiles(orgId: string, files: FileRef[]) {
  for (const file of files) {
    try {
      await workspaceBlobStore(process.env, orgId).delete(file.key);
    } catch {
      console.warn("Slack review blob cleanup failed");
    }
  }
}

function slackApi(token: string) {
  return { token, fetch: fetchSlack, unfurlLinks: false, unfurlMedia: false };
}

async function cleanup(review: Review, api?: SlackApiOptions, approved = false) {
  if (!approved) await removeDocs(review.orgId, review.userId, review.docs ?? []);
  await removeFiles(review.orgId, review.files);
  if (!api) return;
  const { assertSlackOk, callSlackApi, deleteSlackMessage } = await import("@chat-adapter/slack/api");
  for (const file of review.previews) {
    await callSlackApi("files.delete", { file }, api).then(result => assertSlackOk("files.delete", result))
      .catch(() => console.warn("Slack review file cleanup failed"));
  }
  for (const ts of review.messages) {
    await deleteSlackMessage({ ...api, channel: review.dmChannelId, ts })
      .catch(() => console.warn("Slack review message cleanup failed"));
  }
}

async function discardReview(review: Review) {
  const connection = await slackConnectionForTeam(review.teamId).catch(() => null);
  await cleanup(review, connection?.id === review.connectionId ? slackApi(connection.botToken) : undefined);
}

async function clearReviews(orgId: string, filter: SQL, expired = false) {
  const rows = await db.execute<{ key_prefix: string; cache_key: string; value: string }>(sql`
    DELETE FROM chat_state_cache
    WHERE key_prefix IN (${filePrefix(orgId)}, ${docPrefix(orgId)}, ${reviewPrefix(orgId)}, ${turnPrefix(orgId)})
      AND ${filter} RETURNING key_prefix, cache_key, value
  `, "objects");
  for (const row of rows) {
    if (row.key_prefix === turnPrefix(orgId)) continue;
    if (row.key_prefix === filePrefix(orgId)) await removeFiles(orgId, JSON.parse(row.value));
    else if (row.key_prefix === docPrefix(orgId)) {
      const docs: (DocRef & { userId: string })[] = JSON.parse(row.value);
      await removeDocs(orgId, docs[0].userId, docs);
    } else {
      const review: Review = JSON.parse(row.value);
      if (expired) captureProductEvent("waka_approval_resolved", reviewActor(review, row.cache_key), { channel: "slack", decision: "expired" });
      await discardReview(review);
    }
  }
}

export function clearOrgSlackReviews(orgId: string) {
  return clearReviews(orgId, sql`true`);
}

export function clearMemberSlackReviews(orgId: string, userId: string) {
  return clearReviews(orgId, sql`CASE
    WHEN key_prefix IN (${filePrefix(orgId)}, ${docPrefix(orgId)}) THEN value::jsonb -> 0 ->> 'userId'
    WHEN key_prefix IN (${reviewPrefix(orgId)}, ${turnPrefix(orgId)}) THEN value::jsonb ->> 'userId'
  END = ${userId}`);
}

// Reclaim abandoned previews on the next review or action in this workspace.
function expireReviews(orgId: string) {
  return clearReviews(orgId, sql`expires_at <= now()`, true);
}

async function saveReview(id: string, review: Review, expiresAt = expires()) {
  await db.execute(sql`
    INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at)
    VALUES (${reviewPrefix(review.orgId)}, ${id}, ${JSON.stringify(review)}, ${expiresAt})
  `);
}

// Slack limits all Markdown blocks in one message to 12,000 characters combined.
function chunks(text: string) {
  const parts: string[] = [];
  while (text.length > 12_000) {
    let end = text.lastIndexOf("\n", 11_999) + 1;
    if (end < 6_000) end = text.lastIndexOf(" ", 11_999) + 1;
    if (end < 6_000) end = /[\uD800-\uDBFF]/.test(text[11_999]) ? 11_999 : 12_000;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  if (text) parts.push(text);
  return parts;
}

// Use the same Markdown for the preview and delivery, even when the model omitted a link or all text.
function replyParts(review: Review, publicOrigin?: string | null) {
  // Keep the stored draft and its team links intact in case posting fails and the requester retries.
  let text = review.text;
  const docs = publicOrigin ? review.docs.map(doc => {
    const url = publicOrigin + docReaderPath(doc.id);
    text = text.replaceAll(doc.url, () => url);
    return { ...doc, url };
  }) : review.docs;
  const links = docs.filter(doc => !text.includes(doc.url))
    .map(doc => `[${doc.title.replace(/[\\[\]<>]/g, "\\$&")}](${doc.url})`);
  return chunks(linkifySlackMarkdown([text, ...links].filter(Boolean).join("\n\n")));
}

function replyBody(markdownText: string) {
  const table = buildSlackReplyPayload(markdownText);
  return table ? { blocks: table.blocks, text: table.markdown } : { markdownText };
}

async function upload(api: SlackApiOptions, orgId: string, file: FileRef, channelId: string, threadTs?: string) {
  const data = await workspaceBlobStore(process.env, orgId).get(file.key);
  if (!data) throw new Error("Slack review file unavailable");
  const { uploadSlackFiles } = await import("@chat-adapter/slack/api");
  const { fileIds, raw } = await uploadSlackFiles([{ filename: file.filename, data }], { ...api, channelId, threadTs });
  const id = Array.isArray(raw.files) && record(raw.files[0])?.id;
  return typeof id === "string" && id ? id : fileIds[0];
}

// Keep both lookups optional and bounded. Only the stored channel and thread IDs control delivery.
async function reviewDestination(review: Review, api: SlackApiOptions) {
  const channel = review.channelId;
  if (channel.startsWith("D")) return {};
  const { callSlackApi } = await import("@chat-adapter/slack/api");
  const signal = AbortSignal.timeout(2_000);
  const options: SlackApiOptions = { ...api, fetch: (input, init) => fetchSlack(input, { ...init, signal }) };
  const [info, link] = await Promise.all([
    callSlackApi("conversations.info", { channel }, options).catch(() => null),
    review.threadTs ? callSlackApi("chat.getPermalink", { channel, message_ts: review.threadTs }, options).catch(() => null) : null,
  ]);
  const name = info?.ok && record(info.channel)?.name;
  const url = link?.ok && link.permalink;
  return {
    name: typeof name === "string" ? name.trim() : undefined,
    permalink: typeof url === "string" && /^https:\/\/[^\s<>|]+$/.test(url) && url.length <= 2_048 ? url : undefined,
  };
}

const SLACK_CHANNEL_ID = /^[CG][A-Z0-9]+$/;

async function isTeamAdmin(review: Review) {
  const member = await db.query.member.findFirst({
    where: { id: review.memberId, organizationId: review.orgId, userId: review.userId }, columns: { role: true },
  });
  return isOrgAdminRole(member?.role);
}

// The channel setting only skips review in Slack Connect rooms; guest and unverified rooms are always reviewed.
// Admins can switch the channel to direct posting from the card; others learn whom to ask. Never blocks the review.
async function directPostingOffer(review: Review, botToken: string): Promise<{ admin?: true; admins?: string } | undefined> {
  try {
    if (!SLACK_CHANNEL_ID.test(review.channelId)) return;
    const policy = await resolveSlackChannelPolicy(review.orgId, review.teamId, review.channelId);
    if (!policy.enabled || !policy.workspaceAllowExternal) return;
    if ((await readSlackRoom(botToken, review.channelId)).audience !== "external") return;
    if (await isTeamAdmin(review)) return { admin: true };
    const names = (await teamAdminsForOrg(review.orgId)).map(admin => admin.name.trim()).filter(Boolean);
    if (!names.length) return;
    return { admins: names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "") };
  } catch {
    console.warn("Slack direct posting offer unavailable");
  }
}

async function enableDirectPosting(review: Review, api: SlackApiOptions) {
  const labels = copy[review.locale];
  let text = labels.autoFailed;
  try {
    const policy = await resolveSlackChannelPolicy(review.orgId, review.teamId, review.channelId);
    if (!await isTeamAdmin(review)) text = labels.autoNotAdmin;
    else if (policy.enabled && SLACK_CHANNEL_ID.test(review.channelId)) {
      const saved = await saveSlackChannelPolicies(review.orgId, review.userId, {
        slackTeamId: review.teamId, connectionId: review.connectionId,
        updates: [{ channelId: review.channelId, threadReplyMode: "auto", newPostsMode: "auto" }],
      }, "slack");
      if (saved) {
        const base = appBaseURL()?.replace(/\/+$/, "");
        text = labels.autoOn(review.channelId, base ? `${base}/channels` : undefined);
      }
    }
  } catch {
    console.warn("Slack direct posting update failed");
  }
  const { postSlackMessage } = await import("@chat-adapter/slack/api");
  await postSlackMessage({ ...api, channel: review.dmChannelId, text })
    .catch(() => console.warn("Slack direct posting notice failed"));
}

async function preview(id: string, review: Review, api: SlackApiOptions): Promise<boolean> {
  const { deleteSlackMessage, postSlackMessage, updateSlackMessage } = await import("@chat-adapter/slack/api");
  const labels = copy[review.locale];
  const permissions = await isSlackExternalPermissionsEnabled({ team: { id: review.orgId } });
  const separatePost = !review.threadTs || review.post === true;
  const upgraded = separatePost || permissions ||
    await isSlackExternalUxEnabled({ team: { id: review.orgId }, user: { id: review.userId } });
  const { name, permalink } = upgraded ? await reviewDestination(review, api) : {};
  const offer = upgraded && !review.channelId.startsWith("D") ? await directPostingOffer(review, typeof api.token === "string" ? api.token : await api.token()) : undefined;
  const warning = upgraded
    ? (review.docs.length ? labels.docWarning + " " : "") +
      (review.threadTs ? labels.warning(review.channelId, permalink) : labels.newPost(review.channelId))
    : (review.docs.length ? labels.legacyDocWarning : labels.legacyWarning)(review.channelId);
  // The why and who-to-ask go in small grey text under the destination so the card stays short.
  const note = upgraded ? labels.note + (offer?.admins ? (review.locale === "zh" ? "" : " ") + labels.adminHint(offer.admins) : "") : "";
  const label = upgraded && (name || review.threadTs) ? labels.post(name) : labels.legacyPost;
  const postLabel = label.length <= 75 ? label : label.slice(0, 74).replace(/[\uD800-\uDBFF]$/, "") + "…";
  const notice = { type: "section", text: { type: "mrkdwn", text: warning } };
  const hint = note ? [{ type: "context", elements: [{ type: "mrkdwn", text: note }] }] : [];
  const controls = { type: "actions", elements: [
    { type: "button", action_id: SLACK_EXT_REVIEW_POST_ACTION_ID, style: "primary", text: { type: "plain_text", text: postLabel }, value: id },
    ...(offer?.admin ? [{
      type: "button", action_id: SLACK_EXT_REVIEW_POST_AUTO_ACTION_ID, text: { type: "plain_text", text: labels.postAuto }, value: id,
      confirm: {
        title: { type: "plain_text", text: labels.autoConfirmTitle },
        text: { type: "plain_text", text: labels.autoConfirm(name) },
        confirm: { type: "plain_text", text: labels.autoConfirmYes },
        deny: { type: "plain_text", text: labels.autoConfirmNo },
      },
    }] : []),
    { type: "button", action_id: SLACK_EXT_REVIEW_REJECT_ACTION_ID, style: "danger", text: { type: "plain_text", text: labels.reject }, value: id },
  ] };
  async function post(blocks: object[]) {
    const interactive = blocks.includes(controls);
    const message = await postSlackMessage({
      ...api, channel: review.slackUserId, blocks: blocks.filter(block => block !== controls), text: warning,
    });
    if (!message.channel?.startsWith("D") || !message.id || (review.dmChannelId && review.dmChannelId !== message.channel)) {
      throw new Error("Slack did not return the review DM");
    }
    review.dmChannelId = message.channel;
    review.messages.push(message.id);
    if (!interactive) return;
    // Slack can deliver a button click before acknowledging the write that made it visible.
    await saveReview(id, review);
    try {
      await updateSlackMessage({ ...api, channel: message.channel, ts: message.id, blocks, text: warning });
      if (permissions || (upgraded && !separatePost)) captureProductEvent("waka_feature_exposed", { orgId: review.orgId, userId: review.userId, source: "slack", key: id }, {
        experiment_code: permissions ? "slack_external_permissions" : "slack_external_ux", variant: "enabled", surface: "slack_review",
      });
    } catch (error) {
      const [unclaimed] = await db.execute(sql`
        DELETE FROM chat_state_cache WHERE key_prefix = ${reviewPrefix(review.orgId)} AND cache_key = ${id}
          AND value = ${JSON.stringify(review)} RETURNING cache_key
      `, "objects");
      if (unclaimed) throw error;
    }
  }

  const parts = replyParts(review);

  // When conversation metadata scopes are missing, a 1:1 DM with Waka resolves to audience="unknown".
  // Posting to the requester's user ID lets Slack confirm their own DM channel using only chat:write.
  if (review.channelId.startsWith("D")) {
    if (parts.length) {
      const first = await postSlackMessage({ ...api, channel: review.slackUserId, threadTs: review.threadTs, ...replyBody(parts[0]!) });
      if (!first.channel?.startsWith("D") || !first.id) throw new Error("Slack did not return the review DM");
      review.dmChannelId = first.channel;
      review.messages.push(first.id);
      if (first.channel === review.channelId) {
        for (const markdownText of parts.slice(1)) {
          const extra = await postSlackMessage({ ...api, channel: review.channelId, threadTs: review.threadTs, ...replyBody(markdownText) });
          if (extra.id) review.messages.push(extra.id);
        }
        for (const file of review.files) {
          review.previews.push(await upload(api, review.orgId, file, review.channelId, review.threadTs));
        }
        return false;
      }
      for (const file of review.files) {
        review.previews.push(await upload(api, review.orgId, file, review.dmChannelId));
      }
      for (const [index, text] of parts.slice(1).entries()) {
        await post([
          ...(buildSlackReplyPayload(text)?.blocks ?? [{ type: "markdown", text }]),
          ...(index === parts.length - 2 ? [notice, ...hint, controls] : []),
        ]);
      }
      if (parts.length === 1) await post([notice, ...hint, controls]);
      return true;
    }
    if (review.files.length) {
      await post([{ type: "section", text: { type: "mrkdwn", text: `<#${review.channelId}>` } }]);
      if (review.dmChannelId === review.channelId) {
        for (const file of review.files) {
          review.previews.push(await upload(api, review.orgId, file, review.channelId, review.threadTs));
        }
        const probe = review.messages.shift();
        if (probe) {
          await deleteSlackMessage({ ...api, channel: review.dmChannelId, ts: probe })
            .catch(() => console.warn("Slack review probe cleanup failed"));
        }
        return false;
      }
      for (const file of review.files) {
        review.previews.push(await upload(api, review.orgId, file, review.dmChannelId));
      }
      await post([notice, ...hint, controls]);
      return true;
    }
    return false;
  }

  // Only expose controls once all previews are available. A user ID opens the DM with chat:write.
  if (review.files.length) {
    await post([{ type: "section", text: { type: "mrkdwn", text: `<#${review.channelId}>` } }]);
    for (const file of review.files) {
      review.previews.push(await upload(api, review.orgId, file, review.dmChannelId));
    }
  }
  if (!parts.length) parts.push("");
  for (const [index, text] of parts.entries()) {
    await post([
      ...(text ? buildSlackReplyPayload(text)?.blocks ?? [{ type: "markdown", text }] : []),
      ...(index === parts.length - 1 ? [notice, ...hint, controls] : []),
    ]);
  }
  return true;
}

export async function privateSlackNotice(ctx: Context, text: string | null) {
  const user = (ctx.session.auth.current ?? ctx.session.auth.initiator)?.attributes.slackUserId;
  if (text && typeof user === "string") {
    await ctx.channel.thread.postEphemeral(user, { text }).catch(() => console.warn("Slack private notice failed"));
  }
}

async function queueReview(review: Review, api: SlackApiOptions, ctx?: Context) {
  const id = randomUUID();
  if (!await preview(id, review, api)) {
    await removeFiles(review.orgId, review.files);
    return;
  }
  captureProductEvent("waka_approval_requested", reviewActor(review, id), { channel: "slack", approval_kind: "external_post" });
  captureProductEvent("waka_approval_presented", reviewActor(review, id), { channel: "slack", delivery_evidence: "provider_accepted" });
  const expiry = expireReviews(review.orgId).catch(() => console.warn("Slack review expiry failed"));
  if (ctx) ctx.waitUntil(expiry);
  else await expiry;
  return id;
}

// A separate post must never consume files or Docs staged for the reply in the originating thread.
export async function reviewSlackPost(target: SlackReviewRecipient & Pick<Review, "orgId" | "connectionId" | "teamId" | "channelId">,
  botToken: string, text: string, threadTs = "") {
  const api = slackApi(botToken);
  const review: Review = { ...target, text, locale: await memberLocale(target.userId), threadTs, post: true,
    files: [], docs: [], dmChannelId: "", messages: [], previews: [] };
  try {
    return await queueReview(review, api);
  } catch {
    await cleanup(review, api);
    throw new Error("slack_preview_failed");
  }
}

export async function postSlackChannelMessage(token: string, channel: string, text: string, signal: AbortSignal, threadTs?: string) {
  const { postSlackMessage } = await import("@chat-adapter/slack/api");
  let ts: string | undefined;
  for (const part of chunks(linkifySlackMarkdown(text))) {
    signal.throwIfAborted();
    const message = await postSlackMessage({ ...slackApi(token), channel, ...(threadTs ? { threadTs } : {}), ...replyBody(part) });
    if (!message.id) throw new Error("slack_send_failed");
    ts ??= message.id;
  }
  return ts;
}

export async function reviewSlackReply(ctx: Context, turnId: string, text = "", recipient?: SlackReviewRecipient) {
  const scope = memberScope(ctx.session.auth);
  const attrs = ctx.session.auth.current?.attributes;
  if (!scope || !attrs) return;
  const { orgId } = scope;
  const { userId, memberId } = recipient ?? scope;
  let staged: Pick<Review, "files" | "docs"> = { files: [], docs: [] };
  let review: Review | undefined;
  let api: SlackApiOptions | undefined;
  let locale: Locale = "en";
  try {
    staged = await takeStaged(orgId, ctx.session.id, turnId);
    if (!text && !staged.files.length && !staged.docs.length) return;
    const { slackTeamId: teamId } = attrs;
    const slackUserId = recipient?.slackUserId ?? attrs.slackUserId;
    const target = slackDeliveryTarget(attrs, ctx.channel.slack);
    if (recipient && (!attrs.scheduledOccurrenceId || attrs.scheduledRecipientMemberId !== recipient.memberId)) {
      throw new Error("Slack review recipient unavailable");
    }
    if (!userId || !memberId || typeof teamId !== "string" || typeof slackUserId !== "string" ||
        !/^[UW][A-Z0-9]+$/.test(slackUserId) || !target || (!target.threadTs && !recipient) ||
        teamId !== ctx.channel.state.installationTeamId) {
      throw new Error("Slack review recipient unavailable");
    }
    const { channelId, threadTs = "" } = target;
    locale = await memberLocale(userId);
    const connection = await slackConnectionForTeam(teamId, true);
    if (connection?.organizationId !== orgId) throw new Error("Slack workspace disconnected");
    api = slackApi(connection.botToken);
    review = { connectionId: connection.id, orgId, memberId, userId, teamId, slackUserId, channelId, threadTs,
      text, ...staged, locale, dmChannelId: "", messages: [], previews: [] };
    return await queueReview(review, api, ctx);
  } catch {
    // Never let Eve's undelivered-reply fallback post into the original room.
    if (review) await cleanup(review, api);
    else {
      await removeFiles(orgId, staged.files);
      if (userId) await removeDocs(orgId, userId, staged.docs);
    }
    if (recipient) throw new Error("slack_preview_failed");
    await privateSlackNotice(ctx, copy[locale].failed);
  }
}

export async function discardSlackTurn(ctx: Context, turnId: string, reviewId?: string) {
  const scope = memberScope({ current: ctx.session.auth.current ?? ctx.session.auth.initiator });
  if (!scope) return;
  const { orgId, userId } = scope;
  await clearExternalSlackTurn(orgId, ctx.session.id, turnId);
  const { files, docs } = await takeStaged(orgId, ctx.session.id, turnId);
  await removeFiles(orgId, files);
  if (userId) await removeDocs(orgId, userId, docs);
  if (!reviewId) return;
  const [row] = await db.execute<{ value: string }>(sql`
    DELETE FROM chat_state_cache WHERE key_prefix = ${reviewPrefix(orgId)} AND cache_key = ${reviewId} RETURNING value
  `, "objects");
  if (row) {
    const review: Review = JSON.parse(row.value);
    captureProductEvent("waka_approval_resolved", reviewActor(review, reviewId), { channel: "slack", decision: "withdrawn" });
    await discardReview(review);
  }
}

export async function handleSlackReviewAction(id: string, action: string, requester: string, team: string) {
  const connection = slackWebhookContext.getStore()?.connection;
  if (!connection || connection.slackTeamId !== team) return;
  const api = slackApi(connection.botToken);
  const prefix = reviewPrefix(connection.organizationId);
  const [pending] = await db.execute<{ value: string }>(sql`
    SELECT value FROM chat_state_cache WHERE key_prefix = ${prefix} AND cache_key = ${id} AND expires_at > now()
  `, "objects");
  if (!pending) return expireReviews(connection.organizationId);
  const review: Review = JSON.parse(pending.value);
  review.docs ??= []; // Cards issued before Doc review still have up to 24 hours to run.
  const separatePost = !review.threadTs || review.post === true;
  if (review.connectionId !== connection.id || review.teamId !== team || review.slackUserId !== requester ||
      typeof review.threadTs !== "string" || (separatePost && !SLACK_CHANNEL_ID.test(review.channelId))) return;
  const posting = action === SLACK_EXT_REVIEW_POST_ACTION_ID || action === SLACK_EXT_REVIEW_POST_AUTO_ACTION_ID;
  const policy = await resolveSlackChannelPolicy(review.orgId, team, review.channelId);
  if (posting && (separatePost || (policy.enabled && !policy.workspaceAllowExternal))) {
    const signal = AbortSignal.timeout(SLACK_VERIFICATION_MS);
    const room = await readSlackRoom(connection.botToken, review.channelId, signal);
    if (policy.enabled && !policy.workspaceAllowExternal && (room.audience === "external" || room.audience === "unknown")) return;
    if (separatePost && (!room.isMember || room.archived || room.isGroupDm ||
        !await slackChannelHasMember(connection.botToken, review.channelId, requester, signal))) return;
  }
  const member = await resolveSlackMember(requester, team, false, policy.enabled || separatePost ? true : "fresh");
  if (member?.memberId !== review.memberId || member.orgId !== review.orgId || member.userId !== review.userId) return;

  const [claimed] = await db.execute<{ value: string; expires: string }>(sql`
    DELETE FROM chat_state_cache
    WHERE key_prefix = ${prefix} AND cache_key = ${id} AND expires_at > now() AND value = ${pending.value}
    RETURNING value, expires_at::text AS expires
  `, "objects");
  if (!claimed) return;
  let posted = false;
  let sentParts = 0;
  if (posting) {
    const { postSlackMessage } = await import("@chat-adapter/slack/api");
    const actor = { organizationId: review.orgId, userId: review.userId };
    let published = false;

    try {
      if (review.docs.length) {
        await applyDocReview(actor, review.docs, "publish");
        published = true;
      }
      for (const markdownText of replyParts(review, docsPublicOrigin())) {
        await postSlackMessage({ ...api, channel: review.channelId, threadTs: review.threadTs || undefined, ...replyBody(markdownText) });
        sentParts++;
      }
      for (const file of review.files) {
        await upload(api, review.orgId, file, review.channelId, review.threadTs || undefined);
        sentParts++;
      }
      posted = true;
    } catch (error) {
      const labels = copy[review.locale];
      let stale = error instanceof DocError && (error.code === "version_conflict" || error.code === "not_found");
      if (!sentParts && published) {
        const reverted = await applyDocReview(actor, review.docs, "rollback").catch(() => {
          console.warn("Slack review Doc rollback failed");
          return [];
        });
        stale = reverted.length !== review.docs.length;
      }
      if (stale) {
        captureProductEvent("waka_approval_resolved", reviewActor(review, id), { channel: "slack", decision: "accepted" });
        captureProductEvent("waka_reply_delivery_finished", reviewActor(review, id), { channel: "slack", outcome: "failed", part_count: sentParts });
        await cleanup(review, api, true);
        await postSlackMessage({ ...api, channel: review.dmChannelId, text: labels.stale });
        return;
      }
      const notice = await postSlackMessage({ ...api, channel: review.dmChannelId, text: sentParts ? labels.partial : labels.retry })
        .catch(() => undefined);
      if (!sentParts) {
        if (notice?.id) review.messages.push(notice.id);
        await saveReview(id, review, claimed.expires);
        return;
      }
    }
  }
  captureProductEvent("waka_approval_resolved", reviewActor(review, id), { channel: "slack", decision: posting ? "accepted" : "declined" });
  if (posting) captureProductEvent("waka_reply_delivery_finished", reviewActor(review, id), {
    channel: "slack", outcome: posted ? "sent" : "partial", part_count: sentParts,
  });
  await cleanup(review, api, posting);
  if (posted && action === SLACK_EXT_REVIEW_POST_AUTO_ACTION_ID) await enableDirectPosting(review, api);
}
