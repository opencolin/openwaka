import type { Locale } from "../../lib/locale";
import { liveInternalSlackChat } from "./chat-audience";
import { deliverFinalReply } from "./final-reply";
import { agentActor } from "./product-events";
import { slackAttribution, slackLabel, slackSenderDetails } from "./slack-attribution";
import { SLACK_VERIFICATION_MS } from "./slack-channel-meta";
import { postSlackChannelMessage } from "./slack-external-review";
import type { SlackUser } from "./slack-member";
import { requestSlack } from "./slack-webhook";
import { fetchSlackDirectory, slackContact, type SlackContact } from "./team-directory";
import type { MemberAuth } from "./tool-support";

const copy = {
  en: { question: (name: string) => `Send a Slack DM to ${name}?`, recipient: "Recipient: " },
  zh: { question: (name: string) => `给 ${name} 发送 Slack 私信吗？`, recipient: "收件人：" },
  "pt-BR": { question: (name: string) => `Enviar uma mensagem direta para ${name} no Slack?`, recipient: "Destinatário: " },
  de: { question: (name: string) => `Nachricht an ${name} über Slack senden?`, recipient: "Empfänger: " },
};

export type SlackDm = {
  connectionId: string;
  senderSlackUserId: string;
  senderName: string;
  recipientSlackUserId: string;
  recipientName: string;
  handle?: string;
  locale: Locale;
  requested: string;
  body: string;
};

type Input = { recipient: string; text: string };
const unavailable = "Choose an active full member of this Slack workspace by name, handle, email or mention.";
const changed = "The approved Slack DM changed. Request a new approval.";

function name(person: SlackContact) {
  return slackLabel(person.slackDisplayName) || slackLabel(person.slackRealName) || slackLabel(person.slackHandle);
}

function withHandle(display: string, handle?: string) {
  return handle ? `${display} (@${handle})` : display;
}

function matches(person: SlackContact, requested: string) {
  return [person.slackDisplayName, person.slackRealName, person.email, person.slackHandle,
    person.slackHandle && "@" + person.slackHandle].some(field => field?.toLowerCase() === requested.toLowerCase());
}

async function directoryRecipient(botToken: string, team: string, requested: string, signal: AbortSignal) {
  const directory = await fetchSlackDirectory(botToken, team, signal).catch(() => null);
  if (directory?.status !== "ok") throw new Error("Cannot verify the complete Slack directory. Ask for a Slack mention.");
  const found = directory.users.filter(person => matches(person, requested));
  if (!found.length) throw new Error(unavailable);
  if (found.length > 1) {
    const names = found.slice(0, 10).map(person => withHandle(name(person) ?? "Teammate", slackLabel(person.slackHandle)));
    throw new Error(`Several teammates match: ${names.join(", ")}. Ask which person to message.`);
  }
  return found[0].slackUserId;
}

async function verifyDm(auth: MemberAuth, input: Input, pinned?: SlackDm, signal?: AbortSignal) {
  const chat = await liveInternalSlackChat(auth).catch(() => null);
  if (!chat) throw new Error("Slack DMs require a verified member in an internal Slack chat.");
  const { connection, slackUserId, teamId } = chat;
  if (pinned && (pinned.connectionId !== connection.id || pinned.senderSlackUserId !== slackUserId ||
      pinned.requested !== input.recipient || pinned.body !== input.text)) throw new Error(changed);
  const timeout = AbortSignal.timeout(SLACK_VERIFICATION_MS);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const mention = input.recipient.match(/^<@(U[A-Z0-9]+)(?:\|[^>]*)?>$/);
  const explicit = pinned?.recipientSlackUserId ?? mention?.[1] ?? (/^U[A-Z0-9]+$/.test(input.recipient) ? input.recipient : undefined);
  const id = explicit ?? await directoryRecipient(connection.botToken, teamId, input.recipient, deadline);
  if (!/^U[A-Z0-9]+$/.test(id)) throw new Error(unavailable);
  const info = await requestSlack({ botToken: connection.botToken, signal: deadline }, "users.info", { user: id }).catch(() => null);
  const person = info?.ok === true && slackContact(info.user as SlackUser, id, teamId);
  const recipientName = person && name(person);
  if (!person || !recipientName) throw new Error(unavailable);
  if (!explicit && !matches(person, input.recipient)) throw new Error(changed);
  return { chat, person, recipientName };
}

export async function prepareSlackDm(auth: MemberAuth, input: Input, pinned?: SlackDm): Promise<SlackDm> {
  const { chat, person, recipientName } = await verifyDm(auth, input, pinned);
  if (pinned) return pinned;
  const sender = await slackSenderDetails(chat.userId, input.text);
  if (!sender) throw new Error("Could not verify your name for the Slack DM.");
  return {
    connectionId: chat.connection.id, senderSlackUserId: chat.slackUserId, ...sender,
    recipientSlackUserId: person.slackUserId, recipientName, handle: slackLabel(person.slackHandle),
    requested: input.recipient, body: input.text,
  };
}

function deliveredText(dm: SlackDm) {
  return dm.senderSlackUserId === dm.recipientSlackUserId ? dm.body : slackAttribution(dm) + "\n\n" + dm.body;
}

export function slackDmPrompt(dm: SlackDm) {
  const text = deliveredText(dm);
  const labels = copy[dm.locale];
  const preview = text.length > 500 ? text.slice(0, 500).replace(/[\uD800-\uDBFF]$/, "") + "…" : text;
  return [labels.question(dm.recipientName), labels.recipient + withHandle(dm.recipientName, dm.handle), preview].join("\n");
}

export async function sendSlackDm(auth: MemberAuth, input: Input, dm: SlackDm, signal: AbortSignal, key: string) {
  const { chat: { connection } } = await verifyDm(auth, input, dm, signal);
  signal.throwIfAborted();
  try {
    const ts = await deliverFinalReply("slack",
      () => postSlackChannelMessage(connection.botToken, dm.recipientSlackUserId, deliveredText(dm), signal),
      undefined, agentActor(auth.current, key));
    return { ok: true, status: "sent", recipient: dm.recipientName, ts };
  } catch {
    return { ok: false, error: "slack_send_failed", message: "Delivery could not be confirmed. Check the DM before sending again." };
  }
}
