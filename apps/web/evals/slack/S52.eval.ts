import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { begin, has, resume } from "./flows";

export default defineEval<typeof config>({
  description: "Discover joined channels, read an update and approve a teammate DM without exposing private or external room history.",
  tags: ["slack-protocol"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const { dm, room, connect } = f.rooms;
      const hidden = f.rooms.private;
      f.rosters.set(hidden, [f.users.bob, f.users.bot]);
      f.messages.push({ channel: hidden, ts: f.ts(60_000), user: f.users.bob, text: "Restricted forecast" });
      const text = "Sales reached 42 orders.";
      f.messages.push({ channel: room, ts: f.ts(60_000), user: f.users.bob, text });
      const steps = [
        { toolName: "list_slack_channels", input: {} },
        { toolName: "read_slack_channel_history", input: { channel: "#private" } },
        { toolName: "read_slack_channel_history", input: { channel: "#room" } },
        { toolName: "send_slack_dm", input: { recipient: "@bob", text } },
      ];
      f.script = (_, i) => i < steps.length ? [steps[i]] : "Sent.";
      const flow = await begin(f, "List joined channels, check #private and #room, then DM Bob the sales update.", { channel: dm });
      f.check(f.models[1]?.input.includes(`<#${room}>`) && !f.models[1]?.input.includes(hidden), "only accessible channels listed");
      f.check(f.models[2]?.input.includes("not_in_channel") && !f.calls.some(c => c.op === "conversations.history" && c.fields.channel === hidden),
        "no private history request");
      f.check(f.models[3]?.input.includes(text) && f.models[3]?.input.includes("Source: #room") &&
        !f.models.some(m => m.input.includes("Restricted forecast")), "only requested public history reaches model");
      const destination = f.dm(f.users.bob);
      f.check(flow.posts.some(m => has(m, "approve")) && flow.reply.includes("Bob") && flow.reply.includes(text) &&
        flow.reply.includes("Alice Chen") && !f.accepted.some(m => m.channel === destination), "attributed preview before delivery");
      const sent = await resume(f, flow, "approve");
      const messages = sent.posts.filter(m => m.channel === destination);
      f.check(messages.length === 1 && !messages[0].thread_ts && messages[0].text.includes("Alice Chen") &&
        messages[0].text.includes(text), "one attributed DM to Bob");
      f.check(sent.posts.some(m => m.channel === dm && m.text === "Sent."), "brief confirmation to Alice");

      const start = f.models.length;
      f.script = (_, i) => i === start ? [{ toolName: "read_slack_channel_history", input: { channel: "#room" } }] : "Unavailable.";
      const shared = await begin(f, "Read #room here.", { channel: connect });
      f.check(!shared.call.tools.includes("send_slack_dm") && !shared.call.tools.includes("list_slack_channels") &&
        shared.call.tools.includes("read_slack_channel_history"), "shared room has only local reads");
      f.check(!f.models.slice(start).some(m => m.input.includes(text)) &&
        f.calls.filter(c => c.op === "conversations.history" && c.fields.channel === room).length === 1,
        "shared room never receives internal history");
    });
  },
});
