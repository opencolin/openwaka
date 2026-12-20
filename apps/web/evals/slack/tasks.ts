import { randomUUID } from "node:crypto";
import { bounded, until } from "./observe";
import type { Fixture } from "./fixture";

export async function seedTask(f: Fixture, channel: string, root: string, title: string,
  options: { weekly?: boolean; isolated?: boolean; instruction?: string } = {}) {
  const direct = channel.startsWith("D"), key = channel + ":" + root;
  const chat = (await f.sql<{ id: string }>('SELECT id FROM chat WHERE "organizationId"=$1 AND "channelId"=$2 AND "threadRootId"=$3',
    f.org, key, f.alice.member))[0];
  const chatId = chat?.id ?? randomUUID(), id = randomUUID();
  if (!chat) await f.sql('INSERT INTO chat(id,"organizationId",platform,"channelId","chatType","threadRootId") VALUES ($1,$2,\'slack\',$3,$4,$5)',
    chatId, f.org, key, direct ? "p2p" : "group", f.alice.member);
  const mode = direct && !options.isolated ? "conversation" : "task";
  const visibility = direct ? "personal" : "org";
  const next = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 86_400_000);
  await f.sql('INSERT INTO reminder(id,"organizationId","createdByUserId",title,instruction,kind,"localStart","minuteOfDay",weekdays,' +
    '"timeZone",visibility,"contextMode","nextRunAt","chatId","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,\'UTC\',$10,$11,$12,$13,now())',
    id, f.org, f.alice.user, title, options.instruction ?? "Check build status and post the result.", options.weekly ? "weekly" : "once",
    options.weekly ? null : next.toISOString(), options.weekly ? 540 : null, options.weekly ? [1] : [], visibility, mode, next.toISOString(), chatId);
  return { id, key, chatId, title, mode, visibility, channel, root };
}

export async function dispatchTask(f: Fixture, task: { id: string; key: string; chatId: string; title: string; mode: string; visibility: string }, age = 1) {
  if (!f.t.target.capabilities.devRoutes) throw new Error("A local Eve schedule dispatcher is required");
  const due = new Date((Math.floor(Date.now() / 60_000) - age) * 60_000);
  await f.sql('UPDATE reminder SET "nextRunAt"=$1::timestamp,"localStart"=CASE WHEN kind=\'once\' THEN $1::timestamp END,status=\'active\' WHERE id=$2', due.toISOString(), task.id);
  const deferred = Promise.withResolvers<string>();
  const index = f.models.length, start = f.accepted.length;
  f.scheduled = { marker: task.title, sessionId: deferred.promise, turnId: task.mode === "task" ? "turn_0" : "turn_1" };
  const { sessionIds } = await bounded(f.t.target.dispatchSchedule("reminders"), "dispatch reminders schedule", f.signal);
  deferred.resolve(sessionIds[0] ?? "missing");
  if (sessionIds.length > 1) throw new Error("Unexpected simultaneous due tasks");
  const [row] = await f.sql<{ id: string; status: string; segment: string; error: string }>(
    'SELECT o.id,o.status,m.id AS segment,m.error FROM reminder_occurrence o LEFT JOIN message m ON m."turnId"=o."messageId" AND m.role=\'assistant\' WHERE o."reminderId"=$1 ORDER BY o."scheduledAt" DESC', task.id);
  f.t.log(JSON.stringify({ schedule: task.title, sessionIds, occurrence: row }));
  const sessionId = sessionIds[0];
  return { sessionId, row, async observe() {
    if (!sessionId) throw new Error("Missing scheduled session " + (row?.error ?? row?.status));
    const call = await until("scheduled request", () => f.models.slice(index).find(c => c.latest.includes(task.title)), f.signal);
    const session = f.sessions.get(sessionId) ?? f.t.target.attach(sessionId);
    f.sessions.set(sessionId, session);
    const turn = await bounded(session.nextTurn(), "scheduled boundary", f.signal, 120_000);
    const trace = await until("scheduled settlement", () => f.setup.slack.telemetry.find((r: { sessionId: string; event: string; turnId: string }) =>
      r.sessionId === sessionId && r.event === "waka.agent.turn" && r.turnId === call.active.turnId), f.signal);
    f.t.log(JSON.stringify({ scheduled: turn.status, tools: turn.toolCalls.map(c => [c.name, c.status]), trace }));
    const { memberAuth } = await import("../../agent/lib/whatsapp-auth");
    const identity = task.visibility === "personal" ? { memberId: f.alice.member, userId: f.alice.user } : { memberId: null, userId: null };
    const current = memberAuth("waka-slack", { orgId: f.org, ...identity }, {
      scheduledOccurrenceId: row.id, scheduledSegmentId: row.segment, scheduledReminderId: task.id, scheduledContextMode: task.mode,
      scheduledVisibility: task.visibility, scheduledChatId: task.chatId, scheduledPlatform: "slack",
      scheduledRecipientMemberId: f.alice.member, threadId: task.key, slackTeamId: f.team });
    f.check(row.status === "executed" && !!row.segment && current.issuer === "scheduled:" + row.id &&
      turn.events.some(e => e.type === "delivery.admitted" && JSON.stringify(e).includes(current.issuer!)), "claimed scheduled issuer");
    f.scheduled = undefined;
    return { turn, call, auth: { current, initiator: current }, posts: f.accepted.slice(start) };
  } };
}
