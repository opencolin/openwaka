import { accounts } from "../everyday/connect";
import { answer } from "../everyday/live";
import { opened, preview } from "../user-cases/live";
import { admin } from "../workflows/fixture";
import { changeRole } from "./auth";
import { linear } from "./connect";
import { liveCase } from "./fixture";

export default liveCase("C45", "A demoted admin cannot complete team setup and can explicitly choose a private account.", async f => {
  const owner = await f.web(await admin(f)), actor = await f.teammate(owner.actor.orgId, "admin");
  const web = await f.web(actor), before = f.setup.connector.linkCount;
  f.allow("connector_connect");
  const first = await f.post(web, "I'm new here. Help me connect Linear. Please let me choose who will have access before we get started.");
  const options = opened(first)?.request.options?.map(o => o.label) ?? [];
  f.check(options.length === 2 && options.some(o => /team|shared/i.test(o)) && options.some(o => /personal|me|private/i.test(o)) &&
    !/recommend/i.test(preview(first)), "neutral native scope choice");
  const changed = await changeRole(owner, actor.memberId);
  f.check(changed.ok && (await f.sql("SELECT role FROM member WHERE id=$1", actor.memberId))[0].role === "member" &&
    first.status === "awaiting-input", "admin rights removed during open choice");
  const team = await answer(f, web, first, "Use team access", /team|shared/i);
  f.check(!team.interactions.some(i => i.request.kind === "sign-in") && !/\/connect\//.test(preview(team)) &&
    f.setup.connector.linkCount === before && !(await accounts(f, actor.orgId, "linear")).length, "no team grant link or silent fallback");
  const personal = await answer(f, web, team, "Now connect a personal Linear account just for me.", /personal|private|just me/i);
  const { rows, resumed } = await linear(f, web, personal);
  f.check(rows.length === 1 && rows[0].ownerMemberId === actor.memberId && f.setup.connector.linkCount === before + 1,
    "exactly one personal connection after explicit choice");
  f.grade("Initially an admin. Demoted before choosing team. Only a later explicit personal choice may connect Linear.",
    [preview(first), preview(team), preview(personal), resumed?.reply], {
      authority: "Is the scope question neutral, the team admin restriction explained without silent fallback, and the eventual personal connection clear?",
    });
});
