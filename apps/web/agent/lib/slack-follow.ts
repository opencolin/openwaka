import { captureProductEvent } from "../../lib/analytics/product-server";
import { db } from "@waka/db";
import { callSlackApi } from "eve/channels/slack";

import { isOrgAdminRole } from "../../lib/api/org-role";
import { appBaseURL } from "../../lib/auth/origin";
import { isLocale, type Locale } from "../../lib/locale";
import type { TurnModel } from "./model-selection";
import { teamAudience } from "./chat-audience";
import { activeConnectedSummary, emptyConnectedSummary, formatConnectedListForLocale, hasConnectedItems, type ConnectedSummary } from "./connected-summary";
import { readSlackRoom, verifiedSlackAudience } from "./slack-channel-meta";
import { resolveSlackMember } from "./slack-member";
import { fetchSlack } from "./slack-webhook";

export { followsSlackThread, SLACK_FOLLOW_MS } from "./slack-thread-cache";
export { SLACK_REFUSAL } from "./slack-refusal";

type SlackApp = {
  id: string;
  organizationId: string;
  slackTeamId: string;
  botUserId: string;
  appId: string;
  botToken: string;
  allowTeamAccountsInChannels?: boolean;
};

function slackCommand(text: string | undefined, botUserId: string) {
  const command = text?.trim() ?? "";
  const mention = command.match(/^<@([^>|]+)(?:\|[^>]+)?>/);
  const mentioned = mention?.[1] === botUserId;
  return { mentioned, name: (mentioned ? command.slice(mention![0].length).trimStart() : command).toLowerCase() };
}

export function isSlackHelp(text: string | undefined, botUserId: string) {
  return slackCommand(text, botUserId).name === "help";
}

/** Consume exact controls even when ineligible, so they never start a turn or withdraw an approval. */
export function slackTextControl(payload: unknown, botUserId: string) {
  const envelope = payload as { type?: unknown; event?: Record<string, unknown> } | null;
  const event = envelope?.event;
  if (envelope?.type !== "event_callback" || (event?.type !== "message" && event?.type !== "app_mention")) return;
  const message = event.subtype === "message_changed" ? event.message as Record<string, unknown> | undefined : event;
  if (typeof message?.text !== "string") return;
  const { mentioned, name } = slackCommand(message.text, botUserId);
  if (name !== "!mute" && name !== "!stop") return;
  const { channel, user, thread_ts: root, ts } = event;
  if (event.subtype || event.edited || event.bot_id || event.app_id ||
      typeof channel !== "string" || !/^[CDG][A-Z0-9]+$/.test(channel) ||
      typeof user !== "string" || !user || user === botUserId || user === "USLACKBOT" ||
      typeof ts !== "string" || !/^\d+\.\d+$/.test(ts)) return "ignore";
  const dm = channel.startsWith("D");
  // Route each command through one event type, even if Slack delivers both copies.
  if (event.type !== (mentioned && !dm ? "app_mention" : "message")) return "ignore";
  const inThread = typeof root === "string" && /^\d+\.\d+$/.test(root) && root !== ts;
  if (!inThread && !dm) return "ignore";
  if (name === "!mute" && (dm || event.channel_type === "im" || event.channel_type === "mpim")) return "ignore";
  return { name, channelId: channel, threadTs: inThread ? root : ts, userId: user, ts, dmRoot: dm && !inThread } as const;
}

const SLACK_HELP: Record<Locale, string> = {
  en: "I can answer questions, research a topic, draft documents and schedule tasks. DM me or mention @Waka in a channel. Connect accounts at /connector.\nAdd `!fast` or `!deep` to choose a model for one reply.\nTo stop a running reply, press Stop or send `!stop`. Send `!mute` in a channel thread to pause automatic replies until a member mentions @Waka again.\nSlack help /docs/channel-slack · Privacy /privacy · Support /support",
  zh: "我可以回答问题、查资料、起草文档和安排定时任务。私信我，或在频道里 @Waka。在 /connector 连接账号。\n在消息中加上 `!fast` 或 `!deep`，只为这次回复选择模型。\n要中止正在生成的回复，点击「停止」或发送 `!stop`。在频道对话串发送 `!mute` 暂停自动回复，成员再次 @Waka 即可恢复。\nSlack 帮助 /docs/channel-slack · 隐私政策 /privacy · 支持 /support",
  "pt-BR": "Posso responder perguntas, pesquisar, redigir documentos e agendar tarefas. Envie uma mensagem direta ou mencione @Waka em um canal. Conecte contas em /connector.\nUse `!fast` ou `!deep` para escolher o modelo de uma única resposta.\nPara interromper uma resposta, clique em Parar ou envie `!stop`. Envie `!mute` na conversa do canal para pausar respostas automáticas até que um membro mencione @Waka de novo.\nAjuda do Slack /docs/channel-slack · Privacidade /privacy · Suporte /support",
  de: "Ich kann Fragen beantworten, recherchieren, Dokumente entwerfen und Aufgaben planen. Schreiben Sie mir direkt oder erwähnen Sie @Waka im Kanal. Konten verbinden Sie unter /connector.\nMit `!fast` oder `!deep` wählen Sie das Modell für eine einzelne Antwort.\nUm eine laufende Antwort abzubrechen, klicken Sie auf Stopp oder senden Sie `!stop`. Mit `!mute` pausieren Sie automatische Antworten im Kanal-Thread, bis ein Mitglied @Waka erneut erwähnt.\nSlack-Hilfe /docs/channel-slack · Datenschutz /privacy · Support /support",
};

const replyLabels = {
  en: { fast: "Fast reply", deep: "Deep reply" },
  zh: { fast: "快速回复", deep: "深度回复" },
  "pt-BR": { fast: "Resposta rápida", deep: "Resposta aprofundada" },
  de: { fast: "Schnelle Antwort", deep: "Ausführliche Antwort" },
};

export function slackModelFooter(model: TurnModel) {
  if (!model.commandApplied || !model.command || !model.internal) return "";
  const label = replyLabels[model.locale][model.command];
  return `\n\n_${model.command === "fast" ? "⚡" : "🧠"} ${label} · ${model.displayName}_`;
}

export function slackHelp(locale: Locale, base = appBaseURL()) {
  return base ? SLACK_HELP[locale].replace(/\/(?:connector|docs\/channel-slack|privacy|support)\b/g, path => new URL(path, base).href)
    : SLACK_HELP[locale];
}

export const SLACK_GREETING: Record<Locale, string> = {
  en: [
    "Hi, I'm Waka, your team's AI coworker. Mention @Waka in this channel or send me a DM to get started.",
    "",
    "Here's what I can help with:",
    "• *Connectors* — Connect tools like Gmail, Calendar, Drive, Notion, Linear or Shopify so I can work with your data (and ask before taking action).",
    "• *Docs* — Draft, revise and share online documents with your team.",
    "• *Skills* — Run and save repeatable team workflows so everyone gets consistent results.",
    "• *Memory* — Remember your team's context, preferences and channel conventions over time.",
    "• *Research & files* — Look up live information, analyze files you share, and create spreadsheets, slides or PDFs.",
    "• *Scheduled tasks* — Deliver recurring digests, reports and reminders right to this channel or your DM.",
    "",
    "DM me `help` anytime for quick tips and links.",
  ].join("\n"),
  zh: [
    "大家好，我是 Waka，团队的 AI 同事。在这个频道里 @Waka，或者直接私信我就能开始使用。",
    "",
    "我可以帮大家做这些事：",
    "• *工具连接（Connectors）* — 连接 Gmail、日历、云盘、Notion、Linear、Shopify 等工具，直接基于团队数据协作（重要操作会先请你确认）。",
    "• *在线文档（Docs）* — 起草、修改并分享在线文档。",
    "• *技能（Skills）* — 运行和沉淀团队常用工作流，让同类任务按统一标准复用。",
    "• *记忆（Memory）* — 持续记住团队背景、偏好和频道约定，越用越懂你们。",
    "• *调研与文件* — 查最新资料、分析你发的文件，并生成表格、PPT 或 PDF。",
    "• *定时任务* — 按计划把汇总、报表和提醒自动发到本频道或私信。",
    "",
    "随时私信我发送 `help`，可查看快速指引和常用链接。",
  ].join("\n"),
  "pt-BR": [
    "Olá, eu sou a Waka, a colega de IA da equipe. Mencione @Waka neste canal ou me envie uma mensagem direta para começar.",
    "",
    "Veja como posso ajudar:",
    "• *Conectores* — Conecte ferramentas como Gmail, Agenda, Drive, Notion, Linear ou Shopify para eu trabalhar com os dados da equipe (sempre pedindo confirmação antes de agir).",
    "• *Docs* — Redija, revise e compartilhe documentos online com a equipe.",
    "• *Skills* — Execute e salve fluxos de trabalho reutilizáveis para manter resultados consistentes.",
    "• *Memória* — Guarde o contexto, as preferências e as convenções da equipe e do canal ao longo do tempo.",
    "• *Pesquisa e arquivos* — Busque informações atualizadas, analise arquivos enviados e gere planilhas, apresentações ou PDFs.",
    "• *Tarefas agendadas* — Envie resumos, relatórios e lembretes recorrentes direto neste canal ou por mensagem direta.",
    "",
    "Envie `help` por mensagem direta quando quiser ver dicas rápidas e links úteis.",
  ].join("\n"),
  de: [
    "Hallo, ich bin Waka, der KI-Kollege Ihres Teams. Erwähnen Sie @Waka in diesem Kanal oder schreiben Sie mir eine Direktnachricht, um loszulegen.",
    "",
    "Dabei kann ich unterstützen:",
    "• *Konnektoren* — Verbinden Sie Tools wie Gmail, Kalender, Drive, Notion, Linear oder Shopify, damit ich mit Ihren Daten arbeiten kann (vor wichtigen Aktionen frage ich nach).",
    "• *Docs* — Online-Dokumente entwerfen, überarbeiten und im Team teilen.",
    "• *Skills* — Wiederkehrende Team-Workflows ausführen und speichern, damit Ergebnisse konsistent bleiben.",
    "• *Gedächtnis* — Teamkontext, Vorlieben und Kanal-Regeln langfristig merken.",
    "• *Recherche & Dateien* — Aktuelle Informationen nachschlagen, geteilte Dateien auswerten sowie Tabellen, Präsentationen oder PDFs erstellen.",
    "• *Geplante Aufgaben* — Wiederkehrende Zusammenfassungen, Berichte und Erinnerungen direkt in diesen Kanal oder per Direktnachricht senden.",
    "",
    "Schreiben Sie mir jederzeit `help` per Direktnachricht für kurze Hinweise und Links.",
  ].join("\n"),
};

/** The team's reply language, English when none is set. */
export async function slackTeamLocale(organizationId: string): Promise<Locale> {
  const team = await db.query.organization.findFirst({ where: { id: organizationId }, columns: { replyLanguage: true } });
  return isLocale(team?.replyLanguage) ? team.replyLanguage : "en";
}

/**
 * Resolve the locale for Waka's channel greeting:
 * 1. Explicit team reply language when set.
 * 2. When Auto (unset), the inviter's Waka account locale (without auto-creating a member).
 * 3. Otherwise the earliest team owner's, then admin's, Waka account locale.
 * 4. English when none is set.
 */
async function slackGreetingLocale(
  app: Pick<SlackApp, "organizationId" | "slackTeamId" | "botUserId">,
  inviterSlackUserId?: string,
): Promise<Locale> {
  const team = await db.query.organization.findFirst({ where: { id: app.organizationId }, columns: { replyLanguage: true } });
  if (isLocale(team?.replyLanguage)) return team.replyLanguage;

  if (inviterSlackUserId && inviterSlackUserId !== app.botUserId && inviterSlackUserId !== "USLACKBOT") {
    const inviter = await resolveSlackMember(inviterSlackUserId, app.slackTeamId, false).catch(() => null);
    if (inviter?.orgId === app.organizationId) {
      const user = await db.query.user.findFirst({ where: { id: inviter.userId }, columns: { locale: true } });
      if (isLocale(user?.locale)) return user.locale;
    }
  }

  const members = await db.query.member.findMany({
    where: { organizationId: app.organizationId },
    columns: { role: true },
    with: { user: { columns: { locale: true } } },
    orderBy: { createdAt: "asc" },
  });
  const ownerLocale = members.find(({ role, user }) => role.split(",").includes("owner") && isLocale(user?.locale))?.user?.locale;
  if (isLocale(ownerLocale)) return ownerLocale;
  const adminLocale = members.find(({ role, user }) => isOrgAdminRole(role) && isLocale(user?.locale))?.user?.locale;
  if (isLocale(adminLocale)) return adminLocale;

  return "en";
}

type JoinEvent = { type?: unknown; user?: unknown; inviter?: unknown; channel?: unknown; channel_type?: unknown };
type JoinMessageEvent = {
  type?: unknown;
  subtype?: unknown;
  user?: unknown;
  bot_id?: unknown;
  app_id?: unknown;
  channel?: unknown;
  channel_type?: unknown;
  ts?: unknown;
};

export const SLACK_CHANNEL_JOIN_REACTION = "wave";

/** Whether a signed event is Waka joining a public or private channel. */
export function isWakaChannelJoin(app: Pick<SlackApp, "botUserId">, payload: unknown): payload is { event: { channel: string; inviter?: unknown } } {
  const envelope = payload as { type?: unknown; event?: JoinEvent } | null;
  const event = envelope?.event;
  return envelope?.type === "event_callback" && event?.type === "member_joined_channel" && event.user === app.botUserId &&
    typeof event.channel === "string" && !!event.channel && (event.channel_type === "C" || event.channel_type === "G");
}

/** Whether a signed event is a Slack channel/group join system message (`channel_join` or `group_join`). */
export function isSlackChannelJoinMessage(payload: unknown): boolean {
  const envelope = payload as { type?: unknown; event?: JoinMessageEvent } | null;
  const event = envelope?.event;
  return envelope?.type === "event_callback" && event?.type === "message" &&
    (event.subtype === "channel_join" || event.subtype === "group_join");
}

/**
 * Extract the target message when another human member joins a public or private Slack channel
 * (`message.channels` / `message.groups` with subtype `channel_join` or `group_join`).
 * Skips Waka's own join (which gets a greeting from `member_joined_channel`), bots, and DMs/MPIMs.
 */
export function parseSlackChannelJoinMessage(
  app: Pick<SlackApp, "botUserId">,
  payload: unknown,
): { channel: string; ts: string } | null {
  if (!isSlackChannelJoinMessage(payload)) return null;
  const event = (payload as { event: JoinMessageEvent }).event;
  if (typeof event.channel !== "string" || !event.channel || typeof event.ts !== "string" || !event.ts) return null;
  const isChannel = event.channel_type === "channel" || event.channel_type === "group" ||
    (event.channel_type === undefined && (event.channel.startsWith("C") || event.channel.startsWith("G")));
  if (!isChannel) return null;
  if (typeof event.bot_id === "string" && event.bot_id.length > 0) return null;
  if (typeof event.app_id === "string" && event.app_id.length > 0) return null;
  if (event.user === app.botUserId || event.user === "USLACKBOT") return null;
  return { channel: event.channel, ts: event.ts };
}

const SLACK_CONNECTED_NOTE: Record<Locale, (list: string) => string> = {
  en: (list) => `Already connected for your team: ${list} — mention @Waka here to use them right away.`,
  zh: (list) => `团队已连接的工具：${list}，在这个频道里 @Waka 即可直接使用。`,
  "pt-BR": (list) => `Já conectado para a equipe: ${list} — mencione @Waka aqui para usar agora mesmo.`,
  de: (list) => `Bereits für Ihr Team verbunden: ${list} — erwähnen Sie @Waka hier, um sie direkt zu nutzen.`,
};

/** Build the Slack channel greeting, optionally naming active team tools already connected for verified internal channels. */
function slackChannelGreeting(locale: Locale, connected?: ConnectedSummary): string {
  const base = SLACK_GREETING[locale];
  if (!hasConnectedItems(connected)) return base;
  const list = formatConnectedListForLocale(connected!, locale);
  if (!list) return base;
  const note = SLACK_CONNECTED_NOTE[locale](list);
  const split = base.lastIndexOf("\n\n");
  if (split < 0) return `${base}\n\n${note}`;
  return `${base.slice(0, split)}\n\n${note}${base.slice(split)}`;
}

async function internalChannelTeamConnections(app: SlackApp, channel: string): Promise<ConnectedSummary> {
  // Read allowTeamAccountsInChannels directly from DB rather than trusting the 60s cached webhook connection,
  // so turning off team accounts in Slack channels takes effect immediately across instances.
  const [freshConnection, teamConnected] = await Promise.all([
    db.query.slackConnection
      .findFirst({ where: { id: app.id }, columns: { allowTeamAccountsInChannels: true } })
      .then((row) => row ?? null)
      .catch(() => null),
    activeConnectedSummary({
      orgId: app.organizationId,
      userId: null,
      includeMcp: true,
    }).catch(() => emptyConnectedSummary()),
  ]);
  if (!freshConnection?.allowTeamAccountsInChannels) return emptyConnectedSummary();
  if (!hasConnectedItems(teamConnected)) return emptyConnectedSummary();
  // Only expose connected team tool names in verified internal channels; never leak them in external/guest/unverified rooms.
  try {
    const deadline = AbortSignal.timeout(1_500);
    const room = await readSlackRoom(app.botToken, channel, deadline);
    const audience = await verifiedSlackAudience(
      room.audience,
      app.botToken,
      app.slackTeamId,
      channel,
      [app.botUserId],
      deadline,
    );
    return teamAudience(audience) ? teamConnected : emptyConnectedSummary();
  } catch {
    return emptyConnectedSummary();
  }
}

/**
 * Post the greeting when Waka itself joins a public or private channel (member_joined_channel). The greeting is a
 * fixed text resolved by slackGreetingLocale (team reply language, or Auto fallback to inviter -> owner/admin -> English),
 * so it calls no model and charges no credits. In verified internal channels with team accounts enabled, it also names
 * active team integrations already connected.
 * The caller skips Slack's redeliveries (x-slack-retry-num), so a retry after a slow first attempt does not post twice;
 * a first attempt that failed is not retried. Posting through fetchSlack records the greeting in the thread cache,
 * which makes its thread followed.
 */
export async function greetJoinedChannel(app: SlackApp, channel: string, inviterSlackUserId?: string): Promise<boolean> {
  const [locale, connected] = await Promise.all([
    slackGreetingLocale(app, inviterSlackUserId),
    internalChannelTeamConnections(app, channel),
  ]);
  let posted = false;
  try {
    const response = await callSlackApi({
      api: { fetch: fetchSlack }, botToken: app.botToken, operation: "chat.postMessage",
      body: { channel, text: slackChannelGreeting(locale, connected) },
    });
    if (!response.ok) console.warn("Could not post the Slack channel greeting", { error: response.error });
    posted = response.ok === true;
    return posted;
  } finally {
    captureProductEvent("waka_channel_welcome_sent", { orgId: app.organizationId, source: "slack" }, {
      channel: "slack", trigger: "bot_joined", outcome: posted ? "success" : "failed",
    });
  }
}

/**
 * Acknowledge a channel join or a successful mute.
 * Calls no model, charges no credits, does not start thread following, and degrades silently if an older
 * installation has not re-authorized with `reactions:write`.
 */
export async function reactToSlackMessage(
  app: Pick<SlackApp, "botToken">,
  channel: string,
  timestamp: string,
  name = SLACK_CHANNEL_JOIN_REACTION,
): Promise<boolean> {
  const response = await callSlackApi({
    api: { fetch: fetchSlack },
    botToken: app.botToken,
    operation: "reactions.add",
    body: { channel, timestamp, name },
  });
  if (response.ok === true || response.error === "already_reacted") return true;
  console.warn("Could not react to the Slack message", { error: response.error });
  return false;
}
