import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { db, tables } from "@waka/db";
import { eq } from "drizzle-orm";

import { inferApprovalLocale } from "../../lib/approval-copy";
import { captureProductEvents } from "../../lib/analytics/capture-fixture";
import { localizeSlackApprovalCard } from "./approval-ux";
import workspaceTools from "../tools/workspace_instructions";
import { scheduledToolsContext } from "./scheduled-tools-fixture";
import { slackWorkspace } from "./slack-room-fixture";
import { memberAuth } from "./whatsapp-auth";

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
const { ContextContainer, contextStorage } = requireEve("#context/container.js");
const tools = dynamicEvaluate(workspaceTools);
after(() => db.$client.end());

test("members can read the defaults but cannot request or execute an update", async t => {
  const f = await slackWorkspace(t);
  await db.update(tables.member).set({ role: "member" }).where(eq(tables.member.id, f.memberId));
  const ctx = f.makeContext("CROOM");
  const { workspace_instructions: read, update_workspace_instructions: update } = await tools(ctx);
  const input = { personality: "warm" };
  const decision = await update.approval.request({ session: ctx.session, toolInput: input });
  assert.equal(decision.type, "denied");
  assert.match(decision.reason, /Only a team admin/);
  await assert.rejects(update.execute(input, { ...ctx, approval: {} }), /Only a team admin/);
  assert.deepEqual(await read.execute({}, ctx), { isAdmin: false, personality: "standard", workspaceInstructions: null, maxLength: 4000 });
});

test("only an approved admin update persists and reports field names without content", async t => {
  const f = await slackWorkspace(t);
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  const ctx = f.makeContext("CROOM");
  ctx.session.auth.current = ctx.session.auth.initiator = memberAuth("waka-web", f);
  const events = captureProductEvents(t);
  const { workspace_instructions: read, update_workspace_instructions: update } = await tools(ctx);
  await contextStorage.run(new ContextContainer(), async () => {
    const input = { personality: "warm", workspaceInstructions: "  Private glossary\r\n\r\nKeep terms.  " };
    const request = (toolInput: unknown) => update.approval.request({ session: ctx.session, callId: "a", toolInput });
    for (const invalid of [{}, { language: "en" }, { workspaceInstructions: "📋".repeat(4001) }]) {
      assert.equal((await request(invalid)).type, "denied");
    }
    for (const [language, expected] of Object.entries({ zh: "标准 → 亲切", de: "Standard → Herzlich", "pt-BR": "Padrão → Acolhedor", en: "Standard → Warm" })) {
      assert.equal(await request({ ...input, language }), "user-approval");
      const text = update.approval.prompt({ callId: "a" });
      assert.ok(text.includes(expected));
      assert.equal(inferApprovalLocale(text + "\n团队", "de"), language);
      assert.ok(text.includes("Private glossary\n\nKeep terms."));
    }
    const principal = ctx.session.auth.current;
    assert.equal(update.approval.response({ request: { principal }, response: { principal: { ...principal, principalId: "other" } } }).status, "rejected");
    assert.equal((await events.next()).event, "waka_approval_action_failed");
    await assert.rejects(update.execute(input, ctx), /approval/);
    assert.equal((await read.execute({}, ctx)).workspaceInstructions, null);
    const approved = { ...ctx, callId: "a", approval: {} };
    assert.ok((await update.execute(input, approved)).ok);
    assert.deepEqual(await read.execute({}, ctx), { isAdmin: true, personality: "warm", workspaceInstructions: "Private glossary\n\nKeep terms.", maxLength: 4000 });
    const saved = [await events.next(), await events.next()];
    assert.ok(saved.every(event => event.event === "waka_preference_changed"));
    assert.deepEqual(saved.map(event => event.properties.setting_class).sort(), ["personality", "workspaceInstructions"]);
    assert.ok(saved.every(event => event.properties.org_id === f.orgId && event.distinct_id === f.userId));
    assert.doesNotMatch(JSON.stringify(saved), /Private glossary|warm/);
    delete process.env.POSTHOG_KEY;
    const clear = { workspaceInstructions: null, language: "en" };
    assert.equal(await request(clear), "user-approval");
    assert.match(update.approval.prompt({ callId: "a" }), /Clear instructions/);
    await update.execute(clear, approved);
    assert.equal((await read.execute({}, ctx)).personality, "warm");
    assert.equal((await read.execute({}, ctx)).workspaceInstructions, null);
    await db.update(tables.member).set({ role: "member" }).where(eq(tables.member.id, f.memberId));
    await assert.rejects(update.execute(input, approved), /Only a team admin/);
    await events.none();
  });
});

test("scheduled runs and rooms with outside or unverified listeners cannot use workspace tools", async t => {
  const f = await slackWorkspace(t);
  assert.equal(await tools((await scheduledToolsContext(f, "web")).ctx), null);
  assert.equal(await tools((await scheduledToolsContext(f, "web", "personal")).ctx), null);
  const ctx = f.makeContext("CROOM");
  const active = await tools(ctx);
  f.room.external = true;
  assert.equal(await tools(f.makeContext("CROOM")), null);
  await assert.rejects(active.workspace_instructions.execute({}, ctx), /verified internal chat/);
  await assert.rejects(active.update_workspace_instructions.execute({ personality: "warm" }, { ...ctx, approval: {} }), /verified internal chat/);
  f.room.external = false;
  f.room.guest = true;
  assert.equal(await tools(f.makeContext("CGUEST")), null);
  f.room.unavailable = true;
  assert.equal(await tools(f.makeContext("CUNKNOWN")), null);
});

test("approval preview shows full initial text, exact line diff beyond 320 chars, rejects no-ops, and chunks long Slack cards", async t => {
  const f = await slackWorkspace(t);
  await db.update(tables.member).set({ role: "admin" }).where(eq(tables.member.id, f.memberId));
  const ctx = f.makeContext("CROOM");
  ctx.session.auth.current = ctx.session.auth.initiator = memberAuth("waka-web", f);
  const { update_workspace_instructions: update } = await tools(ctx);
  await contextStorage.run(new ContextContainer(), async () => {
    const request = (toolInput: unknown) => update.approval.request({ session: ctx.session, callId: "diff", toolInput });
    const approved = { ...ctx, callId: "diff", approval: {} };

    // 1. Initial long text (> 320 chars and > 2,900 chars) is shown in full without truncation.
    const longLines = Array.from({ length: 55 }, (_, idx) => `Rule ${idx + 1}: ${"alpha ".repeat(9)}end-${idx + 1}`);
    const initialText = longLines.join("\n");
    assert.ok(initialText.length > 3100 && initialText.length <= 4000);
    assert.equal(await request({ workspaceInstructions: initialText, language: "en" }), "user-approval");
    const initialPrompt = update.approval.prompt({ callId: "diff" });
    assert.ok(initialPrompt.includes("Rule 1:"), "first line included");
    assert.ok(initialPrompt.includes("Rule 55:") && initialPrompt.includes("end-55"), "tail beyond 320 chars included");
    assert.ok(!initialPrompt.endsWith("…"), "never truncated");

    // Slack structured card splits >2,900-char prompt across multiple plain_text section blocks without losing tail.
    const slackCard = localizeSlackApprovalCard(
      {
        interaction: {
          status: "open",
          call: { name: "update_workspace_instructions" },
          request: { kind: "approval", prompt: initialPrompt },
        },
      },
      {
        controls: {
          text: initialPrompt,
          blocks: [{
            type: "container",
            title: { type: "plain_text", text: initialPrompt },
            child_blocks: [
              { type: "rich_text", elements: [] },
              { type: "actions", elements: [{ type: "button", value: "approve", text: { type: "plain_text", text: "Approve" } }] },
            ],
          }],
        },
      },
      "en",
    );
    const childBlocks = (slackCard.controls.blocks[0] as { child_blocks: Array<{ type: string; text?: { type: string; text: string } }> }).child_blocks;
    const sections = childBlocks.filter(b => b.type === "section");
    assert.ok(sections.length >= 2, "long prompt splits into multiple Slack section blocks");
    assert.ok(sections.every(s => s.text?.type === "plain_text" && Array.from(s.text.text).length <= 2900));
    const combined = sections.map(s => s.text!.text).join("\n");
    assert.ok(combined.includes("Rule 1:") && combined.includes("Rule 55:") && combined.includes("end-55"));

    // Save initial text, then test no-op rejection.
    await update.execute({ workspaceInstructions: initialText }, approved);
    const noop = await request({ workspaceInstructions: initialText, language: "en" });
    assert.equal(noop.type, "denied");
    assert.match(noop.reason, /No changes/);

    // 2. Editing after char 320 (deleting Rule 50 and appending a new tail line) surfaces exact - / + diff lines.
    const editedLines = [
      ...longLines.slice(0, 49),
      ...longLines.slice(50),
      "Start every weekly report with three highlights.",
    ];
    assert.equal(await request({ workspaceInstructions: editedLines.join("\n"), language: "en" }), "user-approval");
    const diffPrompt = update.approval.prompt({ callId: "diff" });
    assert.ok(diffPrompt.includes(`- ${longLines[49]}`), "deleted line beyond char 320 shown with -");
    assert.ok(diffPrompt.includes("+ Start every weekly report with three highlights."), "added tail line shown with +");
    assert.ok(!diffPrompt.includes("Rule 1:"), "unchanged prefix lines omitted from diff");
  });
});
