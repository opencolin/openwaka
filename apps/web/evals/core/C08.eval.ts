import { companion, id, type Actor } from "../user-cases/fixture";
import { admin } from "../workflows/fixture";
import { auth, changeRole, populate } from "./auth";
import { protocolCase } from "./fixture";
import { contend, serialOutcomes } from "./races";

export default protocolCase("C08", "Teams keep one administrator and count real admins beyond Slack placeholders.", async f => {
  const admins = (org: string) => f.sql(`SELECT id FROM member WHERE "organizationId"=$1 AND role='admin'`, org);
  const leave = (cookie: string, organizationId: string) => auth(cookie, "organization/leave", { organizationId });
  const only = await f.web(await admin(f));
  const denied = await leave(only.cookie, only.actor.orgId);
  f.check(denied.status === 400 && (await denied.json()).code === "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER"
    && (await admins(only.actor.orgId)).length === 1, "sole administrator cannot leave");
  for (const kind of ["cross-demote", "leave"] as const) {
    const first = await admin(f), org = first.orgId;
    const clients = [await f.web(first), await f.web(await f.teammate(org, "admin"))];
    const responses = await contend(f, "member", kind === "leave" ? "delete" : "update", i => kind === "leave"
      ? leave(clients[i].cookie, org) : changeRole(clients[i], clients[1-i].actor.memberId));
    const rows = await f.sql('SELECT id,role FROM member WHERE "organizationId"=$1', org);
    const roles = clients.map(c => rows.find(r => r.id === c.actor.memberId)?.role ?? "absent");
    const legal = serialOutcomes(kind, kind).some(state =>
      state.roles.every((role, i) => role === roles[i] && state.accepted[i] === responses[i].ok));
    const loser = responses.find(r => !r.ok);
    const code = loser && (await loser.json()).code;
    f.t.log(JSON.stringify({ kind, roles, statuses: responses.map(r => r.status), code }));
    f.check(legal && !!loser && [400,403].includes(loser.status) && /OWNER|NOT_ALLOWED|PERMISSION/.test(code), kind + " preserves one administrator");
  }
  const { getAuth } = companion<typeof import("../../lib/auth/auth")>("./lib/auth/auth.ts");
  const { adapter } = await (await getAuth()).$context;
  for (const kind of ["leave", "self-demote", "remove"]) {
    const seed = await admin(f), org = seed.orgId;
    await populate(f, org, 104, "slack.invalid");
    const page = () => adapter.findMany<{ id: string; role: string }>({ model: "member", limit: 100,
      where: [{ field: "organizationId", value: org }] });
    const seen = new Set((await page()).map(row => row.id));
    const hidden = (await f.sql<Actor>(`SELECT id AS "memberId","userId","organizationId" AS "orgId"
      FROM member WHERE "organizationId"=$1`, org)).filter(a => !seen.has(a.memberId) && a.memberId !== seed.memberId).slice(0, 2);
    await f.sql(`UPDATE "user" SET email=$1,"emailVerified"=false WHERE id=$2`, id() + "@slack.invalid", seed.userId);
    for (const a of hidden) await f.sql(`UPDATE "user" SET email=$1,"emailVerified"=true WHERE id=$2`, id() + "@example.test", a.userId);
    await f.sql(`UPDATE member SET role=CASE WHEN id=ANY($2) THEN 'admin' ELSE 'member' END
      WHERE "organizationId"=$1 AND id=ANY($3)`, org, hidden.map(a => a.memberId), [seed.memberId, ...hidden.map(a => a.memberId)]);
    const [actor, other] = hidden, client = await f.web(actor), visible = await page();
    const inPage = visible.filter(row => row.role === "admin").length;
    if (visible.length !== 100 || inPage > 1 || (await admins(org)).length !== 2) throw new Error("Missing bounded-page witness");
    const result = await (kind === "leave" ? leave(client.cookie, org) : kind === "self-demote"
      ? changeRole(client, actor.memberId) : auth(client.cookie, "organization/remove-member", { organizationId: org, memberIdOrEmail: other.memberId }));
    const after = await admins(org);
    f.t.log(JSON.stringify({ kind, inPage, after: after.length, status: result.status, code: result.ok ? undefined : (await result.json()).code }));
    f.check(result.ok && after.length === 1 && after[0].id === (kind === "remove" ? actor : other).memberId,
      kind + " counts administrators outside the first page");
  }
});
