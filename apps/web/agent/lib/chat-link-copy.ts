import { db } from "@waka/db";

import { isLocale, type Locale } from "../../lib/locale";
import { formatConnectedListForLocale, hasConnectedItems, type ConnectedSummary } from "./connected-summary";

/**
 * The language Waka speaks with a member, as in their conversations: the team's reply language when set, otherwise the
 * member's account language. Null when neither is set, so the channel can fall back to what it knows about the sender.
 */
export async function memberLocale(member: { userId?: string; organizationId: string }): Promise<Locale | null> {
  const [org, user] = await Promise.all([
    db.query.organization.findFirst({ where: { id: member.organizationId }, columns: { replyLanguage: true } }),
    member.userId ? db.query.user.findFirst({ where: { id: member.userId }, columns: { locale: true } }) : null,
  ]);
  if (isLocale(org?.replyLanguage)) return org.replyLanguage;
  return isLocale(user?.locale) ? user.locale : null;
}

/** A team name on one line. */
export const teamName = (name: string) => name.trim().replace(/\s+/g, " ");

const connectedFooter: Record<Locale, (list: string) => string> = {
  en: (list) => `Already connected and ready to use: ${list} — ask me to check data or run tasks with them right away.`,
  zh: (list) => `已连接可直接使用：${list}，现在就能直接让我查数据或执行任务。`,
  "pt-BR": (list) => `Já conectado e pronto para usar: ${list} — pode me pedir para consultar dados ou executar tarefas com eles agora mesmo.`,
  de: (list) => `Bereits verbunden und einsatzbereit: ${list} — fragen Sie mich direkt nach Daten oder Aufgaben dazu.`,
};

function connectedLine(locale: Locale, connected?: ConnectedSummary): string | null {
  if (!hasConnectedItems(connected)) return null;
  const list = formatConnectedListForLocale(connected!, locale);
  return list ? connectedFooter[locale](list) : null;
}

/**
 * The fixed message a chat app sends once it is linked: the team, what Waka is, three requests that need no connected
 * tool, and either the already-connected tools ready to use or where tools are connected. Fixed text, so linking runs
 * no model and uses no credits.
 */
export const linkedWelcome: Record<Locale, (team: string, connected?: ConnectedSummary) => string> = {
  en: (team, connected) => [
    `Linked to Waka for ${teamName(team)}. I'm your team's AI assistant. Just tell me what you need, for example:`,
    "1. What did our competitors announce this week?",
    "2. Summarize this contract (send me the file)",
    "3. Every Monday at 9, remind me to send my weekly report",
    connectedLine("en", connected) ?? "Connect your team's tools in Waka and I can work with your own data too.",
  ].join("\n"),
  zh: (team, connected) => [
    `已关联 ${teamName(team)} 的 Waka。我是团队的 AI 助手，直接告诉我要做的事就行，比如：`,
    "1. 查一下竞品这周有什么新动态",
    "2. 把这份合同总结成要点（直接把文件发给我）",
    "3. 每周一 9 点提醒我交周报",
    connectedLine("zh", connected) ?? "在 Waka 里连上团队的工具后，我还能直接查你们自己的数据。",
  ].join("\n"),
  "pt-BR": (team, connected) => [
    `Sua conta Waka está vinculada à equipe ${teamName(team)}. Sou a assistente de IA da equipe. É só me dizer o que precisa, por exemplo:`,
    "1. O que os concorrentes anunciaram esta semana?",
    "2. Resuma este contrato (me envie o arquivo)",
    "3. Toda segunda às 9h, me lembre de enviar o relatório semanal",
    connectedLine("pt-BR", connected) ?? "Conecte as ferramentas da equipe na Waka e eu também trabalho com os dados de vocês.",
  ].join("\n"),
  de: (team, connected) => [
    `Mit Waka im Team ${teamName(team)} verknüpft. Ich bin der KI-Assistent Ihres Teams. Sagen Sie mir einfach, was Sie brauchen, zum Beispiel:`,
    "1. Was haben unsere Wettbewerber diese Woche angekündigt?",
    "2. Eine Zusammenfassung dieses Vertrags (Datei einfach schicken)",
    "3. Jeden Montag um 9 Uhr eine Erinnerung an meinen Wochenbericht",
    connectedLine("de", connected) ?? "Verbinden Sie in Waka die Tools Ihres Teams, dann arbeite ich auch mit Ihren eigenen Daten.",
  ].join("\n"),
};
