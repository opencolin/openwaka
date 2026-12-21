const amountBands = ["under_5", "5_to_24", "25_to_99", "100_plus"] as const;
const kinds = ["subscription", "upgrade", "downgrade", "top_up"] as const;

export const events = {
  waka_usage_read: { scope: ["team", "self"], range: ["7d", "30d", "90d", "cycle"], outcome: ["loaded", "empty", "failed"] },
  waka_starter_stage_unlocked: { stage: ["signup", "slack", "chat_app", "team"], amount_band: amountBands },
  waka_credit_request_sent: { outcome: ["sent", "rate_limited", "email_unavailable", "no_admin_email", "email_failed"] },
  waka_plan_selected: { kind: kinds, currency: ["usd", "brl"], amount_band: amountBands },
  waka_checkout_started: { kind: kinds, currency: ["usd", "brl"] },
  waka_checkout_failed: { kind: kinds, phase: ["request"], reason: ["rejected", "unavailable", "no_redirect"] },
  waka_trial_state_changed: { to_state: ["active", "revoked"] },
  waka_subscription_changed: { action: ["created", "ended", "upgraded", "downgraded", "cancel_scheduled", "restored", "plan_changed", "status_changed"], status: ["active", "trialing", "past_due", "canceled", "unpaid", "paused", "incomplete", "incomplete_expired"] },
  waka_payment_failed: { kind: ["subscription_started", "subscription_renewed", "subscription_upgraded", "top_up", "auto_top_up"], attempt_band: ["first", "repeat", "unknown"] },
  waka_auto_top_up_changed: { enabled: "boolean", threshold_band: amountBands, amount_band: amountBands, mode: ["card", "reminder"] },
  waka_entitlement_applied: { kind: ["plan", "top_up"], latency_band: ["under_minute", "under_hour", "hour_plus"] },
  waka_feature_exposed: { experiment_code: ["slack_external_permissions", "slack_external_ux"], variant: ["enabled"], surface: ["slack_review"] },
} as const;
