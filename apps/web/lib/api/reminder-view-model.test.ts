import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextSlotAfter } from "@waka/db/reminder-schedule";

import {
  cadenceOf,
  defaultOnceAt,
  describeSchedule,
  duplicateOnceAt,
  soonOnceAt,
  formatClockIn,
  mapApiReminderToDemo,
  scheduleFromForm,
  scheduleRunsPerDay,
} from "./reminder-view-model";
import { decideWorkbenchGate } from "./workbench-gate";

describe("map org API → demo", () => {
  it("maps scheduled tasks with structured schedules and run records", () => {
    const own = mapApiReminderToDemo({
      id: "r1",
      title: "Ping",
      instruction: "Check stock",
      status: "active",
      schedule: { kind: "weekly", time: "09:00", weekdays: [1, 2, 3, 4, 5] },
      timeZone: "Asia/Tokyo",
      channel: "whatsapp",
      visibility: "personal",
      createdBy: { id: "u1", name: "Ada", image: null },
      mine: true,
      canManage: true,
      runCount: 7,
      nextRunAt: "2026-10-15T00:00:00.000Z",
      createdAt: "2026-10-14T00:00:00.000Z",
      runs: [
        {
          id: "occ-1",
          number: 7,
          trigger: "manual",
          triggeredBy: { id: "u1", name: "Ada", image: null },
          durationMs: 4200,
          status: "delivered",
          taskOutcome: "partial",
          channel: "whatsapp",
          runAt: "2026-10-15T00:00:05.000Z",
          messages: ["竞品 A 降价了", 3],
          files: ["prices.xlsx"],
        },
      ],
    });
    assert.deepEqual(own.schedule, { kind: "weekly", time: "09:00", weekdays: [1, 2, 3, 4, 5] });
    assert.equal(own.timeZone, "Asia/Tokyo");
    assert.equal(own.channel, "whatsapp");
    assert.equal(own.visibility, "personal");
    assert.deepEqual(own.createdBy, { id: "u1", name: "Ada", image: null });
    assert.equal(own.mine, true);
    assert.equal(own.canManage, true);
    assert.equal(own.runCount, 7);
    assert.equal(own.simulationHistory[0]?.taskOutcome, "partial");
    assert.equal(own.simulationHistory[0]?.status, "delivered");
    assert.equal(own.simulationHistory[0]?.number, 7);
    assert.equal(own.simulationHistory[0]?.trigger, "manual");
    assert.equal(own.simulationHistory[0]?.triggeredBy?.name, "Ada");
    assert.equal(own.simulationHistory[0]?.durationMs, 4200);
    assert.equal(own.instruction, "Check stock");
    assert.deepEqual(own.simulationHistory[0]?.messages, ["竞品 A 降价了"]);
    assert.deepEqual(own.simulationHistory[0]?.files, ["prices.xlsx"]);
    assert.equal(own.simulationHistory[0]?.channel, "whatsapp");

    const group = mapApiReminderToDemo({ id: "r2", title: "Group", status: "paused", channel: "whatsapp", visibility: "org", chatType: "group", chatId: "c1" });
    assert.equal(group.channel, "whatsapp");
    assert.equal(group.visibility, "org");
    assert.equal(group.chatId, "c1");
    assert.equal(group.createdBy, null);
    assert.equal(group.canManage, false);
    assert.equal(group.schedule, null);
    assert.equal(group.timeZone, "UTC");

    const failed = mapApiReminderToDemo({
      id: "r6",
      title: "Failed delivery",
      status: "completed",
      runs: [{ id: "occ-1", status: "failed", reason: "whatsapp_not_linked", channel: "whatsapp", runAt: "2026-10-15T02:00:00.000Z" }],
    });
    assert.equal(failed.status, "completed");
    assert.equal(failed.simulationHistory[0]?.reason, "whatsapp_not_linked");
    assert.equal(failed.simulationHistory[0]?.summary, "whatsapp_not_linked");

    // A task made in an iMessage chat keeps its channel instead of falling back to WhatsApp.
    const imessage = mapApiReminderToDemo({
      id: "r7",
      title: "From iMessage",
      status: "active",
      channel: "imessage",
      chatType: "p2p",
      chatId: "c2",
      runs: [{ id: "occ-2", status: "failed", reason: "imessage_not_linked", channel: "imessage", runAt: "2026-10-15T02:00:00.000Z" }],
    });
    assert.equal(imessage.channel, "imessage");
    assert.equal(imessage.simulationHistory[0]?.channel, "imessage");
    assert.equal(imessage.simulationHistory[0]?.channelUsed, "imessage");

  });

  it("turns the form into the structured schedule and back", () => {
    const form = { at: "2026-10-15T09:30", time: "08:15", weekdays: [3, 1], dayOfMonth: 31, everyMinutes: 45 };
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "once" }), { kind: "once", at: "2026-10-15T09:30" });
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "daily" }), { kind: "weekly", time: "08:15", weekdays: [1, 2, 3, 4, 5, 6, 7] });
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "workdays" }), { kind: "weekly", time: "08:15", weekdays: [1, 2, 3, 4, 5] });
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "weekly" }), { kind: "weekly", time: "08:15", weekdays: [1, 3] });
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "monthly" }), { kind: "monthly", time: "08:15", dayOfMonth: 31 });
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "interval" }), { kind: "interval", everyMinutes: 45 });
    assert.deepEqual(scheduleFromForm({ ...form, cadence: "interval", intervalStart: "2026-10-15T10:00" }), {
      kind: "interval",
      everyMinutes: 45,
      at: "2026-10-15T10:00",
    });
    for (const cadence of ["once", "daily", "workdays", "weekly", "monthly", "interval"] as const) {
      assert.equal(cadenceOf(scheduleFromForm({ ...form, cadence })), cadence);
    }
    assert.equal(describeSchedule({ kind: "weekly", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, "zh"), "每个工作日 09:00");
    assert.equal(describeSchedule({ kind: "weekly", time: "09:00", weekdays: [1, 3] }, "en"), "Every Mon, Wed 09:00");
    assert.equal(describeSchedule({ kind: "interval", everyMinutes: 120 }, "zh"), "每 2 小时");
    assert.equal(describeSchedule({ kind: "interval", everyMinutes: 60 }, "de"), "Stündlich");
    assert.equal(describeSchedule({ kind: "interval", everyMinutes: 120 }, "de"), "Alle 2 Std.");
    assert.equal(describeSchedule({ kind: "interval", everyMinutes: 45 }, "de"), "Alle 45 Min.");
    assert.equal(describeSchedule({ kind: "weekly", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, "de"), "Montag bis Freitag um 09:00 Uhr");
    assert.equal(scheduleRunsPerDay({ kind: "interval", everyMinutes: 30 }), 48);
    assert.equal(scheduleRunsPerDay({ kind: "interval", everyMinutes: 240 }), 6);
    assert.equal(scheduleRunsPerDay({ kind: "monthly", time: "09:00", dayOfMonth: 1 }), 1);
  });

  it("shows a run status it does not know as unknown, not as pending", () => {
    const base = { id: "r", title: "t", instruction: "i", status: "active", timeZone: "Asia/Shanghai", schedule: { kind: "once", at: "2026-11-04T09:00" } };
    const mapped = mapApiReminderToDemo({ ...base, runs: [{ id: "a", status: "claimed" }, { id: "b" }, { id: "c", status: "missed" }] } as never);
    assert.deepEqual(mapped.simulationHistory.map((run) => run.status), ["unknown", "unknown", "missed"]);
  });

  it("duplicates a future local minute at its original instant and resets an expired minute", () => {
    const now = new Date("2026-12-19T11:00Z");
    const at = "2026-12-19T06:00";
    const source = "America/Los_Angeles";
    assert.deepEqual(duplicateOnceAt(at, source, source, now), { at, timeZone: source });
    assert.deepEqual(duplicateOnceAt(at, source, "Asia/Shanghai", now), { at: "2026-12-19T22:00", timeZone: "Asia/Shanghai" });
    assert.deepEqual(duplicateOnceAt("2026-12-19T03:00", source, "UTC", now), { at: "2026-12-19T12:00", timeZone: "UTC" });
    // 06:17 UTC is the second 01:17 in New York, which its wall clock cannot express.
    assert.deepEqual(duplicateOnceAt("2026-11-01T06:17", "UTC", "America/New_York", new Date("2026-11-01T06:15Z")), {
      at: "2026-11-01T06:17", timeZone: "UTC",
    });
  });

  it("keeps immediate and default one-offs in the future across repeated hours", () => {
    for (const [zone, from] of [
      ["America/New_York", "2026-11-01T05:15Z"], ["America/New_York", "2026-11-01T05:59Z"],
      ["America/New_York", "2026-11-01T06:15Z"], ["Europe/Berlin", "2026-10-25T00:15Z"],
      ["Europe/Berlin", "2026-10-25T01:15Z"], ["Europe/Berlin", "2026-12-01T01:15Z"],
    ] as const) {
      const now = new Date(from);
      assert.equal(Date.parse(soonOnceAt(now)), now.getTime() + 2 * 60_000);
      const slot = nextSlotAfter({ kind: "once", at: defaultOnceAt(zone, now) }, zone, now);
      assert.ok(slot && slot.getTime() >= now.getTime() + 60 * 60_000, from);
    }
  });

  it("defaults a one-shot to an hour ahead and formats instants in the task's time zone", () => {
    const from = new Date("2026-10-15T02:00:00.000Z");
    assert.equal(defaultOnceAt("Asia/Shanghai", from), "2026-10-15T11:00");
    assert.equal(defaultOnceAt("America/New_York", from), "2026-10-14T23:00");
    assert.equal(formatClockIn(new Date("2026-10-15T00:00:00Z"), "Asia/Tokyo", "zh", from), "10月15日 09:00");
    assert.equal(formatClockIn(new Date("2026-10-15T00:00:00Z"), "Asia/Tokyo", "de", from), "15. Okt 09:00");
  });
});

describe("workbench snapshot", () => {
  it("sends signed-out users to account and signed-in users without an org to create one", () => {
    assert.equal(decideWorkbenchGate("loading"), "loading");
    assert.equal(decideWorkbenchGate("unavailable", "not signed in"), "signed-out");
    assert.equal(decideWorkbenchGate("unavailable", "no organization"), "needs-org");
    assert.equal(decideWorkbenchGate("unavailable", "HTTP 500"), "error");
    assert.equal(decideWorkbenchGate("unavailable", "unreachable"), "error");
    assert.equal(decideWorkbenchGate("ready"), "ready");
  });

});
