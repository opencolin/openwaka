import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { captureProductEvent } from "../../lib/analytics/product-server";
import { logEvent } from "../../lib/event-log";
import { recordScheduledOutcome } from "../lib/scheduled-result";
import { turnDimensions } from "../lib/turn-events";

const PROBLEMS = ["missing_tool", "account_expired", "source_unavailable", "instruction_unclear", "other"] as const;

/** Scheduled runs are unattended: this gives a run one place to say its task or environment is broken. */
const reportProblem = defineTool({
  description: "Report that this scheduled task or its environment is broken, so the team can fix it: a missing tool, " +
    "an expired account, a source that cannot be reached, or an instruction that cannot be carried out. Nobody answers during " +
    "the run. Report the whole task after reasonable retries. Name checked and unchecked items in your reply.",
  inputSchema: z.object({
    problem: z.enum(PROBLEMS),
    outcome: z.enum(["partial", "blocked", "completed"]).describe("Whole task: partial if some required work was verified; blocked if none was. Use completed only when all previously reported gaps have been resolved."),
    what: z.string().trim().min(1).max(200).describe("What is broken, in a few words. Never include secrets or file contents."),
  }),
  async execute({ problem, outcome }, ctx) {
    const attrs = ctx.session.auth.current?.attributes;
    if (typeof attrs?.scheduledSegmentId === "string") await recordScheduledOutcome(attrs.scheduledSegmentId, outcome);
    if (outcome === "completed") return { recorded: true, note: "Recorded that all reported gaps were resolved." };
    // The event carries only the category; the description stays in the session history.
    logEvent("agent.report", { ...turnDimensions(ctx.session.auth.current), reason: problem }, "WARN");
    if (typeof attrs?.scheduledOccurrenceId === "string" && typeof attrs.orgId === "string") {
      captureProductEvent("waka_scheduled_problem_reported", {
        orgId: attrs.orgId, userId: typeof attrs.userId === "string" ? attrs.userId : null,
        source: "agent", key: attrs.scheduledOccurrenceId + ":" + problem,
        at: typeof attrs.scheduledAt === "string" ? new Date(attrs.scheduledAt) : undefined,
      }, {
        channel: typeof attrs.scheduledPlatform === "string" ? attrs.scheduledPlatform : undefined,
        trigger: typeof attrs.scheduledTrigger === "string" ? attrs.scheduledTrigger : undefined, problem_class: problem,
      });
    }
    return { recorded: true, note: "Recorded. Nobody will answer during this run." };
  },
});

export default defineDynamic((ctx) => ctx.session.auth.current?.attributes.scheduledOccurrenceId ? reportProblem : null);
