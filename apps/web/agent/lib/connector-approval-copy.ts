import { whatsappBatchText } from "../../lib/batch-selection";
import type { Locale } from "../../lib/locale";
import type { ConnectorBatch } from "./connector-batch";

type Item = { actionId: string; input?: Record<string, unknown> };
type CatalogAction = Record<string, unknown>;
type Words = Record<Locale, string>;

const actions = {
  email: { en: "Send an email", zh: "发送邮件", "pt-BR": "Enviar um e-mail", de: "E-Mail senden" },
  forward: { en: "Forward this message", zh: "转发这条消息", "pt-BR": "Encaminhar esta mensagem", de: "Diese Nachricht weiterleiten" },
  reply: { en: "Send a reply", zh: "发送回复", "pt-BR": "Enviar uma resposta", de: "Antwort senden" },
  message: { en: "Send a message", zh: "发送消息", "pt-BR": "Enviar uma mensagem", de: "Nachricht senden" },
  publish: { en: "Publish this post", zh: "发布帖子", "pt-BR": "Publicar esta postagem", de: "Diesen Beitrag veröffentlichen" },
  comment: { en: "Post a comment", zh: "发表评论", "pt-BR": "Publicar um comentário", de: "Kommentar veröffentlichen" },
  invite: { en: "Send an invitation", zh: "发送邀请", "pt-BR": "Enviar um convite", de: "Einladung senden" },
  share: { en: "Share access", zh: "共享访问权限", "pt-BR": "Compartilhar acesso", de: "Zugriff teilen" },
  payment: { en: "Request a payment", zh: "请求付款", "pt-BR": "Solicitar um pagamento", de: "Zahlung anfordern" },
  delete: { en: "Delete this item", zh: "删除此项", "pt-BR": "Excluir este item", de: "Dieses Element löschen" },
  cancel: { en: "Cancel this item", zh: "取消此项", "pt-BR": "Cancelar este item", de: "Dieses Element abbrechen" },
  change: { en: "Make this change", zh: "执行这项更改", "pt-BR": "Fazer esta alteração", de: "Diese Änderung vornehmen" },
} satisfies Record<string, Words>;

type Kind = keyof typeof actions;
function words(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_.:/-]+/g, " ").trim().toLowerCase();
}

// Only use catalog labels to recognize a known operation. Never put a provider's action ID on the card.
function actionKind(id: string, action?: CatalogAction): Kind {
  const operation = id.includes(".") ? id.slice(id.indexOf(".") + 1) : id;
  const name = words([action?.name, action?.displayName, operation].filter(Boolean).join(" "));
  if (/\b(delete|trash|destroy)\b/.test(name)) return "delete";
  if (/\bcancel\b/.test(name)) return "cancel";
  if (/\bforward\b/.test(name)) return "forward";
  if (/\brepl(y|ies)\b/.test(name)) return "reply";
  if (/\b(?:send|resend) (?:an? )?(?:e ?mails?|mail)\b|\b(?:e ?mails?|drafts?|mail) (?:send|resend)\b/.test(name)) return "email";
  if (/^(?:gmail|outlook|mailbox)\./i.test(id) && /^(?:send|(?:users )?(?:messages|drafts) send)$/.test(words(operation))) return "email";
  if (/\b(?:invite|invitation|attendee|guest)s?\b/.test(name)) return "invite";
  if (/\b(?:share|permissions?|grant access)\b/.test(name)) return "share";
  if (/\bpayment request\b|\brequest (?:a )?payment\b/.test(name)) return "payment";
  if (/\bcomments?\b/.test(name)) return "comment";
  if (/\b(?:publish|tweets?|posts)\b|\bcreate post\b/.test(name)) return "publish";
  if (/\b(?:send|post)\b.*\b(?:messages?|sms|ephemeral)\b/.test(name)) return "message";
  return "change";
}

const fieldNames = {
  cc: { en: "Cc", zh: "抄送", "pt-BR": "Cc", de: "Cc" },
  bcc: { en: "Bcc", zh: "密送", "pt-BR": "Cco", de: "Bcc" },
  attachments: { en: "Attachments", zh: "附件", "pt-BR": "Anexos", de: "Anhänge" },
  subject: { en: "Subject", zh: "主题", "pt-BR": "Assunto", de: "Betreff" },
  id: { en: "Item", zh: "项目", "pt-BR": "Item", de: "Element" },
} satisfies Record<string, Words>;
const textField = /^(?:text|body|content|message|description|html|plain text|body plain|body html)$/;
const destination = /^(?:to|to recipients?|recipient(?:s| emails?)?|to emails?|channel(?: id)?|chat id|target|attendees|invitees)$/;
const sensitive = /authorization|password|secret|(?:api key|token)\b|^headers$|^raw$/;

function displayText(value: string, web: boolean) {
  const text = value.replace(/\s+/g, " ").trim();
  return web ? text.replace(/[\\\x60*_[\]<>~|]/g, "\\$&") : text;
}

function fields(item: Item, locale: Locale, excerpt: number, web: boolean) {
  const to: string[] = [], subject: string[] = [], body: string[] = [], extra: string[] = [];
  function visit(key: string, value: unknown, parent = "") {
    const field = words(key);
    if (sensitive.test(field) || /apikey|accessToken/i.test(key)) {
      throw new Error("Pass explicit destinations and content without raw encoded payloads, headers or credentials for approval.");
    }
    if (Array.isArray(value)) {
      for (const entry of value) visit(key, entry, parent);
      return;
    }
    if (value && typeof value === "object") {
      // Keep nested recipients, file names and other routing fields in full, even in a provider request body.
      for (const [k, v] of Object.entries(value)) {
        const wrapper = /^(?:event|message|body|request body|resource|params|email address)$/.test(field);
        visit(k, v, parent || (wrapper ? "" : field));
      }
      return;
    }
    if (value == null || value === "") return;
    const text = String(value).replace(/\s+/g, " ").trim();
    const role = parent || field;
    if (destination.test(role)) to.push(displayText(text, web));
    else if (field === "subject" && !parent) subject.push(displayText(text, web));
    else if (textField.test(field) && !parent) {
      const chars = Array.from(text);
      body.push(displayText(chars.length > excerpt ? chars.slice(0, excerpt).join("") + "…" : text, web));
    } else {
      const label = role.replace(/^(cc|bcc) recipients$/, "$1");
      const name = Object.hasOwn(fieldNames, label) ? fieldNames[label as keyof typeof fieldNames][locale] : label;
      extra.push(displayText(name, web) + ": " + displayText(text, web));
    }
  }
  for (const [key, value] of Object.entries(item.input ?? {})) visit(key, value);
  return { to: to.join(", "), subject: subject.join(" / "), body: body.join(" / "), extra };
}

function fromAccount(account: string | undefined, mode: "mail" | "channel" | "account", locale: Locale) {
  if (!account) return "";
  if (locale === "zh") return mode === "mail" ? `用 ${account} 邮箱` : `用 ${account} 账号`;
  if (locale === "pt-BR") return mode === "mail" ? ` pela caixa de e-mail ${account}` : ` usando a conta ${account}`;
  if (locale === "de") {
    if (mode === "mail") return ` über das Postfach ${account}`;
    if (mode === "channel") return ` über das Konto ${account}`;
    return ` mit dem Konto ${account}`;
  }
  return mode === "mail" ? ` from the ${account} mailbox` : ` using the ${account} account`;
}

function insertBeforeGermanVerb(phrase: string, middle: string) {
  if (!middle) return phrase;
  const split = phrase.lastIndexOf(" ");
  return split === -1 ? phrase + middle : phrase.slice(0, split) + middle + phrase.slice(split);
}

function withAccount(action: string, account: string, locale: Locale) {
  if (locale === "zh") return account + action + "？";
  if (locale === "de") return insertBeforeGermanVerb(action, account) + "?";
  return action + account + "?";
}

const limits: Record<string, number> = { "waka-web": Infinity, "waka-telegram": 3900, "waka-slack": 2800, "waka-whatsapp": 1024, "waka-imessage": 3000 };
function fits(prompt: string, channel: string) {
  const length = channel === "waka-slack" ? prompt.replace(/[<>&]/g, "xxxxx").length : prompt.length;
  return length <= (limits[channel] ?? 1024);
}

export function singlePrompt(item: Item & { account?: string; language?: Locale }, channel = "waka-whatsapp", catalog?: CatalogAction) {
  const locale = item.language ?? "en";
  const kind = actionKind(item.actionId, catalog);
  const web = channel === "waka-web";
  const accountMode = kind === "email" ? "mail" : ["forward", "reply", "message"].includes(kind) ? "channel" : "account";
  const source = fromAccount(displayText(item.account ?? "", web), accountMode, locale);
  const { to, subject, body, extra } = fields(item, locale, 80, web);
  const verb = actions[kind][locale];
  const targeted = ["email", "message", "invite", "reply", "forward"].includes(kind) && to;
  const heading = locale === "de"
    ? insertBeforeGermanVerb(verb, source + (targeted ? ` an ${to}` : "")) + "?"
    : withAccount(!targeted ? verb : locale === "zh" ? "向 " + to + " " + verb : verb + (locale === "pt-BR" ? " para " : " to ") + to, source, locale);
  const details = [heading, !targeted && to, subject && fieldNames.subject[locale] + ": " + subject, body, ...extra];
  const prompt = details.filter(Boolean).join(web ? "\n\n" : "\n");
  if (!fits(prompt, channel)) throw new Error("The full approval details exceed this chat’s limit. Ask the member to review in web chat.");
  return prompt;
}

export function batchPrompt(input: ConnectorBatch, channel = "waka-whatsapp", catalog?: Map<string, CatalogAction>) {
  const locale = input.language ?? "en";
  const count = input.items.length;
  const kinds = input.items.map(item => actionKind(item.actionId, catalog?.get(item.actionId)));
  const emails = kinds.every(kind => kind === "email");
  const web = channel === "waka-web";
  const source = fromAccount(displayText(input.account, web), emails ? "mail" : "account", locale);
  const heading: Words = emails
    ? { en: `Send ${count} emails`, zh: `发送 ${count} 封邮件`, "pt-BR": `Enviar ${count} e-mails`, de: `${count} E-Mails senden` }
    : { en: `Proceed with these ${count} actions`, zh: `执行以下 ${count} 项操作`, "pt-BR": `Realizar estas ${count} ações`, de: `Diese ${count} Aktionen ausführen` };
  for (const excerpt of [80, 40, 20]) {
    const rows = input.items.map((item, i) => {
      const { to, subject, body, extra } = fields(item, locale, excerpt, web);
      const details = [to, subject, body, ...extra].filter(Boolean);
      if (!details.length) throw new Error("Each batch item needs a visible destination or content.");
      if (!emails) details.unshift(actions[kinds[i]!][locale]);
      return (web ? "- " : "• ") + details.join(" — ");
    });
    const prompt = withAccount(heading[locale], source, locale) + (web ? "\n\n" : "\n") + rows.join("\n");
    // Numbered WhatsApp batches use a plain Cloud API text message (4096 characters).
    const fitsChannel = channel === "waka-whatsapp"
      ? whatsappBatchText(withAccount(heading[locale], source, locale), rows.map(row => row.slice(2)), locale).length <= 4096
      : fits(prompt, channel);
    if (fitsChannel) return prompt;
  }
  throw new Error("The full target list exceeds this chat's approval card limit. Ask the member to review a smaller list or use web chat.");
}
