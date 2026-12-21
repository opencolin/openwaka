import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { db, tables } from "@waka/db";
import { eq } from "drizzle-orm";
import type { DynamicContext } from "eve/instructions";

import { workspacePersonalization } from "../instructions/workspace-personalization";
import managedSkills from "../skills/managed";
import { turnChatAudience } from "./chat-audience";
import { scheduledToolsContext } from "./scheduled-tools-fixture";
import { slackWorkspace } from "./slack-room-fixture";
import { memberAuth } from "./whatsapp-auth";

after(() => db.$client.end());

const { dynamicEvaluate } = createRequire(createRequire(import.meta.url).resolve("eve/tools"))("#dynamic/definition.js");
const skills = dynamicEvaluate(managedSkills);
const instructions = "Use our internal names.\n\nKeep tables short.";
const content = async (ctx: unknown) => (await workspacePersonalization(ctx as DynamicContext))?.content ?? "";

test("internal chats use team conventions and brand files, with no tone override by default", async t => {
  const f = await slackWorkspace(t);
  const web = f.makeContext("CROOM");
  web.session.auth.current = memberAuth("waka-web", f);
  assert.ok((await skills(web))["brand-kit"]);
  assert.match(await content(web), /\/team\/brand\/DESIGN.md/);
  assert.doesNotMatch(await content(web), /warm|workspace_instructions/);
  await db.update(tables.organization).set({ personality: "standard", workspaceInstructions: instructions }).where(eq(tables.organization.id, f.orgId));
  for (const ctx of [web, f.makeContext("DDM"), f.makeContext("CROOM"), (await scheduledToolsContext(f, "web")).ctx,
    (await scheduledToolsContext(f, "CROOM:123.456")).ctx]) {
    const text = await content(ctx);
    assert.doesNotMatch(text, /warm/);
    assert.ok(text.includes("<workspace_instructions>\n" + instructions + "\n</workspace_instructions>"));
    assert.match(text, /safety, privacy, truthfulness and explicit user confirmation/);
    assert.match(text, /\/team\/brand\/assets\//);
  }
  assert.equal(await content((await scheduledToolsContext(f, "web", "personal")).ctx), "");
  assert.equal(await content({ session: { auth: {} } }), "");
});

test("only the warm tone reaches external, guest and unverified rooms, even with Slack Connect team access", async t => {
  const f = await slackWorkspace(t);
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = f.orgId;
  await db.update(tables.organization).set({ personality: "warm", workspaceInstructions: instructions }).where(eq(tables.organization.id, f.orgId));
  const internal = await content(f.makeContext("CROOM"));
  assert.ok(internal.includes(instructions));
  assert.match(internal, /warm/);
  const tone = internal.split("\n")[0];
  const external = f.makeContext("CEXTERNAL");
  const slackTeamId = external.channel.metadata.teamId;
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: f.orgId, slackTeamId, slackChannelId: "CEXTERNAL", allowExternalPrompt: true, threadReplyMode: "auto", newPostsMode: "auto",
  });
  f.room.external = true;
  assert.equal((await turnChatAudience(external as never)).teamAllowed, true);
  assert.equal(await content(external), tone);
  assert.equal((await skills(external))["brand-kit"], undefined);
  assert.equal(await content((await scheduledToolsContext(f, "CEXTERNAL:123.456")).ctx), tone);
  f.room.external = false;
  f.room.guest = true;
  assert.equal(await content(f.makeContext("CGUEST")), tone);
  assert.equal((await skills(f.makeContext("CGUEST")))["brand-kit"], undefined);
  f.room.unavailable = true;
  assert.equal(await content(f.makeContext("CUNKNOWN")), tone);
  await db.update(tables.organization).set({ personality: null }).where(eq(tables.organization.id, f.orgId));
  assert.equal(await content(f.makeContext("CUNKNOWN")), "");
});
