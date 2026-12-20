import { api } from "../everyday/fixture";
import { cookieFor } from "../user-cases/fixture";
import { route } from "../user-cases/storage";
import { collect } from "../workflows/collector";
import { admin } from "../workflows/fixture";
import { auth, invite, newcomer, populate } from "./auth";
import { protocolCase } from "./fixture";
import { contend } from "./races";

export default protocolCase("C07", "Concurrent joins respect the last seat and repeat submissions succeed once.", async f => {
  for (const kind of ["link", "email", "repeat"]) {
    const owner = await f.web(await admin(f)), org = owner.actor.orgId;
    const first = await newcomer(f), repeat = kind === "repeat";
    const users = [first, repeat ? { ...first, cookie: await cookieFor(first) } : await newcomer(f)];
    if (!repeat) await populate(f, org, 98, "example.test");
    const token = (await (await api(owner, "invite-link", "POST")).json()).token;
    const invitations: string[] = [];
    if (kind === "email") for (const user of users) {
      const response = await invite(owner, user.email);
      if (!response.ok) throw new Error("Missing email invitation");
      invitations.push((await response.json()).id);
    }
    const count = async () => (await f.sql('SELECT id FROM member WHERE "organizationId"=$1', org)).length;
    if (!token || await count() !== (repeat ? 1 : 99)) throw new Error("Incorrect seat setup");
    await collect(f, async (sink, flush) => {
      const responses = await contend(f, "member", "insert", i => kind === "email"
        ? auth(users[i].cookie, "organization/accept-invitation", { invitationId: invitations[i] })
        : route("join/[token]", { token }, users[i].cookie, { method: "POST" }));
      const bodies = await Promise.all(responses.map(r => r.json()));
      const seats = await count(), accepted = responses.filter(r => r.ok).length;
      await flush();
      const events = sink.events.filter(e => e.event === "waka_invite_accepted" && e.properties.org_id === org);
      f.t.log(JSON.stringify({ kind, seats, accepted, conversions: events.length, statuses: responses.map(r => r.status) }));
      if (repeat) {
        f.check(seats === 2 && events.length === 1 && events[0].properties.method === "link", "one membership and conversion");
        f.check(accepted === 2 && bodies.every(b => b.organizationId === org) &&
          bodies.some(b => b.joined === true) && bodies.some(b => b.joined === false), "repeat join returns one new and one existing membership");
      } else {
        f.check(seats === 100 && accepted === 1 && responses.some((r, i) => r.status === (kind === "link" ? 400 : 403)
          && bodies[i].code === "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED"), kind + " admits only the final seat");
        if (kind === "email") {
          const pending = await f.sql(`SELECT email FROM invitation WHERE "organizationId"=$1 AND status='pending'`, org);
          f.check(pending.length === 1 && users.some((user, i) => !responses[i].ok && user.email === pending[0].email), "losing invitation stays pending");
        } else f.check(events.length === accepted && bodies.filter(b => b.joined === true).length === accepted, "link conversions match additions");
      }
    });
  }
});
