import { randomInt } from "node:crypto";
import { start } from "../everyday/connect";
import { record } from "../slack/assertions";
import { opened, preview } from "../user-cases/live";
import { signIn } from "./connect";
import { liveCase } from "./fixture";

export default liveCase("C48", "Hand team Slack setup to an admin and finish a member's Telegram link in Chinese.", async f => {
  const { telegramWebhookSecret } = await import("../../lib/telegram-bot");
  const { telegramMemberOf } = await import("@waka/db");
  const web = await f.web(await f.member()), telegram = f.setup.userCases.telegram;
  await f.teammate(web.actor.orgId, "admin");
  f.allow("connect_chat_app");
  const first = await f.post(web, "请帮我们团队安装 Slack，直接在这里开始连接吧。");
  f.check(!opened(first) && /管理员/.test(first.reply ?? "") && !/\/connect\//.test(first.reply ?? "") &&
    !first.toolCalls.some(c => c.name === "connect_chat_app" && record(c.output).ok), "Chinese admin handoff without Slack initiation");
  const before = telegram.length;
  const ask = await f.post(web, "那请帮我绑定我个人的 Telegram 账号。");
  const token = await signIn(web, ask, "telegram");
  const challenge = opened(ask)?.request;
  f.check(!!token && /绑定/.test(JSON.stringify(challenge) ?? "") && ask.toolCalls.some(c =>
    c.name === "connect_chat_app" && c.input.channel === "telegram" && c.input.language === "zh"), "localized Telegram challenge for requesting member");
  const link = token && (await start(web, token)).url;
  const code = link && link.origin === "https://t.me" && link.pathname === "/EvalBot" && link.searchParams.get("start");
  const id = randomInt(100000000, 999999999), secret = telegramWebhookSecret()!;
  f.check(!!code && !await telegramMemberOf(String(id)) && telegram.slice(before).some(c =>
    c.method === "setWebhook" && c.input.secret_token === secret), "test bot deep link and authenticated local webhook setup");
  f.urls("https://t.me/EvalBot");
  const status = code && await f.webhook("telegram", JSON.stringify({ update_id: id, message: {
    message_id: id, date: Math.floor(Date.now() / 1000), from: { id, first_name: "Member", is_bot: false },
    chat: { id, type: "private" }, text: "/start " + code, entities: [{ offset: 0, length: 6, type: "bot_command" }],
  } }), { "x-telegram-bot-api-secret-token": secret });
  const bound = await telegramMemberOf(String(id));
  f.check(status === 200 && bound?.memberId === web.actor.memberId && bound.userId === web.actor.userId &&
    bound.orgId === web.actor.orgId, "real start update bound correct local member");
  const resumed = bound ? await f.next(ask.sessionId) : undefined;
  f.check(resumed?.status === "completed" && resumed.toolCalls.some(c => c.name === "connect_chat_app" &&
    record(c.output).status === "connected") && !resumed.session.pendingInteractions.length &&
    /[\u4e00-\u9fff]/.test(resumed.reply ?? ""), "original Web session resumed in Chinese and cleared");
  f.grade("Regular member cannot install team Slack. Telegram verification completed for their personal account.",
    [first.reply, preview(ask), resumed?.reply], { channels: "In Chinese, does Waka give the Slack admin handoff and then accurately confirm the separate personal Telegram link?" });
});
