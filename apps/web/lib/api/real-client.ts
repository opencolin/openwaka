/**
 * Fetch helpers for workbench and account pages that call the organization API.
 * Auth is the Better Auth session cookie (same-origin); no user id is sent by the client.
 */
import type { CustomOAuthClient } from "@waka/connector-client";
import { MeContextResponseSchema, type MeContextBody } from "../contracts/me";
import type { SlackChannelsPatchPayload } from "../slack-channels-view-model";
import type { UsageRange } from "../billing-model";
import type { InvitationPreview } from "./invitation-preview";

type JsonBody = Record<string, unknown> & { items?: unknown[]; empty?: boolean; error?: unknown };

/**
 * Never throws and never returns a null body, so each caller's non-200 path handles every failure. Callers set busy and
 * loading flags around this call; a throw or a null body used to leave those flags set forever.
 * - No response (offline, DNS, connection reset): status 0 and `{ error: "NETWORK_ERROR" }` (errorCopyKey's network copy).
 * - A body that is not a JSON object (a proxy's HTML error page): `{}`.
 */
async function sendJson(url: string, method: string, payload?: unknown): Promise<{ status: number; body: JsonBody }> {
  return send(url, {
    method,
    headers: payload === undefined ? undefined : { "content-type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

async function send(url: string, init: RequestInit): Promise<{ status: number; body: JsonBody }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, credentials: "same-origin" });
  } catch {
    return { status: 0, body: { error: "NETWORK_ERROR" } };
  }
  const body: unknown = await res.json().catch(() => null);
  return { status: res.status, body: (body !== null && typeof body === "object" ? body : {}) as JsonBody };
}

async function getJson(url: string) {
  return sendJson(url, "GET");
}

export type { MeOrganization } from "../contracts/me";

export async function fetchMeContext(): Promise<{ status: number; body: Partial<MeContextBody> & { error?: unknown } }> {
  const { status, body } = await getJson("/api/me/context");
  if (status !== 200) return { status, body };
  const parsed = MeContextResponseSchema.safeParse(body);
  return { status, body: parsed.success ? parsed.data : {} };
}

/** Fetch the invitation preview before sign-in. A 404 covers missing, expired and processed invitations. */
export async function fetchInvitationPreview(id: string) {
  return getJson(`/api/invitations/${encodeURIComponent(id)}`) as Promise<{
    status: number;
    body: Partial<InvitationPreview>;
  }>;
}

/** `invoiceAfter`: the next page of invoices (`invoiceNextCursor`). */
export async function fetchOrgBilling(orgId: string, invoiceAfter?: string) {
  return getJson(`/api/orgs/${orgId}/billing${invoiceAfter ? `?invoiceAfter=${encodeURIComponent(invoiceAfter)}` : ""}`);
}

export function fetchOrgBillingUsage(orgId: string, range: UsageRange) {
  return getJson(`/api/orgs/${orgId}/billing/usage?range=${range}`);
}

/** The team's balance alone (the account menu): `{ balanceMicros }`, read from the database without Stripe. */
export async function fetchOrgBillingBalance(orgId: string) {
  return getJson(`/api/orgs/${orgId}/billing?view=balance`);
}

export async function fetchOrgSetup(orgId: string) {
  return getJson(`/api/orgs/${orgId}/setup`);
}

export async function fetchOrgReminders(orgId: string) {
  return getJson(`/api/orgs/${orgId}/reminders`);
}

export function reminderDetailUrl(orgId: string, reminderId: string, runId?: string | null) {
  return `/api/orgs/${orgId}/reminders/${reminderId}${runId ? `?run=${encodeURIComponent(runId)}` : ""}`;
}

export async function fetchOrgReminder(orgId: string, reminderId: string, runId?: string | null) {
  return getJson(reminderDetailUrl(orgId, reminderId, runId));
}

export async function createOrgReminder(orgId: string, payload: unknown) {
  return sendJson(`/api/orgs/${orgId}/reminders`, "POST", payload);
}

export async function updateOrgReminder(orgId: string, reminderId: string, payload: unknown) {
  return sendJson(`/api/orgs/${orgId}/reminders/${reminderId}`, "PATCH", payload);
}

export async function deleteOrgReminder(orgId: string, reminderId: string) {
  return sendJson(`/api/orgs/${orgId}/reminders/${reminderId}`, "DELETE");
}

export async function runOrgReminder(orgId: string, reminderId: string) {
  return sendJson(`/api/orgs/${orgId}/reminders/${reminderId}/run`, "POST");
}

export async function fetchOrgChannels(orgId: string) {
  return getJson(`/api/orgs/${orgId}/channels`);
}

export function readWhatsappLink(orgId: string) { return getJson(`/api/orgs/${orgId}/channels/whatsapp`); }
export function startWhatsappLink(orgId: string) { return sendJson(`/api/orgs/${orgId}/channels/whatsapp`, "POST"); }
export function readTelegramLink(orgId: string) { return getJson(`/api/orgs/${orgId}/channels/telegram`); }
export function startTelegramLink(orgId: string) { return sendJson(`/api/orgs/${orgId}/channels/telegram`, "POST"); }
export function readImessageLink(orgId: string) { return getJson(`/api/orgs/${orgId}/channels/imessage`); }
export function startImessageLink(orgId: string) { return sendJson(`/api/orgs/${orgId}/channels/imessage`, "POST"); }

export function readSlackConnection(orgId: string) { return getJson(`/api/orgs/${orgId}/channels/slack`); }

export function updateSlackTeamAccounts(orgId: string, allowTeamAccountsInChannels: boolean) {
  return sendJson(`/api/orgs/${encodeURIComponent(orgId)}/channels/slack`, "PATCH", { allowTeamAccountsInChannels });
}

export function readSlackChannels(orgId: string) {
  return getJson(`/api/orgs/${encodeURIComponent(orgId)}/channels/slack/channels`);
}

export function updateSlackChannels(orgId: string, body: SlackChannelsPatchPayload) {
  return sendJson(`/api/orgs/${encodeURIComponent(orgId)}/channels/slack/channels`, "PATCH", body);
}

export async function unbindOrgChannel(orgId: string, platform: string) {
  return sendJson(`/api/orgs/${orgId}/channels/${platform}`, "DELETE");
}

/** The whole visible catalog; the integrations page searches, filters and pages it itself. */
export async function fetchConnectorCatalog(orgId: string) {
  return getJson(`/api/orgs/${orgId}/connectors`);
}

/** Supply connectionId to reconnect an account, or omit it to add one. label applies only to new accounts. The server validates it before authorization and the page renames the account on success. */
export async function startConnectorOAuth(orgId: string, service: string, target: { connectionId?: string; scope?: "personal" | "team"; label?: string }) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/oauth`, "POST", target);
}

export async function saveConnectorApiKey(
  orgId: string,
  service: string,
  payload: { apiKey: string; extra?: Record<string, string>; connectionId?: string; scope?: "personal" | "team"; label?: string },
) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/api-key`, "POST", payload);
}

export async function saveConnectorCustom(orgId: string, service: string, values: Record<string, string>, target: { connectionId?: string; scope?: "personal" | "team"; label?: string }) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/custom`, "POST", { values, ...target });
}

export async function fetchConnectorAccounts(orgId: string, service: string) {
  return getJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/accounts`);
}

export async function renameConnectorAccount(orgId: string, service: string, id: string, label: string) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/accounts/${encodeURIComponent(id)}`, "PATCH", { label });
}

export async function saveConnectorAccountScope(orgId: string, service: string, id: string, scope: "personal" | "team", expectedScope: "personal" | "team") {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/accounts/${encodeURIComponent(id)}`, "PATCH", { scope, expectedScope });
}

export async function saveConnectorAccountExternalAccess(orgId: string, service: string, id: string, allowExternalChannels: boolean) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/accounts/${encodeURIComponent(id)}`, "PATCH", { allowExternalChannels });
}

export async function disconnectConnectorAccount(orgId: string, service: string, id: string) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/accounts/${encodeURIComponent(id)}`, "DELETE");
}

/** Custom team MCP. Credentials are write-only: the list exposes only the auth type and header names. */
export async function fetchMcpServers(orgId: string) {
  return getJson(`/api/orgs/${orgId}/mcp-servers`);
}

export async function addMcpServerRequest(orgId: string, payload: unknown) {
  return sendJson(`/api/orgs/${orgId}/mcp-servers`, "POST", payload);
}

/** Omitting auth preserves stored credentials. */
export async function updateMcpServerRequest(orgId: string, id: string, payload: unknown) {
  return sendJson(`/api/orgs/${orgId}/mcp-servers/${encodeURIComponent(id)}`, "PATCH", payload);
}

export async function deleteMcpServerRequest(orgId: string, id: string) {
  return sendJson(`/api/orgs/${orgId}/mcp-servers/${encodeURIComponent(id)}`, "DELETE");
}

/** `{ id }` tests the saved server; `url` / `auth` tests new values (when editing, id without auth reuses stored credentials). */
/** Start OAuth for a saved server: returns the authorization URL for the popup (and sets the callback cookie). */
export async function startMcpOAuthRequest(orgId: string, id: string) {
  return sendJson(`/api/orgs/${orgId}/mcp-servers/${encodeURIComponent(id)}/oauth`, "POST", {});
}

export async function testMcpServerRequest(orgId: string, payload: { manual?: boolean; id?: string; url?: string; auth?: unknown }) {
  return sendJson(`/api/orgs/${orgId}/mcp-servers/test`, "POST", payload);
}

export async function fetchOrgSkills(orgId: string) {
  return getJson(`/api/orgs/${orgId}/skills`);
}

export async function fetchOrgSkill(orgId: string, name: string) {
  return getJson(`/api/orgs/${orgId}/skills/${encodeURIComponent(name)}`);
}

export function managedSkillUrl(orgId: string, name: string) {
  return `/api/orgs/${orgId}/managed-skills/${encodeURIComponent(name)}`;
}

export function changeManagedSkill(orgId: string, name: string, action: { enabled: boolean } | { target: string }) {
  return sendJson(managedSkillUrl(orgId, name), "POST", action);
}

/** The address of one file of a skill folder; with `download`, the response is an attachment. */
export function orgSkillFileUrl(orgId: string, name: string, path: string, download = false): string {
  const query = new URLSearchParams({ path, ...(download ? { download: "1" } : {}) });
  return `/api/orgs/${orgId}/skills/${encodeURIComponent(name)}/file?${query.toString()}`;
}

/** The address of `<name>.zip`, the skill's folder under `<name>/`. Any member may download it. */
export function orgSkillExportUrl(orgId: string, name: string): string {
  return `/api/orgs/${orgId}/skills/${encodeURIComponent(name)}/export`;
}

/**
 * One file of a skill folder as the editor needs it. `text` is null for a file that is not text; `etag` is what
 * `saveSkillFile` takes back. A failed read is `{ status, error }` with the API's error code (`NETWORK_ERROR` when nothing came back).
 */
export async function fetchOrgSkillFile(
  orgId: string,
  name: string,
  path: string,
  signal?: AbortSignal,
): Promise<{ status: number; text: string | null; etag: string | null; error?: string }> {
  return fetchSkillFile(orgSkillFileUrl(orgId, name, path), signal);
}

export async function fetchSkillFile(url: string, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "same-origin", signal });
  } catch {
    return { status: 0, text: null, etag: null, error: "NETWORK_ERROR" };
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    return { status: res.status, text: null, etag: null, error: typeof body?.error === "string" ? body.error : `HTTP ${res.status}` };
  }
  const isText = (res.headers.get("content-type") ?? "").startsWith("text/plain");
  return { status: res.status, text: isText ? await res.text() : null, etag: res.headers.get("etag") };
}

/**
 * Saves one text file of a skill (an admin). `etag` is the one `fetchOrgSkillFile` returned, so a file changed meanwhile is
 * refused: 200 `{ etag }` (the new one), 409 `{ error: "conflict" }`, 400 `{ error: "invalid_skill_file", reason }` for a
 * `SKILL.md` that would no longer be a skill, 413 `{ error: "too_large" }`, 403 `{ error: "forbidden_role" }`, 404 `{ error: "not_found" }`.
 * After a 200 call `useInvalidateSkills` so the list and the skill's page show the change.
 */
export async function saveSkillFile(orgId: string, name: string, path: string, content: string, etag: string) {
  return sendJson(orgSkillFileUrl(orgId, name, path), "PUT", { content, etag });
}

/**
 * Turns a skill off or on (an admin). Off keeps its files; Waka does not get the skill. 200 `{ enabled }`, 403 `{ error: "forbidden_role" }`,
 * 404 `{ error: "not_found" }`. After a 200 call `useInvalidateSkills`.
 */
export async function setSkillEnabled(orgId: string, name: string, enabled: boolean) {
  return sendJson(`/api/orgs/${orgId}/skills/${encodeURIComponent(name)}`, "PATCH", { enabled });
}

/** Deletes a skill's folder and every file in it (an admin). 200 `{ ok: true }`, 403 `{ error: "forbidden_role" }`, 404 `{ error: "not_found" }`. */
export async function deleteSkill(orgId: string, name: string) {
  return sendJson(`/api/orgs/${orgId}/skills/${encodeURIComponent(name)}`, "DELETE");
}

/** What an upload to `importSkill` is: a ZIP, or the files of a folder the person picked (each named by its path inside the folder). */
export type SkillImportSource = { zip: File } | { files: File[] } | { github: string; commit?: string; directory?: string };

/**
 * Adds a skill from an upload (an admin). With `dryRun` it only checks and describes the upload. 200 is
 * `{ name, description, files: [{ path, size }], skipped }`; a refused upload is `{ error, reason?, name? }`: 400 `invalid_input` /
 * `invalid_skill_file` / `name_reserved`, 409 `skill_exists`, 413 `too_large`, 403 `forbidden_role`, 500 `import_failed`.
 * After a real 200 call `useInvalidateSkills`.
 */
export async function importSkill(orgId: string, source: SkillImportSource, options: { dryRun?: boolean; overwrite?: boolean } = {}) {
  const form = new FormData();
  if (options.overwrite) form.append("overwrite", "1");
  if ("github" in source) {
    form.append("github", source.github);
    if (source.commit) form.append("commit", source.commit);
    if (source.directory !== undefined) form.append("directory", source.directory);
  } else if ("zip" in source) form.append("zip", source.zip, source.zip.name || "skill.zip");
  else {
    // A picked folder's files carry their path in webkitRelativePath (the folder's own name first); a File's name is only its last part.
    for (const file of source.files) form.append("file", file, file.webkitRelativePath || file.name);
  }
  return send(`/api/orgs/${orgId}/skills/import${options.dryRun ? "?dryRun=1" : ""}`, { method: "POST", body: form });
}

export async function fetchOrgMembers(orgId: string) {
  return getJson(`/api/orgs/${orgId}/members`);
}

export async function fetchMemberChatApps(orgId: string) {
  return getJson(`/api/orgs/${orgId}/members/chat-apps`);
}

export async function fetchInviteLink(orgId: string) {
  return getJson(`/api/orgs/${orgId}/invite-link`);
}

export async function resetInviteLink(orgId: string) {
  return sendJson(`/api/orgs/${orgId}/invite-link`, "POST");
}

export async function disableInviteLink(orgId: string) {
  return sendJson(`/api/orgs/${orgId}/invite-link`, "DELETE");
}

type BatchInviteResponseRow = {
  email: string;
  id: string | null;
  error: { code?: string; status?: number; message?: string } | null;
};

/** Invite up to INVITE_BATCH_MAX email addresses in one request. */
export async function batchInviteOrgMembers(orgId: string, payload: { emails: string[]; role: "admin" | "member" }) {
  return sendJson(`/api/orgs/${orgId}/invitations/batch`, "POST", payload) as Promise<{
    status: number;
    body: { results?: BatchInviteResponseRow[]; error?: unknown; code?: unknown; max?: unknown };
  }>;
}

/** `replace` swaps the team's saved application; accounts authorized through the old one must reconnect. */
export async function saveConnectorOAuthApplication(orgId: string, service: string, input: Omit<CustomOAuthClient, "redirectUri"> & { scopes: string[] }, replace = false) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/oauth-application`, replace ? "PUT" : "POST", input);
}

export async function removeConnectorOAuthApplication(orgId: string, service: string) {
  return sendJson(`/api/orgs/${orgId}/connectors/${encodeURIComponent(service)}/oauth-application`, "DELETE");
}

/** Billing writes (admins): a one-time top-up and the automatic top-up or reminder settings. */
export async function buyOrgTopUp(orgId: string, amountMicros: string, priceId?: string, idempotencyKey?: string) {
  return sendJson(`/api/orgs/${orgId}/billing/top-up`, "POST", { amountMicros, priceId, idempotencyKey });
}

export async function saveOrgAutoTopUp(
  orgId: string,
  settings: { mode: "card" | "reminder"; amountMicros: string; thresholdMicros: string; periodLimitMicros: string } | { off: true },
) {
  return sendJson(`/api/orgs/${orgId}/billing/auto-top-up`, "PUT", settings);
}

/** A member asks the team's admins for more credits. */
export async function requestOrgCredits(orgId: string) {
  return sendJson(`/api/orgs/${orgId}/billing/credit-request`, "POST");
}
