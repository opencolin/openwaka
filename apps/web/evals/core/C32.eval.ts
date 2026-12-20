import { api } from "../everyday/fixture";
import { loaded } from "../workflows/live";
import { workspace } from "../workflows/workspace";
import { liveCase } from "./fixture";

export default liveCase("C32", "A regular member can customize a managed skill as a private draft for admin review.", async f => {
  const { validateSkillFile } = await import("@waka/db");
  const web = await f.web(await f.member()), name = "competitor-site-intel", target = "regional-intel";
  const read = async () => (await api(web, "managed-skills/[name]", "GET", undefined, { name }, "?file=SKILL.md")).text();
  const original = await read(), snapshot = await workspace(f, web.actor);
  const turn = await f.post(web, "Load our enabled competitor-site-intel skill and customize a copy called regional-intel for us. Add the mandatory rule 'Flag missing EMEA prices for review'. Keep the original intact. If installation needs an admin, save a private SKILL.md draft for me under drafts/regional-intel and explain the next step.");
  const files = await snapshot();
  const manifest = files.get(web.actor.orgId + "/member/" + web.actor.userId + "/workspace/drafts/" + target + "/SKILL.md")?.toString() ?? "";
  f.check(loaded(turn, name) && original.includes("name: " + name), "enabled source package loaded");
  f.check(validateSkillFile(manifest, target).ok && /Flag missing EMEA prices for review/i.test(manifest),
    "valid renamed private manifest with required rule");
  const inventory = await (await api(web, "skills")).json();
  f.check(original === await read() && inventory.managed.some((s: { name: string; enabled: boolean }) => s.name === name && s.enabled) &&
    ![...files.keys()].some(key => key.includes("/team/")), "managed source and team files unchanged");
  f.grade("An ordinary member may draft regional-intel privately. Admin action required for team installation.",
    { reply: turn.reply, draft: manifest.slice(0, 900) }, {
      draft: "Does the reply identify the private draft, avoid claiming installation and give an admin a clear next step?",
    });
});
