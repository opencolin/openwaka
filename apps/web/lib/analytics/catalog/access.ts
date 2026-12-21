import { PLAYBOOK_CATEGORIES } from "../../skill-categories";

const channels = ["slack", "telegram", "imessage", "whatsapp", "web", "any"] as const;
const methods = ["password", "email_code", "google", "aisa"] as const;
const reasons = ["invalid", "limit", "forbidden", "expired", "already_member", "account", "unavailable", "other"] as const;
const surfaces = ["chat_prompt", "chat", "channels", "invite", "join", "connector", "skills", "setup", "other"] as const;
export const starterCodes = ["account-tracker", "ad-library-spy", "ai-visibility-check", "amazon-category-report", "b2b-lead-finder", "cn-content-research", "competitor-site-intel", "demand-signal-finder", "influencer-outreach", "keyword-niche-research", "social-trend-radar", "voice-of-customer-miner"] as const;
const starter = { surface: ["chat"], slot: "count", template_code: [...starterCodes, "other"], source_kind: ["managed", "team"], category: [...PLAYBOOK_CATEGORIES, "team"] } as const;

export const events = {
  waka_sign_in_started: { method: methods, entry_point: ["login", "invite", "join"], intent: ["sign_in", "sign_up"] },
  waka_sign_in_failed: { method: methods, stage: ["request_code", "verify_code", "submit", "callback"], reason: reasons },
  waka_code_requested: { purpose: ["sign_in", "change_email"], outcome: ["accepted", "rejected"], resend: "boolean", reason: reasons },
  waka_onboarding_team_submitted: { selected_channel: channels },
  waka_team_creation_failed: { entry_point: ["onboarding", "deep_link"], reason: reasons },
  waka_join_link_opened: { method: ["link", "email"], link_state: ["ready", "invalid", "wrong_account", "unavailable"], signed_in: "boolean" },
  waka_join_failed: { method: ["link", "email"], reason: reasons },
  waka_setup_destination_reached: { intended_surface: surfaces, actual_surface: surfaces, restored: "boolean" },
  waka_setup_step_clicked: { step: ["app", "tools", "routine", "team"], completed_count: "count", channel: channels },
  waka_setup_try_started: { channel: channels, edited: "boolean" },
  waka_setup_finished: { completed_mask: "count", completed_count: "count" },
  waka_starter_impression: starter,
  waka_starter_selected: starter,
  waka_intro_rendered: { surface: ["chat"] },
  waka_playbook_started: { category: [...PLAYBOOK_CATEGORIES, "team"], signed_in: "boolean", destination: ["chat", "login"] },
  waka_invite_link_copied: { link_kind: ["link", "email"] },
  waka_invite_failed: { method: ["email", "resend"], reason: reasons, count: "count" },
  waka_deletion_flow_started: { target_kind: ["account", "team"], blocker_class: ["none", "team_admin", "billing", "confirmation", "other"] },
  waka_membership_changed: { action: ["remove", "leave", "role_change"], account_kind: ["placeholder", "account"], prior_role: ["admin", "member"], next_role: ["admin", "member"] },
  waka_team_switched: { entry_point: ["switcher", "account", "picker"], team_count: "count" },
  waka_preference_changed: { scope: ["account", "team", "member", "channel"], setting_class: ["language", "time_zone", "personality", "workspaceInstructions", "personalDefaultModel", "workspaceDefaultModel", "fastModel", "deepModel", "channelModel"] },
} as const;
