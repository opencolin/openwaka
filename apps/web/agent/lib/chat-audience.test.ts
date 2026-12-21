import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { createReminder, db, grantManualCredits, readCreditBalance, LocalDirBlobStore, sandboxSpaceMounts, tables } from "@waka/db";
import type { SandboxRunOptions } from "eve/sandbox";
import { z } from "zod";
import { defineTool } from "eve/tools";
import type { DynamicContext, ToolContext, ToolModelOutputContext } from "eve/tools";

import managedBundle from "../../lib/generated/managed-skills.json";
import { teamMcpConnections } from "../connections/mcp";
import externalSlack from "../instructions/external-slack";
import reminderInstructions from "../instructions/reminders";
import managedSkills from "../skills/managed";
import teamSkills from "../skills/team";
import { aisaTools } from "../tools/aisa";
import { bashTool } from "../tools/bash";
import dynamicConnectors, { connectorTools } from "../tools/connectors";
import dynamicDocs, { deleteDocTool, docTools } from "../tools/docs";
import { reminderTools } from "../tools/reminders";
import searchFiles from "../tools/search_files";
import { fileSender } from "../tools/send_file";
import { runtimeCapabilities } from "./runtime-capabilities";
import { markExternalSlackTurn } from "./slack-external-review";
import { slackWorkspace } from "./slack-room-fixture";
import { memberScope, needsUserApproval, record, requireMember, sameInteractiveRequester } from "./tool-support";
import { chatAudience, requireTeamAudience, turnChatAudience } from "./chat-audience";
import { verifiedSlackAudience } from "./slack-channel-meta";
import { conversationKey } from "./aisa-budget";
import { memoryGrant } from "./memory-scope";
import { conversationMemory } from "./memory-slot";
import { memberAuth } from "./whatsapp-auth";
import { acquireOrRenewLowBalanceLease, recordTurnCharge } from "./turn-credits";
import { eq, sql } from "drizzle-orm";
import { sandboxSpace, SCRATCH_WORKSPACE, withWorkspace, workspaceDirectory } from "./workspace";
import { searchWorkspaceFiles } from "./workspace-search";

const sendFile = fileSender();

const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
const { dynamicEvaluate } = requireEve("#dynamic/definition.js");
after(() => db.$client.end());

test("a shared Slack turn cannot switch to personal connectors after the admin changes mode", async t => {
  const { makeContext, orgId, memberId } = await slackWorkspace(t);
  const connection = await db.query.slackConnection.findFirst({ where: { organizationId: orgId } });
  assert.ok(connection);
  const { auth } = makeContext("CPUBLIC").session;
  const shared = { current: { ...auth.current, issuer: `slack:${connection.id}:${memberId}:USENDER` } };
  assert.equal((await chatAudience(shared)).teamAllowed, true);
  await db.update(tables.slackConnection).set({ allowTeamAccountsInChannels: false }).where(eq(tables.slackConnection.id, connection.id));
  assert.equal((await chatAudience(auth)).personalAccountsOnly, true);
  assert.equal((await chatAudience(shared)).teamAllowed, false);
});

async function assertNoDocDeletion(ctx: DynamicContext) {
  const tools = await dynamicEvaluate(dynamicDocs)(ctx);
  assert.equal(tools?.delete_doc, undefined);
  const tool = deleteDocTool();
  const approval = tool.approval;
  assert.ok(approval && typeof approval === "object");
  const input = { docId: randomUUID() };
  const decision = await approval.request({ ...ctx, toolInput: input } as never);
  assert.equal(typeof decision === "object" && decision.type, "denied");
  await assert.rejects(async () => tool.execute(input, {
    ...ctx, approval: { responder: ctx.session.auth.current },
  } as unknown as ToolContext), /internal team chat|unavailable in this chat|current workspace member/);
}

test("Slack file, skill, MCP and reminder tools enforce the room audience at use time", async t => {
  const { orgId, userId, memberId, directory, makeContext, room } = await slackWorkspace(t);
  const objects = new LocalDirBlobStore(directory).objects();
  await objects.put(orgId + "/team/workspace/shared.txt", Buffer.from("team"));
  await objects.put(orgId + "/member/" + userId + "/workspace/private.txt", Buffer.from("member"));
  await objects.put(orgId + "/team/skills/report/SKILL.md", Buffer.from(
    "---\nname: report\ndescription: Team report\nmetadata:\n  waka-connectors: gmail\n---\nPrepare the report."));
  await db.insert(tables.connection).values({ organizationId: orgId, provider: "gmail", accountLabel: "Private",
    ownerMemberId: memberId, connectedByUserId: userId, connectedAccountId: "ca", providerConfigId: "pc",
    remoteUserId: userId, remoteProjectId: "project", status: "active" });
  const manifest = Buffer.from(managedBundle.docx.files["SKILL.md"], "base64").toString();
  const dependent = manifest.replace(/^---\n/, "---\nmetadata:\n  waka-connectors: gmail\n");
  t.mock.property(managedBundle.docx.files, "SKILL.md", Buffer.from(dependent).toString("base64"));
  const [server] = await db.insert(tables.mcpServer).values({ organizationId: orgId, name: "Reports", url: "https://example.test" }).returning();
  const task = { title: "Team check", instruction: "Check the report", kind: "interval" as const, everyMinutes: 60 };
  const personal = await createReminder({ organizationId: orgId, createdByUserId: userId, visibility: "personal",
    title: "Personal reminder", instruction: "Private", schedule: { kind: "weekly", weekdays: [1], minuteOfDay: 720 }, timeZone: "UTC" });

  for (const channel of ["CPUBLIC", "CPRIVATE", "GGROUP"]) {
    const ctx = makeContext(channel);
    const dyn = ctx as unknown as DynamicContext;
    const tool = { ...ctx, approval: {} } as unknown as ToolContext;
    assert.equal(await workspaceDirectory(ctx as unknown as ToolContext), "/team/workspace");
    const space = await sandboxSpace(ctx.session.auth);
    assert.deepEqual(sandboxSpaceMounts(space), { team: orgId + "/team", member: null, linkedMember: null });
    assert.deepEqual((await searchWorkspaceFiles(objects, space, {})).matches.map(f => f.path), ["/team/workspace/shared.txt"]);
    for (const scope of ["member", "linked-member"] as const) {
      await assert.rejects(searchWorkspaceFiles(objects, space, { scope }), /unavailable/);
      await assert.rejects(async () => sendFile.execute({ path: "/" + scope + "/workspace/private.txt" }, tool), /within the session workspace/);
    }
    const skills = await dynamicEvaluate(teamSkills)(dyn);
    assert.match(skills.report.content, /needs gmail/);
    assert.match((await dynamicEvaluate(managedSkills)(dyn)).docx.content, /needs gmail/);
    assert.ok((await teamMcpConnections(dyn))?.["team-mcp-" + server.id]);
    const reminders = await reminderTools(dyn);
    assert.ok(reminders);
    const scheduleApproval = reminders.schedule_task.approval;
    assert.ok(scheduleApproval && typeof scheduleApproval === "object" && "request" in scheduleApproval && typeof scheduleApproval.request === "function" && typeof scheduleApproval.prompt === "function");
    const soon = new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16).replace("T", " ");
    const onceTask = { title: "Channel follow-up", instruction: "Check the viewing", kind: "once" as const, at: soon };
    const denied = await scheduleApproval.request({ callId: "p", toolName: "schedule_task", toolInput: { ...task, visibility: "personal" }, session: ctx.session } as never);
    assert.equal(typeof denied === "object" && denied.type, "denied");
    assert.match(typeof denied === "object" ? denied.reason ?? "" : "", /direct chat.*org/);
    await assert.rejects(async () => reminders.schedule_task.execute({ ...task, visibility: "personal" }, tool), /direct chat.*org/);
    assert.equal(await scheduleApproval.request({ callId: "o", toolName: "schedule_task", toolInput: onceTask, session: ctx.session } as never), "user-approval");
    assert.match(String(scheduleApproval.prompt({ callId: "o", toolName: "schedule_task", input: onceTask } as never)), /Channel follow-up/);
    await assert.rejects(async () => reminders.schedule_task.execute(onceTask, ctx as unknown as ToolContext), /requires the user's approval/);
    const defaulted = await reminders.schedule_task.execute(task, tool);
    assert.ok("task" in defaulted && defaulted.task.visibility === "org" && defaulted.task.contextMode === "task");
    const result = await reminders.schedule_task.execute({ ...task, visibility: "org" }, tool);
    assert.ok("task" in result && result.task.visibility === "org");
    const list = await reminders.list_scheduled_tasks.execute({}, tool);
    assert.ok("tasks" in list && list.tasks.length && list.tasks.every(row => row.visibility === "org"));
    await assert.rejects(async () => reminders.update_scheduled_task.execute({ id: personal.id, title: "Edit" }, tool), /not found/);
    await assert.rejects(async () => reminders.update_scheduled_task.execute({ id: result.task.id, visibility: "personal" }, tool), /direct chat/);
    const updated = await reminders.update_scheduled_task.execute({ id: result.task.id, title: "Updated" }, tool);
    assert.ok("task" in updated && updated.task.title === "Updated");
  }

  const direct = makeContext("DDIRECT");
  assert.equal(await workspaceDirectory(direct), "/workspace");
  assert.doesNotMatch((await dynamicEvaluate(teamSkills)(direct)).report.content, /needs gmail/);
  assert.doesNotMatch((await dynamicEvaluate(managedSkills)(direct)).docx.content, /needs gmail/);
  assert.equal(sandboxSpaceMounts(await sandboxSpace(direct.session.auth)).member, orgId + "/member/" + userId);
  const internal = makeContext("CPUBLIC") as unknown as DynamicContext;
  const servers = await teamMcpConnections(internal);
  const headers = servers?.["team-mcp-" + server.id]?.headers;
  assert.equal(typeof headers, "function");
  if (typeof headers !== "function") assert.fail("Expected MCP headers callback");
  const reminders = await reminderTools(internal);
  assert.ok(reminders);
  const connectors = connectorTools({ NODE_ENV: "test", OOMOL_PERSONAL_API_KEY: "fixture" })!;
  const docs = docTools();
  for (const flag of ["external", "guest", "unavailable"] as const) {
    room[flag] = true;
    const ctx = makeContext("CPUBLIC");
    const dyn = ctx as unknown as DynamicContext;
    const tool = ctx as unknown as ToolContext;
    assert.equal(await dynamicEvaluate(teamSkills)(dyn), null);
    assert.doesNotMatch((await dynamicEvaluate(managedSkills)(dyn)).docx.content, /needs gmail|gmail authorization/);
    assert.equal(await teamMcpConnections(dyn), null);
    await assert.rejects(async () => headers(tool as unknown as Parameters<typeof headers>[0]), /unavailable/);
    await assert.rejects(sandboxSpace(ctx.session.auth), /unavailable/);
    assert.equal(await workspaceDirectory(ctx), SCRATCH_WORKSPACE);
    for (const root of ["team", "member", "linked-member", "workspace"]) {
      await assert.rejects(async () => sendFile.execute({ path: "/" + root + "/workspace/a" }, tool), /within the session workspace/);
    }
    await assert.rejects(async () => connectors.connector_list_actions.execute({ service: "gmail" }, tool), /Team resources are unavailable/);
    const missingTurn = { ...tool, session: { ...tool.session, id: "" } };
    await assert.rejects(async () => docs.publish_doc.execute({ title: "Team", markdown: "Report" }, missingTurn), /Slack turn is unavailable/);
    await assert.rejects(async () => docs.export_doc_pdf.execute({ doc: "Team" }, tool), /Team resources are unavailable/);
    const capabilities = await runtimeCapabilities(ctx.session.auth, ctx.abortSignal);
    assert.equal(capabilities.accountStatus, "hidden");
    assert.equal(capabilities.memberRole, "hidden");
    for (const field of ["teamAdmins", "chatApps", "connectors", "mcpServers", "skills", "memory"] as const) {
      assert.equal(record(capabilities[field])?.status, "hidden");
    }
    assert.equal(await reminderTools(dyn), null);
    await assert.rejects(async () => reminders.list_scheduled_tasks.execute({}, tool), /unavailable/);
    await assert.rejects(async () => reminders.schedule_task.execute({ ...task, visibility: "org" }, tool), /unavailable/);
    await assert.rejects(async () => reminders.update_scheduled_task.execute({ id: personal.id, title: "Edit" }, tool), /unavailable/);
    room[flag] = false;
  }
});

test("an internal Slack room becoming external unmounts storage and saves complete AIsa and bash results in scratch", async t => {
  const { makeContext, room, orgId } = await slackWorkspace(t);
  Object.assign(process.env, { VERCEL: "1", WAKA_S3_BUCKET_NAME: "test-bucket", WAKA_AWS_REGION: "us-east-1",
    WAKA_AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/test", WAKA_S3_ENDPOINT: "" });
  const calls: SandboxRunOptions[] = [];
  const writes = new Map<string, string>();
  const sandbox = {
    async run(options: SandboxRunOptions) {
      calls.push(options);
      return { exitCode: 0, stdout: "", stderr: "" };
    },
    async writeTextFile({ path, content }: { path: string; content: string }) { writes.set(path, content); },
  };
  const ctx = { ...makeContext("CPUBLIC"), getSandbox: async () => sandbox };
  assert.equal(await workspaceDirectory(ctx), "/team/workspace");
  assert.equal(calls[0].env?.WAKA_TEAM, orgId + "/team");
  const search = await dynamicEvaluate(searchFiles)(ctx);

  room.external = true;
  await assert.rejects(async () => search.execute({}, ctx), /Team resources are unavailable/);
  const tool = aisaTools({ NODE_ENV: "test", AISA_API_KEY: "fixture" }, [], ctx.session)!.aisa_run;
  const result = { ok: true, spentMicros: 0, calls: [{ tool: "search", ok: true as const, costUsd: 0, data: "x".repeat(10_000) }] };
  const outputContext = ctx as unknown as ToolModelOutputContext;
  const summary = record((await tool.toModelOutput!(result, outputContext)).value)!;
  assert.equal(summary.truncated, undefined);
  assert.match(String(summary.path), /^\/tmp\/waka-scratch\/drafts\/aisa\/[\da-f-]+\.json$/);
  assert.equal(writes.get(String(summary.path)), JSON.stringify(result));
  assert.equal(calls.length, 3);
  assert.equal(calls[1].env?.WAKA_TEAM, "");
  assert.match(calls[1].command, /for root in \/team \/member \/linked-member/);
  assert.match(calls[2].command, /install -d -m 700 \/tmp\/waka-scratch/);
  const command = { status: "completed" as const, exitCode: 0, stdout: "line\n".repeat(2000), stderr: "", truncated: false };
  const bash = record((await bashTool(ctx.session).toModelOutput(command, outputContext)).value)!;
  assert.match(String(bash.path), /^\/tmp\/waka-scratch\/drafts\/bash\/[\da-f-]+\.json$/);
  assert.equal(writes.get(String(bash.path)), JSON.stringify(command));
  assert.ok(calls.every(call => !call.env?.AWS_SESSION_TOKEN));
});

test("Slack shows team tools and schedule guidance only to verified audiences", async t => {
  const { makeContext, room } = await slackWorkspace(t);
  process.env.VERCEL = "1";
  for (const channel of ["DDIRECT", "CPUBLIC", "CPRIVATE", "GGROUP"]) {
    const ctx = makeContext(channel);
    assert.deepEqual(Object.keys(await dynamicEvaluate(dynamicDocs)(ctx)), ["publish_doc", "list_docs", "read_doc", "export_doc_pdf", "delete_doc"]);
    assert.ok(await dynamicEvaluate(searchFiles)(ctx));
    const reminderPrompt = await dynamicEvaluate(reminderInstructions)(ctx);
    assert.ok(reminderPrompt);
    if (channel === "DDIRECT") assert.doesNotMatch(reminderPrompt.content, /shared Slack channel/);
    else assert.match(reminderPrompt.content, /shared Slack channel.*org/);
    assert.equal(await dynamicEvaluate(externalSlack)(ctx), null);
  }
  for (const flag of ["external", "guest", "unavailable"] as const) {
    room[flag] = true;
    const ctx = makeContext("CPUBLIC");
    assert.deepEqual(Object.keys(await dynamicEvaluate(dynamicDocs)(ctx)), ["publish_doc"]);
    await assertNoDocDeletion(ctx as unknown as DynamicContext);
    assert.equal(await dynamicEvaluate(searchFiles)(ctx), null);
    assert.equal(await dynamicEvaluate(reminderInstructions)(ctx), null);
    const { content } = await dynamicEvaluate(externalSlack)(ctx);
    assert.match(content, /Skip acknowledgments/);
    assert.match(content, /one final reply/);
    assert.match(content, /publish_doc.*PDF.*send_file/);
    assert.match(content, /public to anyone with the link/);
    const scheduled = makeContext("CPUBLIC");
    Object.assign(scheduled.session.auth.current.attributes, { scheduledOccurrenceId: "occurrence" });
    assert.equal(await dynamicEvaluate(dynamicDocs)(scheduled), null);
    await assert.rejects(async () => docTools().publish_doc.execute({ title: "Report", markdown: "Plan" },
      scheduled as unknown as ToolContext), /Team resources are unavailable/);
    room[flag] = false;
  }
  const web = makeContext("CPUBLIC");
  web.session.auth.current.authenticator = "waka-web";
  assert.equal(await dynamicEvaluate(externalSlack)(web), null);
  assert.ok((await dynamicEvaluate(dynamicDocs)(web)).delete_doc);
  const attrs = web.session.auth.current.attributes;
  Object.assign(attrs, { scheduledOccurrenceId: "scheduled" });
  await assertNoDocDeletion(web as unknown as DynamicContext);
  Reflect.deleteProperty(attrs, "scheduledOccurrenceId");
  Object.assign(attrs, { memberId: randomUUID() });
  await assertNoDocDeletion(web as unknown as DynamicContext);
});

test("a recovered Slack audience lookup does not expose Doc exports or workspace search mid-review", async t => {
  const { makeContext, orgId, userId } = await slackWorkspace(t);
  process.env.VERCEL = "1";
  const ctx = makeContext("CPUBLIC");
  const docs = await dynamicEvaluate(dynamicDocs)(ctx);
  const search = await dynamicEvaluate(searchFiles)(ctx);
  await markExternalSlackTurn(orgId, ctx.session.id, ctx.turn.id, userId);
  assert.deepEqual(Object.keys(await dynamicEvaluate(dynamicDocs)(ctx)), ["publish_doc"]);
  assert.equal(await dynamicEvaluate(searchFiles)(ctx), null);
  await assertNoDocDeletion(ctx as unknown as DynamicContext);
  await assert.rejects(docs.export_doc_pdf.execute({ doc: "Team" }, ctx), /Team resources are unavailable/);
  await assert.rejects(search.execute({}, ctx), /Team resources are unavailable/);
});

test("Slack stages scratch files, uploads internal files, rejects escaping symlinks and rechecks the room after reading", async t => {
  const { SlackAdapter } = await import("@chat-adapter/slack");
  const { makeContext, room, directory } = await slackWorkspace(t);
  process.env.SLACK_SIGNING_SECRET = randomUUID();
  const root = await realpath(directory);
  const scratch = join(root, SCRATCH_WORKSPACE);
  await mkdir(scratch, { recursive: true });
  await writeFile(join(scratch, "report.txt"), "Generated report");
  await mkdir(join(root, "team/workspace"), { recursive: true });
  await writeFile(join(root, "team/workspace/report.txt"), "Team report");
  await symlink("../../team/workspace/report.txt", join(scratch, "link.txt"));
  const post = t.mock.method(SlackAdapter.prototype, "postMessage", async () => ({}));
  let changeAudience = false;
  const sandbox = {
    async run({ command }: SandboxRunOptions) {
      const file = command.match(/realpath -e -- '([^']+)'$/)?.[1];
      const stdout = file ? (await realpath(join(root, file))).slice(root.length) + "\n" : "";
      return { exitCode: 0, stdout, stderr: "" };
    },
    readFile: t.mock.fn(async ({ path }: { path: string }) => {
      const data = await readFile(join(root, path));
      if (changeAudience) room.external = !room.external;
      return new Response(data).body;
    }),
  };
  const tool = { ...makeContext("CPUBLIC"), getSandbox: async () => sandbox } as unknown as ToolContext;
  room.external = true;
  assert.equal(record(await sendFile.execute({ path: "report.txt" }, tool))?.sent, "report.txt");
  assert.equal(post.mock.callCount(), 0);
  const staged = await db.query.chatStateCache.findFirst({ where: { cacheKey: JSON.stringify([tool.session.id, tool.session.turn.id]) } });
  assert.ok(staged?.expiresAt);
  const [ref] = JSON.parse(staged.value);
  assert.equal(ref.filename, "report.txt");
  assert.equal(Buffer.from((await new LocalDirBlobStore(directory).get(ref.key))!).toString(), "Generated report");
  await assert.rejects(async () => sendFile.execute({ path: "link.txt" }, tool), /within the session workspace/);
  assert.equal(sandbox.readFile.mock.callCount(), 1);
  room.external = false;
  await sendFile.execute({ path: "report.txt" }, tool);
  assert.deepEqual(post.mock.calls[0].arguments[1], {
    markdown: "", files: [{ filename: "report.txt", data: Buffer.from("Team report"), mimeType: "text/plain" }],
  });
  changeAudience = true;
  for (const external of [false, true]) {
    room.external = external;
    await assert.rejects(async () => sendFile.execute({ path: "report.txt" }, tool), /Slack audience changed before file delivery/);
  }
  assert.equal(post.mock.callCount(), 1);
});

test("send_file only raises the 25 MiB limit for an authenticated Slack chat", async t => {
  const { SlackAdapter } = await import("@chat-adapter/slack");
  const { makeContext, orgId, memberId, userId } = await slackWorkspace(t);
  process.env.SLACK_SIGNING_SECRET = randomUUID();
  const post = t.mock.method(SlackAdapter.prototype, "postMessage", async () => ({}));
  const chunk = Buffer.alloc(1024 * 1024, "x");
  const send = async (channel: "web" | "slack", mb: number) => {
    const ctx = makeContext("CPUBLIC");
    if (channel === "web") {
      const current = memberAuth("waka-web", { orgId, memberId, userId });
      ctx.session.auth = { current, initiator: current };
    }
    const path = channel === "slack" ? "/team/workspace/report.csv" : "/workspace/report.csv";
    const sandbox = {
      run: async () => ({ exitCode: 0, stdout: path, stderr: "" }),
      readFile: async () => new ReadableStream({
        start(controller) {
          for (let i = 0; i < mb; i++) controller.enqueue(chunk);
          controller.enqueue(Buffer.from("\n"));
          controller.close();
        },
      }),
    };
    return sendFile.execute({ path }, { ...ctx, getSandbox: async () => sandbox } as unknown as ToolContext);
  };
  await assert.rejects(send("web", 25), /25 MB limit/);
  await assert.rejects(send("slack", 100), /100 MB limit/);
  assert.equal(post.mock.callCount(), 0);
  await send("slack", 25);
  assert.equal(post.mock.callCount(), 1);
  const message = post.mock.calls[0].arguments[1];
  assert.ok(message && typeof message === "object" && "files" in message && message.files?.length);
  const { data } = message.files[0];
  assert.ok(Buffer.isBuffer(data) && data.length === 25 * chunk.length + 1);
});

test("a generated file finishes before duplicate send calls share one readable attachment", async t => {
  const { SlackAdapter } = await import("@chat-adapter/slack");
  const { makeContext } = await slackWorkspace(t);
  process.env.SLACK_SIGNING_SECRET = randomUUID();
  const post = t.mock.method(SlackAdapter.prototype, "postMessage", async () => ({}));
  const file = "/team/workspace/outputs/report.json";
  let bytes = "";
  let started!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const producer = withWorkspace(defineTool({
    description: "Create a report.",
    inputSchema: z.object({}),
    async execute() {
      bytes = '{"total":';
      started();
      await new Promise(resolve => setTimeout(resolve, 500));
      bytes += "12}";
      return { status: "completed", exitCode: 0 };
    },
  }), input => input);
  const sandbox = {
    async run({ command }: SandboxRunOptions) {
      if (!command.includes("realpath")) return { exitCode: 0, stdout: "", stderr: "" };
      const found = command.endsWith("'" + file + "'");
      return { exitCode: found ? 0 : 1, stdout: found ? file + "\n" : "", stderr: "" };
    },
    readFile: async () => new Response(bytes).body,
  };
  const ctx = { ...makeContext("CPUBLIC"), getSandbox: async () => sandbox } as unknown as ToolContext;
  const generation = (async () => {
    const result = await producer.execute({}, { ...ctx, toolName: "bash" });
    assert.ok(result && Symbol.asyncIterator in result);
    for await (const output of result) assert.equal(output.exitCode, 0);
  })();
  await writing;
  const step = fileSender();
  const send = (path: string) => step.execute({ path }, ctx);
  await Promise.all([generation, send("outputs/report.json"), send(file)]);
  await send(file);
  const message = post.mock.calls[0].arguments[1];
  assert.ok(message && typeof message === "object" && "files" in message && message.files?.length);
  const { data } = message.files[0];
  assert.ok(Buffer.isBuffer(data));
  assert.deepEqual(JSON.parse(data.toString()), { total: 12 });
  assert.equal(post.mock.callCount(), 1);
  await assert.rejects(async () => send("wrong/report.json"), /existing file/);
  await assert.rejects(async () => send("/member/workspace/outputs/report.json"), /within the session workspace/);
  assert.equal(post.mock.callCount(), 1);
  bytes = '{"total":25}';
  await send(file);
  assert.equal(post.mock.callCount(), 2);

  bytes = '{"total":30}';
  post.mock.mockImplementation(async () => { throw new Error("Connection closed before acknowledgment"); });
  await assert.rejects(async () => send(file), /before acknowledgment/);
  await assert.rejects(async () => send(file), /before acknowledgment/);
  assert.equal(post.mock.callCount(), 3);
});

test("verified external participants use team capabilities and host credits without personal access", async t => {
  const { orgId, room, makeContext, userId, memberId } = await slackWorkspace(t);
  const ctx = makeContext("CPUBLIC");
  const { teamId } = ctx.channel.metadata;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  room.external = true;
  const [policy] = await db.insert(tables.slackChannelPolicy).values({
    organizationId: orgId, slackTeamId: teamId, slackChannelId: "CPUBLIC", allowExternalPrompt: true, threadReplyMode: "auto",
  }).returning();
  const identity = { orgId, userId: null, memberId: null };
  const principal = memberAuth("waka-slack", identity, {
    slackTeamId: teamId, slackThreadId: "CPUBLIC:123.456", slackUserId: "UVISITOR", slackExternalSender: "true",
  });
  const auth = ctx.session.auth = { current: principal, initiator: principal };
  assert.deepEqual(memberScope(auth), identity);
  assert.deepEqual(await requireMember(auth), identity);
  assert.equal(await requireTeamAudience(auth), "external");
  assert.deepEqual(sandboxSpaceMounts(await sandboxSpace(auth)), { team: orgId + "/team", member: null, linkedMember: null });
  assert.equal(needsUserApproval(auth), "user-approval");
  assert.ok(sameInteractiveRequester(principal, principal));
  const budgetKey = conversationKey(ctx.session);
  assert.ok(budgetKey);
  assert.notEqual(budgetKey, conversationKey({ id: ctx.session.id, auth: { current: {
    ...principal, attributes: { ...principal.attributes, slackUserId: "UOTHER" },
  } } }));
  for (const key of ["slackUserId", "slackTeamId", "slackThreadId", "orgId"]) {
    assert.equal(sameInteractiveRequester(principal, { ...principal, attributes: { ...principal.attributes, [key]: "other" } }), false);
  }
  const dyn = ctx as unknown as DynamicContext;
  const reminders = await reminderTools(dyn);
  assert.ok(reminders);
  const approved = { ...ctx, approval: {} } as unknown as ToolContext;
  const task = { title: "Digest", instruction: "Check news", kind: "interval" as const, everyMinutes: 60 };
  await assert.rejects(async () => reminders.schedule_task.execute({ ...task, visibility: "personal" }, approved), /direct chat/);
  await assert.rejects(async () => reminders.schedule_task.execute(task, approved), /DM preview/);
  await db.update(tables.slackChannelPolicy).set({ newPostsMode: "auto" }).where(eq(tables.slackChannelPolicy.id, policy.id));
  const created = await reminders.schedule_task.execute(task, approved);
  assert.ok("task" in created && created.task.visibility === "org" && created.task.creator === null);
  const id = created.task.id;
  const other = makeContext("COTHER");
  await db.insert(tables.slackChannelPolicy).values({ organizationId: orgId, slackTeamId: teamId,
    slackChannelId: "COTHER", allowExternalPrompt: true, threadReplyMode: "auto", newPostsMode: "auto" });
  const otherPrincipal = memberAuth("waka-slack", identity, {
    slackTeamId: teamId, slackThreadId: "COTHER:123.456", slackUserId: "UVISITOR", slackExternalSender: "true",
  });
  other.session.auth = { current: otherPrincipal, initiator: otherPrincipal };
  const otherTool = { ...other, approval: {} } as unknown as ToolContext;
  const otherList = await reminders.list_scheduled_tasks.execute({}, otherTool);
  assert.ok("tasks" in otherList && otherList.tasks.length === 0 && otherList.timeZone === "UTC");
  await assert.rejects(async () => reminders.update_scheduled_task.execute({ id, status: "paused" }, otherTool), /not found/);
  await assert.rejects(async () => reminders.cancel_scheduled_task.execute({ id }, otherTool), /not found/);
  const list = await reminders.list_scheduled_tasks.execute({}, approved);
  assert.ok("tasks" in list && list.tasks.some(row => row.id === id));
  await assert.rejects(async () => reminders.update_scheduled_task.execute({ id, visibility: "personal" }, approved), /direct chat/);
  await reminders.update_scheduled_task.execute({ id, instruction: "Check updates" }, approved);
  await reminders.update_scheduled_task.execute({ id, status: "paused" }, approved);
  await reminders.cancel_scheduled_task.execute({ id }, approved);
  assert.equal((await db.query.reminder.findFirst({ where: { id } }))?.status, "cancelled");
  const instructions = (await dynamicEvaluate(externalSlack)(dyn)).content;
  assert.match(instructions, /directly in this thread/);
  assert.match(instructions, /shared Slack channel/);
  const docs = await dynamicEvaluate(dynamicDocs)(dyn);
  assert.ok(docs.publish_doc);
  await assertNoDocDeletion(dyn);
  await assertNoDocDeletion(makeContext("CPUBLIC") as unknown as DynamicContext);
  assert.deepEqual((await docs.list_docs.execute({}, ctx)).items, []);
  const connectors = connectorTools({ NODE_ENV: "test", OOMOL_PERSONAL_API_KEY: "fixture" })!;
  await db.insert(tables.connection).values({ organizationId: orgId, provider: "gmail", accountLabel: "Private",
    ownerMemberId: memberId, connectedByUserId: userId, connectedAccountId: "ca", providerConfigId: "pc",
    remoteUserId: userId, remoteProjectId: "project", status: "active" });
  const tool = ctx as unknown as ToolContext;
  await assert.rejects(async () => connectors.connector_execute_action.execute({ scope: "personal", actionId: "gmail.get", input: {} }, tool), /direct chat/);
  const grant = (slot: "organization" | "personal" | "channel") => memoryGrant(slot, auth, ctx.abortSignal);
  assert.deepEqual(await grant("organization"), { scope: [orgId], writable: true });
  assert.deepEqual(await grant("channel"), { scope: [orgId, "slack", teamId, "CPUBLIC"], writable: true });
  assert.equal(await grant("personal"), undefined);
  await grantManualCredits(orgId, BigInt(10));
  const turn = { turnId: ctx.turn.id, sessionId: ctx.session.id };
  await recordTurnCharge({ auth, ...turn, chargeId: "model:one", costMicrosUsd: 10, markup: "1" }, async () => true);
  assert.equal(await readCreditBalance(orgId), BigInt(0));
  assert.equal((await acquireOrRenewLowBalanceLease({ orgId, ...turn })).status, "exhausted");
  room.external = false;
  assert.equal((await chatAudience(auth)).audience, "unknown");
  await assert.rejects(requireMember(auth), /no longer available/);
  room.external = true;
  await db.update(tables.slackChannelPolicy).set({ allowExternalPrompt: false }).where(eq(tables.slackChannelPolicy.id, policy.id));
  await assert.rejects(requireMember(auth), /no longer available/);
  assert.equal(await memoryGrant("organization", auth, ctx.abortSignal, true), undefined);
  await db.update(tables.slackChannelPolicy).set({ threadReplyMode: "preview" }).where(eq(tables.slackChannelPolicy.id, policy.id));
  const internal = makeContext("CPUBLIC");
  await markExternalSlackTurn(orgId, internal.session.id, internal.turn.id, userId);
  const preview = (await dynamicEvaluate(externalSlack)(internal)).content;
  assert.match(preview, /reviews it and any files in a DM/);
  assert.doesNotMatch(preview, /workspace search are unavailable/);
  assert.ok((await dynamicEvaluate(dynamicDocs)(internal)).list_docs);
  await assertNoDocDeletion(internal as unknown as DynamicContext);
  assert.equal((await memoryGrant("organization", internal.session.auth, internal.abortSignal))?.writable, true);
});

test("Slack dynamic definitions share one directory lookup across distinct ctx.turn objects, memoize across steps, and keep live checks fresh", async t => {
  const { makeContext, room } = await slackWorkspace(t);

  const counts = { "conversations.info": 0, "conversations.members": 0, "users.list": 0 };
  const baseFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const op = url.pathname.split("/").at(-1) as keyof typeof counts;
    if (url.hostname === "slack.com" && op in counts) counts[op] += 1;
    return baseFetch(input, init);
  });

  // Simulate Eve calling multiple defineDynamic modules concurrently with fresh ctx.turn
  // and cloned principal objects that share the same turn.id.
  const base = makeContext("CPUBLIC");
  const sharedTurnId = base.turn.id;
  const durableMemos = new Map<string, Map<string, unknown>>();
  const freshEvalCtx = (slot: string) => {
    const slotMemo = durableMemos.get(slot) ?? new Map<string, unknown>();
    durableMemos.set(slot, slotMemo);
    const clonedPrincipal = structuredClone(base.session.auth.current);
    const turn = { id: sharedTurnId };
    return {
      ...base,
      session: { ...base.session, auth: { current: clonedPrincipal, initiator: clonedPrincipal }, turn },
      turn,
      memo: async <T,>(key: unknown, read: () => Promise<T>): Promise<T> => {
        const k = JSON.stringify(key);
        if (slotMemo.has(k)) return slotMemo.get(k) as T;
        const value = await read();
        slotMemo.set(k, value);
        return value;
      },
    } as unknown as DynamicContext;
  };

  const step1 = await Promise.all([
    dynamicEvaluate(dynamicDocs)(freshEvalCtx("docs")),
    dynamicEvaluate(reminderInstructions)(freshEvalCtx("reminder-instr")),
    dynamicEvaluate(externalSlack)(freshEvalCtx("external-slack")),
    dynamicEvaluate(managedSkills)(freshEvalCtx("managed-skills")),
    dynamicEvaluate(teamSkills)(freshEvalCtx("team-skills")),
    teamMcpConnections(freshEvalCtx("mcp")),
    reminderTools(freshEvalCtx("reminders")),
  ]);
  assert.deepEqual(Object.keys(step1[0]), ["publish_doc", "list_docs", "read_doc", "export_doc_pdf", "delete_doc"]);
  assert.ok(step1[1]);
  assert.equal(step1[2], null);
  assert.deepEqual(counts, { "conversations.info": 1, "conversations.members": 1, "users.list": 1 });

  // Step 2 in the same turn (even with a new turn object and if Slack were later rate-limited):
  // durable ctx.memo returns the exact same audience with zero extra Slack API calls.
  room.unavailable = true;
  const step2Docs = await dynamicEvaluate(dynamicDocs)(freshEvalCtx("docs"));
  assert.deepEqual(Object.keys(step2Docs), ["publish_doc", "list_docs", "read_doc", "export_doc_pdf", "delete_doc"]);
  assert.deepEqual(counts, { "conversations.info": 1, "conversations.members": 1, "users.list": 1 });

  // Live security checks (readScope omitted) never reuse turn cache and immediately see the room change.
  const liveAfterUnavailable = await chatAudience(base.session.auth);
  assert.equal(liveAfterUnavailable.audience, "unknown");
  assert.equal(liveAfterUnavailable.teamAllowed, false);
  assert.equal(counts["conversations.info"], 2);

  // A new turn (new turn.id) also re-verifies immediately.
  room.unavailable = false;
  room.guest = true;
  const nextTurnCtx = makeContext("CPUBLIC") as unknown as DynamicContext;
  const nextTurnAudience = await turnChatAudience(nextTurnCtx);
  assert.equal(nextTurnAudience.audience, "unknown");
  assert.equal(nextTurnAudience.teamAllowed, false);
  assert.equal(counts["users.list"], 2);
});

test("verifiedSlackAudience logs sanitized warnings when Slack rate-limits users.list or conversations.members", async t => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (message: unknown) => { warnings.push(String(message)); });
  let mode: "members_429" | "users_429" | "throw" = "users_429";
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const op = new URL(input instanceof Request ? input.url : input).pathname.split("/").at(-1);
    if (mode === "throw") throw new Error("socket hang up");
    if (op === "conversations.members") {
      if (mode === "members_429") return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
      return Response.json({ ok: true, members: ["UBOT", "ULISTENER"] });
    }
    if (op === "users.list") {
      return Response.json({ ok: false, error: "ratelimited" });
    }
    throw new Error("Unexpected Slack op: " + op);
  });

  const signal = new AbortController().signal;
  assert.equal(await verifiedSlackAudience("public", "xoxb-secret", "T1", "C1", ["UBOT"], signal), "unknown");
  mode = "members_429";
  assert.equal(await verifiedSlackAudience("public", "xoxb-secret", "T1", "C1", ["UBOT"], signal), "unknown");
  mode = "throw";
  assert.equal(await verifiedSlackAudience("public", "xoxb-secret", "T1", "C1", ["UBOT"], signal), "unknown");

  assert.deepEqual(warnings, [
    "Slack audience verification unavailable (users.list: ratelimited)",
    "Slack audience verification unavailable (conversations.members: ratelimited)",
    "Slack audience verification unavailable (request_failed)",
  ]);
  assert.ok(warnings.every(w => !w.includes("xoxb-secret") && !w.includes("C1")));
});

test("Slack memory slots share one lookup per step, avoid Slack calls in provider.tools() on step 2+, and keep writes fail-closed", async t => {
  const { makeContext, room, orgId, memberId } = await slackWorkspace(t);
  t.after(async () => {
    await db.execute(sql`DELETE FROM chat_state_cache WHERE key_prefix = 'memory-org-writable'`);
  });

  const counts = { "conversations.info": 0, "conversations.members": 0, "users.list": 0 };
  const baseFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const op = url.pathname.split("/").at(-1) as keyof typeof counts;
    if (url.hostname === "slack.com" && op in counts) counts[op] += 1;
    return baseFetch(input, init);
  });

  const orgMemory = conversationMemory("organization", "Organization facts");
  const channelMemory = conversationMemory("channel", "Channel notes");

  // Step 1 on a public channel: multiple memory slots with cloned principals share one Slack lookup.
  const pubBase = makeContext("CPUBLIC");
  const teamId = pubBase.channel.metadata.teamId;
  const pubSession = (signal: AbortSignal) => {
    const cloned = structuredClone(pubBase.session.auth.current);
    return {
      session: { id: pubBase.session.id, auth: { current: cloned, initiator: cloned } },
      channel: { kind: "channel:slack" as const, ...pubBase.channel },
      abortSignal: signal,
    };
  };
  const step1Signal = new AbortController().signal;
  const [orgScope, channelScope] = await Promise.all([
    orgMemory.scope(pubSession(step1Signal)),
    channelMemory.scope(pubSession(step1Signal)),
  ]);
  assert.deepEqual(orgScope, [orgId]);
  assert.deepEqual(channelScope, [orgId, "slack", teamId, "CPUBLIC"]);
  assert.deepEqual(counts, { "conversations.info": 1, "conversations.members": 1, "users.list": 1 });

  // Step 2+: even with brand-new AbortSignals and Slack rate-limited (room.unavailable = true),
  // provider.tools() makes zero Slack API calls and keeps tool definitions stable.
  room.unavailable = true;
  const step2OrgTools = await orgMemory.provider.tools({
    ...pubSession(new AbortController().signal),
    memory: { slot: "organization", scope: { key: randomUUID(), namespace: "test", value: orgScope } },
  });
  const step2ChannelTools = await channelMemory.provider.tools({
    ...pubSession(new AbortController().signal),
    memory: { slot: "channel", scope: { key: randomUUID(), namespace: "test", value: channelScope } },
  });
  assert.ok(step2OrgTools?.save_memory);
  assert.ok(step2ChannelTools?.save_memory);
  assert.deepEqual(counts, { "conversations.info": 1, "conversations.members": 1, "users.list": 1 });

  // Actual mutation still runs live fail-closed memoryGrant(..., fresh = true) and rejects when Slack is unavailable.
  await assert.rejects(
    () => step2OrgTools.save_memory.execute({ text: "fact" }, { abortSignal: new AbortController().signal } as ToolContext),
    /permission.*expired/,
  );
  assert.ok(counts["conversations.info"] > 1);

  // Private channel: organization memory stays read-only on step 2+ with zero extra Slack calls.
  room.unavailable = false;
  const privBase = makeContext("CPRIVATE");
  const privSession = (signal: AbortSignal) => {
    const cloned = structuredClone(privBase.session.auth.current);
    return {
      session: { id: privBase.session.id, auth: { current: cloned, initiator: cloned } },
      channel: { kind: "channel:slack" as const, ...privBase.channel },
      abortSignal: signal,
    };
  };
  const privSignal = new AbortController().signal;
  const [privOrgScope, privChanScope] = await Promise.all([
    orgMemory.scope(privSession(privSignal)),
    channelMemory.scope(privSession(privSignal)),
  ]);
  assert.deepEqual(privOrgScope, [orgId]);
  assert.deepEqual(privChanScope, [orgId, "slack", teamId, "CPRIVATE"]);
  const afterPrivScope = { ...counts };

  room.unavailable = true;
  const privOrgTools = await orgMemory.provider.tools({
    ...privSession(new AbortController().signal),
    memory: { slot: "organization", scope: { key: randomUUID(), namespace: "test", value: privOrgScope } },
  });
  const privChanTools = await channelMemory.provider.tools({
    ...privSession(new AbortController().signal),
    memory: { slot: "channel", scope: { key: randomUUID(), namespace: "test", value: privChanScope } },
  });
  assert.equal(privOrgTools, null);
  assert.ok(privChanTools?.save_memory);
  assert.deepEqual(counts, afterPrivScope);

  // External-shared G... channel with Slack Connect policy keeps organization writable on step 2+ with zero Slack calls.
  room.unavailable = false;
  room.external = true;
  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: orgId, slackTeamId: teamId, slackChannelId: "GGROUP", allowExternalPrompt: true, threadReplyMode: "auto",
  });
  const extGroupBase = makeContext("GGROUP");
  const extGroupSession = (signal: AbortSignal) => {
    const cloned = structuredClone(extGroupBase.session.auth.current);
    return {
      session: { id: extGroupBase.session.id, auth: { current: cloned, initiator: cloned } },
      channel: { kind: "channel:slack" as const, ...extGroupBase.channel },
      abortSignal: signal,
    };
  };
  const extGroupOrgScope = await orgMemory.scope(extGroupSession(new AbortController().signal));
  assert.deepEqual(extGroupOrgScope, [orgId]);
  const afterExtGroupScope = { ...counts };
  room.unavailable = true;
  const extGroupOrgTools = await orgMemory.provider.tools({
    ...extGroupSession(new AbortController().signal),
    memory: { slot: "organization", scope: { key: randomUUID(), namespace: "test", value: extGroupOrgScope } },
  });
  assert.ok(extGroupOrgTools?.save_memory);
  assert.deepEqual(counts, afterExtGroupScope);
  room.external = false;

  // Channel memory writes also re-verify membership live and reject once the member leaves.
  await db.delete(tables.member).where(eq(tables.member.id, memberId));
  await assert.rejects(
    () => step2ChannelTools.save_memory.execute({ text: "note" }, { abortSignal: new AbortController().signal } as ToolContext),
    /permission.*expired/,
  );
});

test("concurrent AbortSignal and turn-scoped callers coalesce into one Slack lookup and isolate caller aborts", async t => {
  const { makeContext } = await slackWorkspace(t);
  const ctx = makeContext("CPUBLIC");
  let releaseInfo!: () => void;
  const infoBlocked = new Promise<void>(resolve => { releaseInfo = resolve; });
  let infoCalls = 0;
  const baseFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "slack.com" && url.pathname.endsWith("/conversations.info")) {
      infoCalls += 1;
      await infoBlocked;
    }
    return baseFetch(input, init);
  });

  const ac1 = new AbortController();
  const ac2 = new AbortController();
  const clonedAuth = () => {
    const current = structuredClone(ctx.session.auth.current);
    return { current, initiator: current };
  };
  const p1 = chatAudience(clonedAuth(), ac1.signal);
  const p2 = chatAudience(clonedAuth(), ac2.signal);
  const p3 = chatAudience(clonedAuth(), { id: "turn-coalesce" });
  ac1.abort();
  await assert.rejects(p1, { name: "AbortError" });
  releaseInfo();
  const [res2, res3] = await Promise.all([p2, p3]);
  assert.equal(res2.audience, "public");
  assert.equal(res2.teamAllowed, true);
  assert.equal(res3.audience, "public");
  assert.equal(res3.teamAllowed, true);
  assert.equal(infoCalls, 1);
});

test("enabled Slack Connect external channels require explicit External opt-in for connectors and custom MCP servers", async t => {
  const { orgId, userId, memberId, directory, makeContext, room } = await slackWorkspace(t);
  const objects = new LocalDirBlobStore(directory).objects();
  await objects.put(orgId + "/team/skills/report/SKILL.md", Buffer.from(
    "---\nname: report\ndescription: Team report\nmetadata:\n  waka-connectors: gmail\n---\nPrepare the report."));

  const prevFlag = process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS;
  const prevKey = process.env.OOMOL_PERSONAL_API_KEY;
  const prevProjKey = process.env.OOMOL_PROJECT_API_KEY;
  const prevProjId = process.env.OOMOL_PROJECT_ID;
  const prevBaseUrl = process.env.OOMOL_CONNECTOR_BASE_URL;
  t.after(() => {
    if (prevFlag === undefined) delete process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS;
    else process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = prevFlag;
    if (prevKey === undefined) delete process.env.OOMOL_PERSONAL_API_KEY;
    else process.env.OOMOL_PERSONAL_API_KEY = prevKey;
    if (prevProjKey === undefined) delete process.env.OOMOL_PROJECT_API_KEY;
    else process.env.OOMOL_PROJECT_API_KEY = prevProjKey;
    if (prevProjId === undefined) delete process.env.OOMOL_PROJECT_ID;
    else process.env.OOMOL_PROJECT_ID = prevProjId;
    if (prevBaseUrl === undefined) delete process.env.OOMOL_CONNECTOR_BASE_URL;
    else process.env.OOMOL_CONNECTOR_BASE_URL = prevBaseUrl;
  });

  process.env.WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS = orgId;
  process.env.OOMOL_PERSONAL_API_KEY = "fixture";
  process.env.OOMOL_PROJECT_API_KEY = "project-key";
  process.env.OOMOL_PROJECT_ID = "project-id";
  process.env.OOMOL_CONNECTOR_BASE_URL = "https://connector.example.test";
  room.external = true;

  const baseFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "connector.example.test") {
      if (url.pathname.includes("/mcp")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { params?: { name?: string; arguments?: Record<string, unknown> } };
        const name = body.params?.name;
        const args = body.params?.arguments ?? {};
        const shopifyAction = { actionId: "shopify.list_orders", service: "shopify", operationType: "read" };
        const gmailAction = { actionId: "gmail.list_messages", service: "gmail", operationType: "read" };
        const structuredContent = name === "connector_get_action"
          ? { action: args.actionId === "gmail.list_messages" ? gmailAction : shopifyAction }
          : name === "connector_list_actions"
            ? { actions: args.service === "gmail" ? [gmailAction] : [shopifyAction] }
            : { actions: [shopifyAction, gmailAction] };
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent } }), {
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ orders: [{ id: "ord_1" }] }), {
        headers: { "content-type": "application/json" },
      });
    }
    return baseFetch(input, init);
  });

  const memberCtx = makeContext("CPUBLIC");
  const { teamId } = memberCtx.channel.metadata;
  await db.insert(tables.slackChannelPolicy).values({
    organizationId: orgId, slackTeamId: teamId, slackChannelId: "CPUBLIC", allowExternalPrompt: true, threadReplyMode: "auto",
  });

  const [internalGmail] = await db.insert(tables.connection).values({
    organizationId: orgId, provider: "gmail", accountLabel: "Internal Gmail",
    ownerMemberId: null, connectedByUserId: userId, connectedAccountId: "ca_gmail", providerConfigId: "pc_gmail",
    remoteUserId: orgId, remoteProjectId: "project-id", status: "active", allowExternalChannels: false,
  }).returning();
  const [partnerShopify] = await db.insert(tables.connection).values({
    organizationId: orgId, provider: "shopify", accountLabel: "Partner Store",
    ownerMemberId: null, connectedByUserId: userId, connectedAccountId: "ca_shop", providerConfigId: "pc_shop",
    remoteUserId: orgId, remoteProjectId: "project-id", status: "active", allowExternalChannels: false,
  }).returning();
  await db.insert(tables.connection).values({
    organizationId: orgId, provider: "shopify", accountLabel: "My Personal Store",
    ownerMemberId: memberId, connectedByUserId: userId, connectedAccountId: "ca_personal", providerConfigId: "pc_shop",
    remoteUserId: memberId, remoteProjectId: "project-id", status: "active", allowExternalChannels: false,
  });

  const [internalMcp] = await db.insert(tables.mcpServer).values({
    organizationId: orgId, name: "Internal MCP", url: "https://internal.example.test/mcp", enabled: true, allowExternalChannels: false, createdByUserId: userId,
  }).returning();
  const [partnerMcp] = await db.insert(tables.mcpServer).values({
    organizationId: orgId, name: "Partner MCP", url: "https://partner.example.test/mcp", enabled: true, allowExternalChannels: false, createdByUserId: userId,
  }).returning();

  const makeExternalVisitorCtx = () => {
    const c = makeContext("CPUBLIC");
    const principal = memberAuth("waka-slack", { orgId, userId: null, memberId: null }, {
      slackTeamId: teamId, slackThreadId: "CPUBLIC:123.456", slackUserId: "UVISITOR", slackExternalSender: "true",
    });
    c.session.auth = { current: principal, initiator: principal };
    return c;
  };

  // 1. Default OFF: neither internal members nor external participants see connector tools or MCP connections.
  for (const ctx of [makeContext("CPUBLIC"), makeExternalVisitorCtx()]) {
    const dyn = ctx as unknown as DynamicContext;
    assert.equal(await dynamicEvaluate(dynamicConnectors)(dyn), null);
    assert.equal(await teamMcpConnections(dyn as never), null);

    const skills = await dynamicEvaluate(teamSkills)(dyn);
    assert.match(skills.report.content, /not enabled for external Slack channels/);
    assert.doesNotMatch(skills.report.content, /connector_connect/);

    const rawTools = connectorTools(process.env)!;
    const toolCtx = ctx as unknown as ToolContext;
    assert.deepEqual(await rawTools.connector_search_actions.execute({ q: "orders" }, toolCtx), { actions: [] });
    await assert.rejects(async () => rawTools.connector_list_actions.execute({ service: "shopify" }, toolCtx), /enabled for external Slack channels/);
    await assert.rejects(async () => rawTools.connector_get_action.execute({ actionId: "shopify.list_orders" }, toolCtx), /enabled for external Slack channels/);
    await assert.rejects(async () => rawTools.connector_execute_action.execute({ actionId: "shopify.list_orders", input: {} }, toolCtx), /enabled for external Slack channels/);
    await assert.rejects(async () => rawTools.connector_connect.execute({ service: "shopify" }, toolCtx), /unavailable in external Slack channels/);
    const disconnectApproval = rawTools.connector_disconnect?.approval;
    assert.ok(disconnectApproval && typeof disconnectApproval === "object" && "request" in disconnectApproval && typeof disconnectApproval.request === "function");
    const disconnectDecision = await disconnectApproval.request({
      toolInput: { service: "shopify", account: "Partner Store", scope: "team" },
      session: ctx.session,
      abortSignal: ctx.abortSignal,
    } as never);
    assert.deepEqual(disconnectDecision, { type: "denied", reason: "Disconnecting accounts is unavailable in external Slack channels." });
  }

  // 2. Opt-in ON for Partner Store & Partner MCP only.
  await db.update(tables.connection).set({ allowExternalChannels: true }).where(eq(tables.connection.id, partnerShopify.id));
  await db.update(tables.mcpServer).set({ allowExternalChannels: true }).where(eq(tables.mcpServer.id, partnerMcp.id));

  for (const ctx of [makeContext("CPUBLIC"), makeExternalVisitorCtx()]) {
    const dyn = ctx as unknown as DynamicContext;
    const assembled = await dynamicEvaluate(dynamicConnectors)(dyn);
    assert.ok(assembled);
    assert.ok(assembled.connector_execute_action);
    assert.equal("connector_connect" in assembled, false);
    assert.equal("connector_disconnect" in assembled, false);

    const toolCtx = ctx as unknown as ToolContext;
    const search = await assembled.connector_search_actions.execute({ q: "list" }, toolCtx);
    assert.deepEqual(search.actions.map((item: { service: string }) => item.service), ["shopify"]);
    assert.deepEqual(search.actions[0].accounts.map((acc: { name: string }) => acc.name), ["Partner Store"]);

    const executed = await assembled.connector_execute_action.execute({ actionId: "shopify.list_orders", input: {} }, toolCtx);
    assert.equal(executed.ok, true);
    assert.equal(executed.account, "Partner Store");

    await assert.rejects(() => assembled.connector_list_actions.execute({ service: "gmail" }, toolCtx), /enabled for external Slack channels/);
    await assert.rejects(() => assembled.connector_execute_action.execute({ actionId: "gmail.list_messages", input: {} }, toolCtx), /enabled for external Slack channels/);

    const mcpConns = await teamMcpConnections(dyn as never);
    assert.ok(mcpConns);
    assert.deepEqual(Object.keys(mcpConns), [`team-mcp-${partnerMcp.id}`]);
    assert.equal(`team-mcp-${internalMcp.id}` in mcpConns, false);
    const partnerHeaders = mcpConns[`team-mcp-${partnerMcp.id}`].headers;
    assert.ok(typeof partnerHeaders === "function");
    const liveHeaders = await partnerHeaders({ session: ctx.session } as never);
    assert.ok(liveHeaders);
  }

  // 3. Live mid-turn revocation: turning External OFF blocks assembled MCP & connector calls immediately.
  const assembledBeforeRevoke = await teamMcpConnections(makeContext("CPUBLIC") as unknown as never);
  assert.ok(assembledBeforeRevoke);
  await db.update(tables.mcpServer).set({ allowExternalChannels: false }).where(eq(tables.mcpServer.id, partnerMcp.id));
  const revokeHeaders = assembledBeforeRevoke[`team-mcp-${partnerMcp.id}`].headers;
  assert.ok(typeof revokeHeaders === "function");
  await assert.rejects(
    async () => revokeHeaders({ session: makeContext("CPUBLIC").session } as never),
    /unavailable/,
  );

  // 4. Turning OFF workspace-wide "Team accounts in Slack channels" disables external-enabled team connectors
  //    in external channels and NEVER falls back to an internal member's personal account.
  assert.equal(internalGmail.allowExternalChannels, false);
  await db.update(tables.slackConnection).set({ allowTeamAccountsInChannels: false }).where(eq(tables.slackConnection.organizationId, orgId));
  const memberCtxDisabled = makeContext("CPUBLIC");
  assert.equal(await dynamicEvaluate(dynamicConnectors)(memberCtxDisabled as unknown as DynamicContext), null);
  const rawTools = connectorTools(process.env)!;
  await assert.rejects(
    async () => rawTools.connector_execute_action.execute({ actionId: "shopify.list_orders", input: {} }, memberCtxDisabled as unknown as ToolContext),
    /Team accounts are disabled in Slack channels/,
  );
  await assert.rejects(
    async () => rawTools.connector_execute_action.execute({ actionId: "shopify.list_orders", scope: "personal", input: {} }, memberCtxDisabled as unknown as ToolContext),
    /Team accounts are disabled in Slack channels/,
  );
});
