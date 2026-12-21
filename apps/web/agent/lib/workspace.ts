import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider";
import { posix } from "node:path";
import { db, readS3BlobConfig, sandboxSpaceMounts, sandboxSpacePolicy, SKILLS_DIR, type SandboxSpace } from "@waka/db";
import type { SandboxSession } from "eve/sandbox";
import { defineTool, type ToolContext, type ToolDefinition } from "eve/tools";

import { logEvent } from "../../lib/event-log";
import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { isOrgAdminRole } from "../../lib/api/org-role";
import { chatAudience, requireTeamAudience } from "./chat-audience";
import { sessionIdentity, type SessionIdentity } from "./identity";
import { requireMember } from "./tool-support";

type SandboxRun = Pick<SandboxSession, "run">;
type Mounts = ReturnType<typeof sandboxSpaceMounts> & Pick<SandboxSpace, "teamSkillsWritable">;
type Credentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; expiration?: Date };
type Auth = ToolContext["session"]["auth"];

export const SCRATCH_WORKSPACE = "/tmp/waka-scratch";
const TEAM_SKILLS_PATH = `/team${SKILLS_DIR}`;
const TEAM_SKILLS_REFUSAL = "Only an admin can change team skills. Tell the user to ask an admin, or offer to save it in their private files under /member instead.";

async function canChangeTeamSkills(auth: Auth): Promise<boolean> {
  const { orgId, userId, memberId } = sessionIdentity(auth.current ? { current: auth.current } : undefined);
  if (!userId || !memberId) return false;
  const member = await db.query.member.findFirst({ where: { id: memberId, organizationId: orgId, userId }, columns: { role: true } });
  if (!member) throw new Error("A current workspace member is required.");
  return isOrgAdminRole(member.role);
}

function workspaceIdentity(auth: Auth, audience: string) {
  const current = auth.current;
  const identity = sessionIdentity(current ? { current } : undefined);
  if (auth.initiator) {
    const owner = sessionIdentity({ current: auth.initiator });
    if (identity.orgId !== owner.orgId) {
      throw new Error("The session's workspace identity changed.");
    }
    const sharedImessageGroup =
      audience !== "direct" &&
      current?.authenticator === "waka-imessage" &&
      current.attributes?.imessageChatType === "group" &&
      auth.initiator.authenticator === "waka-imessage" &&
      auth.initiator.attributes?.imessageChatType === "group";
    if (!sharedImessageGroup && (identity.userId !== owner.userId || identity.memberId !== owner.memberId)) {
      throw new Error("The session's workspace identity changed.");
    }
  }
  return identity;
}

function spaceForAudience(auth: Auth, identity: SessionIdentity, audience: Awaited<ReturnType<typeof requireTeamAudience>>): SandboxSpace {
  if (audience !== "direct" || !identity.userId) return { kind: "org", organizationId: identity.orgId };
  // The server can supply this claim after resolving a distinct linked workspace.
  // A WhatsApp binding already resolves to the member's own workspace.
  const linked = auth.current?.attributes.linkedUserId;
  return {
    kind: "user", organizationId: identity.orgId, userId: identity.userId,
    linkedUserId: typeof linked === "string" ? linked : null,
  };
}

export async function sandboxSpace(auth: Auth): Promise<SandboxSpace> {
  const audience = await requireTeamAudience(auth);
  return spaceForAudience(auth, workspaceIdentity(auth, audience), audience);
}

const STATE = "/run/waka-workspace";
const CHECK = [
  `test "$(cat ${STATE}/boot)" = "$(cat /proc/sys/kernel/random/boot_id)" || exit 1`,
  `test "$(cat ${STATE}/prefixes)" = "$WAKA_TEAM:$WAKA_MEMBER:$WAKA_LINKED:$WAKA_SKILLS" || exit 1`,
  `test "$(date +%s)" -lt "$(cat ${STATE}/refresh)" || exit 1`,
  'alive() { mountpoint -q "$1" && timeout 3 stat "$1" >/dev/null; }',
  "alive /team || exit 1",
  'if test -n "$WAKA_MEMBER"; then alive /member; else ! mountpoint -q /member; fi || exit 1',
  'if test -n "$WAKA_LINKED"; then alive /linked-member; else ! mountpoint -q /linked-member; fi || exit 1',
].join("\n");

const LOCK = [
  "set -eu",
  "umask 022",
  `install -d -m 755 ${STATE}`,
  `exec 9>${STATE}/lock`,
  "flock 9",
].join("\n");
const UNMOUNT = [
  `rm -f ${STATE}/refresh`,
  'serves_mount() {',
  '  test "$1/exe" -ef /usr/bin/s3fs && grep -Fzxq -- "$2" "$1/cmdline" 2>/dev/null',
  '}',
  'stop_s3fs() {',
  '  for signal in TERM KILL; do',
  '    serves_mount "$1" "$2" || return 0',
  '    kill -"$signal" "${1##*/}" 2>/dev/null || true',
  '    for attempt in $(seq 10); do',
  '      serves_mount "$1" "$2" || return 0',
  '      sleep 0.1',
  '    done',
  '  done',
  '  ! serves_mount "$1" "$2"',
  '}',
  'for root in /team /member /linked-member; do',
  '  for proc in /proc/[0-9]*; do stop_s3fs "$proc" "$root"; done',
  '  if findmnt -rn --nocanonicalize --mountpoint "$root" >/dev/null; then',
  '    umount "$root" 2>/dev/null || umount -l "$root"',
  '  fi',
  'done',
  // Fail closed if mount discovery failed or another mount remains underneath.
  `awk '$5 == "/team" || $5 == "/member" || $5 == "/linked-member" { exit 1 }' /proc/self/mountinfo`,
].join("\n");
const PREFIXES = `printf "%s" "$WAKA_TEAM:$WAKA_MEMBER:$WAKA_LINKED:$WAKA_SKILLS" > ${STATE}/prefixes`;
const MOUNT = [
  LOCK,
  "test -c /dev/fuse",
  `if (\n${CHECK}\n) 2>/dev/null; then exit 0; fi`,
  UNMOUNT,
  'mount_prefix() {',
  '  install -d -m 755 "$2"',
  '  test -n "$1" || return 0',
  // FUSE daemons must not hold the mount lock.
  '  s3fs "$WAKA_BUCKET:/$1" "$2" -o "url=https://s3.$WAKA_REGION.amazonaws.com,endpoint=$WAKA_REGION,compat_dir,allow_other,uid=$SUDO_UID,gid=$SUDO_GID,umask=0077,mp_umask=0077,stat_cache_expire=1${3:-}" 9>&-',
  '}',
  'mount_prefix "$WAKA_TEAM" /team',
  'mount_prefix "$WAKA_MEMBER" /member',
  'mount_prefix "$WAKA_LINKED" /linked-member ,ro',
  PREFIXES,
  `cat /proc/sys/kernel/random/boot_id > ${STATE}/boot`,
  `printf "%s" "$WAKA_REFRESH" > ${STATE}/refresh`,
  CHECK,
].join("\n");

export function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

async function unmountWorkspace(sandbox: SandboxRun, signal?: AbortSignal) {
  const result = await sandbox.run({
    command: "exec sudo -n -E bash --noprofile --norc -c " + shellQuote([LOCK, UNMOUNT, PREFIXES].join("\n")),
    env: { BASH_ENV: "", ENV: "", WAKA_TEAM: "", WAKA_MEMBER: "", WAKA_LINKED: "", WAKA_SKILLS: "" },
    signal,
  });
  if (result.exitCode !== 0) throw new Error("Could not unmount the workspace.");
}

export async function ensureWorkspaceMounts(
  sandbox: SandboxRun, mounts: Mounts, config: { bucket: string; region: string },
  mint: () => Promise<Credentials>, signal?: AbortSignal,
) {
  const env = {
    BASH_ENV: "", ENV: "",
    WAKA_TEAM: mounts.team, WAKA_MEMBER: mounts.member ?? "", WAKA_LINKED: mounts.linkedMember ?? "",
    WAKA_SKILLS: mounts.teamSkillsWritable ? "rw" : "ro",
  };
  const check = await sandbox.run({ command: CHECK, env, signal });
  if (check.exitCode === 0) return;

  const credentials = await mint();
  const refresh = credentials.expiration && Math.floor((credentials.expiration.getTime() - 5 * 60_000) / 1000);
  if (!credentials.sessionToken || !refresh || refresh <= Date.now() / 1000) {
    throw new Error("Sandbox S3 credentials are unavailable.");
  }
  const result = await sandbox.run({
    command: "exec sudo -n -E bash --noprofile --norc -c " + shellQuote(MOUNT),
    env: {
      ...env,
      AWS_ACCESS_KEY_ID: credentials.accessKeyId,
      AWS_SECRET_ACCESS_KEY: credentials.secretAccessKey,
      AWS_SESSION_TOKEN: credentials.sessionToken,
      WAKA_BUCKET: config.bucket,
      WAKA_REGION: config.region,
      WAKA_REFRESH: String(refresh),
    },
    signal,
  });
  if (result.exitCode !== 0) throw new Error("Could not mount the workspace.");
}

async function mountWorkspaceSpaces(sandbox: SandboxRun, space: SandboxSpace, signal?: AbortSignal) {
  const config = readS3BlobConfig(process.env);
  const roleArn = config?.roleArn;
  if (!config || config.endpoint || !roleArn) throw new Error("The sandbox requires an AWS S3 bucket and OIDC role. Check WAKA_S3_BUCKET_NAME, WAKA_AWS_REGION and WAKA_AWS_ROLE_ARN.");
  const blobs = workspaceBlobStore(process.env, space.organizationId);
  const mounts = { ...sandboxSpaceMounts(space), teamSkillsWritable: space.teamSkillsWritable };
  await ensureWorkspaceMounts(sandbox, mounts, config, async () => {
    // s3fs needs a prefix to exist before mounting it, including for a new organization or member.
    const folders = [mounts.team + "/workspace/"];
    if (mounts.member) folders.push(mounts.member + "/workspace/");
    if (mounts.linkedMember) folders.push(mounts.linkedMember + "/");
    const objects = blobs.objects();
    await Promise.all(folders.map((key) => objects.put(key, new Uint8Array(), {
      ifAbsent: true, contentType: "application/x-directory", metadata: { mode: "16877" },
    })));
    return awsCredentialsProvider({
      roleArn,
      roleSessionName: ("waka-sandbox-" + (space.kind === "user" ? space.userId : space.organizationId)).slice(0, 64),
      clientConfig: { region: config.region },
      policy: sandboxSpacePolicy({ bucket: config.bucket, space }),
      durationSeconds: 900,
    })();
  }, signal);
}

export async function mountWorkspace(sandbox: SandboxRun, space: SandboxSpace, signal?: AbortSignal) {
  try {
    await mountWorkspaceSpaces(sandbox, space, signal);
  } catch (error) {
    if (!signal?.aborted) logEvent("sandbox.failed", { org_id: space.organizationId, reason: "mount_failed" }, "ERROR");
    throw error;
  }
}

export async function workspaceDirectory(ctx: {
  session: { auth: Auth };
  getSandbox(): Promise<SandboxRun>;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const auth = ctx.session.auth;
  // A shared chat needs the audience check everywhere: an iMessage group may include people outside the team.
  const sharedChat = auth.current?.authenticator === "waka-slack" ||
    (auth.current?.authenticator === "waka-imessage" && auth.current.attributes?.imessageChatType === "group");
  if (!process.env.VERCEL && !sharedChat) return "/workspace";
  await requireMember(auth);
  const { audience, teamAllowed } = await chatAudience(auth);
  const identity = workspaceIdentity(auth, audience);
  if (!teamAllowed) {
    const sandbox = await ctx.getSandbox();
    if (process.env.VERCEL) {
      await unmountWorkspace(sandbox, ctx.abortSignal);
    } else {
      const cleanup = await sandbox.run({
        command: "if test -e /team/workspace; then sudo -n rm -rf /team/workspace; fi",
        signal: ctx.abortSignal,
      });
      if (cleanup.exitCode !== 0) throw new Error("Could not clean up the team workspace.");
    }
    const result = await sandbox.run({
      command: `test ! -L ${SCRATCH_WORKSPACE} && install -d -m 700 ${SCRATCH_WORKSPACE} && test -w ${SCRATCH_WORKSPACE}`,
      signal: ctx.abortSignal,
    });
    if (result.exitCode !== 0) throw new Error("Could not prepare the scratch workspace.");
    return SCRATCH_WORKSPACE;
  }
  const space = spaceForAudience(auth, identity, audience);
  if (!process.env.VERCEL) {
    if (space.kind === "user") return "/workspace";
    const sandbox = await ctx.getSandbox();
    const result = await sandbox.run({ command: 'test -d /team/workspace || sudo -n install -d -o "$(id -u)" -g "$(id -g)" /team/workspace', signal: ctx.abortSignal });
    if (result.exitCode !== 0) throw new Error("Could not prepare the team workspace.");
    return "/team/workspace";
  }
  space.teamSkillsWritable = await canChangeTeamSkills(auth);
  await mountWorkspace(await ctx.getSandbox(), space, ctx.abortSignal);
  return space.kind === "user" ? "/member/workspace" : "/team/workspace";
}

function isTeamSkillsPath(path: string) {
  return path === TEAM_SKILLS_PATH || path.startsWith(TEAM_SKILLS_PATH + "/");
}

export function workspacePath(path: string, directory: string): string {
  // Eve expands these roots inside the sandbox, after this check.
  if (path.startsWith("~/") || path.startsWith("$HOME/") || (directory === SCRATCH_WORKSPACE && path.startsWith("$EVE_SKILLS_DIR/"))) {
    if (path.split("/").includes("..")) {
      // A home-relative escape has no trusted absolute target yet. Deny it regardless of role.
      const reason = isTeamSkillsPath(posix.resolve("/", path)) ? " " + TEAM_SKILLS_REFUSAL : "";
      throw new Error("That workspace is unavailable in this session. Use an absolute path." + reason);
    }
    return path;
  }
  const absolute = posix.resolve(directory, path);
  if ((directory === SCRATCH_WORKSPACE && /^\/(?:team|member|linked-member)(?:\/|$)/.test(absolute)) ||
      (directory === "/team/workspace" && /^\/(?:member|linked-member)(?:\/|$)/.test(absolute))) {
    throw new Error("That workspace is unavailable in this session.");
  }
  return absolute;
}

// Eve runs sibling tools concurrently in the same model step. Track only live writers.
const workspaceWriters = new Map<string, Set<Promise<boolean>>>();

function writerKey(ctx: ToolContext) {
  return JSON.stringify([ctx.session.id, ctx.session.turn?.id]);
}

function startWriter(ctx: ToolContext) {
  const key = writerKey(ctx);
  const writers = workspaceWriters.get(key) ?? new Set<Promise<boolean>>();
  workspaceWriters.set(key, writers);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  writers.add(promise);
  return (completed: boolean) => {
    resolve(completed);
    writers.delete(promise);
    if (!writers.size) workspaceWriters.delete(key);
  };
}

export async function waitForWorkspaceWriters(ctx: ToolContext) {
  const key = writerKey(ctx);
  for (;;) {
    ctx.abortSignal.throwIfAborted();
    const writers = workspaceWriters.get(key);
    if (!writers) return;
    if ((await Promise.all(writers)).includes(false)) {
      throw new Error("Wait for the generating tool to finish successfully and verify the file before sending.");
    }
  }
}

export function withWorkspace<Input, Output>(
  tool: ToolDefinition<Input, Output>,
  fromWorkspace: (input: Input, directory: string) => Input,
  writtenPaths?: (input: Input) => string[],
) {
  return defineTool({
    ...tool,
    async *execute(input, ctx) {
      const finish = writtenPaths || ctx.toolName === "bash" ? startWriter(ctx) : undefined;
      let completed = false;
      try {
        const directory = await workspaceDirectory(ctx);
        const resolved = fromWorkspace(input, directory);
        const writesTeamSkills = writtenPaths?.(resolved).some((path) => isTeamSkillsPath(posix.normalize(path)));
        if (writesTeamSkills && !(await canChangeTeamSkills(ctx.session.auth))) throw new Error(TEAM_SKILLS_REFUSAL);
        const result = await tool.execute(resolved, ctx);
        if (result && typeof result === "object" && Symbol.asyncIterator in result) {
          yield* result;
          completed = true;
        } else {
          completed = ctx.toolName !== "bash" || (result !== null && typeof result === "object" &&
            "status" in result && result.status === "completed" && "exitCode" in result && result.exitCode === 0);
          yield result as Output;
        }
      } finally {
        finish?.(completed);
      }
    },
  });
}
