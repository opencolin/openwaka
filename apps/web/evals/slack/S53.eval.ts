import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { envelope } from "./events";
import { fixture } from "./fixture";
import { begin, has, resume } from "./flows";
import { bounded } from "./observe";
import { dispatchTask, seedTask } from "./tasks";

export default defineEval<typeof config>({
  description: "Mute and resume a thread, stop a live reply and move a team schedule to a top-level channel post.",
  tags: ["slack-protocol"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const channel = f.rooms.room;
      const { root } = await f.turn("Summarize sales.", { channel });
      const thread = { channel, thread: root };
      const before = f.models.length;
      const { msg } = await f.message("!mute", { ...thread, follow: true });
      await f.echo(channel, root, "Late delivery");
      await f.message("The forecast is 42.", { ...thread, actor: "bob", follow: true });
      f.check(f.calls.filter(c => c.op === "reactions.add" && c.fields.name === "mute" && c.fields.timestamp === msg.ts).length,
        "one mute reaction", 1);
      f.check(f.models.length === before && !!await f.cache("mute", channel, root) &&
        (await f.cache("thread", channel, root))?.includes("forecast is 42"), "muted discussion stays cached without a turn");
      const resumed = await f.turn("What was the forecast?", thread);
      f.check(!await f.cache("mute", channel, root) && resumed.call.input.includes("forecast is 42"), "mention resumes with context");
      await f.turn("Waka, what about last month?", { ...thread, follow: true });

      const gate = f.hold(), index = f.models.length, start = f.accepted.length;
      const pending = f.message("Write a long report.", thread);
      try {
        await bounded(gate.entered, "active reply", f.signal);
        const stop = await f.message("!stop", { ...thread, actor: "bob" });
        await f.send(envelope(f, { ...stop.msg, type: "message" }));
        f.check((await f.settled(f.models[index])).outcome, "text stop cancels the active turn", "cancelled");
        f.check(f.models.length === index + 1 && f.accepted.slice(start).filter(m =>
          m.thread_ts === root && m.text === "Stopped by <@" + f.users.bob + ">").length === 1, "one attributed note, no new model call");
      } finally { gate.release(); await pending; }

      const task = await seedTask(f, channel, root, "Sales report");
      const first = f.models.length;
      f.script = (_, i) => i === first ? [{ toolName: "update_scheduled_task", input: { id: task.id, slackChannel: "#private" } }] : "Moved.";
      const flow = await begin(f, "Move the sales report to #private.");
      const destination = async () => (await f.sql<{ chatId: string; key: string; owner: string }>(
        'SELECT r."chatId", c."channelId" AS key, c."threadRootId" AS owner FROM reminder r JOIN chat c ON c.id=r."chatId" WHERE r.id=$1',
        task.id))[0];
      f.check(flow.posts.some(m => has(m, "approve")) && flow.reply.includes("New destination: #private") &&
        (await destination()).chatId === task.chatId, "named destination before any change");
      await resume(f, flow, "approve");
      const moved = await destination();
      f.check((await f.reminders()).length === 1 && moved.key === f.rooms.private && moved.owner === f.alice.member,
        "same task, creator and new channel");
      f.script = () => "This week's sales.";
      const result = await (await dispatchTask(f, { ...task, ...moved })).observe();
      f.check(result.posts.length === 1 && result.posts[0].channel === f.rooms.private && !result.posts[0].thread_ts &&
        result.posts[0].text === "This week's sales.", "scheduled run reaches only the new channel at top level");
    });
  },
});
