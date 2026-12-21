import { calls } from "eve/events";
import { noReply } from "eve/tools/no_reply";
import { defineDynamic } from "eve/tools";

// Scheduled runs, and Slack replies that reached Waka without a mention, may end without posting.
export default defineDynamic((ctx) => {
  const attrs = ctx.session.auth.current?.attributes;
  if (!attrs?.scheduledOccurrenceId) return attrs?.slackFollow === "true" ? noReply : null;
  // An unresolved check requires an explanation in the same channel. A later verified recovery may be silent.
  const report = ctx.turn && ctx.view && calls(ctx.view, { turnId: ctx.turn.id, name: "report_problem" })
    .findLast(call => call.state === "completed");
  if (report) {
    const input = report.input;
    if (!input || typeof input !== "object" || !("outcome" in input) || input.outcome !== "completed") return null;
  }
  return noReply;
});
