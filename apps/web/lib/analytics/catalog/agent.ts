const channel = ["web", "slack", "whatsapp", "telegram", "imessage"] as const;
const dimensions = { channel, chat_type: ["p2p", "group"], trigger: ["message", "scheduled", "introduction"] } as const;
const cost = ["free", "up_to_5c", "up_to_1usd", "over_1usd"] as const;

export const events = {
  waka_model_command: { command: ["fast", "deep"], stage: ["selected", "applied", "ignored"] },
  waka_turn_finished: {
    ...dimensions, outcome: ["completed", "failed", "cancelled"], reply_kind: ["text", "file", "result", "empty", "no_reply"],
    cancel_reason: ["stop_control", "hook", "other"], has_attachment: "boolean", duration_ms: "duration", tool_count: "count", has_problem: "boolean",
    schedule_trigger: ["manual", "schedule"], schedule_kind: ["once", "weekly", "monthly", "interval"],
  },
  waka_reply_first_visible: { elapsed_ms: "duration", streaming: "boolean", reply_kind: ["text"] },
  waka_reply_delivery_finished: { channel, outcome: ["sent", "partial", "failed", "unconfirmed"], retry_count: "count", part_count: "count" },
  waka_action_resumed: { ...dimensions, resume_reason: ["approval", "sign_in"] },
  waka_message_send_failed: { ...dimensions, reason: ["refused", "failed", "admission_unconfirmed"] },
  waka_turn_steered: { ...dimensions, merge_count: "count" },
  waka_follow_up_received: { ...dimensions, kind: ["question_answer"] },
  waka_conversation_reset: dimensions,
  waka_reply_stream_recovered: { recovery_method: ["history"], delay_ms: "duration" },
  waka_approval_requested: { ...dimensions, approval_kind: ["budget", "batch", "action", "external_post"], batch_size: "count" },
  waka_approval_resolved: { ...dimensions, wait_ms: "duration", selected_count: "count", replaced: "boolean", decision: ["accepted", "declined", "invalid", "failed", "withdrawn", "interrupted", "abandoned", "expired"] },
  waka_approval_presented: { channel, delivery_evidence: ["provider_accepted", "viewport"] },
  waka_approval_action_failed: { ...dimensions, reason: ["wrong_requester", "stale_card", "invalid_selection"] },
  waka_approval_policy_changed: { ...dimensions, scope: ["conversation"], mode: ["budget"] },
  waka_paid_call_quoted: { cost_band: cost, ceiling_known: "boolean", requires_approval: "boolean", blocked: "boolean", budget_mode: ["scheduled", "conversation", "default"] },
  waka_paid_call_finished: { cost_band: cost, charge_known: "boolean", approved: "boolean", outcome: ["completed", "partial", "failed", "unknown"] },
  waka_policy_blocked: { ...dimensions, rule_class: ["tool_policy", "external_paused", "membership_required"] },
  waka_credit_blocked: { ...dimensions, reason: ["exhausted", "low_balance_busy", "quote_exceeds_balance"] },
} as const;
