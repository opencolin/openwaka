import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { RunStatus } from "@waka/db/turn-outcome";

import type { ReminderItem, SimulationRecord } from "./state";
import {
  formatDuration,
  isChannelProblem,
  failingRun,
  matchesCreator,
  otherCreators,
  runHistoryCsv,
  shiftWeek,
  weekEntries,
  weekStartOf,
} from "./reminder-view-model";

const SH = "Asia/Shanghai";

function item(input: Partial<ReminderItem> & { id: string }): ReminderItem {
  return {
    title: input.id,
    instruction: "",
    schedule: { kind: "weekly", time: "09:00", weekdays: [1, 2, 3, 4, 5, 6, 7] },
    timeZone: SH,
    channel: "whatsapp",
    chatId: null,
    chatType: null,
    visibility: "personal",
    createdBy: null,
    mine: true,
    canManage: true,
    runCount: 0,
    status: "active",
    nextRunAt: null,
    createdAt: "",
    contextMode: "conversation",
    aisaBudgetMicros: null,
    simulationHistory: [],
    ...input,
  };
}

function run(status: RunStatus, runAt: string): SimulationRecord {
  return { id: `${status}-${runAt}`, number: 1, trigger: "schedule", triggeredBy: null, durationMs: null, runAt, status, summary: "", messages: [], files: [], channelUsed: "whatsapp" };
}

describe("failing filter", () => {
  it("uses the latest run for active tasks and the scheduled slot for completed tasks", () => {
    assert.equal(Boolean(failingRun(item({ id: "a", simulationHistory: [run("failed", "2026-11-04T01:00:00Z")] }))), true);
    assert.equal(Boolean(failingRun(item({ id: "b", simulationHistory: [run("missed", "2026-11-04T01:00:00Z")] }))), true);
    // Check only the latest run. An earlier failure does not count if the latest run delivered.
    assert.equal(Boolean(failingRun(item({ id: "c", simulationHistory: [run("delivered", "2026-11-04T02:00:00Z"), run("failed", "2026-11-04T01:00:00Z")] }))), false);
    assert.equal(Boolean(failingRun(item({ id: "d", status: "paused", simulationHistory: [run("failed", "2026-11-04T01:00:00Z")] }))), false);
    assert.equal(Boolean(failingRun(item({ id: "e" }))), false);
    const failure = run("failed", "2026-11-04T01:00:00Z");
    const manual = { ...run("delivered", "2026-11-04T02:00:00Z"), trigger: "manual" as const };
    assert.equal(failingRun(item({ id: "f", status: "completed", simulationHistory: [manual, failure] })), failure);
    assert.equal(failingRun(item({ id: "g", status: "completed", simulationHistory: [manual] })), undefined);
  });
});

describe("run helpers", () => {
  it("knows which failures a reconnect fixes", () => {
    assert.equal(isChannelProblem("channel_not_connected"), true);
    assert.equal(isChannelProblem("whatsapp_not_linked"), true);
    assert.equal(isChannelProblem("whatsapp_not_paired"), true);
    assert.equal(isChannelProblem("imessage_not_linked"), true);
    assert.equal(isChannelProblem("imessage_not_configured"), true);
    assert.equal(isChannelProblem("imessage_send_failed"), false);
    assert.equal(isChannelProblem("model_failed"), false);
    assert.equal(isChannelProblem(null), false);
  });

  it("formats durations", () => {
    assert.equal(formatDuration(4_200, "en"), "4s");
    assert.equal(formatDuration(4_200, "zh"), "4 秒");
    assert.equal(formatDuration(125_000, "en"), "2m 5s");
    assert.equal(formatDuration(120_000, "zh"), "2 分钟");
    assert.equal(formatDuration(3_900_000, "en"), "1h 5m");
  });

  it("filters by creator", () => {
    const ada = { id: "ada", name: "Ada", image: null };
    const bob = { id: "bob", name: "Bob", image: null };
    const rows = [
      item({ id: "mine", createdBy: { id: "me", name: "Me", image: null } }),
      item({ id: "ada", mine: false, createdBy: ada }),
      item({ id: "bob", mine: false, createdBy: bob }),
      item({ id: "ownerless", mine: false, createdBy: null }),
    ];
    assert.deepEqual(otherCreators(rows), [ada, bob].map(({ id, name }) => ({ id, name })));
    assert.deepEqual(rows.filter((row) => matchesCreator(row, "mine")).map((row) => row.id), ["mine"]);
    assert.deepEqual(rows.filter((row) => matchesCreator(row, "user:bob")).map((row) => row.id), ["bob"]);
    assert.deepEqual(rows.filter((row) => matchesCreator(row, "none")).map((row) => row.id), ["ownerless"]);
    assert.equal(rows.filter((row) => matchesCreator(row, "anyone")).length, 4);
  });
});

describe("calendar week", () => {
  // Wednesday, 2026-11-04 at 12:00 in Shanghai.
  const now = new Date("2026-11-04T04:00:00Z");

  it("starts the week on Monday in the viewer's time zone", () => {
    assert.equal(weekStartOf(now, SH).toISOString(), "2026-11-01T16:00:00.000Z");
    assert.equal(shiftWeek(weekStartOf(now, SH), 1, SH).toISOString(), "2026-11-08T16:00:00.000Z");
    assert.equal(shiftWeek(weekStartOf(now, SH), -1, SH).toISOString(), "2026-10-25T16:00:00.000Z");
  });

  it("puts past runs and upcoming slots on their days", () => {
    const start = weekStartOf(now, SH);
    const entries = weekEntries(
      [item({ id: "daily", simulationHistory: [run("failed", "2026-11-03T01:00:00Z"), run("delivered", "2026-11-02T01:00:00Z")] })],
      start,
      SH,
      now,
    );
    // Monday and Tuesday ran. Wednesday's 09:00 slot has passed without a catch-up run, leaving four slots from Thursday to Sunday.
    assert.deepEqual(
      entries.map((entry) => [entry.day, entry.minute, entry.kind, entry.status]),
      [
        [0, 540, "run", "delivered"],
        [1, 540, "run", "failed"],
        [3, 540, "upcoming", null],
        [4, 540, "upcoming", null],
        [5, 540, "upcoming", null],
        [6, 540, "upcoming", null],
      ],
    );
  });

  it("collapses an interval task into one cell a day, and skips paused tasks' future", () => {
    const start = weekStartOf(now, SH);
    const entries = weekEntries(
      [
        item({ id: "often", schedule: { kind: "interval", everyMinutes: 60, at: "2026-11-01T00:00" } }),
        item({ id: "paused", status: "paused" }),
      ],
      start,
      SH,
      now,
    );
    assert.equal(entries.some((entry) => entry.reminderId === "paused"), false);
    const wednesday = entries.filter((entry) => entry.day === 2);
    assert.equal(wednesday.length, 1);
    // Eleven runs from 13:00 through 23:00.
    assert.deepEqual([wednesday[0]?.minute, wednesday[0]?.count], [13 * 60, 11]);
    assert.equal(entries.find((entry) => entry.day === 3)?.count, 24);
  });

  it("places a task in another time zone by the viewer's clock", () => {
    const start = weekStartOf(now, SH);
    // Daily at 21:00 in New York is 10:00 the next day in Shanghai for these dates.
    const entries = weekEntries([item({ id: "ny", timeZone: "America/New_York", schedule: { kind: "weekly", time: "21:00", weekdays: [3] } })], start, SH, now);
    assert.deepEqual(entries.map((entry) => [entry.day, entry.minute]), [[3, 600]]);
  });

  it("shows a one-off task once", () => {
    const start = weekStartOf(now, SH);
    const entries = weekEntries([item({ id: "once", schedule: { kind: "once", at: "2026-11-06T18:30" } })], start, SH, now);
    assert.deepEqual(entries.map((entry) => [entry.day, entry.minute, entry.kind]), [[4, 18 * 60 + 30, "upcoming"]]);
  });
});

describe("run history CSV export", () => {
  it("writes a UTF-8 BOM, header, and one row per run including delivered messages, files, channel and triggerer", () => {
    const done = {
      ...run("delivered", "2026-11-04T01:00:00Z"),
      number: 2,
      trigger: "manual" as const,
      triggeredBy: { id: "u1", name: "Alice", image: null },
      channelUsed: "web",
      durationMs: 1500,
      reason: null,
      summary: "",
      messages: ["今日汇总：销售增长 12%", "详见附件"],
      files: ["sales.xlsx", "summary.pdf"],
    };
    const failed = {
      ...run("failed", "2026-11-05T01:00:00Z"),
      number: 3,
      trigger: "schedule" as const,
      channelUsed: "whatsapp",
      durationMs: null,
      reason: "whatsapp_window_closed",
      summary: "whatsapp_window_closed",
      messages: [],
      files: [],
    };
    assert.equal(
      runHistoryCsv([failed, done]),
      "\uFEFFrun_number,timestamp,status,trigger,triggered_by,channel,duration_ms,reason,messages,files\r\n" +
        "3,2026-11-05T01:00:00Z,failed,schedule,,whatsapp,,whatsapp_window_closed,,\r\n" +
        '2,2026-11-04T01:00:00Z,delivered,manual,Alice,web,1500,,"今日汇总：销售增长 12%\n\n详见附件","sales.xlsx, summary.pdf"\r\n',
    );
    assert.equal(
      runHistoryCsv([]),
      "\uFEFFrun_number,timestamp,status,trigger,triggered_by,channel,duration_ms,reason,messages,files\r\n",
    );
  });

  it("quotes commas, quotes and newlines, and neutralizes formula prefixes across text columns", () => {
    const tricky = {
      ...run("failed", "2026-11-04T01:00:00Z"),
      triggeredBy: { id: "u1", name: "@admin", image: null },
      reason: '=HYPERLINK("https://example.com","click"), then\nsecond line',
      summary: '=HYPERLINK("https://example.com","click"), then\nsecond line',
      messages: ["- Bullet item 1\n- Bullet item 2"],
      files: ["=evil.csv"],
    };
    const csv = runHistoryCsv([tricky]);
    assert.ok(csv.includes(",'@admin,"));
    assert.ok(csv.includes(`"'=HYPERLINK(""https://example.com"",""click""), then\nsecond line"`));
    assert.ok(csv.includes(`"'- Bullet item 1\n- Bullet item 2"`));
    assert.ok(csv.includes(",'=evil.csv\r\n"));
    for (const reason of ["+1+1", "-1+1", "@SUM(A1:A2)", "  =1+1", "\t=1+1"]) {
      assert.ok(runHistoryCsv([{ ...tricky, reason, summary: reason }]).includes(`,'${reason},`), reason);
    }
    for (const reason of ["\n=1+1", "\r=1+1"]) {
      assert.ok(runHistoryCsv([{ ...tricky, reason, summary: reason }]).includes(`,"'${reason}",`), JSON.stringify(reason));
    }
    // Ordinary text starting with a letter is left alone.
    const clean = { ...run("delivered", "2026-11-04T01:00:00Z"), messages: ["All good"], files: ["report.pdf"] };
    assert.ok(runHistoryCsv([clean]).includes(",All good,report.pdf\r\n"));
  });
});
