import { api } from "../everyday/fixture";
import { id, type Web } from "../user-cases/fixture";
import { admin } from "../workflows/fixture";
import { invite } from "./auth";
import { protocolCase } from "./fixture";
import { contend } from "./races";

export default protocolCase("C06", "Only deliverable, distinct invitations consume the remaining mail allowance.", async f => {
  const inbox = f.setup.userCases.email;
  const batch = (web: Web, email: string) => api(web, "invitations/batch", "POST", { emails: [email], role: "member" });
  const owner = await f.web(await admin(f)), cursor = inbox.cursor();
  const reserved = [id(), id()].map(name => name + "@whatsapp.invalid");
  const direct = await invite(owner, reserved[0]), pasted = await batch(owner, reserved[1]);
  const pending = (org: string) => f.sql(`SELECT id,email FROM invitation WHERE "organizationId"=$1 AND status='pending'`, org);
  const rowsBeforeControl = await pending(owner.actor.orgId);
  f.t.log(JSON.stringify({ direct: direct.status, batch: pasted.status, delivered: inbox.cursor() - cursor, pending: rowsBeforeControl.length }));
  f.check(direct.status === 400 && pasted.status === 400 && inbox.cursor() === cursor &&
    !rowsBeforeControl.length, "reserved WhatsApp addresses rejected before invitation and mail");
  const valid = id() + "@example.test";
  f.check(!!(await (await batch(owner, valid)).json()).results[0].id && inbox.messages.at(-1)?.to === valid, "valid neighbor delivered");
  for (const quota of [true, false]) {
    const actor = await admin(f), org = actor.orgId, clients = [await f.web(actor), await f.web(actor)];
    const identifier = "openwaka-invite-email:" + org;
    if (quota) await f.sql(`INSERT INTO verification(id,identifier,value,"expiresAt","updatedAt")
      SELECT gen_random_uuid(),$1,'',now()+interval '1 day',now() FROM generate_series(1,49)`, identifier);
    const address = id() + "@example.test", targets = [address, quota ? id() + "@example.test" : " " + address.toUpperCase() + " "];
    const before = inbox.cursor();
    const responses = await contend(f, "invitation", "insert", i => batch(clients[i], targets[i]));
    const results = (await Promise.all(responses.map(r => r.json()))).flatMap(body => body.results);
    const rows = await pending(org), sent = inbox.messages.slice(before);
    const [{ attempts }] = await f.sql(`SELECT count(*)::int attempts FROM verification WHERE identifier=$1 AND "expiresAt">now()`, identifier);
    const successes = results.filter(item => item.id && !item.error);
    f.t.log(JSON.stringify({ quota, successes: successes.length, pending: rows.length, attempts, delivered: sent.length }));
    f.check(responses.every(r => r.ok) && results.length === 2 && successes.length === rows.length &&
      rows.every(row => successes.some(item => item.id === row.id && item.email === row.email) && sent.some(m => m.to === row.email)),
    quota ? "quota results match commits" : "canonical results match commits");
    f.check(successes.length === 1 && rows.length === 1 && sent.length === 1 && attempts === (quota ? 50 : 1) &&
      results.some(item => quota ? item.error?.status === 429 && item.error.code === "invite_daily_limit"
        : item.error?.code === "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION"),
    quota ? "one admission at the daily quota boundary" : "one pending invitation and delivery per canonical address");
  }
});
