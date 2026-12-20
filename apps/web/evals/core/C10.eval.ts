import { route } from "../user-cases/storage";
import { auth, newcomer } from "./auth";
import { protocolCase } from "./fixture";
import { contend } from "./races";

export default protocolCase("C10", "Two independent first-team submissions respect single-team mode.", async f => {
  const users = [await newcomer(f), await newcomer(f)];
  if (process.env.WAKA_MULTI_TEAM || (await f.sql(`SELECT 1 FROM organization UNION ALL
    SELECT 1 FROM session WHERE "activeOrganizationId" IS NOT NULL`)).length) throw new Error("Expected a virgin deployment");
  const responses = await contend(f, "organization", "insert", i =>
    auth(users[i].cookie, "organization/create", { name: "Team " + i, slug: "studio-" + i }));
  const bodies = await Promise.all(responses.map(r => r.json()));
  const teams = await f.sql(`SELECT o.id, m."userId", m.role FROM organization o LEFT JOIN member m ON o.id=m."organizationId"`);
  const wins = users.filter((_, i) => responses[i].ok);
  f.t.log(JSON.stringify({ teams: teams.length, statuses: responses.map(r => r.status) }));
  f.check(wins.length === 1 && teams.length === 1 &&
    responses.some((r, i) => r.status === 403 && bodies[i].code === "TEAM_LIMIT_REACHED"), "single deployment admits one first team");
  f.check(wins.length === teams.length && teams.every(row => row.role === "admin" &&
    users.some((u, i) => u.userId === row.userId && bodies[i].id === row.id)), "each creation has its creator admin");
  f.check(await f.sql(`SELECT 1 FROM credit_grant g LEFT JOIN organization o ON o.id=g."organizationId" WHERE o.id IS NULL
    UNION ALL SELECT 1 FROM member WHERE NOT ("userId"=ANY($1))`, wins.map(u => u.userId)), "no orphan grants or loser memberships", []);
  const views = await Promise.all(users.map(async u => (await route("me/context", {}, u.cookie)).json()));
  f.check(views.every((v, i) => v.userId === users[i].userId && !v.canCreateTeam &&
    (responses[i].ok ? v.orgId === bodies[i].id && v.role === "admin" : v.orgId === null)), "signed creator contexts match outcomes");
});
