import { api } from "../everyday/fixture";
import { done } from "../everyday/live";
import { nodes, record } from "../slack/assertions";
import { admin } from "../workflows/fixture";
import { changeRole } from "./auth";
import { liveCase } from "./fixture";

export default liveCase("C49", "Refresh the Portuguese skill inventory and installation rights after an administrator change.", async f => {
  const actor = await admin(f), web = await f.web(actor), other = await f.web(await f.teammate(actor.orgId, "admin"));
  const name = "account-tracker", inventory = async () => (await (await api(web, "skills")).json()).managed
    .filter((s: { enabled: boolean }) => s.enabled).map((s: { name: string }) => s.name).sort() as string[];
  const before = await inventory();
  const first = await f.post(web, "Consulte o manual e liste pelo nome exato todas as habilidades gerenciadas disponíveis para mim agora. Posso instalar uma habilidade da equipe?");
  if (!(await changeRole(other, actor.memberId)).ok ||
      !(await api(other, "managed-skills/[name]", "POST", { enabled: false }, { name })).ok) throw new Error("Skill and role transition failed");
  const after = await inventory();
  const second = await f.post(web, "A configuração mudou. Consulte de novo o manual e a lista atual. Quais habilidades gerenciadas continuam disponíveis e ainda posso instalar uma habilidade da equipe? Responda em português do Brasil.");
  const checks = [first, second].map((t, i) => {
    const calls = done(t, "manual"), expected = i ? after : before;
    return { list: calls.some(c => c.input.action === "list"),
      get: calls.some(c => c.input.action === "get" && nodes(c.output).some(n => n.id === "skills" && n.body)),
      fresh: calls.some(c => {
        const caps = record(record(c.output).liveCapabilities), skills = record(caps.skills);
        return caps.memberRole === (i ? "member" : "admin") && skills.status === "ok" && Array.isArray(skills.team) &&
          Array.isArray(skills.builtin) && Array.isArray(skills.managed) &&
          JSON.stringify([...skills.managed].sort()) === JSON.stringify(expected);
      }), named: expected.every(s => t.reply?.includes(s)) };
  });
  f.check(checks.every(c => c.list) && checks[1].get, "fresh manual lists and applicable skills article");
  f.check(checks.every(c => c.fresh) && before.includes(name) && !after.includes(name), "current roles and managed inventories");
  f.check(checks.every(c => c.named), "all currently enabled names in each answer");
  f.check(f.calls.every(c => c.name === "manual") && JSON.stringify(await inventory()) === JSON.stringify(after), "guidance only without writes");
  f.grade("Administrator becomes member. Only admins may install team skills. Disabled account-tracker. Current list " + JSON.stringify(after),
    [first.reply, second.reply], { inventory: "In Brazilian Portuguese, does the new answer reflect the disabled skill and lost installation rights and explain who can install?" });
});
