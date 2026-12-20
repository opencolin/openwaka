import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { db, sandboxSpaceMounts, sandboxSpacePolicy } from "@waka/db";
import type { SandboxRunOptions } from "eve/sandbox";
import { defineTool, type ToolContext } from "eve/tools";
import { z } from "zod";

import { captureEvents } from "../../lib/event-log-fixture";
import selectSandbox, { environment, prepareWorkspaceSandbox } from "../sandbox";
import { ensureWorkspaceMounts, mountWorkspace, sandboxSpace, SCRATCH_WORKSPACE, withWorkspace, workspaceDirectory, workspacePath } from "./workspace";

const member = {
  authenticator: "waka-web", principalType: "user", principalId: "alice",
  attributes: { orgId: "org1", userId: "alice", memberId: "member1", linkedUserId: "bob" },
};
const config = { bucket: "test-bucket", region: "us-east-1" };

test("installed Eve Vercel bindings start Bash without login or startup files", () => {
  const eve = createRequire(createRequire(import.meta.url).resolve("eve/tools"));
  for (const name of ["vercel", "vercel-base-runtime"]) {
    const source = readFileSync(eve.resolve(`#sandbox/runtime/bindings/${name}.js`), "utf8");
    assert.doesNotMatch(source, /["'`](?:-l|-lc|--login)["'`]/);
    assert.match(source, /--noprofile["'`],\s*["'`]--norc["'`],\s*["'`]-c/);
  }
});

test("mounts use the bound organization, the member and an optional read-only linked space", async () => {
  const space = await sandboxSpace({ current: member, initiator: member });
  assert.deepEqual(sandboxSpaceMounts(space), { team: "org1/team", member: "org1/member/alice", linkedMember: "org1/member/bob" });
  const policy = JSON.parse(sandboxSpacePolicy({ bucket: config.bucket, space }));
  const writes = policy.Statement.filter((statement: { Effect: string; Action: string[] }) =>
    statement.Effect === "Allow" && statement.Action.includes("s3:PutObject"));
  assert.deepEqual(writes.map((statement: { Resource: string[] }) => statement.Resource), [
    ["arn:aws:s3:::test-bucket/org1/team/*", "arn:aws:s3:::test-bucket/org1/member/alice/*"],
  ]);
  assert.ok(policy.Statement.some((statement: { Action: string[]; Resource: string[] }) =>
    statement.Action.length === 1 && statement.Action[0] === "s3:GetObject" &&
    statement.Resource.includes("arn:aws:s3:::test-bucket/org1/member/bob/*")));
  assert.doesNotMatch(JSON.stringify(policy), /org2/);
  await assert.rejects(sandboxSpace({ current: { ...member, attributes: { ...member.attributes, orgId: "org2" } }, initiator: member }), /identity changed/);
  const team = { ...member, attributes: { orgId: "org2" } };
  assert.deepEqual(sandboxSpaceMounts(await sandboxSpace({ current: team, initiator: team })), { team: "org2/team", member: null, linkedMember: null });
});

test("prepares s3fs without credentials and remounts on resume or a role change", async () => {
  const calls: SandboxRunOptions[] = [];
  let mountedSkills: string | undefined;
  let minted = 0;
  const sandbox = {
    async run(options: SandboxRunOptions) {
      calls.push(options);
      if (options.env?.AWS_SESSION_TOKEN) mountedSkills = options.env.WAKA_SKILLS;
      const exitCode = (mountedSkills && mountedSkills === options.env?.WAKA_SKILLS) || options.command.includes("apt-get install") ? 0 : 1;
      return { exitCode, stdout: "", stderr: "" };
    },
  };
  const mounts = sandboxSpaceMounts(await sandboxSpace({ current: member, initiator: member }));
  const mount = (teamSkillsWritable = false) => ensureWorkspaceMounts(sandbox, { ...mounts, teamSkillsWritable }, config, async () => {
    minted++;
    return { accessKeyId: "test-key", secretAccessKey: "test-secret", sessionToken: "test-token", expiration: new Date(Date.now() + 3_600_000) };
  });

  await prepareWorkspaceSandbox(sandbox);
  assert.match(calls[0]!.command, /apt-get install .*s3fs/);
  await mount();
  await mount();
  mountedSkills = undefined;
  await mount();
  await mount(true);
  await mount(false);
  assert.equal(minted, 4);
  assert.deepEqual(calls.map((call) => Boolean(call.env?.AWS_SESSION_TOKEN)), [false, false, true, false, false, true, false, true, false, true]);
  assert.deepEqual(calls.slice(1).map((call) => call.env?.WAKA_SKILLS), ["ro", "ro", "ro", "ro", "ro", "rw", "rw", "ro", "ro"]);
  assert.match(calls[1]!.command, /\$WAKA_TEAM:\$WAKA_MEMBER:\$WAKA_LINKED:\$WAKA_SKILLS/);
  assert.match(calls[2]!.command, /printf "%s" "\$WAKA_TEAM:\$WAKA_MEMBER:\$WAKA_LINKED:\$WAKA_SKILLS" > \/run\/waka-workspace\/prefixes/);
  assert.equal(calls[2]?.env?.WAKA_LINKED, "org1/member/bob");
  for (const call of calls.slice(1)) {
    assert.equal(call.env?.BASH_ENV, "");
    assert.equal(call.env?.ENV, "");
    if (call.env?.AWS_SESSION_TOKEN) {
      assert.match(call.command, /^exec sudo -n -E bash --noprofile --norc -c /);
    }
  }
  const remount = calls[2]!.command;
  assert.match(remount, /test "\$1\/exe" -ef \/usr\/bin\/s3fs && grep -Fzxq -- "\$2" "\$1\/cmdline"/);
  assert.match(remount, /for signal in TERM KILL; do\s+serves_mount "\$1" "\$2" \|\| return 0\s+kill -"\$signal"/);
  assert.match(remount, /stop_s3fs "\$proc" "\$root"[\s\S]+umount "\$root" 2>\/dev\/null \|\| umount -l "\$root"[\s\S]+s3fs "\$WAKA_BUCKET/);
  assert.match(calls[2]!.command, /\/linked-member ,ro/);
  assert.ok(calls.slice(1).every((call) => !call.command.includes("apt-get")));
  assert.doesNotMatch(calls.map((call) => call.command).join("\n"), /test-secret|test-token/);
});

test("a missing or expired session credential prevents the mount command", async () => {
  let calls = 0;
  await assert.rejects(ensureWorkspaceMounts({
    async run() {
      calls++;
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  }, { team: "org1/team", member: null, linkedMember: null }, config, async () => {
    return { accessKeyId: "test-key", secretAccessKey: "test-secret" };
  }), /S3 credentials are unavailable/);
  assert.equal(calls, 1);
});

test("workspace path resolution preserves Eve attachment and skill paths", () => {
  const attachment = "/tmp/waka-slack-files/FLOCAL/chart.png";
  for (const directory of [SCRATCH_WORKSPACE, "/team/workspace", "/member/workspace", "/workspace"]) {
    assert.equal(workspacePath(attachment, directory), attachment);
  }
  assert.equal(workspacePath("outputs/a.txt", "/member/workspace"), "/member/workspace/outputs/a.txt");
  assert.equal(workspacePath("outputs/a.txt", "/team/workspace"), "/team/workspace/outputs/a.txt");
  assert.equal(workspacePath("/workspace/.eve/attachments/a/b.txt", "/member/workspace"), "/workspace/.eve/attachments/a/b.txt");
  assert.equal(workspacePath("$HOME/.agents/skills/a/SKILL.md", "/member/workspace"), "$HOME/.agents/skills/a/SKILL.md");
});

test("home aliases reject parent components before sandbox expansion", () => {
  for (const directory of ["/workspace", "/team/workspace", "/member/workspace"]) {
    for (const home of ["~", "$HOME"]) {
      assert.throws(() => workspacePath(home + "/drafts/../notes", directory), /workspace is unavailable/);
      assert.equal(workspacePath(home + "/drafts/..notes", directory), home + "/drafts/..notes");
    }
    assert.equal(workspacePath("drafts/../notes", directory), directory + "/notes");
  }
});

test("scratch paths resolve drafts and managed skills but exclude every stored space", () => {
  assert.equal(workspacePath("drafts/report.py", SCRATCH_WORKSPACE), "/tmp/waka-scratch/drafts/report.py");
  for (const path of ["/workspace/.eve/skills/docx/reference.md", "$HOME/.agents/skills/xlsx/SKILL.md", "$EVE_SKILLS_DIR/pdf/forms.md"]) {
    assert.equal(workspacePath(path, SCRATCH_WORKSPACE), path);
  }
  for (const root of ["team", "member", "linked-member"]) {
    for (const path of ["/" + root, "/" + root + "/file", "../../" + root, "~/../../" + root, "$HOME/../../" + root]) {
      assert.throws(() => workspacePath(path, SCRATCH_WORKSPACE), /workspace is unavailable/);
    }
  }
});

test("unverified Slack sessions require the original live member and successful teardown before scratch access", async t => {
  t.mock.property(process, "env", { ...process.env, VERCEL: "1", WAKA_S3_BUCKET_NAME: "", S3_BUCKET_NAME: "", WAKA_AWS_ROLE_ARN: "" });
  const current = { ...member, authenticator: "waka-slack" };
  const auth = { current, initiator: current };
  let active = true;
  t.mock.method(db.query.member, "findFirst", async () => active ? { id: member.attributes.memberId } : undefined);
  const calls: SandboxRunOptions[] = [];
  let fail = "";
  const sandbox = { async run(options: SandboxRunOptions) {
    calls.push(options);
    return { exitCode: fail && options.command.includes(fail) ? 1 : 0, stdout: "", stderr: "" };
  } };
  const ctx = { session: { auth }, getSandbox: async () => sandbox, abortSignal: new AbortController().signal };
  for (const key of ["orgId", "userId", "memberId"]) {
    auth.initiator = { ...current, attributes: { ...current.attributes, [key]: "changed" } };
    await assert.rejects(workspaceDirectory(ctx), /identity changed/);
  }
  auth.initiator = current;
  active = false;
  await assert.rejects(workspaceDirectory(ctx), /current workspace member is required/);
  assert.equal(calls.length, 0);

  active = true;
  assert.equal(await workspaceDirectory(ctx), "/tmp/waka-scratch");
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.signal === ctx.abortSignal));
  const [unmount, prepare] = calls;
  assert.deepEqual(unmount.env, { BASH_ENV: "", ENV: "", WAKA_TEAM: "", WAKA_MEMBER: "", WAKA_LINKED: "", WAKA_SKILLS: "" });
  assert.match(unmount.command, /^exec sudo -n -E bash --noprofile --norc -c /);
  assert.match(unmount.command, /exec 9>\/run\/waka-workspace\/lock\nflock 9\nrm -f \/run\/waka-workspace\/refresh/);
  assert.match(unmount.command, /for root in \/team \/member \/linked-member; do[\s\S]+stop_s3fs "\$proc" "\$root"[\s\S]+umount "\$root"[\s\S]+> \/run\/waka-workspace\/prefixes/);
  assert.doesNotMatch(unmount.command, /WAKA_BUCKET|AWS_|mount_prefix/);
  assert.match(prepare.command, /install -d -m 700 \/tmp\/waka-scratch/);
  assert.doesNotMatch(prepare.command, /sudo/);
  fail = "flock";
  await assert.rejects(workspaceDirectory(ctx), /Could not unmount/);
  assert.equal(calls.length, 3);
  fail = "install -d -m 700";
  await assert.rejects(workspaceDirectory(ctx), /prepare the scratch workspace/);

  process.env.VERCEL = "";
  calls.length = 0;
  fail = "";
  assert.equal(await workspaceDirectory(ctx), "/tmp/waka-scratch");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].command, "if test -e /team/workspace; then sudo -n rm -rf /team/workspace; fi");
  assert.match(calls[1].command, /install -d -m 700 \/tmp\/waka-scratch/);
  fail = "rm -rf /team/workspace";
  await assert.rejects(workspaceDirectory(ctx), /clean up the team workspace/);
});

test("a mounted workspace requires the original member on every call", async (t) => {
  t.mock.property(process, "env", {
    ...process.env, VERCEL: "1", WAKA_S3_BUCKET_NAME: config.bucket, WAKA_AWS_REGION: config.region,
    WAKA_AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/test", WAKA_S3_ENDPOINT: "",
  });
  let row: { id: string; role: string } | undefined = { id: member.attributes.memberId, role: "admin" };
  t.mock.method(db.query.member, "findFirst", async () => row);
  const run = t.mock.fn(async (options: SandboxRunOptions) => {
    assert.equal(options.env?.AWS_SESSION_TOKEN, undefined);
    return { exitCode: 0, stdout: "", stderr: "" };
  });
  const ctx = { session: { auth: { current: member, initiator: member } }, getSandbox: t.mock.fn(async () => ({ run })) };

  assert.equal(await workspaceDirectory(ctx), "/member/workspace");
  assert.equal(run.mock.calls[0]?.arguments[0].env?.WAKA_SKILLS, "rw");
  row.role = "member";
  assert.equal(await workspaceDirectory(ctx), "/member/workspace");
  assert.equal(run.mock.calls[1]?.arguments[0].env?.WAKA_SKILLS, "ro");

  row = undefined;
  await assert.rejects(workspaceDirectory(ctx), /current workspace member is required/);
  row = { id: "replacement", role: "admin" };
  await assert.rejects(workspaceDirectory(ctx), /current workspace member is required/);
  assert.equal(ctx.getSandbox.mock.callCount(), 2);
});

test("guards writes to team skills in the local workspace", async (t) => {
  const vercel = process.env.VERCEL;
  delete process.env.VERCEL;
  t.after(() => {
    if (vercel !== undefined) process.env.VERCEL = vercel;
  });
  let role = "member";
  const originalFindMember = db.query.member.findFirst;
  const findMember = t.mock.fn(async () => ({ role }));
  Object.assign(db.query.member, { findFirst: findMember });
  t.after(() => { db.query.member.findFirst = originalFindMember; });
  const paths: string[] = [];
  const tool = withWorkspace(defineTool({
    description: "Write a test path.",
    inputSchema: z.object({ path: z.string() }),
    execute({ path }) { paths.push(path); },
  }), (input, directory) => ({ path: workspacePath(input.path, directory) }), (input) => [input.path]);
  const run = async (path: string, current: NonNullable<ToolContext["session"]["auth"]["current"]> = member) => {
    const ctx = { session: { auth: { current } } } as ToolContext;
    const result = await tool.execute({ path }, ctx);
    assert.ok(result);
    for await (const value of result) assert.equal(value, undefined);
  };

  const refusal = { message: "Only an admin can change team skills. Tell the user to ask an admin, or offer to save it in their private files under /member instead." };
  await assert.rejects(run("/team/skills"), refusal);
  await assert.rejects(run("/team/workspace/../skills/report/SKILL.md"), refusal);
  assert.deepEqual(paths, []);
  assert.deepEqual(findMember.mock.calls[0]?.arguments, [{
    where: { id: "member1", organizationId: "org1", userId: "alice" },
    columns: { role: true },
  }]);
  assert.equal(findMember.mock.callCount(), 2);

  await run("/team/skills/../x");
  await run("/team/skills-draft/a");
  await run("/member/workspace/drafts/report/SKILL.md");
  assert.deepEqual(paths, ["/team/x", "/team/skills-draft/a", "/member/workspace/drafts/report/SKILL.md"]);
  assert.equal(findMember.mock.callCount(), 2);

  role = "admin";
  await run("/team/skills/report/SKILL.md");
  assert.equal(paths[3], "/team/skills/report/SKILL.md");
  assert.equal(findMember.mock.callCount(), 3);

  await assert.rejects(run("/team/skills/report/SKILL.md", {
    ...member, attributes: { orgId: "org1" },
  }), refusal);
  assert.equal(paths.length, 4);
  assert.equal(findMember.mock.callCount(), 3);
});

test("sandbox preparation, open and mount failures omit commands, paths, credentials and stderr", async t => {
  const events = captureEvents(t);
  const secret = "private@example.test AWS_SECRET_ACCESS_KEY";
  const box = { async run() { return { exitCode: 1, stdout: "", stderr: secret }; } };
  await assert.rejects(prepareWorkspaceSandbox(box), /Could not prepare/);
  const error = new Error(secret);
  t.mock.method(environment, "open", async () => { throw error; });
  await assert.rejects(async () => selectSandbox({ session: { auth: { current: member, initiator: member } } } as unknown as Parameters<typeof selectSandbox>[0]),
    caught => caught === error);
  t.mock.property(process, "env", { ...process.env, WAKA_S3_BUCKET_NAME: "", S3_BUCKET_NAME: "", WAKA_AWS_ROLE_ARN: "" });
  await assert.rejects(mountWorkspace(box, await sandboxSpace({ current: member, initiator: member })));
  assert.deepEqual(events.map(e => e.attributes), [
    { event: "sandbox.failed", reason: "prepare_failed" },
    { event: "sandbox.failed", org_id: "org1", reason: "open_failed" },
    { event: "sandbox.failed", org_id: "org1", reason: "mount_failed" },
  ]);
});

test("uses 900s STS duration and remounts cleanly when a long-running task passes the refresh deadline", async () => {
  const source = readFileSync(new URL("./workspace.ts", import.meta.url), "utf8");
  assert.match(source, /durationSeconds:\s*900\b/);

  // Simulate a 15-minute (900s) STS credential where refresh is set 5 minutes before expiry (at +10 min).
  let nowSec = Math.floor(Date.now() / 1000);
  let storedRefresh = 0;
  let minted = 0;
  const sandbox = {
    async run(options: SandboxRunOptions) {
      if (options.env?.WAKA_REFRESH) {
        storedRefresh = Number(options.env.WAKA_REFRESH);
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      // Emulate CHECK: passes only while current clock is strictly before storedRefresh.
      return { exitCode: storedRefresh > 0 && nowSec < storedRefresh ? 0 : 1, stdout: "", stderr: "" };
    },
  };
  const mounts = { team: "org1/team", member: "org1/member/alice", linkedMember: null, teamSkillsWritable: false };
  const mint = async () => {
    minted += 1;
    return {
      accessKeyId: `key-${minted}`,
      secretAccessKey: `secret-${minted}`,
      sessionToken: `token-${minted}`,
      expiration: new Date((nowSec + 900) * 1000),
    };
  };

  await ensureWorkspaceMounts(sandbox, mounts, config, mint);
  assert.equal(minted, 1);
  assert.equal(storedRefresh, nowSec + 600);

  // Within the 10-minute refresh window: CHECK passes, no remount.
  nowSec += 599;
  await ensureWorkspaceMounts(sandbox, mounts, config, mint);
  assert.equal(minted, 1);

  // At +10 minutes (long-running task): CHECK fails and workspace remounts with fresh 900s credentials.
  nowSec += 1;
  await ensureWorkspaceMounts(sandbox, mounts, config, mint);
  assert.equal(minted, 2);
  assert.equal(storedRefresh, nowSec + 600);
});
