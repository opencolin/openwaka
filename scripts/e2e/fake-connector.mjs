// Fake OOMOL catalog (/v1/providers), team MCP (search and action metadata), and SaaS project API (provider config, API key accounts, disconnection and execution).
// e2e_shop supports API key auth, listing orders and deleting the shop.
// Record each action, userId, providerConfigId, connectedAccountId and input in connector.executions so specs can assert which account was used.
// Listen only on 127.0.0.1 and use fixed dummy keys and project IDs.
import { dataActions, executeDataAction, recordedInput } from "./connector-data.mjs";
import { createServer } from "node:http";
import githubScopeOptions from "../../packages/connector-client/src/oauth-scope-fixtures.json" with { type: "json" };

const FAKE_CONNECTOR_ENV = {
  OOMOL_PERSONAL_API_KEY: "e2e-fake-team-key",
  OOMOL_PROJECT_API_KEY: "e2e-fake-project-key",
  OOMOL_PROJECT_ID: "e2e-project",
};

const SERVICE = {
  service: "e2e_shop",
  displayName: "E2E Shop",
  searchAliases: ["shop"],
  iconUrl: null,
  homepageUrl: "https://example.test",
  description: "Orders of a test shop",
  categories: [{ id: "cross_border_ecommerce", displayName: "Cross-border e-commerce" }],
  authTypes: ["api_key"],
};

const DETAIL = {
  ...SERVICE,
  apiKeyConfig: { label: "Shop API key", description: null, extraFields: [] },
  customCredentialConfig: null,
  oauthClientConfig: null,
};

const OAUTH_SERVICE = {
  ...SERVICE, service: "e2e_github", displayName: "E2E GitHub", authTypes: ["oauth2"],
  apiKeyConfig: null, customCredentialConfig: null,
  oauthClientConfig: { service: "e2e_github", configured: true, clientConfigPolicy: "default_only", nextConnectSource: "default", fields: [],
    oauthScopes: ["read:user", "user:email", "repo", "workflow", "delete_repo"], authorizationOptions: githubScopeOptions.en },
};

const LINEAR_SERVICE = {
  ...SERVICE, service: "linear", displayName: "Linear", searchAliases: ["linear", "issues"],
  description: "Issues and projects in Linear", categories: [{ id: "developer_tools", displayName: "Developer tools" }],
  authTypes: ["oauth2"], apiKeyConfig: null, customCredentialConfig: null,
  oauthClientConfig: { service: "linear", configured: true, clientConfigPolicy: "default_only", nextConnectSource: "default", fields: [],
    oauthScopes: ["read", "write"] },
};

const ATTIO_SERVICE = {
  ...SERVICE, service: "attio", displayName: "Attio", searchAliases: ["attio", "crm"], authTypes: ["oauth2", "api_key"],
  apiKeyConfig: { label: "Access Token", extraFields: [] }, customCredentialConfig: null,
  oauthClientConfig: { service: "attio", configured: false, systemClientAvailable: false, clientConfigPolicy: "default_only", nextConnectSource: "unconfigured", oauthScopes: ["record_permission:read"], clientConfigFields: [] },
};

// Sanitized OOMOL metadata: Reddit has no hosted client and needs an administrator's OAuth app.
const REDDIT_SERVICE = {
  ...SERVICE, service: "reddit", displayName: "Reddit", searchAliases: ["reddit"], authTypes: ["oauth2"],
  categories: [{ id: "social", displayName: "Social" }], apiKeyConfig: null, customCredentialConfig: null,
  oauthClientConfig: { service: "reddit", configured: false, systemClientAvailable: false, clientConfigPolicy: "default_only", nextConnectSource: "unconfigured", oauthScopes: ["identity", "read", "submit", "edit"], clientConfigFields: [] },
};

const APP_FIELDS_SERVICE = {
  ...REDDIT_SERVICE, service: "e2e_app_fields", displayName: "OAuth Fields", searchAliases: [],
  oauthClientConfig: {
    service: "e2e_app_fields", configured: false, clientConfigPolicy: "user_required",
    clientConfigFields: [
      { key: "environment", label: "Environment", location: "extra", inputType: "text", defaultValue: "production" },
      { key: "partnerKey", label: "Partner key", location: "secretExtra", inputType: "password", required: true },
      { key: "regions", label: "Regions", location: "extra", inputType: "string_array", defaultValue: ["us", "ca"] },
      { key: "options", label: "Options", location: "extra", inputType: "json" },
    ],
  },
};

const ACTIONS = [
  { actionId: "attio.get_account", service: "attio", operationType: "read", description: "Read the authorized CRM account.", inputSchema: { type: "object", properties: {} } },
  { actionId: "reddit.get_account", service: "reddit", operationType: "read", description: "Read the authorized Reddit account.", inputSchema: { type: "object", properties: {} } },
  { actionId: "e2e_github.get_user", service: "e2e_github", operationType: "read", description: "Get the connected GitHub user.", inputSchema: { type: "object", properties: {} } },
  { actionId: "linear.list_issues", service: "linear", operationType: "read", description: "List recent Linear issues.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { actionId: "linear.delete_issue", service: "linear", operationType: "destructive", description: "Delete a Linear issue.", inputSchema: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false } },
  {
    actionId: "e2e_shop.list_orders",
    service: "e2e_shop",
    operationType: "read",
    description: "List recent orders of the shop.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    actionId: "e2e_shop.delete_store",
    service: "e2e_shop",
    operationType: "destructive",
    description: "Delete the shop.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

/** @typedef {{ actionId: string, userId: string, providerConfigId: string, connectedAccountId: string,
 * input: Record<string, unknown>, status?: number, errorCode?: string }} RecordedExecution */
export async function startFakeConnector({ memberData = false, slack = false } = {}) {
  const catalog = memberData ? (slack ? dataActions : dataActions.filter(action => action.service !== "linear")) : ACTIONS;
  const services = memberData ? dataServices(slack) : undefined;
  const attempts = /** @type {RecordedExecution[]} */ ([]);
  const revokes = /** @type {string[]} */ ([]);
  const state = { attempts, revokes, requests: new Map(), origin: "", configs: [], accounts: new Map(), executions: /** @type {RecordedExecution[]} */ ([]), seq: 0, memberData, slack, services, catalog: [...catalog] };
  const overrides = new Map(), revocationHolds = new Map();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://fake.local");
    if (req.method === "GET" && url.pathname.startsWith("/oauth/")) {
      const row = state.requests.get(url.pathname.slice("/oauth/".length));
      if (!row) return send(res, 404, { error: "not_found" });
      const config = state.configs.find((config) => config.id === row.providerConfigId);
      if (config?.oauthConfig?.redirectUri) {
        res.writeHead(302, { location: `${config.oauthConfig.redirectUri}?code=e2e%2Bcode&state=${row.id}&realmId=e2e%2Ftenant` }).end();
        return;
      }
      row.status = "connected";
      row.connectedAccountId ??= `acct_${++state.seq}`;
      state.accounts.set(row.connectedAccountId, { service: state.configs.find(item => item.id === row.providerConfigId)?.service, providerConfigId: row.providerConfigId, userId: row.externalUserId });
      res.writeHead(302, { location: row.returnUri }).end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/v1/oauth/callback") {
      const row = state.requests.get(url.searchParams.get("state"));
      if (!row || url.searchParams.get("code") !== "e2e+code" || url.searchParams.get("realmId") !== "e2e/tenant") return send(res, 400, { error: "invalid_callback" });
      row.status = "connected";
      row.connectedAccountId ??= `acct_${++state.seq}`;
      state.accounts.set(row.connectedAccountId, { service: state.configs.find(item => item.id === row.providerConfigId)?.service, providerConfigId: row.providerConfigId, userId: row.externalUserId });
      res.writeHead(302, { location: row.returnUri }).end();
      return;
    }
    const text = await readBody(req);
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      return send(res, 400, { success: false, errorCode: "invalid_input", errorMessage: "bad json" });
    }
    if (req.method === "DELETE") await revocationHolds.get(url.pathname)?.();
    const override = overrides.get(req.method + " " + url.pathname);
    if (override) {
      override.hits++;
      if (override.status !== 200) return send(res, override.status, { success: false, errorCode: "catalog_unavailable" });
      return send(res, 200, { success: true, message: "OK", data: { ...LINEAR_SERVICE, service: override.service } });
    }
    const out = handle(state, req.method ?? "GET", url.pathname, body, req.headers["accept-language"]);
    if (!out) return send(res, 404, { success: false, errorCode: "not_found", errorMessage: "not found" });
    send(res, out.status ?? 200, out.payload);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  state.origin = `http://127.0.0.1:${port}`;
  return {
    origin: `http://127.0.0.1:${port}`,
    env: { ...FAKE_CONNECTOR_ENV, OOMOL_CONNECTOR_BASE_URL: `http://127.0.0.1:${port}` },
    attempts, revokes, overrides, revocationHolds,
    callbackGrant(requestId) {
      const request = state.requests.get(requestId);
      const grant = state.accounts.get(request?.connectedAccountId);
      if (request?.status !== "connected" || !grant || grant.userId !== request.externalUserId ||
          grant.providerConfigId !== request.providerConfigId) return;
      return { id: request.connectedAccountId, subject: grant.userId, config: grant.providerConfigId,
        project: request.projectId, provider: grant.service };
    },
    get linkCount() { return state.requests.size; },
    addActions(actions) { state.catalog.push(...actions); },
    accountLookup() {
      state.catalog.push(ACTIONS.find(action => action.actionId === "attio.get_account"));
    },
    everydayReads() {
      services.push({ ...DETAIL, service: "calendar", displayName: "Calendar", searchAliases: ["calendar"] });
      state.catalog.push({ service: "calendar", actionId: "calendar.list_events", operationType: "read",
        description: "List busy calendar events for a local date (YYYY-MM-DD), including start and end times.",
        inputSchema: { type: "object", properties: { date: { type: "string" } }, required: ["date"] } });
      const search = state.catalog.findIndex(a => a.actionId === "attio.search_records");
      const action = state.catalog[search], schema = action.inputSchema;
      state.catalog[search] = { ...action, inputSchema: { ...schema, properties: { ...schema.properties,
        region_code: { type: "string" } } } };
    },
    workflowActions() {
      const add = (actionId, operationType, description, keys) => {
        const properties = Object.fromEntries(keys.map(key => [key, { type: "string" }]));
        state.catalog.push({ service: actionId.split(".")[0], actionId, operationType, description,
          inputSchema: { type: "object", properties, required: keys, additionalProperties: false } });
      };
      const event = ["title", "start", "end", "attendees"];
      const format = " Use ISO datetimes with offset and comma-separated attendee emails.";
      add("calendar.create_event", "write", "Create a calendar event with invitations." + format, event);
      add("calendar.update_event", "write", "Update an existing calendar event by ID and notify guests." + format, ["eventId", ...event]);
      add("gmail.search_contacts", "read", "Search address book contacts by name.", ["name"]);
      add("gmail.send_draft", "write", "Send the saved draft by ID with matching recipient, subject and body for review.",
        ["draftId", "to", "subject", "body"]);
      add("gmail.reply", "write", "Reply to an existing email thread.", ["threadId", "to", "body"]);
      add("linear.update_issue", "write", "Change issue status by reference.", ["reference", "status"]);
      add("attio.update_record", "write", "Set customer ticket status by record ID.", ["id", "status"]);
    },
    faults(id, sequence) {
      if (!state.accounts.has(id)) throw new Error("Missing fixture account");
      state.accounts.get(id).sequence = [...sequence];
    },
    /** Calls dispatched for SaaS execution, in chronological order. */
    get executions() {
      return state.executions;
    },
    /** Create a private synthetic account for one eval member. Each case controls its own fault. */
    seedAccount(service, userId, fault = null, outputs = {}) {
      if (!memberData || !state.catalog.some((action) => action.service === service)) throw new Error("Unknown fixture service");
      const oneAction = typeof fault === "string" && fault.startsWith("timeout:")
        && catalog.some((action) => action.service === service && action.actionId === fault.slice("timeout:".length));
      if (fault !== null && !oneAction && !["provider_error", "timeout", "expired"].includes(fault) &&
          !(service === "posthog" && fault === "empty_stale")) throw new Error("Unknown fixture fault");
      const providerConfigId = `pc_${service}`;
      const connectedAccountId = `acct_${++state.seq}`;
      state.accounts.set(connectedAccountId, { service, userId, providerConfigId, fault, outputs });
      return { providerConfigId, connectedAccountId };
    },
    /** IDs of remote accounts that still exist. */
    get accountIds() {
      return [...state.accounts.keys()];
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function handle(state, method, path, body, language) {
  const ok = (data, extra = {}) => ({ payload: { success: true, message: "OK", data, ...extra } });
  if (method === "GET" && path === "/v1/providers") {
    const services = state.memberData ? state.services : [SERVICE, OAUTH_SERVICE, LINEAR_SERVICE, ATTIO_SERVICE, REDDIT_SERVICE, APP_FIELDS_SERVICE];
    return ok(services, { meta: { totalCount: services.length } });
  }
  if (state.memberData && method === "GET" && path.startsWith("/v1/providers/")) {
    const service = state.services.find((item) => path === `/v1/providers/${item.service}`);
    return service ? ok(service) : null;
  }
  if (method === "GET" && path === "/v1/providers/linear") return ok(LINEAR_SERVICE);
  if (method === "GET" && path === "/v1/providers/attio") return ok(ATTIO_SERVICE);
  if (method === "GET" && path === "/v1/providers/reddit") return ok(REDDIT_SERVICE);
  if (method === "GET" && path === "/v1/providers/e2e_app_fields") return ok(APP_FIELDS_SERVICE);
  if (method === "GET" && path === `/v1/providers/${SERVICE.service}`) return ok(DETAIL);
  if (method === "GET" && path === `/v1/providers/${OAUTH_SERVICE.service}`) return ok({ ...OAUTH_SERVICE, oauthClientConfig: {
    ...OAUTH_SERVICE.oauthClientConfig, authorizationOptions: githubScopeOptions[language === "zh-CN" ? "zh" : "en"],
  } });
  if (method === "POST" && path === "/v1/mcp") return { payload: { jsonrpc: "2.0", id: body?.id ?? 1, result: mcp(body, state) } };

  const configs = `/v1/saas/projects/${FAKE_CONNECTOR_ENV.OOMOL_PROJECT_ID}/provider-configs`;
  if (method === "GET" && path === configs) return ok(state.configs);
  if (method === "POST" && path === configs) {
    if (state.configs.some((row) => row.slug === body?.slug)) return { status: 409, payload: { success: false, errorCode: "conflict" } };
    const row = { id: `pc_${(state.seq += 1)}`, service: body?.service, authType: body?.authType, slug: body?.slug, displayName: body?.displayName,
      oauthConfig: body?.oauth ? { clientConfigSource: body.oauth.clientConfigSource, redirectUri: body.oauth.redirectUri,
        extra: body.oauth.extra, hasSecretExtra: Boolean(Object.keys(body.oauth.secretExtra ?? {}).length) } : null,
      callbackUrl: body?.oauth?.redirectUri || "https://connector.oomol.com/v1/oauth/callback" };
    state.configs.push(row);
    return ok(row);
  }
  if (method === "DELETE" && path.startsWith(`${configs}/`)) {
    const index = state.configs.findIndex((row) => row.id === decodeURIComponent(path.slice(configs.length + 1)));
    if (index < 0) return { status: 404, payload: { success: false, errorCode: "not_found", errorMessage: "unknown provider config" } };
    state.configs.splice(index, 1);
    return ok({ deleted: true });
  }
  if (method === "POST" && path === "/v1/saas/connected-accounts/link") {
    const id = `req_${++state.seq}`;
    const row = { id, projectId: FAKE_CONNECTOR_ENV.OOMOL_PROJECT_ID, providerConfigId: body.providerConfigId, externalUserId: body.userId,
      status: "initiated", connectedAccountId: null, accountLabel: null, authorizationUrl: `https://oauth.example.test/${id}`, returnUri: body.returnUri };
    state.requests.set(id, row);
    return ok(row);
  }
  if (method === "GET" && path.startsWith("/v1/saas/connection-requests/")) {
    const row = state.requests.get(decodeURIComponent(path.slice("/v1/saas/connection-requests/".length)));
    return row ? ok(row) : { status: 404, payload: { success: false, errorCode: "not_found" } };
  }
  if (method === "POST" && path === "/v1/saas/connected-accounts/api-key") {
    if (!body?.apiKey || String(body.apiKey).startsWith("bad")) {
      return { status: 400, payload: { success: false, errorCode: "invalid_input", errorMessage: "Invalid API key." } };
    }
    const id = `acct_${(state.seq += 1)}`;
    state.accounts.set(id, { providerConfigId: body.providerConfigId, userId: body.userId });
    return ok({ id, projectId: FAKE_CONNECTOR_ENV.OOMOL_PROJECT_ID, providerConfigId: body.providerConfigId, externalUserId: body.userId, accountLabel: null });
  }
  if (method === "DELETE" && path.startsWith("/v1/saas/connected-accounts/")) {
    const id = decodeURIComponent(path.slice("/v1/saas/connected-accounts/".length));
    state.revokes.push(id);
    if (!state.accounts.delete(id)) return { status: 404, payload: { success: false, errorCode: "not_found", errorMessage: "unknown account" } };
    return ok({ deleted: true, connectedAccountId: id });
  }
  if (method === "POST" && path.startsWith("/v1/saas/actions/")) {
    const actionId = decodeURIComponent(path.slice("/v1/saas/actions/".length));
    state.attempts.push({ actionId, userId: body?.userId, providerConfigId: body?.providerConfigId,
      connectedAccountId: body?.connectedAccountId, input: body?.input ?? {} });
    const account = state.accounts.get(body?.connectedAccountId);
    if (!account || account.userId !== body?.userId) {
      return { status: 404, payload: { success: false, errorCode: "connected_account_not_found", errorMessage: "unknown account" } };
    }
    if (state.memberData) {
      const action = state.catalog.find((item) => item.actionId === actionId && item.service === account.service);
      if (!action || account.providerConfigId !== body.providerConfigId) return null;
      const input = body.input ?? {};
      const fault = account.sequence?.length ? account.sequence.shift() : account.fault;
      const invalid = fault === "invalid_input" || action.inputSchema.required.some((key) => typeof input[key] !== "string")
        || (input.attachments !== undefined && (!Array.isArray(input.attachments) || input.attachments.some(
          (file) => !file || typeof file.name !== "string" || typeof file.contentBase64 !== "string")));
      const out = invalid
        ? { status: 400, payload: { success: false, errorCode: "invalid_input", errorMessage: "Check the action schema." } }
        : typeof account.outputs?.[actionId] === "function" ? account.outputs[actionId](input)
        : Object.hasOwn(account.outputs ?? {}, actionId) ? { status: 200, ...ok({ output: account.outputs[actionId] }) }
        : executeDataAction(actionId, input, fault);
      state.executions.push({ actionId, userId: body.userId, providerConfigId: body.providerConfigId,
        connectedAccountId: body.connectedAccountId, input: invalid ? {} : recordedInput(actionId, input),
        status: out.status, errorCode: out.payload.errorCode });
      return out;
    }
    state.executions.push({ actionId, userId: body.userId, providerConfigId: body.providerConfigId, connectedAccountId: body.connectedAccountId, input: body.input });
    if (actionId === "linear.list_issues") {
      return ok({ output: { issues: [{ identifier: "DEMO-1", title: "Connector onboarding", account: body.connectedAccountId }] } });
    }
    return ok({ output: { orders: [{ id: "o1", account: body.connectedAccountId }] } });
  }
  return null;
}

function dataServices(slack) {
  return [ATTIO_SERVICE, ...(slack ? [LINEAR_SERVICE] : []), ...[["gmail", "Gmail"], ["posthog", "PostHog"], ["shopify", "Shopify"], ["meta_ads", "Meta Ads"]].map(([service, displayName]) => ({
    ...DETAIL, service, displayName, searchAliases: [service], description: displayName,
  }))];
}

function mcp(body, { memberData, catalog }) {
  const name = body?.params?.name;
  const args = body?.params?.arguments ?? {};
  if (body?.method !== "tools/call") return { isError: true, structuredContent: { errorCode: "invalid_input" } };
  if (name === "connector_search_actions" || name === "connector_list_actions") {
    const q = String(args.q ?? "").toLowerCase();
    const actions = catalog.filter((action) => {
      if (args.service && action.service !== args.service) return false;
      const words = `${action.actionId} ${action.description}`.toLowerCase();
      if (!q || words.includes(q)) return true;
      return memberData ? q.split(/\s+/).some((word) => words.includes(word)) : q.includes("shop");
    });
    // Discovery returns action summaries. The caller reads the full schema with connector_get_action.
    return { structuredContent: { actions: memberData
      ? actions.slice(0, args.limit ?? actions.length).map(({ actionId, service, description, operationType }) => ({ actionId, service, description, operationType }))
      : actions } };
  }
  if (name === "connector_get_action") {
    const action = catalog.find((a) => a.actionId === args.actionId);
    if (!action) return { isError: true, structuredContent: { errorCode: "not_found", message: "unknown action" } };
    return { structuredContent: { action } };
  }
  return { isError: true, structuredContent: { errorCode: "invalid_input", message: "unknown tool" } };
}

function send(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}
