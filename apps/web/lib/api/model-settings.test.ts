import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db, tables } from "@waka/db";
import { makeTestOrg, makeTestMember, makeTestUser, dropTestOrgs, dropTestUsers } from "@waka/db/testing";
import { eq } from "drizzle-orm";

import { GET, PATCH } from "../../app/api/orgs/[orgId]/model-settings/route";
import { captureProductEvents, ownProperties } from "../analytics/capture-fixture";
import { setSessionResolverForTests } from "../auth/session-user";
import { DEFAULT_FAST_MODEL_ID, DEFAULT_DEEP_MODEL_ID } from "../model-catalog";

after(() => db.$client.end());

test("model settings are tenant-scoped, allowlisted, and writable only by the correct actor", async t => {
  const orgId = await makeTestOrg();
  const otherOrg = await makeTestOrg();
  const admin = await makeTestUser();
  const member = await makeTestUser();
  t.after(async () => {
    setSessionResolverForTests();
    await dropTestOrgs([orgId, otherOrg]);
    await dropTestUsers([member, admin]);
  });
  await makeTestMember(orgId, admin);
  await makeTestMember(orgId, member);
  await makeTestMember(otherOrg, member);
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.userId, admin));
  t.mock.property(process, "env", { ...process.env, WAKA_MODEL: "vendor/custom", WAKA_MODEL_BASE_URL: "",
    WAKA_MODEL_FAST: "vendor/quick", WAKA_MODEL_DEEP: "" });
  const request = (user: string | null, body?: unknown, id = orgId) => {
    setSessionResolverForTests(async () => user);
    return (body ? PATCH : GET)(new Request("https://example.test", body ? { method: "PATCH", body: JSON.stringify(body) } : {}),
      { params: Promise.resolve({ orgId: id }) });
  };
  assert.equal((await request(null)).status, 401);
  assert.equal((await request(admin, undefined, otherOrg)).status, 404);
  const defaults = await (await request(member)).json();
  assert.deepEqual([defaults.isAdmin, defaults.catalog.length, defaults.personalDefaultModel, defaults.effectiveFastModel, defaults.effectiveDeepModel],
    [false, 7, null, "vendor/quick", DEFAULT_DEEP_MODEL_ID]);
  const events = captureProductEvents(t);
  for (const field of ["workspaceDefaultModel", "fastModel", "deepModel"]) {
    assert.equal((await request(member, { [field]: null, personalDefaultModel: DEFAULT_FAST_MODEL_ID })).status, 403);
  }
  for (const bad of [{}, { userId: admin }, { personalDefaultModel: "default" }, { workspaceDefaultModel: "default" },
    { deepModel: "vendor/other" }, { fastModel: "vendor/quick" }, { personalDefaultModel: " anthropic/claude-haiku-5.5" }]) {
    assert.equal((await request(admin, bad)).status, 400);
  }
  await events.none();
  const mine = await (await request(member, { personalDefaultModel: DEFAULT_FAST_MODEL_ID })).json();
  assert.equal(mine.personalDefaultModel, DEFAULT_FAST_MODEL_ID);
  assert.deepEqual(ownProperties(await events.next()), {
    product: "waka", org_id: orgId, source: "web", scope: "member", setting_class: "personalDefaultModel",
  });
  assert.equal((await (await request(member, undefined, otherOrg)).json()).personalDefaultModel, null);
  assert.equal((await (await request(admin)).json()).personalDefaultModel, null);
  assert.equal((await request(member, { personalDefaultModel: DEFAULT_FAST_MODEL_ID }, otherOrg)).status, 200);
  assert.equal((await events.next()).properties.org_id, otherOrg);
  delete process.env.POSTHOG_KEY;
  assert.equal((await request(member, { personalDefaultModel: DEFAULT_FAST_MODEL_ID })).status, 200);
  await events.none();
  const updated = await (await request(admin, {
    personalDefaultModel: DEFAULT_DEEP_MODEL_ID, workspaceDefaultModel: "vendor/custom", fastModel: "default", deepModel: DEFAULT_FAST_MODEL_ID,
  })).json();
  assert.deepEqual([updated.isAdmin, updated.workspaceDefaultModel, updated.effectiveFastModel, updated.effectiveDeepModel],
    [true, "vendor/custom", DEFAULT_DEEP_MODEL_ID, DEFAULT_FAST_MODEL_ID]);
  const current = await (await request(member)).json();
  assert.equal(current.effectiveFastModel, DEFAULT_FAST_MODEL_ID);
  assert.equal((await request(member, { personalDefaultModel: null })).status, 200);
  process.env.WAKA_MODEL_BASE_URL = "https://example.test/v1";
  const single = await (await request(member)).json();
  assert.deepEqual([single.multiModelEnabled, single.catalog, single.effectiveDeepModel], [false, [], "vendor/custom"]);
  assert.equal((await request(admin, { deepModel: "default" })).status, 409);
});
