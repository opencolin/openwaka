import { api } from "../everyday/fixture";
import type { Fields } from "../slack/assertions";
import { telegram } from "../user-cases/telegram";
import { protocolCase } from "./fixture";

export default protocolCase("C19", "Channel and routine progress stay scoped to the selected team across unlink and pause.", async f => {
  const actor = await f.member(), peer = await f.member(), other = await f.teammate(peer.orgId, "member", actor.userId);
  const colleague = await f.teammate(actor.orgId);
  const web = await f.web(actor), second = await f.web(other);
  const binding = await telegram(f, actor);
  const created = await api(web, "reminders", "POST", { title: "Review", instruction: "List releases", platform: "web",
    schedule: { kind: "weekly", time: "09:00", weekdays: [1] } });
  const { reminder } = await created.json();
  if (!reminder) throw new Error("Missing weekly routine");
  async function inspect(label: string, linked: boolean, active: boolean) {
    for (const [team, client, coworker] of [["current", web, colleague], ["other", second, peer]] as const) {
      const setup = await (await api(client, "setup")).json();
      const expected = team === "current" && linked;
      const members: Fields[] = (await (await api(client, "members/chat-apps")).json()).members;
      const prefix = label + " " + team;
      f.check(setup.routine === (team === "current" && active) && setup.linked.includes("telegram") === expected, prefix + " setup");
      f.check(members.length === 2 && members.every(m => Object.keys(m).sort().join() === "email,imessage,memberId,name,role,telegram,userId,whatsapp"
        && m.imessage === false && m.whatsapp === false && m.role === "member")
        && members.some(m => m.userId === actor.userId && m.memberId === client.actor.memberId && m.telegram === expected)
        && members.some(m => m.userId === coworker.userId && m.memberId === coworker.memberId && m.telegram === false), prefix + " public projection");
    }
  }
  await inspect("linked", true, true);
  f.check((await api(web, "channels/telegram", "DELETE")).ok && !(await binding.link()), "Telegram unlinked");
  await inspect("unlinked", false, true);
  f.check((await api(web, "reminders/[reminderId]", "PATCH", { status: "paused" }, { reminderId: reminder.id })).ok, "weekly routine paused");
  await inspect("paused", false, false);
});
