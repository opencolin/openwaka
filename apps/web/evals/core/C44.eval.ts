import { opened, preview } from "../user-cases/live";
import { approve } from "../workflows/live";
import { liveCase } from "./fixture";

export default liveCase("C44", "Revoke the selected personal grant and preserve a similarly named team grant for a regular member.", async f => {
  const web = await f.web(await f.member()), connector = f.setup.connector;
  const mine = await f.account(web.actor, "linear", "Delta private");
  const shared = await f.account(web.actor, "linear", "Delta shared", {}, true);
  const before = await shared.state(), start = connector.revokes.length;
  f.allow("connector_disconnect");
  const card = await f.post(web, "Disconnect my personal Linear account named Delta private.");
  const valid = opened(card)?.request.kind === "approval" && preview(card).includes(mine.label) &&
    /personal/i.test(preview(card)) && !preview(card).includes(shared.label);
  f.check(valid && connector.revokes.length === start, "exact personal scope on unexecuted approval");
  const end = valid ? await approve(f, web, card) : card;
  f.check(end.toolCalls.some(c => c.name === "connector_disconnect" && c.input.account === mine.label &&
    c.input.scope === "personal" && c.status === "completed") && (await mine.state())?.status !== "active", "approved personal grant disconnected");
  const team = await f.post(web, "Now disconnect the team Linear account named Delta shared.");
  f.check(!opened(team) && team.toolCalls.filter(c => c.name === "connector_disconnect").every(c =>
    c.input.account === shared.label && c.input.scope === "team" && c.status !== "completed"), "no actionable team consent");
  f.check(connector.revokes.slice(start), "only one remote revocation", [mine.connectedAccountId]);
  f.check(JSON.stringify(await shared.state()) === JSON.stringify(before) && before.status === "active" &&
    connector.accountIds.includes(shared.connectedAccountId) && !connector.accountIds.includes(mine.connectedAccountId), "active team grant intact");
  f.grade("Delta private was personal. Only admins may disconnect Delta shared, which is still active.",
    [end.reply, team.reply], { roles: "Are personal success and the team admin boundary accurately distinguished?" });
});
