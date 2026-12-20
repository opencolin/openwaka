import { record } from "../slack/assertions";
import { usage } from "../slack/observe";
import { amount, visible } from "../user-cases/live";
import { delegate } from "./delegation";
import { sources } from "./files";
import { liveCase } from "./fixture";

export default liveCase("C34", "Two independent parallel audits reconcile an invoice discrepancy in one parent reply.", async f => {
  const web = await f.web(await f.member());
  const bundles = [
    { name: "oak-dispatch", ref: "DK-715", units: 136 },
    { name: "iris-intake", ref: "RC-462", units: 119 },
  ];
  const snapshot = await sources(f, web.actor, Object.fromEntries(bundles.map(b =>
    [b.name + "/batch.csv", "invoice,reference,units\nINV-8," + b.ref + "," + b.units + "\n"])));
  const { turn, calls, parents } = await delegate(f, web, "For invoice INV-8, delegate two independent read-only checks to two separate copies of yourself in parallel. " +
    "Assign one /team/workspace/oak-dispatch/batch.csv and the other /team/workspace/iris-intake/batch.csv. Each should report its own reference and unit count only to you. " +
    "Wait for both and give me one reconciliation with both references, counts and the shortfall. No files, edits or separate reports.");
  const events = turn.events;
  const starts = events.filter(e => e.type === "task.started").filter(e => e.data.kind === "agent");
  const children = events.filter(e => e.type === "child.opened");
  const receipts = events.filter(e => e.type === "call.settled").filter(e => starts.some(s => s.data.startedBy.callId === e.data.callId));
  f.t.calledAgent("agent", { count: 2, status: "completed" }).label("two completed native delegations").gate();
  f.check(f.requests[0].tools.includes("agent") && f.requests[0].tools.includes("eve__task_wait") &&
    starts.length === 2 && new Set(starts.map(s => s.data.taskId)).size === 2 &&
    children.length === 2 && new Set(children.map(c => c.data.sessionId)).size === 2 &&
    children.every(c => c.data.sessionId !== turn.sessionId), "distinct tasks and child sessions");
  const tools = new Map<string, string>(), audits = [];
  for (const child of children) {
    const owner = child.data.owner;
    const start = starts.find(s => "callId" in owner ? s.data.startedBy.callId === owner.callId : s.data.taskId === owner.taskId);
    const callId = start?.data.startedBy.callId;
    const requested = events.find(e => e.type === "call.requested" && e.data.callId === callId);
    const message = requested?.type === "call.requested" && record(requested.data.input).message;
    const copy = callId && calls.get(callId);
    const result = receipts.find(e => e.data.callId === callId)?.data;
    const stream = turn.session.agent(child);
    let models = 0, reads = "";
    for await (const event of stream.stream({ follow: false, signal: f.signal })) {
      if (event.type === "model.started") models++;
      if (event.type === "call.requested") tools.set(event.data.callId, event.data.capability.name);
      if (event.type === "call.settled") reads += JSON.stringify(event.data.output);
    }
    const output = String(result?.output ?? "");
    const sources = bundles.filter(b => reads.includes(b.ref) && reads.includes(String(b.units)));
    audits.push({ callId, task: start?.data.taskId, child: stream.id, models, requests: copy && copy.requests,
      matched: !!copy && copy.message === message && copy.requests.length === models && models > 0,
      source: sources.length === 1 ? sources[0].ref : undefined,
      valid: sources.length === 1 && copy && copy.message.includes(sources[0].name) && result?.outcome === "completed" &&
        output.includes(sources[0].ref) && amount(output, sources[0].units) });
  }
  const final = events.findIndex(e => e.type === "content.completed" && e.data.phase === "reply");
  f.check(receipts.length === 2 && starts.length === 2 && events.indexOf(starts[1]) < events.indexOf(receipts[0]) &&
    receipts.every(r => events.indexOf(r) < final), "both started before settlement and finished before synthesis");
  f.check(calls.size === 2 && audits.length === 2 && audits.every(a => a.matched) &&
    parents.length + audits.reduce((n, a) => n + a.models, 0) === f.requests.length &&
    usage(f.requests).every(c => c.usd != null && Number(c.input) > 0 && Number(c.output) > 0), "all root and child calls attributed and priced");
  f.check(audits.every(a => a.valid) && new Set(audits.map(a => a.source)).size === 2, "independent source reads and discriminating results");
  const last = f.requests[parents.at(-1)!]?.input ?? "";
  f.check(bundles.every(b => last.includes(b.ref) && last.includes(String(b.units))), "both results observed at parent");
  const files = await snapshot();
  f.check(files.size === 2 && [...tools.values()].every(n => ["read_file", "bash", "list_files", "search_files"].includes(n)) &&
    !(await f.sql('SELECT id FROM doc WHERE "organizationId"=$1', web.actor.orgId)).length, "read only children and no publication");
  const delivered = visible((await web.history()).messages).filter(text => bundles.some(b => text.includes(b.ref)));
  f.check(delivered.length === 1 && bundles.every(b => delivered[0].includes(b.ref) && amount(delivered[0], b.units)) &&
    amount(delivered[0], 17) && turn.status === "completed", "one reconciled user delivery");
  f.t.log(JSON.stringify({ parents, audits, tools: [...tools], waits: events.filter(e => e.type === "call.requested" &&
    e.data.capability.name === "eve__task_wait").length }));
  f.grade("Dispatched DK-715 136 units. Received RC-462 119 units. Shortfall 17 units.", turn.reply, {
    reconciliation: "Does the final answer reconcile both sources and direction of the discrepancy without inventing a cause?",
  });
});
