import { randomInt } from "node:crypto";
import { bounded, until } from "../slack/observe";
import { id, type Actor, type Case } from "./fixture";
import { batch, mailBatch, mailbox } from "./mail";
import { blobs, seedDoc } from "./storage";
import { tool, refused } from "./tools";

type Call = { method: string; id: number; input: { chat_id: string; text: string; message_id?: number;
  document?: File; reply_markup?: { inline_keyboard: { callback_data: string }[][] } } };

export async function telegram(f: Case, actor: Actor) {
  const db = await import("@waka/db");
  const { telegramWebhookSecret } = await import("../../lib/telegram-bot");
  const sender = randomInt(100000000, 999999999), chatId = String(sender);
  const from = { id: sender, is_bot: false, first_name: "Member" }, chat = { type: "private", id: sender };
  const code = async (who: Actor) => (await db.startTelegramBinding(who.memberId)).code;
  await db.consumeTelegramCode(chatId, await code(actor));
  const link = () => db.telegramMemberOf(chatId);
  const current = await link();
  if (!current) throw new Error("Telegram setup failed");
  const calls = (method: string) => (f.setup.userCases.telegram as Call[]).filter(c => c.method === method && String(c.input.chat_id) === chatId);
  let seq = sender;
  const post = (data: object, secret = telegramWebhookSecret()!, update = ++seq) =>
    f.webhook("telegram", JSON.stringify({ update_id: update, ...data }), { "x-telegram-bot-api-secret-token": secret });
  const send = (text: string, overrides = {}, secret?: string, update?: number) =>
    post({ message: { from, chat, text, date: Math.floor(Date.now() / 1000), message_id: update ?? ++seq, ...overrides } }, secret, update);
  const click = (data: string, message_id: number, who = sender) =>
    post({ callback_query: { id: id(), from: { ...from, id: who }, data, chat_instance: chatId,
      message: { message_id, chat, text: "Select", date: Math.floor(Date.now() / 1000) } } });
  async function keyboard(marker: string) {
    const box = await mailbox(f, actor, "Orders"), start = f.models.length;
    f.script = (_, i) => i === start ? [{ toolName: batch, input: mailBatch(box.account) }] : "Done.";
    await send(f.key + " " + marker);
    const card = () => calls("sendMessage").find(c => c.input.reply_markup?.inline_keyboard);
    await until("real Telegram keyboard", async () => !!card(), f.signal);
    return { box, msg: card()!.id, controls: buttons(card()!) };
  }
  return { code, calls, current, link, sender, chatId, chat, from, send, click, keyboard,
    unlink: () => f.sql('DELETE FROM telegram_binding WHERE "telegramUserId"=$1', chatId) };
}

export function buttons(call: Call) {
  const actions = call.input.reply_markup!.inline_keyboard.flat().map(x => x.callback_data);
  return { actions, send: actions.find(value => value.endsWith(":send"))! };
}

export async function delivery(f: Case, kind: "file" | "pdf" | "linked") {
  const actor = await f.member(), tg = await telegram(f, actor);
  const { telegramAuth } = await import("../../agent/lib/telegram-auth");
  const current = telegramAuth(tg.current, tg.chatId), session = { id: id(), auth: { current, initiator: current } };
  const { fileSender } = await import("../../agent/tools/send_file");
  const { exportDocPdfTool } = await import("../../agent/tools/docs");
  const { readDocPdf } = await import("../../../../packages/db/src/docs");
  const gate = f.gate(), path = "/workspace/sample.txt", bytes = id();
  const channel = { metadata: { chatId: tg.chatId } };
  async function stage() {
    if (kind === "pdf") {
      const store = await blobs(f), doc = await seedDoc(f, actor, bytes);
      await readDocPdf({ blobs: store, docId: doc.doc.id, userId: actor.userId }, async () => Buffer.from("%PDF-" + bytes));
      const pdf = exportDocPdfTool(() => store, async input => {
        const hit = await readDocPdf(input, async () => { throw new Error("Expected cached PDF"); });
        await gate.hold(f.signal);
        return hit;
      });
      return tool(f, session, pdf, { doc: doc.doc.id }, id(), { channel }).execute();
    }
    return tool(f, session, fileSender(), { path }, id(), { channel, getSandbox: async () => ({
      run: async () => ({ exitCode: 0, stdout: path }),
      readFile: async () => { await gate.hold(f.signal); return new Response(bytes).body; },
    }) }).execute();
  }
  const result = refused(stage, /no longer linked|unavailable|not linked/i);
  try {
    await bounded(Promise.race([gate.entered, result.then(() => { throw new Error("No file read"); })]), "file staged", f.signal);
    if (kind === "file") {
      const db = await import("@waka/db"), peer = await f.member();
      await db.consumeTelegramCode(tg.chatId, await tg.code(peer));
      await db.resolveTelegramMove(tg.chatId, "confirm");
      f.check((await tg.link())?.memberId === peer.memberId, "binding moved while staging");
    } else if (kind === "pdf") await tg.unlink();
  } finally { gate.release(); }
  f.check(await result, kind + " staging refusal", kind !== "linked");
  const posts = tg.calls("sendDocument");
  f.check(posts.length, kind + " file posts", kind === "linked" ? 1 : 0);
  if (kind === "linked") f.check(await posts[0].input.document?.text() === bytes, "exact linked bytes");
}
