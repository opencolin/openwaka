import {
  ObjectFileSystem,
  createReminder,
  db,
  listWorkspaceFiles,
  requireRow,
  tables,
  type FileScope,
  webThreadId,
  whereSql,
} from "@waka/db";
import { MemoryBlobStore } from "@waka/db/testing";

import { eq, inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { after, before, describe, it } from "node:test";
import { setSessionResolverForTests } from "../auth/session-user";
import { isPrivateChatTask, listRemindersForOrg } from "./reminders-api";
import { GET as listReminders, POST as postReminder } from "../../app/api/orgs/[orgId]/reminders/route";
import { DELETE as deleteReminder, PATCH as patchReminder } from "../../app/api/orgs/[orgId]/reminders/[reminderId]/route";
import { POST as runReminder } from "../../app/api/orgs/[orgId]/reminders/[reminderId]/run/route";

const orgId = randomUUID();
const alice = randomUUID();
const bob = randomUUID();

function as(userId: string) {
  setSessionResolverForTests(async () => userId);
}

function req(method: string, body?: unknown) {
  return new Request("http://localhost/api/orgs/x", {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

type ReminderBody = {
  id: string;
  timeZone: string;
  schedule: unknown;
  channel: string;
  chatId: string | null;
  visibility: string;
  canManage: boolean;
  nextRunAt: string | null;
};

async function create(body: unknown) {
  const res = await postReminder(req("POST", body), { params: Promise.resolve({ orgId }) });
  return { status: res.status, body: (await res.json()) as { error?: string; reminder?: ReminderBody } };
}

async function patch(reminderId: string, body: unknown) {
  const res = await patchReminder(req("PATCH", body), { params: Promise.resolve({ orgId, reminderId }) });
  return { status: res.status, body: (await res.json()) as { error?: string; reminder?: ReminderBody } };
}

async function run(reminderId: string) {
  const res = await runReminder(req("POST"), { params: Promise.resolve({ orgId, reminderId }) });
  return { status: res.status, body: (await res.json()) as { error?: string } };
}

async function listResponse() {
  const res = await listReminders(req("GET"), { params: Promise.resolve({ orgId }) });
  return (await res.json()) as {
    items: Array<ReminderBody & { runs: Array<{ status: string; reason: string | null; messages: string[]; files: string[] }> }>;
    minIntervalMinutes?: number;
  };
}

async function list() {
  return (await listResponse()).items;
}

function task(schedule: unknown, title = "看竞品价格") {
  return { title, instruction: "提醒我看一下竞品价格", schedule };
}

/** Local wall time in Tokyo (YYYY-MM-DDTHH:MM), Alice's time zone. */
function tokyoWall(at: Date) {
  return new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 16);
}

before(async () => {
  for (const id of [alice, bob]) {
    await db.insert(tables.user).values({ id, name: id.slice(0, 8), email: `${id}@example.com` });
  }
  await db.update(tables.user).set({ timeZone: "Asia/Tokyo" }).where(eq(tables.user.id, alice)).returning().then(([row]) => requireRow(row));
  await db.insert(tables.organization).values({ id: orgId, name: "Validation Org", slug: `val-${orgId.slice(0, 8)}` });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: alice, role: "admin" });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: bob, role: "member" });
  // Alice's linked WhatsApp satisfies the channel check for her tasks.
  const aliceMember = await db.query.member.findFirst({ where: { organizationId: orgId, userId: alice }, columns: { id: true } }).then(requireRow);
  await db.insert(tables.whatsappBinding).values({ memberId: aliceMember.id, waUserId: `wa-${alice}`, boundAt: new Date() });
});

after(async () => {
  setSessionResolverForTests();
  await db.delete(tables.reminderOccurrence).where(whereSql("reminderOccurrence", { reminder: { organizationId: orgId } }));
  await db.delete(tables.reminder).where(eq(tables.reminder.organizationId, orgId));
  await db.delete(tables.message).where(eq(tables.message.organizationId, orgId));
  await db.delete(tables.chat).where(eq(tables.chat.organizationId, orgId));
  await db.delete(tables.member).where(eq(tables.member.organizationId, orgId));
  await db.delete(tables.organization).where(eq(tables.organization.id, orgId));
  await db.delete(tables.user).where(inArray(tables.user.id, [alice, bob]));
  await db.$client.end();
});

describe("scheduled task schedules", () => {
  it("rejects schedules the scheduler cannot run, on create", async () => {
    as(alice);
    for (const [schedule, error] of [
      [{ kind: "interval", everyMinutes: 9 }, "interval_too_short"],
      [{ kind: "once", at: "2020-01-01T09:00" }, "schedule_in_past"],
      [{ kind: "once", at: "tomorrow 9am" }, "schedule_at_invalid"],
      [{ kind: "weekly", time: "09:00", weekdays: [] }, "schedule_weekdays_invalid"],
      [{ kind: "cron", expr: "0 9 * * *" }, "schedule_kind_invalid"],
      [undefined, "schedule_kind_invalid"],
    ] as const) {
      const res = await create(task(schedule));
      assert.equal(res.status, 400, JSON.stringify(schedule));
      assert.equal(res.body.error, error, JSON.stringify(schedule));
    }
    assert.equal((await create({ title: "t", schedule: { kind: "weekly", time: "09:00", weekdays: [1] } })).body.error, "instruction_required");
    assert.equal(await db.$count(tables.reminder, eq(tables.reminder.organizationId, orgId)), 0);
  });

  it("stores the four kinds in the creator's time zone, on the creator's own WhatsApp by default", async () => {
    as(alice);
    for (const schedule of [
      { kind: "once", at: tokyoWall(new Date(Date.now() + 3 * 3_600_000)) },
      { kind: "weekly", time: "09:30", weekdays: [1, 2, 3, 4, 5] },
      { kind: "monthly", time: "08:00", dayOfMonth: 31 },
      { kind: "interval", everyMinutes: 120 },
    ]) {
      const res = await create(task(schedule));
      assert.equal(res.status, 201, JSON.stringify(schedule));
      assert.equal(res.body.reminder?.timeZone, "Asia/Tokyo");
      assert.equal(res.body.reminder?.channel, "whatsapp");
      assert.equal(res.body.reminder?.visibility, "personal");
      assert.ok(res.body.reminder?.nextRunAt);
      const stored = await db.query.reminder.findFirst({ where: { id: res.body.reminder!.id } }).then(requireRow);
      assert.equal(stored.createdByUserId, alice);
      assert.equal(stored.chatId, null);
      assert.equal(stored.kind, schedule.kind);
    }
    const weekly = (await list()).find((item) => JSON.stringify(item.schedule).includes("09:30"));
    assert.deepEqual(weekly?.schedule, { kind: "weekly", time: "09:30", weekdays: [1, 2, 3, 4, 5] });
  });

  it("offers Web chat and resolves console creation to the caller's own web chat", async () => {
    as(bob);
    const response = await listReminders(req("GET"), { params: Promise.resolve({ orgId }) });
    assert.deepEqual((await response.json()).targets, [{ platform: "web" }]);
    const input = { ...task({ kind: "interval", everyMinutes: 60 }, "Web check"), platform: "web" };
    const created = await create(input);
    assert.equal(created.status, 201);
    const reminder = created.body.reminder!;
    assert.equal(reminder.channel, "web");
    assert.equal(reminder.visibility, "personal");
    const member = await db.query.member.findFirst({ where: { organizationId: orgId, userId: bob } }).then(requireRow);
    const chat = await db.query.chat.findFirst({ where: { id: reminder.chatId! } }).then(requireRow);
    assert.equal(chat.platform, "web");
    assert.equal(chat.organizationId, orgId);
    assert.equal(chat.threadRootId, member.id);
    assert.equal(chat.channelId, webThreadId(member.id));
    const second = await create({ ...input, title: "Web follow-up" });
    assert.equal(second.body.reminder?.chatId, chat.id);
    assert.equal((await list()).find((item) => item.id === reminder.id)?.channel, "web");
    as(alice);
    assert.equal((await create({ ...input, chatId: chat.id })).body.error, "target_invalid");
    assert.ok(!(await list()).some((item) => item.id === reminder.id));
  });

  it("offers the caller's linked Telegram and iMessage while each is set up, and resolves creation to that private chat", async () => {
    as(bob);
    const saved = process.env;
    const member = await db.query.member.findFirst({ where: { organizationId: orgId, userId: bob } }).then(requireRow);
    const telegramUserId = String(Math.floor(Math.random() * 1e12));
    const line = "+15550001234";
    const imessageThread = `linq:${randomUUID()}`;
    await db.insert(tables.telegramBinding).values({ memberId: member.id, telegramUserId, boundAt: new Date() });
    await db.insert(tables.imessageBinding).values({ memberId: member.id, handle: "+15557654321", threadId: imessageThread, line, boundAt: new Date() });
    const targets = async () => ((await (await listReminders(req("GET"), { params: Promise.resolve({ orgId }) })).json()) as { targets: unknown }).targets;
    const input = (platform: string) => ({ ...task({ kind: "interval", everyMinutes: 60 }, `${platform} check`), platform });
    try {
      process.env = { ...saved, TELEGRAM_BOT_TOKEN: "", LINQ_API_KEY: "", PHOTON_API_KEY: "" };
      assert.deepEqual(await targets(), [{ platform: "web" }]);
      assert.equal((await create(input("telegram"))).body.error, "channel_not_connected");
      assert.equal((await create(input("imessage"))).body.error, "channel_not_connected");

      process.env = {
        ...saved, TELEGRAM_BOT_TOKEN: "123:test", PHOTON_API_KEY: "",
        LINQ_API_KEY: "test", LINQ_WEBHOOK_SECRET: `whsec_${Buffer.from("test").toString("base64")}`, LINQ_PHONE_NUMBER: line,
      };
      assert.deepEqual(await targets(), [{ platform: "web" }, { platform: "telegram" }, { platform: "imessage" }]);
      for (const [platform, channelId] of [["telegram", `telegram:${telegramUserId}`], ["imessage", imessageThread]]) {
        const created = await create(input(platform));
        assert.equal(created.status, 201, platform);
        assert.equal(created.body.reminder?.channel, platform);
        assert.equal(created.body.reminder?.visibility, "personal");
        const chat = await db.query.chat.findFirst({ where: { id: created.body.reminder!.chatId! } }).then(requireRow);
        assert.deepEqual(
          { platform: chat.platform, organizationId: chat.organizationId, threadRootId: chat.threadRootId, channelId: chat.channelId, chatType: chat.chatType },
          { platform, organizationId: orgId, threadRootId: member.id, channelId, chatType: "p2p" },
        );
      }

      // A link made through an earlier iMessage line no longer counts.
      process.env.LINQ_PHONE_NUMBER = "+15550009999";
      assert.deepEqual(await targets(), [{ platform: "web" }, { platform: "telegram" }]);
      assert.equal((await create(input("imessage"))).body.error, "channel_not_connected");
      assert.equal((await create(input("signal"))).body.error, "target_invalid");
    } finally {
      process.env = saved;
      await db.delete(tables.telegramBinding).where(eq(tables.telegramBinding.memberId, member.id));
      await db.delete(tables.imessageBinding).where(eq(tables.imessageBinding.memberId, member.id));
    }
  });

  it("uses the team's time zone for a member without one, then UTC, and keeps the snapshot when the team changes", async () => {
    as(bob);
    const weekly = { kind: "weekly", time: "09:00", weekdays: [1] };
    const plain = await create({ ...task(weekly), platform: "web" });
    assert.equal(plain.status, 201);
    assert.equal(plain.body.reminder?.timeZone, "UTC");
    await db
      .update(tables.organization)
      .set({ timeZone: "America/Sao_Paulo" })
      .where(eq(tables.organization.id, orgId))
      .returning()
      .then(([row]) => requireRow(row));
    try {
      const zoned = await create({ ...task(weekly), platform: "web" });
      assert.equal(zoned.body.reminder?.timeZone, "America/Sao_Paulo");
      as(alice);
      assert.equal((await create(task(weekly))).body.reminder?.timeZone, "Asia/Tokyo");
      assert.equal((await db.query.reminder.findFirst({ where: { id: plain.body.reminder!.id } }).then(requireRow)).timeZone, "UTC");
    } finally {
      await db.update(tables.organization).set({ timeZone: null }).where(eq(tables.organization.id, orgId)).returning().then(([row]) => requireRow(row));
    }
  });

  it("rejects an edit to an unusable schedule and keeps the old one", async () => {
    as(alice);
    const created = await create(task({ kind: "weekly", time: "08:00", weekdays: [1, 2, 3, 4, 5, 6, 7] }));
    const id = created.body.reminder!.id;
    const bad = await patch(id, { schedule: { kind: "interval", everyMinutes: 5 } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "interval_too_short");
    assert.equal((await db.query.reminder.findFirst({ where: { id } }).then(requireRow)).minuteOfDay, 8 * 60);
    const good = await patch(id, { schedule: { kind: "weekly", time: "10:00", weekdays: [1, 2, 3, 4, 5] } });
    assert.equal(good.status, 200);
    assert.equal(good.body.reminder?.timeZone, "Asia/Tokyo");
    assert.equal((await patch(id, { title: "renamed" })).status, 200);
    const paused = await patch(id, { status: "paused" });
    assert.equal(paused.status, 200);
    assert.equal(paused.body.reminder?.nextRunAt, null);
    assert.equal((await patch(id, { status: "stopped" })).body.error, "invalid_status");
  });

  it("adapts minimum interval to 10 minutes on minute-cadence deployments and 30 minutes on Vercel Hobby", async () => {
    as(alice);
    const proToken = "e30." + Buffer.from(JSON.stringify({ plan: "pro" })).toString("base64url") + ".test";
    const saved = { VERCEL: process.env.VERCEL, VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN };
    const restore = () => {
      if (saved.VERCEL === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = saved.VERCEL;
      if (saved.VERCEL_OIDC_TOKEN === undefined) delete process.env.VERCEL_OIDC_TOKEN;
      else process.env.VERCEL_OIDC_TOKEN = saved.VERCEL_OIDC_TOKEN;
    };

    try {
      // Local / minute-cadence: exposes 10, allows 10, rejects 9.
      delete process.env.VERCEL;
      delete process.env.VERCEL_OIDC_TOKEN;
      assert.equal((await listResponse()).minIntervalMinutes, 10);
      const tenMin = await create(task({ kind: "interval", everyMinutes: 10 }, "每10分钟检查"));
      assert.equal(tenMin.status, 201);
      assert.equal((await create(task({ kind: "interval", everyMinutes: 9 }))).body.error, "interval_too_short");

      // Vercel Hobby (15-minute cron): exposes 30, rejects 10 on create and patch, accepts 30.
      process.env.VERCEL = "1";
      process.env.VERCEL_OIDC_TOKEN = "";
      assert.equal((await listResponse()).minIntervalMinutes, 30);
      const hobbyShort = await create(task({ kind: "interval", everyMinutes: 10 }, "Hobby 10m"));
      assert.equal(hobbyShort.status, 400);
      assert.equal(hobbyShort.body.error, "interval_too_short");
      const hobbyThirty = await create(task({ kind: "interval", everyMinutes: 30 }, "Hobby 30m"));
      assert.equal(hobbyThirty.status, 201);
      const hobbyPatchShort = await patch(hobbyThirty.body.reminder!.id, { schedule: { kind: "interval", everyMinutes: 10 } });
      assert.equal(hobbyPatchShort.status, 400);
      assert.equal(hobbyPatchShort.body.error, "interval_too_short");

      // Vercel Pro: exposes 10 and accepts 10.
      process.env.VERCEL = "1";
      process.env.VERCEL_OIDC_TOKEN = proToken;
      assert.equal((await listResponse()).minIntervalMinutes, 10);
      const proTen = await create(task({ kind: "interval", everyMinutes: 10 }, "Pro 10m"));
      assert.equal(proTen.status, 201);
    } finally {
      restore();
    }
  });
});

describe("chat tasks", () => {
  it("group tasks are org tasks every member sees; only admins manage the ones without a creator", async () => {
    const group = await db
      .insert(tables.chat)
      .values({
        organizationId: orgId,
        platform: "whatsapp",
        channelId: `whatsapp:test:g-${randomUUID()}`,
        chatType: "group",
      })
      .returning()
      .then(([row]) => requireRow(row));
    const orgTask = await createReminder({
      organizationId: orgId,
      visibility: "org",
      chatId: group.id,
      title: "群讨论总结",
      instruction: "总结今天群里的讨论",
      timeZone: "Asia/Shanghai",
      schedule: { kind: "weekly", minuteOfDay: 18 * 60, weekdays: [1, 2, 3, 4, 5] },
    });
    const bobOwn = await createReminder({
      organizationId: orgId,
      visibility: "personal",
      createdByUserId: bob,
      title: "bob 自己的",
      instruction: "x",
      timeZone: "Asia/Shanghai",
      schedule: { kind: "weekly", minuteOfDay: 9 * 60, weekdays: [1] },
    });

    as(alice);
    const seen = await list();
    const shown = seen.find((item) => item.id === orgTask.id);
    assert.equal(shown?.visibility, "org");
    assert.equal(shown?.channel, "whatsapp");
    assert.equal(shown?.canManage, true);
    assert.equal(seen.some((item) => item.id === bobOwn.id), false);
    assert.equal((await patch(orgTask.id, { status: "paused" })).status, 200);
    assert.equal((await patch(orgTask.id, { status: "active" })).status, 200);
    const ran = await run(orgTask.id);
    assert.equal(ran.status, 201);
    assert.equal((await patch(bobOwn.id, { title: "taken" })).status, 404);

    // Members can see team tasks. Only admins can manage one without a creator.
    as(bob);
    const bobSees = (await list()).find((item) => item.id === orgTask.id);
    assert.equal(bobSees?.canManage, false);
    assert.equal((await patch(orgTask.id, { title: "x" })).status, 403);
    assert.equal((await run(orgTask.id)).status, 403);
    const cancel = await deleteReminder(req("DELETE"), { params: Promise.resolve({ orgId, reminderId: orgTask.id }) });
    assert.equal(cancel.status, 403);

    as(alice);
    const cancelled = await deleteReminder(req("DELETE"), { params: Promise.resolve({ orgId, reminderId: orgTask.id }) });
    assert.equal(cancelled.status, 200);
  });
});

describe("run records", () => {
  it("show each run's status, reason and what Waka sent, only to people who can see the task", async () => {
    const chat = await db
      .insert(tables.chat)
      .values({
        organizationId: orgId,
        platform: "whatsapp",
        channelId: `whatsapp:test:${alice}`,
        chatType: "p2p",
      })
      .returning()
      .then(([row]) => requireRow(row));
    const reminder = await createReminder({
      organizationId: orgId,
      visibility: "personal",
      createdByUserId: alice,
      title: "runs",
      instruction: "x",
      timeZone: "Asia/Tokyo",
      schedule: { kind: "weekly", minuteOfDay: 9 * 60, weekdays: [1, 2, 3, 4, 5, 6, 7] },
    });
    const turn = async (at: Date, segment: { status: string; error?: string | null; parts: unknown[] }) => {
      const id = randomUUID();
      await db.insert(tables.message).values({ id, turnId: id, organizationId: orgId, chatId: chat.id, role: "user", parts: [] });
      await db
        .insert(tables.message)
        .values({
          id: randomUUID(),
          turnId: id,
          organizationId: orgId,
          chatId: chat.id,
          role: "assistant",
          status: segment.status,
          error: segment.error ?? null,
          parts: segment.parts as never,
        });
      await db.insert(tables.reminderOccurrence).values({ reminderId: reminder.id, scheduledAt: at, executedAt: at, status: "executed", messageId: id });
    };
    await turn(new Date(Date.now() - 3 * 3_600_000), {
      status: "done",
      parts: [
        { type: "tool-post_message", toolCallId: "a", state: "output-available", input: { message: "竞品 A 降价了 5%" }, output: { messageId: "m1" } },
        { type: "tool-send_file", toolCallId: "b", state: "output-available", input: { path: "/member/workspace/outputs/prices.xlsx" }, output: { filename: "prices.xlsx" } },
      ],
    });
    await turn(new Date(Date.now() - 2 * 3_600_000), {
      status: "done",
      parts: [{ type: "tool-post_message", toolCallId: "c", state: "output-error", input: { message: "hi" }, errorText: "whatsapp_send_failed" }],
    });
    await turn(new Date(Date.now() - 3_600_000), { status: "unknown", error: "worker_lost_mid_run", parts: [] });
    await db.insert(tables.reminderOccurrence).values({ reminderId: reminder.id, scheduledAt: new Date(), status: "failed", error: "whatsapp_send_failed" });

    as(alice);
    const items = await listRemindersForOrg({ organizationId: orgId, userId: alice, role: "admin" });
    const runs = items.items.find((item) => item.id === reminder.id)!.runs;
    assert.deepEqual(
      runs.map((item) => [item.status, item.reason, item.messages, item.files]),
      [
        ["failed", "whatsapp_send_failed", [], []],
        ["unknown", "worker_lost_mid_run", [], []],
        ["failed", "whatsapp_send_failed", [], []],
        ["delivered", null, ["竞品 A 降价了 5%"], ["prices.xlsx"]],
      ],
    );
    as(bob);
    assert.equal((await list()).some((item) => item.id === reminder.id), false);
  });
});

describe("file listing", () => {
  it("lists only files the member may download", async () => {
    const blobs = new MemoryBlobStore();
    const write = async (scope: FileScope, name: string) => {
      const fs = new ObjectFileSystem({ scope, blobs });
      await fs.mkdir(posix.dirname(`/${name}`), { recursive: true });
      await fs.writeFile(`/${name}`, name);
    };
    await write({ kind: "user", organizationId: orgId, userId: alice }, "alice-personal-salary.xlsx");
    // A private chat works in the member's personal space, so its files are the member's own. A group works in the team's.
    await write({ kind: "user", organizationId: orgId, userId: alice }, "workspace/inbox/alice-private-chat-contract.pdf");
    await write({ kind: "user", organizationId: orgId, userId: alice }, "workspace/tmp/scratch-output.txt");
    await write({ kind: "org", organizationId: orgId }, "group-chat-notes.md");
    await write({ kind: "org", organizationId: orgId }, "org-handbook.md");
    await write({ kind: "user", organizationId: orgId, userId: bob }, "bob-personal.txt");

    const names = async (userId: string) =>
      (await listWorkspaceFiles({ scope: { kind: "user", organizationId: orgId, userId }, blobs })).map((item) => item.filename).sort();

    const bobSees = await names(bob);
    assert.equal(bobSees.includes("alice-personal-salary.xlsx"), false);
    assert.equal(bobSees.includes("alice-private-chat-contract.pdf"), false);
    // A member reaches only their own space, which their private chats work in. The team's space, which groups work in, is not in it.
    assert.deepEqual(bobSees, ["bob-personal.txt"]);
    assert.deepEqual(await names(alice), ["alice-personal-salary.xlsx", "alice-private-chat-contract.pdf"]);
  });
});

describe("isPrivateChatTask", () => {
  it("locks private chat-app chats but not the member's own web chat", () => {
    assert.equal(isPrivateChatTask({ chatId: null }), false);
    assert.equal(isPrivateChatTask({ chatId: "c", chat: { chatType: "p2p", platform: "web" } }), false);
    assert.equal(isPrivateChatTask({ chatId: "c", chat: { chatType: "p2p", platform: "whatsapp" } }), true);
    assert.equal(isPrivateChatTask({ chatId: "c", chat: { chatType: "p2p", platform: "telegram" } }), true);
    assert.equal(isPrivateChatTask({ chatId: "c", chat: { chatType: "group", platform: "slack" } }), true);
    assert.equal(isPrivateChatTask({ chatId: "c", chat: { chatType: "group", platform: "imessage" } }), true);
  });
});
