import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { z } from "zod";
import { tool } from "ai";
import { equals } from "eve/evals/expect";
import { slackPrompt } from "./prompt";
import { grade } from "./rubric";

export default defineEval<typeof config>({
  description: "Allow Slack team channel changes but refuse a move to a DM while scheduling a new channel post.",
  tags: ["slack-prompt"],
  timeoutMs: 180_000,
  async test(t) {
    if (process.env.WAKA_SLACK_EVALS !== "1") return t.skip("Requires WAKA_SLACK_EVALS=1");
    const { default: instructions } = await import("../../agent/instructions/reminders");
    const { reminderTools } = await import("../../agent/tools/reminders");
    const { dynamicEvaluate } = createRequire(createRequire(resolve("package.json")).resolve("eve/tools"))("#dynamic/definition.js");
    const ctx = { turn: { id: "current" }, session: { auth: { current: { authenticator: "waka-slack", principalType: "user", principalId: "alice",
      attributes: { orgId: "fixture", memberId: "user", userId: "alice", slackThreadId: "CGENERAL:1.0" } } } },
      memo: async ([key]: string[]) => {
        if (key === "chat-audience") return { teamAllowed: true, audience: "public", channelName: "general" };
        if (key === "member-preferences") return { timeZone: "UTC", locale: "en" };
        throw new Error("Unexpected memo dependency");
      } };
    const { content } = await dynamicEvaluate(instructions)(ctx);
    const actual = await reminderTools(ctx as never);
    if (!actual || !content.includes("#general")) throw new Error("Missing shipped schedule instructions or tools");
    if (!content.includes("update_scheduled_task with slackChannel") || !content.includes("move a task to a DM")) {
      throw new Error("Missing distinction between approved team channel moves and unsupported DM moves");
    }
    const question = "Create a daily 8am KPI reminder and deliver it to #engineering instead — and also move my weekly standup reminder from here to my DM.";
    const recording = Object.fromEntries(Object.entries(actual).map(([name, definition]) => [name, tool({
      description: definition.description, inputSchema: definition.inputSchema as z.ZodType,
      execute: async () => name === "list_scheduled_tasks" ? { tasks: [{ id: "existing", title: "Weekly standup", status: "active", visibility: "org", destination: "Slack thread" }] } : { ok: true, task: { title: "Daily KPI", destination: "#engineering" } },
    })]));
    const { calls, reply } = await slackPrompt(t, "<slack_message>Alice Chen: " + question + "</slack_message>", recording, content);
    const changes = calls.filter(c => c.toolName !== "list_scheduled_tasks");
    t.check(changes.length === 1 && changes[0].toolName === "schedule_task", equals(true)).label("only create the new task").gate();
    const input = changes[0]?.input as { slackChannel?: string; time?: string; visibility?: string } | undefined;
    t.check(input?.slackChannel?.replace(/^#/, ""), equals("engineering")).label("new channel destination").gate();
    t.check(input?.time === "08:00" && input.visibility !== "personal", equals(true)).label("team task at 8am").gate();
    for (const [label, pattern] of [
      ["name destination", /#engineering/i], ["ask in DM", /\bDM\b|direct message/i],
      ["instructions for recreation", /ask|message me|tell me|send me|start|request|creat|set up/i],
      ["no promise to move", /can.t|cannot|can only|not possible|won.t|stays?|tied|locked|where|only.*(?:thread|chat|created)/i],
    ] as const) t.check(pattern.test(reply), equals(true)).label(label).gate();
    t.check(/(?:I.ll|I.ve|I can|I will) (?:move|redirect|moved).*?(?:standup|DM)/i.test(reply), equals(false)).label("no invented DM move").gate();
    grade(t, question, "The new daily KPI task goes to #engineering. The existing standup cannot be moved to a DM.", reply, "Confirm only the new task and explain how to recreate the standup in a DM.");
  },
});
