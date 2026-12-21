import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import type { Fields } from "./assertions";
import { envelope } from "./events";
import { until } from "./observe";

export default defineEval<typeof config>({
  description: "Out-of-order message edits and stale hydration preserve the newest quoted price.",
  tags: ["slack-protocol"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const channel = f.rooms.room, root = f.ts(90_000);
      const first = await f.message("We need 120 seats at $45 each.", { ts: root });
      const initial = await until("initial mention", () => f.models[0], f.signal);
      await f.settled(initial);
      for (const [age, seats] of [[10_000, 180], [20_000, 150]]) {
        const ts = f.ts(age);
        await f.send(envelope(f, { type: "message", subtype: "message_changed", channel, event_ts: ts,
          previous_message: { ...first.msg, type: "message" }, message: { type: "message", user: f.users.alice, ts: root,
            text: "We need " + seats + " seats at $45 each.", edited: { user: f.users.alice, ts } } }));
      }
      // Edits are deliveries too. Wait for their turn so the next model request belongs to Bob.
      await f.settled(await until("out-of-order edit", () => f.models.find(m => m.latest.includes("150 seats")), f.signal));
      const { hydrateSlackThreadCache } = await import("../../agent/lib/slack-thread-cache");
      await hydrateSlackThreadCache(f.installation, channel, root, [first.msg], true);
      const cache = JSON.parse((await f.cache("thread", channel, root))!);
      const rows = cache.messages.filter((m: Fields) => m.ts === root);
      f.check(rows.length === 1 && rows[0].text.includes("180 seats"), "one row retains the newest edit");
      f.script = call => call.latest.includes("180 seats") ? "$8,100" : "$5,400";
      const result = await f.turn("How much in total?", { actor: "bob", thread: root });
      // The shared transcript retains prior versions. Only the current Slack context should quote the latest one.
      const current = result.call.latest.split("<slack_thread_context>")[1]?.split("</slack_thread_context>")[0] ?? "";
      f.check(result.call.active.sessionId === initial.active.sessionId && result.call.active.userId === f.users.bob && current.includes("180 seats") &&
        !/120 seats|150 seats/.test(current), "the shared session gets the latest quote in thread context");
      f.check(result.reply.includes("$8,100"), "calculation control");
    });
  },
});
