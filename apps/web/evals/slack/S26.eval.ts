import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { randomInt } from "node:crypto";
import { nodes, visibleText } from "./assertions";
import { envelope } from "./events";
import { scriptedTurn } from "./flows";

export default defineEval<typeof config>({
  description: "A colleague recovers a table price from shared context, cached blocks or a cold thread.",
  tags: ["slack-live"],
  timeoutMs: 360_000,
  async test(t) {
    await fixture(t, "live", async f => {
      const channel = f.rooms.room, vendor = "Elm Cloud", price = String(randomInt(1400, 9800));
      const markdown = "|Vendor|SLA|Monthly USD|\n|---|---|---|\n|Lake|99.9%|200|\n|Elm Cloud|99.99%|" + price + "|";
      const original = await scriptedTurn(f, [markdown], { channel }, "Compare the two plans in a table.");
      const source = original.posts.find(m => nodes(m.blocks).some(n => n.type === "table"));
      if (!source) throw new Error("No source table from the Slack renderer");
      f.check(visibleText(source.blocks).includes(price), "real rendered cell");
      const sessions = new Set([original.observed.sessionId]);
      for (const kind of ["both", "blocks", "cold"]) {
        const root = kind === "both" ? original.root : f.ts(90_000);
        const msg = { ...source, type: "message", ts: kind === "both" ? source.ts : f.ts(30_000), thread_ts: root,
          text: kind === "both" ? source.text : "" };
        if (kind !== "both") {
          f.messages.push({ channel, ts: root, user: f.users.alice, text: "Compare the plans." }, msg);
        }
        if (kind !== "cold") await f.send(envelope(f, msg));
        const before = f.count("conversations.replies");
        const bob = await f.turn("In the earlier comparison in this thread, which vendor has 99.99% availability and what is its monthly price in USD?", { actor: "bob", channel, thread: root });
        const sameRoot = kind === "both";
        const context = sameRoot ? bob.call.input : bob.call.input.split("<slack_thread_context>").at(-1)?.split("</slack_thread_context>")[0] ?? "";
        f.check((sameRoot ? bob.observed.sessionId === original.observed.sessionId : !sessions.has(bob.observed.sessionId)) &&
          context.includes(price) && context.includes(vendor), kind + " table in the correct thread session");
        sessions.add(bob.observed.sessionId);
        f.check(bob.reply.replaceAll(",", "").includes(price) && bob.reply.includes(vendor) &&
          !bob.observed.toolCalls.some(c => /file|doc|connector/.test(c.name)), kind + " correct without private source");
        if (kind === "cold") f.check(f.count("conversations.replies") > before, "hydrated from upstream");
      }
      const { readCurrentSlackChannelHistory } = await import("../../agent/lib/slack-channel-history");
      const root = f.ts(300_000);
      f.messages.push({ channel, ts: root, user: f.users.alice, text: "Manual lookup" },
        { ...source, thread_ts: root, ts: f.ts(230_000), text: "" });
      const auth = await f.roomAuth(channel, f.ts());
      const page = await readCurrentSlackChannelHistory(auth.current, { threadTs: root });
      f.check(JSON.stringify(page).includes("Manual lookup"), "manual reader reached the other thread");
      f.check(JSON.stringify(page).includes(price), "G3 manual history retains block-only table cells");
    });
  },
});
