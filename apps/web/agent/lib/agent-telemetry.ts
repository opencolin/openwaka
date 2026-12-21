import type { InstrumentationEvent } from "eve/instrumentation";

export type Start = InstrumentationEvent<"turn.started" | "call.requested" | "model.call.started">;
export type Settled = InstrumentationEvent<"turn.settled" | "call.settled" | "model.call.settled">;
type Started = { startedAt: number; tool?: string; kind?: string };

// Eve can copy model-supplied text into a capability name (e.g. a skill's name argument).
const publicNames = new Set([
  "manual", "usage_balance", "list_team_members", "workspace_instructions", "update_workspace_instructions", "bash", "read_file", "write_file", "edit_file", "web_fetch", "send_file", "save_attachment", "no_reply", "report_problem",
  "schedule_task", "list_scheduled_tasks", "update_scheduled_task", "cancel_scheduled_task", "read_slack_channel_history", "read_slack_channel_file", "post_to_slack_channel", "list_slack_channels", "send_slack_dm",
  "publish_doc", "list_docs", "read_doc", "export_doc_pdf", "delete_doc", "aisa_search", "aisa_get_schema", "aisa_quote", "aisa_run", "aisa_set_budget",
  "connector_search_actions", "connector_list_actions", "connector_get_action", "connector_execute_action", "connector_execute_batch",
  "eve__tool", "eve__search", "eve__skill", "eve:load-skill", "eve__task_wait", "eve__task_cancel",
  "aisa", "skill-creator", "amazon-category-report", "docx", "pdf", "pptx", "xlsx",
]);
const errorCodes = new Set(["ACTION_RESULT_FAILED", "INVALID_TOOL_INPUT", "TASK_FAILED", "TOOL_EXECUTION_DENIED"]);
const finishReasons = new Set(["stop", "length", "content-filter", "tool-calls", "error", "interrupted", "other"]);

export function isPublicToolName(name: unknown) {
  return typeof name === "string" && publicNames.has(name);
}

export function startedState(event: Start, startedAt: number): Started {
  if (event.type !== "call.requested") return { startedAt };
  const { kind, name } = event.capability;
  const tool = event.toolName || name;
  return { startedAt, kind, tool: isPublicToolName(tool) ? tool : kind };
}

function finite(value: number | undefined) {
  return Number.isFinite(value) ? value : undefined;
}

export function telemetryRecord(event: Settled, start: Started | undefined, now: number) {
  const { sessionId, turnId } = event.type === "turn.settled" ? event : event.scope;
  const durationMs = typeof start?.startedAt === "number" ? Math.max(0, now - start.startedAt) : undefined;
  const common = { sessionId, turnId, outcome: event.outcome, durationMs };
  switch (event.type) {
    case "turn.settled":
      return { event: "waka.agent.turn", ...common };
    case "call.settled": {
      const code = event.errorCode;
      return {
        event: "waka.agent.tool", ...common, tool: start?.tool, kind: start?.kind,
        errorType: event.outcome === "failed" && code && errorCodes.has(code) ? code : undefined,
      };
    }
    case "model.call.settled": {
      const model = { event: "waka.agent.model", ...common };
      if (event.outcome === "failed") return model;
      return {
        ...model, finishReason: finishReasons.has(event.finishReason) ? event.finishReason : undefined,
        inputTokens: finite(event.usage?.inputTokens), outputTokens: finite(event.usage?.outputTokens),
        cacheReadTokens: finite(event.usage?.inputTokenDetails?.cacheReadTokens),
        cacheWriteTokens: finite(event.usage?.inputTokenDetails?.cacheWriteTokens),
        costUsd: finite(event.usage?.costUsd),
      };
    }
  }
}
