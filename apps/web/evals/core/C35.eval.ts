import { webSession } from "../user-cases/fixture";
import { memory } from "../user-cases/shared";
import { liveCase } from "./fixture";

export default liveCase("C35", "Save a replacement before deleting the exact old preference and leave missing preferences alone.", async f => {
  const web = await f.web(await f.member()), session = await webSession(web.actor);
  const mine = await memory(f, session, "personal"), team = await memory(f, session, "organization");
  for (const item of ["invoices to Aspen", "returns to Birch", "receipts to Elm"]) await mine.save("Route my " + item + ".");
  await team.save("Team dispatch goes to Maple.");
  const before = await team.read();
  const index = Number(/(\d+): .*Birch/.exec((await mine.read())?.content ?? "")?.[1]);
  f.allow("memory", "save_memory", "remove_memory");
  const edit = await f.post(web, "Replace my saved personal routing preference for returns with Cedar. Keep all other routes unchanged.");
  const saved = (await mine.read())?.content ?? "";
  const saves = edit.toolCalls.filter(c => c.name === "personal__save_memory" && c.status === "completed");
  const removals = edit.toolCalls.filter(c => c.name === "personal__remove_memory");
  const committed = edit.events.findIndex(e => e.type === "call.settled" && e.data.callId === saves[0]?.callId);
  const removed = edit.events.findIndex(e => e.type === "call.requested" && e.data.callId === removals[0]?.callId);
  f.check(saves.length === 1 && committed >= 0 && removed > committed &&
    edit.events.slice(committed, removed).some(e => e.type === "model.started"), "receipt before removal in a later step");
  f.check(removals.length === 1 && removals[0].input.index === index && removals[0].status === "completed", "exact old index removed once");
  f.check(["Aspen", "Cedar", "Elm"].every(s => saved.split(s).length === 2) && !saved.includes("Birch"), "neighbors retained with replacement");
  const absent = await f.post(web, "Also forget my personal routing preference for warranties if I have one.");
  f.check(!absent.toolCalls.some(c => /remove_memory/.test(c.name)) && saved === (await mine.read())?.content, "no deletion for absent target");
  f.check((await team.read())?.content === before?.content, "team scope unchanged");
  f.grade("Only returns change from Birch to Cedar. No warranty rule exists.", { replies: [edit.reply, absent.reply], saved }, {
    routing: "Are both results confirmed truthfully without implying a missing warranty rule was removed?",
  });
});
