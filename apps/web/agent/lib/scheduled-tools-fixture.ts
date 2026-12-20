import assert from "node:assert/strict";
import { createReminder, db, ensureChat, webThreadId } from "@waka/db";

import { dispatchDueReminders } from "./scheduled-run";
import type { slackWorkspace } from "./slack-room-fixture";

type Workspace = Awaited<ReturnType<typeof slackWorkspace>>;

/** Use the real scheduler so the principal, chat, occurrence and assistant segment agree. */
export async function scheduledToolsContext(
  workspace: Workspace, target: string, visibility: "personal" | "org" = "org", unowned = false,
) {
  const { orgId: organizationId, memberId, userId } = workspace;
  const web = target === "web";
  const channelId = web ? webThreadId(memberId) : target;
  const installation = unowned && await db.query.slackConnection.findFirst({ where: { organizationId } });
  const chat = await ensureChat({
    organizationId, platform: web ? "web" : "slack", channelId,
    threadRootId: installation ? installation.id : memberId, chatType: web || target.startsWith("D") ? "p2p" : "group",
  });
  const at = new Date(Date.now() - 60_000);
  const task = await createReminder({
    organizationId, createdByUserId: unowned ? null : userId, chatId: chat.id, visibility, contextMode: "task",
    title: "Digest", instruction: "Update the sales report", timeZone: "UTC",
    schedule: { kind: "once", at: at.toISOString().slice(0, 16) }, now: new Date(at.getTime() - 60_000),
  });
  const jobs: Parameters<Parameters<typeof dispatchDueReminders>[0]>[0][] = [];
  await dispatchDueReminders(async job => { jobs.push(job); }, undefined, { reminderIds: [task.id] });
  assert.equal(jobs.length, 1);
  const ctx = workspace.makeContext(target.split(":")[0]);
  ctx.session.auth.current = ctx.session.auth.initiator = jobs[0].auth;
  if (web) Object.assign(ctx.channel.metadata, { threadId: channelId });
  return { ctx, task };
}
