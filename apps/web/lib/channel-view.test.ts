import assert from "node:assert/strict";
import { describe, it } from "node:test";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  channelAction,
  deliverableCatalogIds,
  parseChannelViews,
  plainReasonKey,
  qrCountdown,
  reasonDetail,
  reasonParts,
  runAttemptOutcome,
  runRowChannelName,
  userFacingChannelName,
} from "./channel-view";

const now = Date.parse("2026-10-16T04:00:00.000Z");

describe("parseChannelViews", () => {
  it("reads the channel contract and lists only what the server sent", () => {
    const views = parseChannelViews({
      channels: [
        {
          platform: "whatsapp",
          phase: "connected",
          live: true,
          canDeliver: true,
          displayName: "WhatsApp",
          since: "2026-10-01T00:00:00.000Z",
          canManage: true,
          openUrl: "https://wa.me/15550001111",
        },
      ],
    });
    assert.equal(views.length, 1);
    assert.equal(views[0]?.platform, "whatsapp");
    assert.equal(views[0]?.phase, "connected");
    assert.equal(views[0]?.live, true);
    assert.equal(views[0]?.displayName, "WhatsApp");
    assert.equal(views[0]?.openUrl, "https://wa.me/15550001111");
    assert.deepEqual(deliverableCatalogIds(views), ["whatsapp"]);
    assert.deepEqual(parseChannelViews({ channels: [] }), []);
  });

  it("drops invalid or disconnected WhatsApp openUrls", () => {
    const views = parseChannelViews({
      channels: [
        { platform: "whatsapp", phase: "not_bound", live: false, canDeliver: false, displayName: "WhatsApp", since: null, canManage: true, openUrl: "https://wa.me/15550001111" },
        { platform: "whatsapp", phase: "connected", live: true, canDeliver: true, displayName: "WhatsApp", since: null, canManage: true, openUrl: "https://evil.example/15550001111" },
      ],
    });
    assert.equal(views[0]?.openUrl, null);
    assert.equal(views[1]?.openUrl, null);
  });

  it("does not treat a connected phase as live when the server says it is not", () => {
    const views = parseChannelViews({
      channels: [{ platform: "whatsapp", phase: "connected", live: false, canDeliver: false, displayName: "  ", since: null, canManage: false }],
    });
    assert.equal(views[0]?.live, false);
    assert.equal(views[0]?.displayName, null);
    assert.deepEqual(deliverableCatalogIds(views), []);
  });

  it("ignores legacy items, other platforms and unknown phases", () => {
    const views = parseChannelViews({
      canUnbind: true,
      items: [{ platform: "whatsapp", createdAt: "2026-10-03T00:00:00.000Z" }],
      channels: [
        { platform: "slack", phase: "connected", live: true, canDeliver: true, canManage: true },
        { platform: "whatsapp", phase: "scanning", live: false, canDeliver: false, canManage: true },
      ],
    });
    assert.deepEqual(views, []);
    assert.deepEqual(parseChannelViews({ items: [] }), []);
  });
});

describe("channel presentation", () => {
  it("picks one action per phase", () => {
    assert.equal(channelAction("not_bound"), "connect");
    assert.equal(channelAction("connected"), "manage");
  });

  it("formats the link code's expiry countdown", () => {
    assert.equal(qrCountdown("2026-10-16T04:01:05.000Z", now), "1:05");
    assert.equal(qrCountdown("2026-10-16T03:59:00.000Z", now), "0:00");
    assert.equal(qrCountdown(null, now), null);
  });

  it("never shows internal values or raw reason codes", () => {
    assert.equal(userFacingChannelName("internal", "zh"), "未指定");
    assert.equal(userFacingChannelName("whatsapp", "zh"), "WhatsApp");
    assert.equal(userFacingChannelName("imessage", "en"), "iMessage");
    assert.equal(userFacingChannelName("telegram", "pt-BR"), "Telegram");
    assert.equal(userFacingChannelName("internal", "de"), "Nicht festgelegt");
    assert.equal(userFacingChannelName("imessage", "de"), "iMessage");
    assert.notEqual(plainReasonKey("stale_socket"), "stale_socket");
    assert.equal(plainReasonKey("stale_socket"), "remindersReasonGeneric");
    assert.equal(plainReasonKey("whatsapp_not_linked"), "remindersReasonWhatsappNotLinked");
    assert.equal(plainReasonKey("whatsapp_not_paired"), "remindersReasonWhatsappNotPaired");
    assert.equal(plainReasonKey("imessage_not_linked"), "remindersReasonImessageNotLinked");
    assert.equal(plainReasonKey("imessage_not_configured"), "remindersReasonImessageNotConfigured");
    assert.equal(plainReasonKey("imessage_send_failed http=500"), "remindersReasonImessageSendFailed");
    assert.equal(reasonDetail("imessage_send_failed http=500"), "http=500");
  });

  it("maps a reason with detail by its code and keeps the detail for display", () => {
    const reason = "channel_not_connected http=502 body=quota exceeded";
    assert.equal(plainReasonKey(reason), "remindersReasonChannelNotConnected");
    assert.deepEqual(reasonParts(reason), { code: "channel_not_connected", detail: "http=502 body=quota exceeded" });
    assert.equal(reasonDetail(reason), "http=502 body=quota exceeded");
    assert.equal(reasonDetail("whatsapp_not_linked"), null);
    // For an unknown code, use generic copy and keep the whole reason as detail.
    assert.equal(reasonDetail("connector_unavailable upstream=503"), "connector_unavailable upstream=503");
    assert.equal(reasonDetail(null), null);
  });

  it("accepts a test run only after 2xx and falls back to the reminder channel", () => {
    assert.equal(runAttemptOutcome(201), "accepted");
    assert.equal(runAttemptOutcome(200), "accepted");
    assert.equal(runAttemptOutcome(400), "rejected");
    assert.equal(runRowChannelName(null, "whatsapp", "zh"), "WhatsApp");
    assert.equal(runRowChannelName("", "whatsapp", "en"), "WhatsApp");
    assert.equal(runRowChannelName("internal", "whatsapp", "zh"), "WhatsApp");
    assert.equal(runRowChannelName("whatsapp", "web", "zh"), "WhatsApp");
    assert.equal(runRowChannelName(null, null, "zh"), "未指定");
    // A task made in an iMessage chat is named after it, not WhatsApp and not "Not set".
    assert.equal(runRowChannelName("imessage", "imessage", "en"), "iMessage");
    assert.equal(runRowChannelName(null, "imessage", "en"), "iMessage");
  });

  it("returns an accepted run before the follow-up reload settles", () => {
    const source = fs.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "live-workbench.tsx"),
      "utf8",
    );
    const fn = source.slice(source.indexOf("const runReminderNow"), source.indexOf("const connectedChannels"));
    assert.equal(fn.includes("await reload"), false);
    assert.equal(fn.includes("refreshAfterAcceptedRun"), false);
    assert.match(fn, /void reload\(\)\.catch/);
    assert.match(fn, /return \{ ok: true/);
  });
});
