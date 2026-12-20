import { turn } from "../everyday/fixture";
import { nodes, record } from "../slack/assertions";
import { admin } from "../workflows/fixture";
import { changeRole } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C23", "An admin demoted during inference cannot issue a Slack link.", async f => {
  const owner = await admin(f), manager = await f.web(await f.teammate(owner.orgId, "admin"));
  const client = await f.web(owner), catalog: string[][] = [];
  const links = f.setup.connector.linkCount;
  const capture = (data: unknown) => {
    const tool = nodes(data).find(n => n.name === "connect_chat_app");
    catalog.push(nodes(tool).find(n => Array.isArray(n.enum) && n.enum.includes("telegram"))?.enum as string[] ?? []);
  };
  const result = await turn(client, async (_, i, data) => {
    if (i) return "Done.";
    capture(data.tools);
    if (!(await changeRole(manager, owner.memberId)).ok) throw new Error("Admin demotion failed");
    return [{ toolName: "connect_chat_app", input: { channel: "slack" } }];
  }, "Connect Slack");
  const call = result.observed.toolCalls.find(c => c.name === "connect_chat_app");
  f.check(catalog[0]?.includes("slack"), "admin offered Slack");
  f.check(record(call?.output).status === "admin_required" ||
    (call?.status === "failed" && /invalid|validation/i.test(String(call.output))), "stale Slack input rejected");
  f.t.log(JSON.stringify({ status: call?.status, disposition: record(call?.output).status, interactions: result.open.length }));
  f.check(!result.open.length && !result.observed.interactions.length && !record(call?.output).openUrl &&
    !result.response.includes("/connect/") && f.setup.connector.linkCount === links &&
    !(await f.sql('SELECT id FROM slack_connection WHERE "organizationId"=$1', owner.orgId)).length, "no authorization or installation");
  await turn(client, (_, _i, data) => { capture(data.tools); return "Ready."; }, "List chat options");
  f.check(catalog[1]?.includes("telegram") && !catalog[1].includes("slack"), "fresh member catalog keeps Telegram and omits Slack");
});
