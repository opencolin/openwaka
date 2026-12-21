import { db, openChannelSecret, requireRow, sealChannelSecret, tables, whereSql } from "@waka/db";

import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, afterEach, before, test, type TestContext } from "node:test";
import { hydrateSlackThreadCache, muteSlackThread, slackThreadActivity, readSlackThreadCache, readWakaSlackPost, recordWakaSlackPost } from "../../agent/lib/slack-thread-cache";
import { GET as install } from "../../app/api/orgs/[orgId]/channels/slack/install/route";
import { GET as channels, PATCH as patchChannels } from "../../app/api/orgs/[orgId]/channels/slack/channels/route";
import { DELETE, GET, PATCH } from "../../app/api/orgs/[orgId]/channels/slack/route";
import { GET as callback } from "../../app/api/slack/oauth/callback/route";
import { captureProductEvents, ownProperties } from "../analytics/capture-fixture";
import { selectableModels } from "../model-catalog";
import { setSessionResolverForTests } from "../auth/session-user";
import { invalidateSlackConnections, removeRevokedSlackConnection, resolveSlackBotToken, slackConnectionForTeam } from "../slack-connection";

const orgId = randomUUID();
const otherOrg = randomUUID();
const admin = randomUUID();
const member = randomUUID();
const base = "https://app.example.test";
const callbackUrl = `${base}/api/slack/oauth/callback`;
const config = { SLACK_CLIENT_ID: " local-client ", SLACK_CLIENT_SECRET: " local-secret ", SLACK_SIGNING_SECRET: " local-signing " };

function orgRequest(route: typeof GET, userId: string, organizationId = orgId) {
  setSessionResolverForTests(async () => userId);
  return route(new Request(`${base}/api/orgs/${organizationId}/channels/slack`), { params: Promise.resolve({ orgId: organizationId }) });
}

async function start(organizationId = orgId) {
  const response = await orgRequest(install, admin, organizationId);
  assert.equal(response.status, 302);
  const url = new URL(response.headers.get("location")!);
  const setCookie = response.headers.get("set-cookie")!;
  assert.ok(setCookie);
  const cookie = setCookie.split(";")[0]!;
  return { url, setCookie, cookie, state: url.searchParams.get("state")! };
}

async function finish({ state, cookie }: { state: string; cookie?: string }, result: string, {
  userId = admin, query = { code: "primary" } as Record<string, string>,
} = {}) {
  setSessionResolverForTests(async () => userId);
  const response = await callback(new Request(`${callbackUrl}?${new URLSearchParams({ state, ...query })}`, {
    headers: cookie ? { cookie: `session=unused; ${cookie}` } : {},
  }));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), `${base}/channels?slack=${result}`);
  assert.match(response.headers.get("set-cookie")!, /^waka_slack_oauth=; Path=\/api\/slack\/oauth\/callback; Max-Age=0;/);
}

const fixture = {
  ok: true, token_type: "bot", access_token: "xoxb-primary",
  team: { id: "TPRIMARY", name: "Primary workspace" }, bot_user_id: "UBOT", app_id: "ASHARED",
};

function slackApi(t: TestContext) {
  return t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    const form = init?.body as URLSearchParams;
    switch (url.pathname) {
      case "/api/oauth.v2.access": {
        const code = form.get("code");
        if (code === "network-failure") throw new Error("network");
        if (code === "rejected") return Response.json({ ok: false, error: "invalid_code" });
        if (code === "bad-response") return Response.json({ ...fixture, token_type: "user" });
        if (code === "reinstall") return Response.json({ ...fixture, access_token: "xoxb-new" });
        if (code === "conflict") return Response.json({ ...fixture, access_token: "xoxb-conflicting" });
        if (code === "other-workspace") return Response.json({ ...fixture, team: { id: "TOTHER", name: "Other workspace" } });
        return Response.json(fixture);
      }
      case "/api/conversations.list":
        return Response.json({ ok: true, channels: [
          { id: "CA", name: "partners", is_member: true, is_ext_shared: true },
          { id: "CI", name: "internal", is_member: true },
          { id: "COTHER", name: "notjoined", is_member: false },
        ] });
      case "/api/auth.revoke":
        return Response.json({ ok: true, revoked: true });
      default:
        assert.fail("Unexpected Slack endpoint");
    }
  });
}

before(async () => {
  process.env.CHANNEL_SECRET_KEY = "slack-api-test-only-key";
  process.env.BETTER_AUTH_URL = base;
  delete process.env.WAKA_E2E_SLACK_ORIGIN;
  Object.assign(process.env, config);
  await db.insert(tables.user).values([admin, member].map((id) => ({ id, name: id, email: `${id}@example.test` })));
  await db.insert(tables.organization).values([orgId, otherOrg].map((id) => ({ id, name: id, slug: id })));
  await db.insert(tables.member).values([
    { id: randomUUID(), organizationId: orgId, userId: admin, role: "admin" },
    { id: randomUUID(), organizationId: orgId, userId: member, role: "member" },
    { id: randomUUID(), organizationId: otherOrg, userId: admin, role: "admin" },
  ]);
});

afterEach(async () => {
  await db.delete(tables.slackChannelPolicy).where(eq(tables.slackChannelPolicy.organizationId, orgId));
  await db.delete(tables.slackConnection).where(inArray(tables.slackConnection.organizationId, [orgId, otherOrg]));
  invalidateSlackConnections();
});

after(async () => {
  setSessionResolverForTests();
  await db.delete(tables.organization).where(inArray(tables.organization.id, [orgId, otherOrg]));
  await db.delete(tables.user).where(inArray(tables.user.id, [admin, member]));
  await db.$client.end();
});

test("Slack status and install require deployment credentials and reserve management for admins", async (t) => {
  const status = { allowTeamAccountsInChannels: true, allowExternalChannels: true, externalPermissionsEnabled: false, configured: true, connected: false, workspaceName: null, connectedAt: null, canManage: true,
    installUrl: `/api/orgs/${orgId}/channels/slack/install`, openUrl: null };
  assert.deepEqual(await (await orgRequest(GET, admin)).json(), status);
  assert.deepEqual(await (await orgRequest(GET, member)).json(), { ...status, canManage: false, installUrl: null });
  assert.equal((await orgRequest(GET, member, otherOrg)).status, 404);
  assert.equal((await orgRequest(DELETE, member)).status, 403);

  const forbidden = await orgRequest(install, member);
  assert.equal(forbidden.status, 302);
  assert.equal(forbidden.headers.get("location"), `${base}/channels?slack=forbidden`);
  assert.equal(forbidden.headers.get("set-cookie"), null);

  const original = await start();
  t.after(() => Object.assign(process.env, config));
  for (const env of Object.keys(config)) {
    process.env[env] = " ";
    assert.deepEqual(await (await orgRequest(GET, admin)).json(), { ...status, configured: false, installUrl: null });
    const unconfigured = await orgRequest(install, admin);
    assert.equal(unconfigured.status, 302);
    assert.equal(unconfigured.headers.get("location"), `${base}/channels?slack=not_configured`);
    assert.equal(unconfigured.headers.get("set-cookie"), null);
    await finish(original, "not_configured");
    Object.assign(process.env, config);
  }
});

test("Slack install redirects with the manifest scopes and a sealed, callback-only cookie", async () => {
  const { url, state, cookie, setCookie } = await start();
  assert.equal(url.origin + url.pathname, "https://slack.com/oauth/v2/authorize");
  assert.equal(url.searchParams.get("client_id"), "local-client");
  assert.equal(url.searchParams.get("redirect_uri"), callbackUrl);
  const manifest = readFileSync(new URL("../../../../docs/deploy/slack-app-manifest.yaml", import.meta.url), "utf8");
  const scopes = manifest.match(/\n    bot:\n((?:      - [^\n]+\n)+)/)?.[1].match(/(?<=- )[^\n]+/g);
  assert.deepEqual(url.searchParams.get("scope")!.split(","), scopes);
  assert.match(setCookie, /; Path=\/api\/slack\/oauth\/callback; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/);
  assert.ok(state);
  assert.ok(!cookie.includes(state));
  const pending = JSON.parse(openChannelSecret(cookie.slice(cookie.indexOf("=") + 1)));
  assert.deepEqual(pending, { organizationId: orgId, userId: admin, state, expiresAt: pending.expiresAt });
  assert.ok(pending.expiresAt > Date.now());
  assert.ok(pending.expiresAt <= Date.now() + 600_000);
});

test("Slack deployment manifest configures Agent mode (agent_view) without legacy assistant_view", () => {
  const manifest = readFileSync(new URL("../../../../docs/deploy/slack-app-manifest.yaml", import.meta.url), "utf8");
  assert.doesNotMatch(manifest, /^\s*assistant_view:/m);
  assert.match(manifest, /\n  app_home:\n(?:    [^\n]+\n)*    agent_tasks_enabled: false\n/);
  assert.match(manifest, /\n  bot_user:\n(?:    [^\n]+\n)*    always_online: true\n/);
  const description = manifest.match(/\n  agent_view:\n    agent_description: ([^\n]+)\n/)?.[1]?.trim();
  assert.ok(description && description.length <= 300, "agent_description is required and <= 300 chars");
  const promptsBlock = manifest.match(/\n    suggested_prompts:\n((?:      (?:- title:|  message:) [^\n]+\n)+)/)?.[1] ?? "";
  const titles = promptsBlock.match(/      - title: [^\n]+/g) ?? [];
  const messages = promptsBlock.match(/        message: [^\n]+/g) ?? [];
  assert.ok(titles.length >= 1 && titles.length <= 4, "agent_view.suggested_prompts allows 1..4 entries");
  assert.equal(titles.length, messages.length);
  const events: string[] = manifest.match(/\n    bot_events:\n((?:      - [^\n]+\n)+)/)?.[1].match(/(?<=- )[^\n]+/g) ?? [];
  assert.ok(events.includes("agent_session_stopped"));
  const scopes: string[] = manifest.match(/\n    bot:\n((?:      - [^\n]+\n)+)/)?.[1].match(/(?<=- )[^\n]+/g) ?? [];
  assert.ok(scopes.includes("assistant:write"));
  assert.ok(scopes.includes("chat:write"));
  assert.ok(scopes.includes("reactions:write"));
});

test("Slack callback clears state on cancel, rejects tampering and rechecks the same admin", async (t) => {
  const fetch = slackApi(t);
  const auth = await start();
  await finish(auth, "denied", { query: { error: "access_denied" } });
  await finish({ state: auth.state }, "invalid_state");
  await finish({ ...auth, state: "wrong" }, "invalid_state");
  await finish({ ...auth, cookie: "waka_slack_oauth=tampered" }, "invalid_state");
  const expired = { state: auth.state, userId: admin, organizationId: orgId, expiresAt: Date.now() - 1 };
  await finish({ ...auth, cookie: `waka_slack_oauth=${sealChannelSecret(JSON.stringify(expired))}` }, "invalid_state");
  await finish(auth, "invalid_state", { userId: member });
  const where = { organizationId_userId: { organizationId: orgId, userId: admin } };
  await db.update(tables.member).set({ role: "member" }).where(whereSql("member", where.organizationId_userId)).returning().then(([row]) => requireRow(row));
  try {
    await finish(auth, "forbidden");
  } finally {
    await db.update(tables.member).set({ role: "admin" }).where(whereSql("member", where.organizationId_userId)).returning().then(([row]) => requireRow(row));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("Slack callback redirects on OAuth errors and malformed installation responses", async (t) => {
  const fetch = slackApi(t);
  const auth = await start();
  await finish(auth, "exchange_failed", { query: {} });
  await finish(auth, "exchange_failed", { query: { error: "server_error" } });
  for (const code of ["rejected", "bad-response", "network-failure"]) {
    await finish(auth, "exchange_failed", { query: { code } });
  }
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(await db.$count(tables.slackConnection, eq(tables.slackConnection.organizationId, orgId)), 0);
});

test("Slack installs with a sealed bot token and refreshes the cached credentials on reinstall", async (t) => {
  const fetch = slackApi(t);
  await finish(await start(), "connected");
  const [input, init] = fetch.mock.calls[0]!.arguments;
  assert.equal(String(input), "https://slack.com/api/oauth.v2.access");
  assert.equal(init?.method, "POST");
  assert.ok(init?.signal instanceof AbortSignal);
  assert.equal(new Headers(init?.headers).get("authorization"), `Basic ${Buffer.from("local-client:local-secret").toString("base64")}`);
  assert.deepEqual(Object.fromEntries(init?.body as URLSearchParams), { code: "primary", redirect_uri: callbackUrl });
  const where = { organizationId: orgId };
  const connection = await db.query.slackConnection.findFirst({ where }).then(requireRow);
  assert.equal(connection.createdById, admin);
  assert.equal(connection.botUserId, fixture.bot_user_id);
  assert.equal(connection.appId, fixture.app_id);
  assert.equal(openChannelSecret(connection.botTokenSealed), fixture.access_token);
  assert.equal(await resolveSlackBotToken({ teamId: "TPRIMARY" }), fixture.access_token);
  assert.deepEqual(await (await orgRequest(GET, member)).json(), {
    allowTeamAccountsInChannels: true, allowExternalChannels: true, externalPermissionsEnabled: false, configured: true, connected: true, workspaceName: fixture.team.name,
    connectedAt: connection.updatedAt.toISOString(), canManage: false, installUrl: null,
    openUrl: `https://slack.com/app_redirect?app=${fixture.app_id}&team=${fixture.team.id}`,
  });
  assert.deepEqual(await (await orgRequest(GET, admin)).json(), {
    allowTeamAccountsInChannels: true, allowExternalChannels: true, externalPermissionsEnabled: false, configured: true, connected: true, workspaceName: fixture.team.name,
    connectedAt: connection.updatedAt.toISOString(), canManage: true,
    installUrl: `/api/orgs/${orgId}/channels/slack/install`,
    openUrl: `https://slack.com/app_redirect?app=${fixture.app_id}&team=${fixture.team.id}`,
  });

  await finish(await start(), "connected", { query: { code: "reinstall" } });
  assert.equal((await db.query.slackConnection.findFirst({ where }).then(requireRow)).id, connection.id);
  assert.equal(await resolveSlackBotToken({ teamId: "TPRIMARY" }), "xoxb-new");
});

test("Slack revokes a conflicting new token without storing it and accepts another workspace on the shared app", async (t) => {
  const fetch = slackApi(t);
  await finish(await start(), "connected");
  await finish(await start(otherOrg), "workspace_taken", { query: { code: "conflict" } });
  const [input, init] = fetch.mock.calls[2]!.arguments;
  assert.equal(String(input), "https://slack.com/api/auth.revoke");
  assert.equal(init?.method, "POST");
  assert.equal(new Headers(init?.headers).get("authorization"), "Bearer xoxb-conflicting");

  await finish(await start(otherOrg), "workspace_taken");
  assert.equal(fetch.mock.callCount(), 4, "Slack may return the token the incumbent team is using");
  assert.equal(await db.$count(tables.slackConnection, eq(tables.slackConnection.organizationId, otherOrg)), 0);
  assert.equal(await resolveSlackBotToken({ teamId: "TPRIMARY" }), fixture.access_token);

  await finish(await start(otherOrg), "connected", { query: { code: "other-workspace" } });
  assert.equal(await db.$count(tables.slackConnection, eq(tables.slackConnection.appId, fixture.app_id)), 2);
});

test("only admins can change channel account scope without changing the installation timestamp", async t => {
  slackApi(t);
  const patch = (actor: string, body: unknown) => {
    setSessionResolverForTests(async () => actor);
    return PATCH(new Request(base, { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ orgId }) });
  };
  const off = { allowTeamAccountsInChannels: false };
  assert.equal((await patch(admin, off)).status, 404);
  await finish(await start(), "connected");
  const initial = await (await orgRequest(GET, member)).json();
  assert.equal(initial.allowTeamAccountsInChannels, true);
  assert.equal((await patch(member, off)).status, 403);
  for (const body of [{}, { allowTeamAccountsInChannels: "false" }, { ...off, allowExternalChannels: false }]) {
    assert.equal((await patch(admin, body)).status, 400);
  }
  const changed = await (await patch(admin, off)).json();
  assert.equal(changed.allowTeamAccountsInChannels, false);
  assert.equal(changed.connectedAt, initial.connectedAt);
  assert.equal((await (await orgRequest(GET, member)).json()).allowTeamAccountsInChannels, false);
  assert.equal((await (await patch(admin, { allowTeamAccountsInChannels: true })).json()).allowTeamAccountsInChannels, true);
});

test("Slack disconnect deletes the row and clears the cache before attempting to uninstall", async (t) => {
  const fetch = slackApi(t);
  const events = captureProductEvents(t);
  await finish(await start(), "connected");
  assert.equal((await events.next()).event, "waka_connection_started");
  const connected = await events.next();
  assert.deepEqual([connected.event, connected.distinct_id], ["waka_channel_connected", admin]);
  assert.deepEqual(ownProperties(connected), { source: "web", product: "waka", org_id: orgId, channel: "slack" });
  await resolveSlackBotToken({ teamId: "TPRIMARY" });
  await db.insert(tables.slackChannelPolicy).values({ organizationId: orgId, slackTeamId: "TPRIMARY", slackChannelId: "CONE" });
  const connection = await slackConnectionForTeam("TPRIMARY");
  assert.ok(connection);
  const ts = (Date.now() / 1000).toFixed(6);
  await hydrateSlackThreadCache(connection.id, "CONE", ts, [{ ts, text: "hello" }], true);
  await recordWakaSlackPost(connection.id, "CONE", ts, ts);
  assert.ok(await readWakaSlackPost(connection.id, "CONE", ts));
  assert.ok(await muteSlackThread(connection.id, "CONE", ts, ts));
  assert.equal(await slackThreadActivity(connection, "CONE", ts), "muted");
  let countAtUninstall = -1;
  let tokenAtUninstall: string | null | undefined;
  fetch.mock.mockImplementation(async () => {
    countAtUninstall = await db.$count(tables.slackConnection, eq(tables.slackConnection.organizationId, orgId));
    tokenAtUninstall = await resolveSlackBotToken({ teamId: "TPRIMARY" }).catch(() => null);
    throw new Error("network");
  });
  const response = await orgRequest(DELETE, admin);
  assert.equal(countAtUninstall, 0);
  assert.equal(await readSlackThreadCache(connection.id, "CONE", ts), null);
  assert.equal(await readWakaSlackPost(connection.id, "CONE", ts), null);
  assert.equal(await slackThreadActivity(connection, "CONE", ts), null);
  assert.equal(await muteSlackThread(connection.id, "CONE", ts, ts), false);
  assert.equal(await db.$count(tables.slackChannelPolicy, eq(tables.slackChannelPolicy.organizationId, orgId)), 0);
  assert.equal(tokenAtUninstall, null);
  assert.equal(response.status, 200);
  const status = await response.json();
  assert.deepEqual(status, {
    allowTeamAccountsInChannels: true, allowExternalChannels: true, externalPermissionsEnabled: false, configured: true, connected: false, workspaceName: null, connectedAt: null, canManage: true,
    installUrl: `/api/orgs/${orgId}/channels/slack/install`, openUrl: null,
  });
  const [input, init] = fetch.mock.calls[1]!.arguments;
  assert.equal(String(input), "https://slack.com/api/apps.uninstall");
  assert.equal(init?.method, "POST");
  assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${fixture.access_token}`);
  assert.deepEqual(Object.fromEntries(init?.body as URLSearchParams), { client_id: "local-client", client_secret: "local-secret" });
  assert.deepEqual(await (await orgRequest(DELETE, admin)).json(), status);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal((await events.next()).event, "waka_channel_disconnected");
  await events.none();
});

test("Slack revoking the app reports one disconnect for whoever installed it", async (t) => {
  slackApi(t);
  await finish(await start(), "connected");
  const events = captureProductEvents(t);
  const connection = await slackConnectionForTeam("TPRIMARY");
  assert.ok(connection);
  await removeRevokedSlackConnection(connection);
  await removeRevokedSlackConnection(connection);
  const sent = await events.next();
  assert.deepEqual([sent.event, sent.distinct_id], ["waka_channel_disconnected", admin]);
  assert.deepEqual(ownProperties(sent), { source: "slack", product: "waka", org_id: orgId, channel: "slack" });
  await events.none();
});

test("Slack channel administration requires an authenticated admin, flag and installation", async t => {
  t.mock.property(process, "env", { ...process.env, WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: "off" });
  for (const route of [channels, patchChannels]) {
    assert.equal((await orgRequest(route, "")).status, 401);
    assert.equal((await orgRequest(route, member)).status, 403);
    const hidden = await orgRequest(route, admin);
    assert.equal(hidden.status, 404);
    assert.deepEqual(await hidden.json(), { error: "not_found" });
  }
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  assert.deepEqual(await (await orgRequest(channels, admin)).json(), { error: "slack_not_connected" });
});

test("Slack admin updates validate, normalize and merge paginated joined channels", async t => {
  t.mock.property(process, "env", { ...process.env, WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: orgId });
  const fetch = slackApi(t);
  await finish(await start(), "connected");
  const patch = (body: unknown) => patchChannels(new Request(base, { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ orgId }) });
  const update = { channelId: "CA", allowExternalPrompt: true, threadReplyMode: "preview", newPostsMode: "auto" };
  for (const invalid of [{ channelId: "D1" }, { threadReplyMode: "other" }, { newPostsMode: true }]) {
    assert.equal((await patch({ updates: [{ ...update, ...invalid }] })).status, 400);
  }
  const saved = await patch({ allowExternalChannels: false, updates: [update] });
  const normalized = { defaultModel: null, allowExternalPrompt: true, threadReplyMode: "auto", newPostsMode: "auto" };
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { allowExternalChannels: false, policies: { CA: normalized } });
  assert.equal((await db.query.slackChannelPolicy.findFirst({ where: { organizationId: orgId } }))?.updatedByUserId, admin);
  const status = await (await orgRequest(GET, admin)).json();
  assert.equal(status.allowExternalChannels, false);
  assert.equal(status.externalPermissionsEnabled, true);
  let pages = 0;
  fetch.mock.mockImplementation(async (input: string | URL) => {
    assert.equal(new URL(input).pathname, "/api/conversations.list");
    const joined = { is_member: true, is_ext_shared: true };
    return Response.json({ ok: true, response_metadata: { next_cursor: "repeat" }, channels: ++pages === 1 ? [
      { ...joined, id: "CB", name: "beta" }, { id: "CHIDDEN", is_member: false },
      { id: "CI", is_member: true, name: "aaa" },
    ] : [{ ...joined, id: "CA", name: "alpha", is_private: true }] });
  });
  const response = await orgRequest(channels, admin);
  assert.equal(response.status, 200);
  assert.equal(pages, 2);
  const defaults = { defaultModel: null, allowExternalPrompt: false, threadReplyMode: "preview", newPostsMode: "preview" };
  assert.deepEqual(await response.json(), {
    externalPermissionsEnabled: true, catalog: selectableModels(process.env),
    workspaceName: fixture.team.name, slackTeamId: fixture.team.id, allowExternalChannels: false,
    channels: [
      { id: "CA", name: "alpha", isPrivate: true, isExternal: true, policy: normalized },
      { id: "CB", name: "beta", isPrivate: false, isExternal: true, policy: defaults },
      { id: "CI", name: "aaa", isPrivate: false, isExternal: false, policy: defaults },
    ],
  });
  assert.deepEqual(await (await patch({ updates: [{ channelId: "CA", ...defaults }] })).json(),
    { allowExternalChannels: false, policies: { CA: defaults } });
});

test("joined channel models work independently of external permissions and disappear on disconnect", async t => {
  t.mock.property(process, "env", { ...process.env, WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: "off" });
  slackApi(t);
  await finish(await start(), "connected");
  const patch = (update: object) => patchChannels(new Request(base, { method: "PATCH", body: JSON.stringify({ updates: [update] }) }),
    { params: Promise.resolve({ orgId }) });
  const model = "google/gemini-4-neon";
  assert.equal((await patch({ channelId: "CA", threadReplyMode: "auto" })).status, 404);
  assert.equal((await patch({ channelId: "CA", defaultModel: "other/model" })).status, 400);
  assert.equal((await patch({ channelId: "COTHER", defaultModel: model })).status, 400);
  for (const channelId of ["CA", "CI"]) assert.equal((await patch({ channelId, defaultModel: model })).status, 200);
  const result = await (await orgRequest(channels, admin)).json();
  assert.equal(result.externalPermissionsEnabled, false);
  assert.deepEqual(result.channels.map((c: { policy: { defaultModel: string } }) => c.policy.defaultModel), [model, model]);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  assert.equal((await patch({ channelId: "CI", newPostsMode: "auto" })).status, 400);
  assert.equal((await patch({ channelId: "CA", newPostsMode: "auto" })).status, 200);
  assert.equal((await patch({ channelId: "CA", defaultModel: null })).status, 200);
  const row = await db.query.slackChannelPolicy.findFirst({ where: { organizationId: orgId, slackChannelId: "CA" } });
  assert.deepEqual([row?.newPostsMode, row?.defaultModel], ["auto", null]);
  await orgRequest(DELETE, admin);
  assert.equal(await db.query.slackChannelPolicy.findFirst({ where: { organizationId: orgId } }), undefined);
});
