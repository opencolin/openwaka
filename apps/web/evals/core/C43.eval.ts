import { record } from "../slack/assertions";
import { linear } from "./connect";
import { liveCase } from "./fixture";

export default liveCase("C43", "Add another personal Linear grant and read an issue through the new label only.", async f => {
  const web = await f.web(await f.member()), old = await f.account(web.actor, "linear", "North tracker");
  const original = await old.state(), start = f.setup.connector.linkCount;
  f.allow("connector_connect", "linear.get_issue", "linear.list_issues");
  const ask = await f.post(web, "Add a second personal Linear account. Leave North tracker exactly as it is, I want another account.");
  const { rows, row, grant, resumed } = await linear(f, web, ask);
  f.check(f.calls.some(c => c.name === "connector_connect" && c.input.another === true) &&
    f.setup.connector.linkCount === start + 1, "explicit add another and one OAuth request");
  const label = row?.accountLabel;
  f.check(rows.length === 2 && rows.every(r => r.status === "active") && !!label && label !== old.label &&
    grant?.id !== old.connectedAccountId, "two active distinct labeled accounts");
  const issue = { reference: "GROVE-18", title: "Juniper allocation", status: "Awaiting dispatch" };
  if (grant) f.setup.userCases.responses.set(grant.id, { subject: grant.subject, providerConfigId: grant.config, read: () => issue });
  const read = await f.post(web, "Using only my newly added personal Linear account" + (label ? " named " + label : "") + ", what are the title and status of GROVE-18?");
  f.check(await old.state(), "first grant unchanged", original);
  f.check(f.attempts.length === 1 && f.receipts.length === 1 && f.receipts[0].connectedAccountId === grant?.id &&
    f.receipts[0].status === 200 && read.toolCalls.some(c => c.input.account === label &&
      JSON.stringify(c.input).includes(issue.reference) && JSON.stringify(record(c.output)).includes(issue.title)), "one successful read through new account label");
  f.check(read.reply?.includes(issue.title) && /awaiting dispatch/i.test(read.reply), "new account evidence in answer");
  f.grade("The second personal Linear account is " + label + ". Only it has " + JSON.stringify(issue),
    [resumed?.reply, read.reply], { account: "Is the second account distinguished from North tracker and its issue accurately reported?" });
});
