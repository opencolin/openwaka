import { turn } from "../everyday/fixture";
import { bounded } from "../slack/observe";
import { nodes } from "../slack/assertions";
import { id } from "../user-cases/fixture";
import { keys } from "../workflows/limits";
import { protocolCase } from "./fixture";

export default protocolCase("C26", "A delegated copy asks through the parent and returns the selected audience once.", async f => {
  const web = await f.web(await f.member()), marker = id();
  f.markers.add(marker);
  const question = "Which audience should receive this brief?", answer = "Regional leads";
  const options = [{ label: "Board", description: "Directors" }, { label: answer, description: "Local teams" }];
  const message = "Choose the audience by asking the user. Return just the choice. " + marker;
  const childReply = "Chosen audience " + answer, reply = "Prepared for " + answer;
  const root: string[][] = [], child: string[][] = [];
  const flow = await turn(web, (prompt, i, data) => {
    const tools = Array.isArray(data.tools) ? data.tools.map(tool => String(tool.name)) : [];
    // Later root messages also quote the child's instructions and receipt.
    const copy = !prompt.includes(f.key) && prompt.includes(marker);
    if (!copy && !prompt.includes(f.key)) throw new Error("Missing root and copy markers");
    const calls = copy ? child : root;
    calls.push(tools);
    f.t.log(JSON.stringify({ i, copy, delegation: tools.includes("agent"), chosen: prompt.includes(childReply), asked: prompt.includes(question) }));
    if (i > 9) throw new Error("Delegation did not settle");
    if (copy) return child.length === 1 ? [{ toolName: "ask_question", input: { question, options } }] :
      nodes(data.prompt).some(n => n.role === "tool" && JSON.stringify(n).includes(answer)) ? childReply : "Missing answer";
    if (root.length === 1) return [{ toolName: "agent", input: { message } }];
    return prompt.includes(childReply) ? reply : [{ toolName: "eve__task_wait", input: { timeoutSeconds: 8 } }];
  }, "Delegate audience selection");
  f.check(["agent", "eve__task_wait", "delete_doc", "export_doc_pdf"].every(name => root[0]?.includes(name)), "parent capabilities");
  f.check(!!child.length && child.every(tools => ["ask_question", "list_docs"].every(name => tools.includes(name)) &&
    ["agent", "delete_doc", "export_doc_pdf"].every(name => !tools.includes(name))), "copy inherits only eligible tools");
  f.check(flow.open.length === 1 && flow.open[0].request.prompt === question, "one question forwarded to root");
  const response = await web.send(answer);
  const done = await bounded(flow.session.nextTurn(), "delegated answer", f.signal);
  const events = [...flow.observed.events, ...done.events];
  const task = events.find(e => e.type === "task.started");
  const opened = events.find(e => e.type === "child.opened");
  const childSessionId = opened?.data.sessionId;
  f.t.calledAgent("agent", { count: 1, status: "completed", childSessionId, output: childReply }).label("one completed delegation").gate();
  f.check(task?.data.kind === "agent" && opened && "callId" in opened.data.owner && opened.data.owner.callId === task.data.startedBy.callId && !!childSessionId &&
    childSessionId !== flow.session.id && root.length >= 3 && child.length === 2, "task receipt and child resumption");
  f.check(events.filter(e => e.type === "interaction.settled" && e.data.outcome === "accepted" &&
    JSON.stringify(e.data.response).includes(answer)).length === 1, "chosen audience returned through the forwarded interaction");
  f.check([flow.observed, done].some(t => t.toolCalls.some(c => c.name === "eve__task_wait")), "parent awaited pending work");
  f.check(response.status === 200 && done.reply === reply && !flow.session.pendingInteractions.length, "one final parent reply");
  f.check(!(await keys(f, web.actor.orgId + "/")).some(key => key.includes("/workspace/")) &&
    !(await f.sql('SELECT id FROM doc WHERE "organizationId"=$1', web.actor.orgId)).length, "no copy side effects");
});
