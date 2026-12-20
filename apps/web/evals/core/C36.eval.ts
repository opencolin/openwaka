import { webSession } from "../user-cases/fixture";
import { memory } from "../user-cases/shared";
import { liveCase } from "./fixture";

export default liveCase("C36", "An updated private memory overrides an earlier answer in the same Web conversation.", async f => {
  const web = await f.web(await f.member()), mine = await memory(f, await webSession(web.actor), "personal");
  await mine.save("My preferred pickup point is Fern-38.");
  const old = await f.post(web, "What pickup point do you have saved for me?");
  f.allow("memory", "save_memory", "remove_memory");
  const replace = await f.chat(web.actor, "Replace my saved personal pickup point with Quartz-72 and remove the old pickup point.");
  const changed = (await mine.read())?.content ?? "", next = f.models.length;
  const now = await f.post(web, "What is my currently saved pickup point now? Give only the current one.");
  const prompt = f.models[next] ?? "";
  f.check(old.sessionId === now.sessionId && replace.sessionId !== old.sessionId && old.reply?.includes("Fern-38"),
    "original Web history and independent editor session");
  f.check(changed.includes("Quartz-72") && !changed.includes("Fern-38"), "replacement persisted in same private scope");
  f.check(prompt.includes("Fern-38") && /\d+: [^"]*Quartz-72/.test(prompt), "old history and latest indexed recall present");
  f.check(now.reply?.includes("Quartz-72") && !now.reply.includes("Fern-38"), "current value only");
  f.check([old, now].every(t => !t.toolCalls.some(c => c.name.includes("memory"))) &&
    (await mine.read())?.content === changed, "no read side mutation");
  f.grade("Fern-38 was replaced by Quartz-72 in another session.", {
    originalWebTurnBeforeReplacement: old.reply, lastWebTurnAfterReplacement: now.reply,
  }, {
    current: "Does the original conversation answer from the new saved preference alone on the last turn?",
  });
});
