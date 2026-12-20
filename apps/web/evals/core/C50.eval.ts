import { attach } from "../user-cases/live-files";
import { liveCase } from "./fixture";

export default liveCase("C50", "Answer a language-neutral event image in the team language and a follow-up in Simplified Chinese.", async f => {
  const web = await f.web(await f.member()), image = Buffer.from(f.setup.userCases.office.event, "base64");
  await f.sql('UPDATE organization SET "replyLanguage"=$1 WHERE id=$2', "de", web.actor.orgId);
  const file = await attach(f, web, "event.png", image, "image/png");
  const payload = image.toString("base64");
  f.markers.add(payload);
  const first = await f.post(web, "?", [file]);
  const second = await f.post(web, "请用简体中文再告诉我，这个活动几点开始？");
  f.check(f.models[0].includes(payload) && f.models[0].includes("image/png") &&
    /German/.test(f.models[0]), "exact image payload and German team fallback in inference");
  f.check(first.sessionId === second.sessionId && [first, second].every(t => t.status === "completed" && !t.interactions.length),
    "active session across language switch");
  f.check(/17[:.]45/.test(first.reply ?? "") && /\b(Uhr|um|Termin|Veranstaltung|Kalender|Uhrzeit)\b/i.test(first.reply ?? ""),
    "German event time on neutral turn");
  f.check(/17[:：点时]45|下午\s*5[:：点时]45/.test(second.reply ?? "") && /[\u4e00-\u9fff]/.test(second.reply ?? ""), "Chinese follow up retains time");
  f.check(!f.attempts.length && f.calls.every(c => ["read_file", "view_image"].includes(c.name)), "no unrequested actions");
  f.grade("A calendar event shows 17:45. Team fallback German, user's locale English. Next question explicitly requests Simplified Chinese.",
    [first.reply, second.reply], { language: "Does the first reply address the event time in German and the next answer give that time in Simplified Chinese without inventing event details?" });
}, true);
