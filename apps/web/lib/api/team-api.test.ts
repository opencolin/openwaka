import { db, requireRow, tables } from "@waka/db";
import { and, eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { captureProductEvents } from "../analytics/capture-fixture";
import { getAuth, resetAuthForTests } from "../auth/auth";
import { mintSignInCode } from "../auth/sign-in-code";
import { normalizeTeamPatch, TEAM_LOGO_MAX_CHARS } from "../team-settings";
import { readInvitationPreview } from "./invitation-preview";
import {
  disableInviteLink,
  joinWithInviteLink,
  listMemberChatApps,
  listOrgMembers,
  readInviteLink,
  readJoinInfo,
  resetInviteLink,
} from "./team-api";

process.env.BETTER_AUTH_SECRET ||= "local-test-secret-at-least-32-chars";
process.env.BETTER_AUTH_URL ||= "http://localhost:3000";
// Tests create many teams. account-flow.test.ts checks the one-team default (lib/auth/team-limit.ts).
process.env.WAKA_MULTI_TEAM = "1";
resetAuthForTests();

const emails: string[] = [];
const organizationIds: string[] = [];
const LOGO = `data:image/png;base64,${"iVBORw0KGgo".padEnd(400, "A")}`;

after(async () => {
  if (organizationIds.length > 0) await db.delete(tables.organization).where(inArray(tables.organization.id, organizationIds));
  await db.delete(tables.user).where(inArray(tables.user.email, emails));
  await db.$client.end();
});

function cookieHeader(response: Response): string {
  const cookies = response.headers.getSetCookie?.() ?? [];
  const joined = cookies.map((value) => value.split(";")[0]).filter(Boolean).join("; ");
  if (!joined) throw new Error("Expected a session cookie");
  return joined;
}

type Person = { email: string; name: string; headers: Headers; userId: string };

async function signUp(name: string): Promise<Person> {
  const email = `waka.team.${name}.${randomUUID()}@example.com`;
  emails.push(email);
  const response = await (await getAuth()).api.signInEmailOTP({ body: { email, otp: await mintSignInCode(email), name }, asResponse: true });
  assert.equal(response.status, 200);
  const user = await db.query.user.findFirst({ where: { email } }).then(requireRow);
  return { email, name, headers: new Headers({ cookie: cookieHeader(response) }), userId: user.id };
}

async function call(run: () => Promise<Response>): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await run();
  const text = await response.text();
  return { status: response.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

/** Alice creates the team as admin. Bob and Carol are members. */
async function team() {
  const alice = await signUp("alice");
  const bob = await signUp("bob");
  const carol = await signUp("carol");
  const created = await call(async () =>
    (await getAuth()).api.createOrganization({
      body: { name: "Team Org", slug: `team-${randomUUID().slice(0, 8)}` },
      headers: alice.headers,
      asResponse: true,
    }),
  );
  assert.equal(created.status, 200);
  const organizationId = created.body.id as string;
  organizationIds.push(organizationId);
  const bobMemberId = randomUUID();
  const carolMemberId = randomUUID();
  await db.insert(tables.member).values({ id: bobMemberId, organizationId, userId: bob.userId, role: "member" });
  await db.insert(tables.member).values({ id: carolMemberId, organizationId, userId: carol.userId, role: "member" });
  const aliceMember = await db.query.member.findFirst({ where: { organizationId, userId: alice.userId } }).then(requireRow);
  return {
    organizationId,
    alice,
    bob,
    carol,
    aliceMemberId: aliceMember.id,
    bobMemberId,
    carolMemberId,
    admin: { organizationId, userId: alice.userId, role: "admin" },
    member: { organizationId, userId: bob.userId, role: "member" },
  };
}

/** Links a WhatsApp account to this member in this team; without a waUserId only a link code is pending. */
async function linkWhatsapp(memberId: string, waUserId: string | null) {
  await db.insert(tables.whatsappBinding).values(waUserId
      ? { memberId, waUserId, boundAt: new Date(), teamNumber: "15550001111" }
      : { memberId, codeHash: `hash-${randomUUID()}`, codeExpiresAt: new Date(Date.now() + 600_000) });
}

describe("team settings validation", () => {
  it("normalizes workspace preferences, preserving paragraphs and counting Unicode code points", () => {
    for (const personality of [null, "standard", "warm"]) {
      assert.deepEqual(normalizeTeamPatch({ personality }), { ok: true, data: { personality: personality === "warm" ? "warm" : null } });
    }
    for (const personality of ["Warm", "", "other", false, 1]) {
      assert.deepEqual(normalizeTeamPatch({ personality }), { ok: false, error: "personality_invalid" });
    }
    for (const workspaceInstructions of [null, "", "  \n "]) {
      assert.deepEqual(normalizeTeamPatch({ workspaceInstructions }), { ok: true, data: { workspaceInstructions: null } });
    }
    const text = "📋".repeat(4_000);
    assert.deepEqual(normalizeTeamPatch({ workspaceInstructions: " " + text + " " }), { ok: true, data: { workspaceInstructions: text } });
    assert.deepEqual(normalizeTeamPatch({ workspaceInstructions: " a\r\n\r\n  b  c " }), { ok: true, data: { workspaceInstructions: "a\n\n  b  c" } });
    for (const workspaceInstructions of [text + "a", 5, {}]) {
      assert.deepEqual(normalizeTeamPatch({ workspaceInstructions }), { ok: false, error: "workspace_instructions_invalid" });
    }
  });

  it("normalizes names, clears an empty Waka name, and rejects bad languages, logos and names", () => {
    assert.deepEqual(normalizeTeamPatch({ name: "  North \n wind ", wakaName: "  ", replyLanguage: null }), {
      ok: true,
      data: { name: "North wind", wakaName: null, replyLanguage: null },
    });
    assert.deepEqual(normalizeTeamPatch({ wakaName: " Ada ", replyLanguage: "en", logo: LOGO }), {
      ok: true,
      data: { wakaName: "Ada", replyLanguage: "en", logo: LOGO },
    });
    assert.deepEqual(normalizeTeamPatch({ slug: "x" }), { ok: true, data: {} });
    assert.equal(normalizeTeamPatch({ name: "   " }).ok, false);
    assert.equal(normalizeTeamPatch({ name: "x".repeat(65) }).ok, false);
    assert.equal(normalizeTeamPatch({ wakaName: "x".repeat(33) }).ok, false);
    assert.deepEqual(normalizeTeamPatch({ replyLanguage: "pt-BR" }), { ok: true, data: { replyLanguage: "pt-BR" } });
    assert.equal(normalizeTeamPatch({ replyLanguage: "fr" }).ok, false);
    assert.equal(normalizeTeamPatch({ logo: "https://example.com/a.png" }).ok, false);
    assert.equal(normalizeTeamPatch({ logo: "data:image/svg+xml;base64,PHN2Zz4=" }).ok, false);
    assert.equal(normalizeTeamPatch({ logo: `data:image/png;base64,${"A".repeat(TEAM_LOGO_MAX_CHARS)}` }).ok, false);
    assert.deepEqual(normalizeTeamPatch({ logo: null }), { ok: true, data: { logo: null } });
    assert.deepEqual(normalizeTeamPatch({ timeZone: "America/Sao_Paulo" }), { ok: true, data: { timeZone: "America/Sao_Paulo" } });
    assert.deepEqual(normalizeTeamPatch({ timeZone: null }), { ok: true, data: { timeZone: null } });
    for (const timeZone of ["+08:00", "Mars/Olympus", "", 8]) {
      assert.deepEqual(normalizeTeamPatch({ timeZone }), { ok: false, error: "time_zone_invalid" }, String(timeZone));
    }
  });
});

describe("team settings through Better Auth", () => {
  it("lets only admins set and clear workspace preferences and lets members read them", async () => {
    const auth = await getAuth();
    const { organizationId, alice, bob } = await team();
    const update = (headers: Headers, data: Record<string, unknown>) =>
      call(() => auth.api.updateOrganization({ body: { organizationId, data }, headers, asResponse: true }));
    const values = { personality: "warm", workspaceInstructions: "  Our team\r\n\r\nUse bullets. " };
    assert.equal((await update(alice.headers, values)).status, 200);
    assert.equal((await update(bob.headers, { personality: "standard", workspaceInstructions: "" })).status, 403);
    assert.equal((await update(alice.headers, { personality: "other" })).body.code, "PERSONALITY_INVALID");
    assert.equal((await update(alice.headers, { workspaceInstructions: "a".repeat(4001) })).body.code, "WORKSPACE_INSTRUCTIONS_INVALID");
    const full = await call(() => auth.api.getFullOrganization({ query: { organizationId }, headers: bob.headers, asResponse: true }));
    assert.equal(full.body.personality, "warm");
    assert.equal(full.body.workspaceInstructions, "Our team\n\nUse bullets.");
    const reset = await update(alice.headers, { personality: null, workspaceInstructions: null });
    assert.equal(reset.status, 200);
    const saved = await db.query.organization.findFirst({ where: { id: organizationId } }).then(requireRow);
    assert.equal(saved.personality, null);
    assert.equal(saved.workspaceInstructions, null);
  });

  it("lets an admin rename the team and set its avatar, Waka name and reply language; a member cannot", async () => {
    const auth = await getAuth();
    const t = await team();
    const updated = await call(() =>
      auth.api.updateOrganization({
        body: { organizationId: t.organizationId, data: { name: " Renamed  Team ", logo: LOGO, wakaName: "Ada", replyLanguage: "en" } },
        headers: t.alice.headers,
        asResponse: true,
      }),
    );
    assert.equal(updated.status, 200);
    const row = await db.query.organization.findFirst({ where: { id: t.organizationId } }).then(requireRow);
    assert.equal(row.name, "Renamed Team");
    assert.equal(row.logo, LOGO);
    assert.equal(row.wakaName, "Ada");
    assert.equal(row.replyLanguage, "en");

    const bad = await call(() =>
      auth.api.updateOrganization({
        body: { organizationId: t.organizationId, data: { replyLanguage: "fr" } },
        headers: t.alice.headers,
        asResponse: true,
      }),
    );
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, "REPLY_LANGUAGE_INVALID");

    const byMember = await call(() =>
      auth.api.updateOrganization({
        body: { organizationId: t.organizationId, data: { name: "Hijacked" } },
        headers: t.bob.headers,
        asResponse: true,
      }),
    );
    assert.equal(byMember.status, 403);

    // Better Auth neither accepts nor returns inviteToken.
    await resetInviteLink(t.admin);
    const sneaky = await call(() =>
      auth.api.updateOrganization({
        body: { organizationId: t.organizationId, data: { inviteToken: "attacker-chosen-token-123456" } as never },
        headers: t.alice.headers,
        asResponse: true,
      }),
    );
    assert.notEqual((await db.query.organization.findFirst({ where: { id: t.organizationId } }).then(requireRow)).inviteToken, "attacker-chosen-token-123456");
    assert.ok(sneaky.status === 200 || sneaky.status === 400);
    const full = await call(() =>
      auth.api.getFullOrganization({ query: { organizationId: t.organizationId }, headers: t.bob.headers, asResponse: true }),
    );
    assert.equal(full.status, 200);
    assert.equal("inviteToken" in full.body, false);
    assert.equal(full.body.wakaName, "Ada");
    const listed = await call(() => auth.api.listOrganizations({ headers: t.bob.headers, asResponse: true }));
    assert.equal(JSON.stringify(listed.body).includes("inviteToken"), false);
  });

  it("saves the team time zone at creation and lets only an admin change it to a valid IANA name", async () => {
    const auth = await getAuth();
    const creator = await signUp("tz-creator");
    const created = await call(() =>
      auth.api.createOrganization({
        body: { name: "Zoned", slug: `zoned-${randomUUID().slice(0, 8)}`, timeZone: "America/Sao_Paulo" },
        headers: creator.headers,
        asResponse: true,
      }),
    );
    assert.equal(created.status, 200);
    organizationIds.push(created.body.id as string);
    assert.equal((await db.query.organization.findFirst({ where: { id: created.body.id as string } }).then(requireRow)).timeZone, "America/Sao_Paulo");
    const badCreate = await call(() =>
      auth.api.createOrganization({
        body: { name: "Offset", slug: `offset-${randomUUID().slice(0, 8)}`, timeZone: "+08:00" },
        headers: creator.headers,
        asResponse: true,
      }),
    );
    assert.equal(badCreate.status, 400);
    assert.equal(badCreate.body.code, "TIME_ZONE_INVALID");

    const t = await team();
    const update = (headers: Headers, timeZone: unknown) =>
      call(() => auth.api.updateOrganization({ body: { organizationId: t.organizationId, data: { timeZone } as never }, headers, asResponse: true }));
    assert.equal((await update(t.alice.headers, "Europe/Lisbon")).status, 200);
    const bad = await update(t.alice.headers, "Mars/Olympus");
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, "TIME_ZONE_INVALID");
    assert.equal((await update(t.bob.headers, "Asia/Tokyo")).status, 403);
    assert.equal((await db.query.organization.findFirst({ where: { id: t.organizationId } }).then(requireRow)).timeZone, "Europe/Lisbon");
    const full = await call(() =>
      auth.api.getFullOrganization({ query: { organizationId: t.organizationId }, headers: t.bob.headers, asResponse: true }),
    );
    assert.equal(full.body.timeZone, "Europe/Lisbon");
  });

  it("transfers admin by promoting another member and stepping down; the last admin cannot step down", async (context) => {
    const auth = await getAuth();
    const t = await team();
    const product = captureProductEvents(context);
    const lastAdmin = await call(() =>
      auth.api.updateMemberRole({
        body: { organizationId: t.organizationId, memberId: t.aliceMemberId, role: "member" },
        headers: t.alice.headers,
        asResponse: true,
      }),
    );
    assert.notEqual(lastAdmin.status, 200);
    await product.none();
    const promoted = await call(() =>
      auth.api.updateMemberRole({
        body: { organizationId: t.organizationId, memberId: t.bobMemberId, role: "admin" },
        headers: t.alice.headers,
        asResponse: true,
      }),
    );
    assert.equal(promoted.status, 200);
    const promotion = await product.next();
    assert.equal(promotion.event, "waka_membership_changed");
    assert.equal(promotion.distinct_id, t.bob.userId);
    assert.equal(promotion.properties.next_role, "admin");
    const stepped = await call(() =>
      auth.api.updateMemberRole({
        body: { organizationId: t.organizationId, memberId: t.aliceMemberId, role: "member" },
        headers: t.alice.headers,
        asResponse: true,
      }),
    );
    assert.equal(stepped.status, 200);
    assert.equal((await product.next()).properties.prior_role, "admin");
    await product.none();
    assert.equal((await db.query.member.findFirst({ where: { id: t.bobMemberId } }).then(requireRow)).role, "admin");
    assert.equal((await db.query.member.findFirst({ where: { id: t.aliceMemberId } }).then(requireRow)).role, "member");
  });

  it("disables Better Auth's direct organization/delete endpoint so team deletion uses DELETE /api/orgs/[orgId]", async () => {
    const auth = await getAuth();
    const t = await team();
    const direct = await auth.handler(
      new Request("http://localhost:3000/api/auth/organization/delete", {
        method: "POST",
        headers: { ...Object.fromEntries(t.alice.headers.entries()), "content-type": "application/json" },
        body: JSON.stringify({ organizationId: t.organizationId }),
      }),
    );
    assert.equal(direct.status, 404);
    assert.equal(await db.$count(tables.organization, eq(tables.organization.id, t.organizationId)), 1);
  });
});

describe("members' chat apps", () => {
  it("shows each member's iMessage as yes or no only, without the handle, for links through the current line", async (context) => {
    context.mock.property(process, "env", {
      ...process.env,
      LINQ_API_KEY: "key", LINQ_WEBHOOK_SECRET: "whsec_test", LINQ_PHONE_NUMBER: "+15550002222",
      PHOTON_PROJECT_ID: "", PHOTON_API_KEY: "", PHOTON_WEBHOOK_SECRET: "", PHOTON_PHONE_NUMBER: "",
    });
    const t = await team();
    const handle = `+1202${String(Date.now()).slice(-7)}`;
    await db.insert(tables.imessageBinding).values({ memberId: t.aliceMemberId, handle, threadId: `thread-${randomUUID()}`, line: "+15550002222", boundAt: new Date() });
    // A link made through a number the deployment no longer uses connects nothing, as Chat apps shows it.
    await db.insert(tables.imessageBinding).values({ memberId: t.bobMemberId, handle: `${handle}9`, threadId: `thread-${randomUUID()}`, line: "+15550009999", boundAt: new Date() });
    // A code that has not been used yet does not link anything.
    await db.insert(tables.imessageBinding).values({ memberId: t.carolMemberId, codeHash: `hash-${randomUUID()}`, codeExpiresAt: new Date(Date.now() + 600_000) });
    const { members } = await listMemberChatApps(t.member);
    assert.deepEqual(members.filter((row) => row.imessage).map((row) => row.userId), [t.alice.userId]);
    assert.equal(JSON.stringify(members).includes(handle), false);
  });

  it("shows each member's WhatsApp and Telegram as yes or no only, without the number", async (context) => {
    context.mock.property(process, "env", { ...process.env,
      WHATSAPP_PHONE_NUMBER_ID: "100001", WHATSAPP_DISPLAY_NUMBER: "15550001111", WHATSAPP_ACCESS_TOKEN: "test",
      WHATSAPP_APP_SECRET: "test", WHATSAPP_VERIFY_TOKEN: "test",
    });
    const t = await team();
    const number = `5511${Date.now()}`;
    await linkWhatsapp(t.bobMemberId, number);
    // A code that has not been used yet does not link anything.
    await linkWhatsapp(t.carolMemberId, null);
    const telegramUserId = `tg-${randomUUID()}`;
    await db.insert(tables.telegramBinding).values({ memberId: t.carolMemberId, telegramUserId, boundAt: new Date() });
    const { members } = await listMemberChatApps(t.member);
    const byUser = new Map(members.map((row) => [row.userId, row]));
    assert.equal(byUser.get(t.bob.userId)?.whatsapp, true);
    assert.equal(byUser.get(t.carol.userId)?.whatsapp, false);
    assert.equal(byUser.get(t.alice.userId)?.whatsapp, false);
    assert.equal(byUser.get(t.carol.userId)?.telegram, true);
    assert.equal(byUser.get(t.bob.userId)?.telegram, false);
    assert.equal(JSON.stringify(members).includes(number) || JSON.stringify(members).includes(telegramUserId), false);
    assert.deepEqual(Object.keys(members[0] ?? {}).sort(), ["email", "imessage", "memberId", "name", "role", "telegram", "userId", "whatsapp"]);
    assert.deepEqual((await listOrgMembers(t.member)).members.map((row) => row.userId).sort(), [t.alice.userId, t.bob.userId, t.carol.userId].sort());
  });
});

describe("generic invite link", () => {
  it("joins as a member with the current link; reset and disable make old links stop working", async (context) => {
    const t = await team();
    const dave = await signUp("dave");
    assert.deepEqual(await readInviteLink(t.admin), { token: null });
    const { token } = await resetInviteLink(t.admin);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);

    const info = await readJoinInfo(token, dave.userId);
    assert.equal(info.ok && info.organization.id, t.organizationId);
    assert.equal(info.ok && info.member, false);
    // The token allows anonymous access to the team preview. Anonymous callers always get member: false.
    const preview = await readJoinInfo(token, null);
    assert.equal(preview.ok && preview.organization.id, t.organizationId);
    assert.equal(preview.ok && preview.member, false);
    assert.deepEqual(await joinWithInviteLink(token, dave.userId), { ok: true, organizationId: t.organizationId, joined: true });
    const dm = await db.query.member.findFirst({ where: { organizationId: t.organizationId, userId: dave.userId } }).then(requireRow);
    assert.equal(dm.role, "member");
    // Opening the link again as a member makes no changes.
    assert.deepEqual(await joinWithInviteLink(token, dave.userId), { ok: true, organizationId: t.organizationId, joined: false });

    const erin = await signUp("erin");
    const { token: fresh } = await resetInviteLink(t.admin);
    assert.notEqual(fresh, token);
    const product = captureProductEvents(context);
    assert.deepEqual(await joinWithInviteLink(token, erin.userId), { ok: false, status: 404, error: "not_found" });
    const failed = await product.next();
    assert.equal(failed.event, "waka_join_failed");
    assert.equal(failed.properties.reason, "invalid");
    assert.equal(failed.distinct_id, erin.userId);
    assert.ok(!JSON.stringify(failed).includes(token));
    await disableInviteLink(t.admin);
    assert.deepEqual(await joinWithInviteLink(fresh, erin.userId), { ok: false, status: 404, error: "not_found" });
    assert.equal((await product.next()).event, "waka_join_failed");
    assert.deepEqual(await readJoinInfo("short", erin.userId), { ok: false, status: 404, error: "not_found" });
    assert.deepEqual(await readJoinInfo(token, null), { ok: false, status: 404, error: "not_found" });
    await product.none();
    assert.equal(await db.$count(tables.member, and(eq(tables.member.organizationId, t.organizationId), eq(tables.member.userId, erin.userId))), 0);
  });

  it("disables the reusable invite link when a member is removed or leaves, while keeping it on failed attempts", async () => {
    const t = await team();
    const auth = await getAuth();
    const dave = await signUp("dave-remove");
    const erin = await signUp("erin-leave");

    const { token: firstToken } = await resetInviteLink(t.admin);
    assert.deepEqual(await joinWithInviteLink(firstToken, dave.userId), { ok: true, organizationId: t.organizationId, joined: true });
    const daveMember = await db.query.member.findFirst({ where: { organizationId: t.organizationId, userId: dave.userId } }).then(requireRow);

    // Failed attempts (non-admin trying to remove, or sole admin trying to leave) must not clear the link.
    const forbiddenRemove = await auth.api.removeMember({
      body: { memberIdOrEmail: t.aliceMemberId, organizationId: t.organizationId },
      headers: dave.headers,
      asResponse: true,
    });
    assert.notEqual(forbiddenRemove.status, 200);
    assert.deepEqual(await readInviteLink(t.admin), { token: firstToken });

    const soleAdminLeave = await auth.api.leaveOrganization({
      body: { organizationId: t.organizationId },
      headers: t.alice.headers,
      asResponse: true,
    });
    assert.notEqual(soleAdminLeave.status, 200);
    assert.deepEqual(await readInviteLink(t.admin), { token: firstToken });

    // Removing Dave atomically disables the reusable invite link so Dave cannot rejoin with it.
    const removed = await auth.api.removeMember({
      body: { memberIdOrEmail: daveMember.id, organizationId: t.organizationId },
      headers: t.alice.headers,
      asResponse: true,
    });
    assert.equal(removed.status, 200);
    assert.deepEqual(await readInviteLink(t.admin), { token: null });
    assert.deepEqual(await readJoinInfo(firstToken, dave.userId), { ok: false, status: 404, error: "not_found" });
    assert.deepEqual(await joinWithInviteLink(firstToken, dave.userId), { ok: false, status: 404, error: "not_found" });
    assert.equal(await db.$count(tables.member, and(eq(tables.member.organizationId, t.organizationId), eq(tables.member.userId, dave.userId))), 0);

    // Admin re-enables a fresh link; Erin joins and then leaves voluntarily, which also disables the link.
    const { token: secondToken } = await resetInviteLink(t.admin);
    assert.notEqual(secondToken, firstToken);
    assert.deepEqual(await joinWithInviteLink(secondToken, erin.userId), { ok: true, organizationId: t.organizationId, joined: true });

    const left = await auth.api.leaveOrganization({
      body: { organizationId: t.organizationId },
      headers: erin.headers,
      asResponse: true,
    });
    assert.equal(left.status, 200);
    assert.deepEqual(await readInviteLink(t.admin), { token: null });
    assert.deepEqual(await readJoinInfo(secondToken, erin.userId), { ok: false, status: 404, error: "not_found" });
    assert.deepEqual(await joinWithInviteLink(secondToken, erin.userId), { ok: false, status: 404, error: "not_found" });
    assert.equal(await db.$count(tables.member, and(eq(tables.member.organizationId, t.organizationId), eq(tables.member.userId, erin.userId))), 0);

    // HTTP handler path (/api/auth/organization/remove-member) also disables the reusable invite link.
    const frank = await signUp("frank-http");
    const { token: thirdToken } = await resetInviteLink(t.admin);
    assert.deepEqual(await joinWithInviteLink(thirdToken, frank.userId), { ok: true, organizationId: t.organizationId, joined: true });
    const frankMember = await db.query.member.findFirst({ where: { organizationId: t.organizationId, userId: frank.userId } }).then(requireRow);
    const httpHeaders = new Headers(t.alice.headers);
    httpHeaders.set("content-type", "application/json");
    httpHeaders.set("origin", "http://localhost:3000");
    const httpRemoved = await auth.handler(new Request("http://localhost:3000/api/auth/organization/remove-member", {
      method: "POST",
      headers: httpHeaders,
      body: JSON.stringify({ memberIdOrEmail: frankMember.id, organizationId: t.organizationId }),
    }));
    assert.equal(httpRemoved.status, 200);
    assert.deepEqual(await readInviteLink(t.admin), { token: null });
    assert.deepEqual(await joinWithInviteLink(thirdToken, frank.userId), { ok: false, status: 404, error: "not_found" });
  });
});

describe("pending email invitation lifecycle on inviter removal or demotion", () => {
  it("cancels pending invitations issued by a demoted or removed admin and blocks acceptance of stale invitations", async () => {
    const t = await team();
    const auth = await getAuth();
    const inviteeFromDemoted = await signUp("invitee-demoted");
    const inviteeFromRemoved = await signUp("invitee-removed");
    const inviteeForRemovedMember = await signUp("invitee-target");
    const inviteeStale = await signUp("invitee-stale");

    // Promote Bob to admin so he can send admin invitations.
    assert.equal((await call(() => auth.api.updateMemberRole({
      body: { organizationId: t.organizationId, memberId: t.bobMemberId, role: "admin" },
      headers: t.alice.headers,
      asResponse: true,
    }))).status, 200);

    // Bob invites inviteeFromDemoted as admin.
    const inv1 = await call(() => auth.api.createInvitation({
      body: { organizationId: t.organizationId, email: inviteeFromDemoted.email, role: "admin" },
      headers: t.bob.headers,
      asResponse: true,
    }));
    assert.equal(inv1.status, 200);
    const inv1Id = inv1.body.id as string;
    assert.ok(await readInvitationPreview(inv1Id));

    // Demoting Bob to member atomically cancels his pending invitations.
    assert.equal((await call(() => auth.api.updateMemberRole({
      body: { organizationId: t.organizationId, memberId: t.bobMemberId, role: "member" },
      headers: t.alice.headers,
      asResponse: true,
    }))).status, 200);
    assert.equal((await db.query.invitation.findFirst({ where: { id: inv1Id } }).then(requireRow)).status, "canceled");
    assert.equal(await readInvitationPreview(inv1Id), null);
    const accept1 = await call(() => auth.api.acceptInvitation({
      body: { invitationId: inv1Id },
      headers: inviteeFromDemoted.headers,
      asResponse: true,
    }));
    assert.notEqual(accept1.status, 200);
    assert.equal(await db.$count(tables.member, and(eq(tables.member.organizationId, t.organizationId), eq(tables.member.userId, inviteeFromDemoted.userId))), 0);

    // Promote Carol to admin, have her invite inviteeFromRemoved as admin, then remove Carol.
    assert.equal((await call(() => auth.api.updateMemberRole({
      body: { organizationId: t.organizationId, memberId: t.carolMemberId, role: "admin" },
      headers: t.alice.headers,
      asResponse: true,
    }))).status, 200);
    const inv2 = await call(() => auth.api.createInvitation({
      body: { organizationId: t.organizationId, email: inviteeFromRemoved.email, role: "admin" },
      headers: t.carol.headers,
      asResponse: true,
    }));
    assert.equal(inv2.status, 200);
    const inv2Id = inv2.body.id as string;
    assert.equal((await call(() => auth.api.removeMember({
      body: { memberIdOrEmail: t.carolMemberId, organizationId: t.organizationId },
      headers: t.alice.headers,
      asResponse: true,
    }))).status, 200);
    assert.equal((await db.query.invitation.findFirst({ where: { id: inv2Id } }).then(requireRow)).status, "canceled");
    assert.equal(await readInvitationPreview(inv2Id), null);
    assert.notEqual((await call(() => auth.api.acceptInvitation({
      body: { invitationId: inv2Id },
      headers: inviteeFromRemoved.headers,
      asResponse: true,
    }))).status, 200);

    // Removing a member also cancels any pending invitation addressed to that member's email.
    const invToTarget = await call(() => auth.api.createInvitation({
      body: { organizationId: t.organizationId, email: inviteeForRemovedMember.email, role: "admin" },
      headers: t.alice.headers,
      asResponse: true,
    }));
    assert.equal(invToTarget.status, 200);
    const invToTargetId = invToTarget.body.id as string;
    // Member joins via invite link while email invitation is still pending, then gets removed.
    const { token: joinTok } = await resetInviteLink(t.admin);
    assert.equal((await joinWithInviteLink(joinTok, inviteeForRemovedMember.userId)).ok, true);
    const targetMember = await db.query.member.findFirst({
      where: { organizationId: t.organizationId, userId: inviteeForRemovedMember.userId },
    }).then(requireRow);
    assert.equal((await call(() => auth.api.removeMember({
      body: { memberIdOrEmail: targetMember.id, organizationId: t.organizationId },
      headers: t.alice.headers,
      asResponse: true,
    }))).status, 200);
    assert.equal((await db.query.invitation.findFirst({ where: { id: invToTargetId } }).then(requireRow)).status, "canceled");

    // Pre-existing stale pending invitation in DB whose inviter is no longer an admin (e.g. Bob is now member)
    // cannot be previewed or accepted, and acceptance attempt marks it canceled.
    const staleId = randomUUID();
    await db.insert(tables.invitation).values({
      id: staleId,
      organizationId: t.organizationId,
      email: inviteeStale.email,
      role: "admin",
      status: "pending",
      expiresAt: new Date(Date.now() + 86_400_000),
      inviterId: t.bob.userId,
    });
    assert.equal(await readInvitationPreview(staleId), null);
    // Better Auth get-invitation and list-user-invitations also reject/hide stale invitations from demoted inviters.
    const getStale = await call(() => auth.api.getInvitation({
      query: { id: staleId },
      headers: inviteeStale.headers,
      asResponse: true,
    }));
    assert.equal(getStale.status, 400);
    assert.equal(getStale.body.code, "INVITATION_INVALID");
    const listedForStale = await call(() => auth.api.listUserInvitations({
      headers: inviteeStale.headers,
      asResponse: true,
    }));
    assert.equal(listedForStale.status, 200);
    assert.equal(Array.isArray(listedForStale.body) ? listedForStale.body.some((row: { id?: string }) => row.id === staleId) : false, false);
    const acceptStale = await call(() => auth.api.acceptInvitation({
      body: { invitationId: staleId },
      headers: inviteeStale.headers,
      asResponse: true,
    }));
    assert.equal(acceptStale.status, 400);
    assert.equal(acceptStale.body.code, "INVITATION_INVALID");
    assert.equal((await db.query.invitation.findFirst({ where: { id: staleId } }).then(requireRow)).status, "canceled");
    assert.equal(await db.$count(tables.member, and(eq(tables.member.organizationId, t.organizationId), eq(tables.member.userId, inviteeStale.userId))), 0);
  });
});
