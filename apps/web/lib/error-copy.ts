import { plainReasonKey } from "@/lib/channel-view";
import type { TranslationKey } from "@/lib/i18n";

/**
 * Map server codes (e.g. skill_exists), Better Auth errors ({ code, status, message }), client-generated HTTP 500
 * messages and fetch failures to localized UI text.
 * Reuse channel-view's REASON_KEYS for run failures and fall back to a generic message for unknown codes.
 */
const CODE_KEYS: Record<string, TranslationKey> = {
  // General errors
  unauthorized: "errorSignedOut",
  forbidden: "errorForbidden",
  forbidden_role: "errorForbidden",
  not_found: "errorNotFound",
  invalid_input: "errorInvalidInput",
  invalid_json: "errorInvalidInput",
  invalid_org: "errorNotMember",
  connection_changed: "errorConflict",
  invalid_response: "errorServer",
  request_failed: "errorServer",
  sync_failed: "errorServer",
  oauth_application_missing: "connectorOAuthMissingApp",
  oauth_application_exists: "connectorOAuthExists",
  oauth_fields_unsupported: "connectorOAuthUnsupported",
  oauth_scopes_invalid: "connectorOAuthScopesInvalid",
  oauth_client_secret_masked: "connectorOAuthSecretMasked",
  connector_runtime_unconfigured: "errorNotConfigured",
  canonical_origin_invalid: "errorNotConfigured",
  canonical_origin_missing: "errorNotConfigured",
  unavailable: "errorNotConfigured",
  connector_failed: "errorUpstream",
  // Connectors
  setup_required: "errorSetupRequired",
  oauth_incomplete: "connectorOauthIncomplete",
  label_taken: "errorLabelTaken",
  // Custom MCP
  invalid_name: "mcpErrorName",
  name_taken: "mcpErrorNameTaken",
  invalid_auth: "mcpErrorAuth",
  auth_required: "mcpErrorAuthRequired",
  invalid_url: "mcpProbeInvalidUrl",
  blocked_address: "mcpProbeBlocked",
  secret_unavailable: "errorNotConfigured",
  not_authorized: "mcpProbeNotAuthorized",
  not_oauth: "mcpErrorAuth",
  app_url_missing: "errorNotConfigured",
  popup_blocked: "mcpErrorPopupBlocked",
  oauth_not_authorized: "mcpProbeNotAuthorized",
  oauth_registration_unsupported: "mcpErrorOAuthUnsupported",
  oauth_registration_failed: "mcpErrorOAuthRegistration",
  oauth_discovery_failed: "mcpErrorOAuthDiscovery",
  oauth_token_failed: "mcpErrorOAuthToken",
  oauth_not_started: "mcpErrorOAuthToken",
  oauth_network: "mcpErrorOAuthNetwork",
  oauth_timeout: "mcpErrorOAuthNetwork",
  oauth_dns_failed: "mcpErrorOAuthNetwork",
  oauth_blocked_address: "mcpProbeBlocked",
  oauth_invalid_url: "mcpProbeInvalidUrl",
  // Skill editing and uploads
  invalid_skill_file: "skillsErrorInvalidFile",
  not_text: "skillsErrorNotText",
  too_large: "skillsErrorTooLarge",
  skill_exists: "skillsErrorExists",
  name_reserved: "skillsErrorReserved",
  import_failed: "errorServer",
  // Scheduled tasks
  private_chat_task: "errorPrivateChatTask",
  not_runnable: "errorNotRunnable",
  aisa_budget_invalid: "remindersErrorAisaBudgetInvalid",
  whatsapp_unavailable: "whatsappUnavailable",
  whatsapp_already_linked: "whatsappAlreadyLinked",
  imessage_unavailable: "imessageUnavailable",
  telegram_unavailable: "telegramActionError",
  telegram_setup_failed: "telegramActionError",
  channel_not_connected: "remindersRunRejectedChannel",
  conflict: "errorConflict",
  // Team settings
  TEAM_NAME_INVALID: "errorTeamName",
  WAKA_NAME_INVALID: "errorWakaName",
  PERSONALITY_INVALID: "errorInvalidInput",
  WORKSPACE_INSTRUCTIONS_INVALID: "errorInvalidInput",
  REPLY_LANGUAGE_INVALID: "errorInvalidInput",
  TIME_ZONE_INVALID: "errorInvalidInput",
  LOGO_INVALID: "teamAvatarInvalid",
  email_not_configured: "errorNotConfigured",
  email_failed: "errorEmailFailed",
  // Self-service account and team deletion
  active_subscription: "deleteErrorActiveSubscription",
  ACTIVE_SUBSCRIPTION: "deleteErrorActiveSubscription",
  sole_admin_blocked: "deleteErrorSoleAdmin",
  SOLE_ADMIN_BLOCKED: "deleteErrorSoleAdmin",
  invalid_or_expired_code: "deleteErrorInvalidCode",
  too_many_attempts: "loginErrorCodeAttempts",
  invalid_password: "deleteErrorInvalidPassword",
  fresh_session_required: "deleteErrorFreshSession",
  deletion_plan_changed: "deleteErrorPlanChanged",
  DELETION_PLAN_CHANGED: "deleteErrorPlanChanged",
  deletion_code_rate_limit: "deleteErrorRateLimit",
  deletion_code_cooldown: "deleteErrorRateLimit",
  deletion_password_rate_limit: "deleteErrorRateLimit",
  deletion_in_progress: "deleteErrorInProgress",
  billing_check_unavailable: "errorUpstream",
  confirm_name_mismatch: "errorInvalidInput",
  confirm_text_mismatch: "errorInvalidInput",
  // Better Auth members and invitations
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: "errorAlreadyMember",
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: "errorAlreadyInvited",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: "errorOnlyOwner",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: "errorOnlyOwner",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: "errorInviteRole",
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: "errorMemberLimit",
  INVITATION_LIMIT_REACHED: "errorMemberLimit",
  invite_daily_limit: "errorInviteDailyLimit",
  invite_batch_limit: "errorInvalidInput",
  YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS: "errorOrgLimit",
  // lib/auth/team-limit.ts: the deployment already hosts its one team.
  USER_TEAM_LIMIT_REACHED: "errorUserTeamLimit",
  TEAM_LIMIT_REACHED: "errorTeamLimit",
  INVITATION_NOT_FOUND: "errorInvitationNotFound",
  FAILED_TO_RETRIEVE_INVITATION: "errorInvitationNotFound",
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION: "errorNotRecipient",
  EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION: "errorEmailUnverified",
  EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION: "errorEmailUnverified",
  email_verification_required: "errorEmailUnverified",
  FRESH_SESSION_REQUIRED: "errorRecentSignIn",
  EMAIL_NOT_VERIFIED: "errorEmailUnverified",
  MEMBER_NOT_FOUND: "errorNotFound",
  ORGANIZATION_NOT_FOUND: "errorNotFound",
  USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION: "errorNotMember",
  YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION: "errorNotMember",
  NO_ACTIVE_ORGANIZATION: "errorNotMember",
  // Better Auth accounts
  INVALID_EMAIL: "loginErrorInvalidEmail",
  INVALID_OTP: "loginErrorCodeInvalid",
  OTP_EXPIRED: "loginErrorCodeExpired",
  TOO_MANY_ATTEMPTS: "loginErrorCodeAttempts",
  // lib/auth/auth.ts: email is unconfigured or delivery failed.
  SIGN_IN_CODE_NOT_SENT: "loginErrorCodeNotSent",
  // lib/auth/sign-in-code-limit.ts: the address reached its hourly code limit.
  SIGN_IN_CODE_EMAIL_LIMIT: "loginErrorEmailCodeLimit",
  // Better Auth captcha plugin (Vercel BotID): bot check failed or the request omitted its result.
  VERIFICATION_FAILED: "loginErrorBotCheck",
  MISSING_RESPONSE: "loginErrorBotCheck",
  SESSION_EXPIRED: "errorSignedOut",
  // lib/auth/client.ts uses this code for network failures.
  NETWORK_ERROR: "errorNetwork",
};

const NETWORK_MESSAGES = /failed to fetch|networkerror|load failed|network request failed/i;

function statusKey(status: number): TranslationKey | null {
  if (status === 429) return "authErrorRateLimited";
  if (status === 401) return "errorSignedOut";
  if (status === 403) return "errorForbidden";
  if (status === 404) return "errorNotFound";
  if (status >= 500) return "errorServer";
  return null;
}

function codeKey(code: string): TranslationKey | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  const known = CODE_KEYS[trimmed];
  if (known) return known;
  if (trimmed.startsWith("YOU_ARE_NOT_ALLOWED_TO_")) return "errorForbidden";
  const http = /^HTTP (\d{3})$/.exec(trimmed);
  if (http) return statusKey(Number(http[1]));
  if (NETWORK_MESSAGES.test(trimmed)) return "errorNetwork";
  const reason = plainReasonKey(trimmed);
  return reason === "remindersReasonGeneric" ? null : reason;
}

/** Resolve any error shape to a message key. Fall back to the generic retry-later message. */
export function errorCopyKey(error: unknown): TranslationKey {
  if (typeof error === "string") return codeKey(error) ?? "errorGeneric";
  if (!error || typeof error !== "object") return "errorGeneric";
  const { code, status, message } = error as { code?: unknown; status?: unknown; message?: unknown };
  if (typeof code === "string") {
    const key = codeKey(code);
    if (key) return key;
  }
  if (typeof status === "number") {
    const key = statusKey(status);
    if (key) return key;
  }
  if (typeof message === "string") return codeKey(message) ?? "errorGeneric";
  return "errorGeneric";
}
