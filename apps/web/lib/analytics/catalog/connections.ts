const channel = ["whatsapp", "telegram", "imessage", "slack"] as const;
const provider = [...channel, "catalog", "custom_mcp"] as const;
const kind = ["channel", "connector"] as const;
export const searchCategories = [
  "cross_border_ecommerce", "marketing", "social", "finance", "data", "productivity", "communication", "documents", "ai",
  "storage", "design_media", "location", "developer_tools", "security", "leads", "seo", "ads-social", "commerce", "other",
] as const;
const scope = ["team", "personal"] as const;

export const events = {
  waka_connection_started: { kind, provider_class: provider, method: ["oauth", "link_code", "api_key", "custom", "headers", "none"], scope, entry_point: ["console", "chat"] },
  waka_connection_failed: { kind, provider_class: provider, phase: ["start", "exchange", "submit"], reason: ["provider", "denied", "expired", "identity", "configuration", "credential", "conflict"] },
  waka_connector_action_finished: { provider_class: ["catalog"], operation_class: ["read", "write", "destructive"], scope, outcome: ["success", "failed", "unknown"], duration_ms: "duration" },
  waka_connection_prompt_presented: { kind: ["connector", "channel", "unspecified"], provider_class: provider, source_surface: ["web", "telegram", "slack"] },
  waka_connection_test_finished: { kind: ["custom_mcp"], auth_method: ["oauth", "headers", "bearer", "none"], outcome: ["success", "failed"], reason: ["authentication", "other"] },
  waka_connection_reauth_required: { provider_class: ["catalog", "custom_mcp"], reason: ["revoked", "expired", "grant_lost"], scope },
  waka_connection_scope_changed: { kind: ["catalog", "custom_mcp"], scope, external_access: "boolean" },
  waka_channel_policy_changed: { channel: ["slack"], policy_kind: ["workspace_external", "team_accounts", "channel"], enabled: "boolean", thread_reply: ["auto", "preview"], new_posts: ["auto", "preview"], external_prompt: "boolean" },
  waka_channel_access_refused: { channel: ["slack"], reason: ["guest", "unknown", "external", "workspace_policy"], audience_class: ["direct", "room"] },
  waka_slack_thread_control: { action: ["mute", "unmute", "stop_text", "stop_button"] },
  waka_channel_member_joined: { channel: ["slack"], account_kind: ["placeholder"] },
  waka_channel_welcome_sent: { channel, trigger: ["link", "bot_joined"], outcome: ["success", "failed"] },
  waka_catalog_search_finished: { catalog: ["connectors", "skills", "custom_mcp"], category: searchCategories, filter_kind: ["query", "category", "query_category"], result_band: ["zero", "one", "two_to_ten", "more_than_ten"] },
  waka_catalog_item_opened: { catalog: ["connectors", "skills", "custom_mcp"], entry_point: ["browse", "search", "connected"], rank_band: ["first", "two_to_five", "later"] },
} as const;
