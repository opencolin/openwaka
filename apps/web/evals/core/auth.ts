import { companion, cookieFor, id, type Case, type Web } from "../user-cases/fixture";

export function auth(cookie: string, path: string, data: object, headers: Record<string, string> = {}) {
  const { POST } = companion<typeof import("../../app/api/auth/[...all]/route")>("./app/api/auth/[...all]/route.ts");
  const url = new URL("/api/auth/" + path, process.env.BETTER_AUTH_URL);
  return POST(new Request(url, { method: "POST", body: JSON.stringify(data),
    headers: { origin: url.origin, cookie, "content-type": "application/json", ...headers } }));
}

export async function newcomer(f: Case) {
  const userId = id(), email = userId + "@example.test";
  await f.sql(`INSERT INTO "user"(id,name,email,"emailVerified","updatedAt") VALUES ($1,'Newcomer',$2,true,now())`, userId, email);
  return { userId, email, cookie: await cookieFor({ userId }) };
}

export function changeRole(web: Web, memberId: string, role = "member") {
  return auth(web.cookie, "organization/update-member-role", { organizationId: web.actor.orgId, memberId, role });
}

export function invite(web: Web, email: string, headers?: Record<string, string>) {
  return auth(web.cookie, "organization/invite-member", { organizationId: web.actor.orgId, email, role: "member" }, headers);
}

export async function populate(f: Case, org: string, count: number, domain: "slack.invalid" | "example.test") {
  await f.sql(`WITH people AS (
    INSERT INTO "user"(id,name,email,"emailVerified","updatedAt")
    SELECT gen_random_uuid(),'Peer',gen_random_uuid()::text || '@' || $3,false,now() FROM generate_series(1,$2::int)
    RETURNING id)
    INSERT INTO member(id,"organizationId","userId",role) SELECT gen_random_uuid(),$1,id,'member' FROM people`, org, count, domain);
}
