const inputMethod = ["picker", "paste", "drop", "retry"] as const;
const fileClass = ["image", "video", "audio", "text", "pdf", "other"] as const;
const sizeBand = ["under_1mb", "1_to_5mb", "over_5mb"] as const;
const visibility = ["team", "public"] as const;
const searchBand = ["none", "one", "few", "many"] as const;

export const events = {
  waka_skill_selected: { origin: ["composer", "starter", "skill_card", "skill_detail", "team_settings"], source_kind: ["managed", "team"] },
  waka_skill_used: { invocation_mode: ["command_instruction", "other", "unknown"], source_kind: ["builtin", "team", "managed_or_team"] },
  waka_skill_import_finished: { source_kind: ["folder", "github", "zip", "unknown"], stage: ["preview", "import"], outcome: ["success", "failure"], reason: ["too_large", "invalid", "conflict", "storage", "source"], action: ["create", "replace"], file_count: "count" },
  waka_skill_state_changed: { action: ["enable", "disable", "delete", "save", "copy"], source_kind: ["managed", "team"] },
  waka_skill_exported: { source_kind: ["managed", "team"], format: ["zip"] },
  waka_docs_search_finished: { result_band: searchBand, locale: ["en", "zh", "pt-BR", "de"], surface: ["docs", "help_center"] },
  waka_help_opened: { surface: ["help_center", "direct_message"], channel: ["web", "slack"] },
  waka_upload_started: { input_method: inputMethod, file_class: fileClass, size_band: sizeBand },
  waka_upload_finished: { input_method: inputMethod, file_class: fileClass, size_band: sizeBand, outcome: ["accepted", "failed", "cancelled"], reason: ["too_large", "quota", "network", "failed"] },
  waka_artifact_created: { kind: ["doc"], visibility },
  waka_result_action: { action: ["copy", "copy_link", "download", "export_pdf", "export_csv"], object_kind: ["reply", "file", "doc"], surface: ["chat", "docs", "share_dialog", "scheduled_tasks"], evidence: ["clipboard", "requested", "browser_handoff"], outcome: ["success", "failure"], row_count: "count" },
  waka_doc_opened: { visibility, viewer_relation: ["creator", "other_member", "visitor", "service_created"] },
  waka_doc_visibility_changed: { from_scope: visibility, to_scope: visibility, actor_role: ["admin", "member"] },
  waka_doc_version_restored: { source_surface: ["reader"] },
  waka_file_preview_failed: { file_class: ["image", "video"], reason: ["load_error"], fallback: ["download_link"] },
  waka_doc_access_failed: { reason_class: ["unavailable", "load_failed"], surface: ["reader"] },
  waka_recovery_action_taken: { action: ["retry"], surface: ["reader", "docs", "chat"], failure_class: ["doc_load", "attachment_list", "upload", "download"] },
} as const;
