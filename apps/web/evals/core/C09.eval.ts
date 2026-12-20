import { id } from "../user-cases/fixture";
import { blobs, route } from "../user-cases/storage";
import { admin } from "../workflows/fixture";
import { keys } from "../workflows/limits";
import { auth } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C09", "Renaming a team invalidates the old deletion name without burning the code.", async f => {
  const actor = await admin(f), { orgId, userId } = actor, web = await f.web(actor);
  const kept = id(), store = (await blobs(f)).objects();
  await f.sql(`INSERT INTO organization(id,name,slug) VALUES ($1,'Studio',$1)`, kept);
  await f.teammate(kept, "admin", userId);
  for (const org of [orgId, kept]) await store.put(org + "/team/workspace/test.txt", Buffer.from("intact"));
  const inbox = f.setup.userCases.email, cursor = inbox.cursor();
  const send = (path: string, body: object, method = "POST") => route(path, { orgId }, web.cookie,
    { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const sent = await send("me/deletion-code", { scope: "org", orgId });
  const code = inbox.messages.slice(cursor).find(m => m.to === userId + "@example.test")?.text.match(/\b\d{6}\b/)?.[0];
  if (!sent.ok || !code) throw new Error("Missing organization deletion code");
  const name = "Renamed studio";
  f.check((await auth(web.cookie, "organization/update", { organizationId: orgId, data: { name } })).ok, "rename accepted");
  const remove = (confirmName: string) => send("orgs/[orgId]", { confirmName, code }, "DELETE");
  const old = await remove("Eval Team");
  f.check(old.status === 400 && (await old.json()).error === "confirm_name_mismatch" &&
    (await keys(f, orgId + "/")).length === 1 && (await f.sql("SELECT name FROM organization WHERE id=$1", orgId))[0]?.name === name,
  "stale confirmation leaves team and files intact");
  const current = await remove(name);
  f.check(current.ok && (await current.json()).deletedOrgId === orgId, "same code confirms new name");
  f.check(!(await keys(f, orgId + "/")).length && !(await f.sql("SELECT id FROM organization WHERE id=$1", orgId)).length, "deleted team fully purged");
  const context = await (await route("me/context", {}, web.cookie)).json();
  f.check(context.userId === userId && context.orgId === kept && context.organizations.length === 1 &&
    (await keys(f, kept + "/")).length === 1, "other team and signed identity survive");
});
