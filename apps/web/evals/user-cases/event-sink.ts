// Separate process: install the sink before loading the tool without changing
// the eval worker's telemetry settings or intercepting other cases' events.
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { setEventSink, type EventSink } from "../../lib/event-log";

async function run() {
  const records: Parameters<EventSink["emit"]>[0][] = [];
  setEventSink({ emit: record => records.push(record), flush: async () => {} });
  const { default: problem } = await import("../../agent/tools/report_problem");
  const eve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
  const resolve = eve("#dynamic/definition.js").dynamicEvaluate(problem);
  const orgId = randomUUID(), what = randomUUID();
  const session = (scheduledOccurrenceId?: string) => ({ auth: { current: { authenticator: "waka-web",
    attributes: { orgId, scheduledOccurrenceId } } } });
  const ctx = { session: session(randomUUID()) }, tool = resolve(ctx);
  const invalid = tool.inputSchema.safeParse({ problem: "invalid", what });
  const result = await tool.execute(tool.inputSchema.parse({ problem: "account_expired", outcome: "blocked", what }), ctx);
  await new Promise(resolve => setImmediate(resolve));
  const expected = { event: "agent.report", org_id: orgId, platform: "web", trigger: "scheduled", reason: "account_expired" };
  console.log(JSON.stringify({ scheduledOnly: resolve({ session: session() }) === null && result.recorded,
    rejectsUnknown: !invalid.success, oneWarning: records.length === 1 && records[0].severityText === "WARN",
    dimensions: isDeepStrictEqual(records[0]?.attributes, expected), private: !JSON.stringify(records).includes(what) }));
}
void run();
