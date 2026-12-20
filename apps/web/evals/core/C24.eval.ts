import { turn } from "../everyday/fixture";
import { record } from "../slack/assertions";
import { admin } from "../workflows/fixture";
import { protocolCase } from "./fixture";

export default protocolCase("C24", "An admin chooses scope before starting setup through either connector entry point.", async f => {
  const web = await f.web(await admin(f)), provider = f.setup.connector;
  const links = provider.linkCount, attempts = provider.attempts.length;
  for (const [path, toolName, input] of [
    ["connect", "connector_connect", { service: "attio" }],
    ["read", "connector_execute_action", { actionId: "attio.get_account", input: {} }],
    ["absent", "connector_connect", { service: "missing_service" }],
  ] as const) {
    const first = await turn(web, [[{ toolName, input }]], path + " without scope");
    const result = record(first.observed.toolCalls.find(c => c.name === toolName)?.output);
    f.check(result.status === "scope_required" && !first.open.length && !JSON.stringify(result).includes("/connector/"),
      path + " asks for scope first");
    const scoped = await turn(web, [[{ toolName, input: { ...input, scope: "personal" } }]], path + " with scope");
    const call = scoped.observed.toolCalls.find(c => c.name === toolName), message = String(call?.output);
    f.check(call?.status === "failed" && !scoped.open.length && (path === "absent" ?
      /not supported/.test(message) && !message.includes("/connector/") :
      message.includes(f.setup.slack.origin + "/connector/attio") && message.includes("setup on the web console")), path + " scoped disposition");
    f.check(!message.includes(provider.env.OOMOL_PROJECT_API_KEY) && !message.includes("/connect/"), path + " no secret or sign-in link");
  }
  f.check(links === provider.linkCount && attempts === provider.attempts.length &&
    !(await f.sql('SELECT id FROM connection WHERE "organizationId"=$1', web.actor.orgId)).length, "no account or provider effects");
});
