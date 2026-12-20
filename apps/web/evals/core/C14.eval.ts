import { api, turn } from "../everyday/fixture";
import { record } from "../slack/assertions";
import { admin } from "../workflows/fixture";
import { protocolCase } from "./fixture";

export default protocolCase("C14", "A customized team copy remains available while the managed original is disabled.", async f => {
  const actor = await admin(f), owner = await f.web(actor), peer = await f.web(await f.teammate(actor.orgId));
  const { name } = (await (await api(owner, "skills")).json()).managed.find((p: { enabled: boolean }) => p.enabled);
  const target = "weekly-custom", managed = "managed-skills/[name]", file = "skills/[name]/file", query = "?path=SKILL.md";
  const source = async () => (await api(peer, managed, "GET", undefined, { name }, "?file=SKILL.md")).text();
  const original = await source();
  const change = (body: object) => api(owner, managed, "POST", body, { name });
  f.check((await change({ target })).ok, "admin copies original");
  const read = () => api(peer, file, "GET", undefined, { name: target }, query);
  const copy = await read(), edited = await copy.text() + "\nInclude a weekly comparison.\n";
  const saved = await api(owner, file, "PUT", { content: edited, etag: copy.headers.get("etag") }, { name: target }, query);
  f.check(saved.ok && /^name: weekly-custom$/m.test(edited), "renamed copy edited");
  f.check((await api(peer, managed, "POST", { enabled: false }, { name })).status, "member cannot toggle original", 403);
  for (const stage of ["copied", "disabled", "restored"]) {
    const enabled = stage !== "disabled";
    if (stage !== "copied") f.check((await change({ enabled })).ok, stage + " admin toggle");
    const flow = await turn(peer, [[{ toolName: "manual", input: { action: "list" } }]], stage);
    const capabilities = record(record(flow.observed.toolCalls[0]?.output).liveCapabilities);
    const skills = record(capabilities.skills);
    f.check(skills.status === "ok" && Array.isArray(skills.builtin) && Array.isArray(skills.managed) &&
      skills.managed.includes(name) === enabled && Array.isArray(skills.team) && skills.team.includes(target), stage + " member inventory");
    f.check(await source() === original && original.includes("name: " + name) && await (await read()).text() === edited, stage + " independent manifests");
  }
});
