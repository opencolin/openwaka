import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { begin, card, click, has, post, resume } from "./flows";
import { dispatchTask } from "./tasks";

export default defineEval<typeof config>({
  description: "Post to a joined channel and deliver approved team schedules as new posts, with private review in Slack Connect.",
  tags: ["slack-protocol"],
  timeoutMs: 240_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      f.script = (_, i) => i === 0 ? [{ toolName: "post_to_slack_channel", input: { channel: "#private", text: "Monthly totals" } }] : "Posted.";
      const sent = await begin(f, "Post Monthly totals in #private.");
      const root = sent.posts.find(m => m.channel === f.rooms.private);
      f.check(root?.text === "Monthly totals\n\n_From Alice Chen via Waka_" && !root.thread_ts &&
        !!await f.cache("follow", root.channel, root.ts), "attributed new post starts a followed thread");
      f.check(sent.posts.some(m => m.channel === f.rooms.room && m.thread_ts === sent.root && m.text === "Posted."), "confirmation stays in the original thread");

      const link = `https://team.slack.com/archives/${f.rooms.private}/p${root?.ts.replace(".", "")}`;
      const next = f.models.length;
      const text = `<@${f.users.bob}> Totals confirmed.`;
      f.script = (_, i) => i === next ? [{ toolName: "post_to_slack_channel", input: { threadTs: link, text } }] : "Replied.";
      const reply = await begin(f, "#e2e Reply to " + link + " with " + text, { channel: f.rooms.dm });
      const replies = reply.posts.filter(m => m.channel === f.rooms.private);
      f.check(replies.length === 1 && replies[0].thread_ts === root?.ts &&
        replies[0].text === text + "\n\n_From Alice Chen via Waka_", "DM request preserves the mention in one attributed thread reply");
      f.check(reply.posts.some(m => m.channel === f.rooms.dm && m.text === "Replied."), "thread confirmation returns to the DM");

      for (const name of ["room", "connect"] as const) {
        const channel = f.rooms[name], title = "Digest for " + name;
        const at = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16).replace("T", " ");
        const input = { title, instruction: "Report sales", kind: "once", at, slackChannel: name === "room" ? "current" : "#connect" };
        const from = f.models.length;
        f.script = (_, i) => i === from ? [{ toolName: "schedule_task", input }] : "Saved.";
        const flow = await begin(f, "Schedule " + title, { channel: name === "room" ? channel : f.rooms.dm });
        f.check(flow.posts.some(m => has(m, "approve")) && flow.reply.includes("#" + name) &&
          !(await f.reminders()).some(r => r.title === title), "named destination before approval " + name);
        await resume(f, flow, "approve");
        const [task] = await f.sql<{ id: string; chatId: string; key: string; mode: string; visibility: string }>(
          'SELECT r.id,r."chatId",c."channelId" AS key,r."contextMode" AS mode,r.visibility FROM reminder r JOIN chat c ON c.id=r."chatId" WHERE r."organizationId"=$1 AND r.title=$2', f.org, title);
        f.check(task?.key === channel && task.mode === "task" && task.visibility === "org", "channel team task " + name);
        const start = f.accepted.length;
        const first = f.models.length;
        const digest = title + " @" + f.profiles.get(f.users.bob)!.real_name;
        f.script = (_, i) => i === first ? [{ toolName: "bash", input: { command: "echo sales > report.csv" } }]
          : i === first + 1 ? [{ toolName: "send_file", input: { path: "/team/workspace/report.csv" } }] : digest;
        const run = await dispatchTask(f, { ...task, title });
        const result = await run.observe();
        f.check(!result.call.tools.includes("post_to_slack_channel"), "no interactive post tool on schedule " + name);
        if (name === "connect") {
          const review = card(f, post, start);
          f.check(review?.channel === f.dm(f.users.alice) && !result.posts.some(m => m.channel === channel) &&
            JSON.stringify(review.blocks).includes("new post"), "review a new channel post privately");
          if (review) await click(f, review, post);
        }
        const posts = f.accepted.slice(start).filter(m => m.channel === channel);
        const expected = name === "room" ? `${title} <@${f.users.bob}>` : digest;
        f.check(posts.length === 2 && posts.every(m => !m.thread_ts) && posts.some(m => m.text === expected), "one top-level report " + name);
        f.check(posts.some(m => m.files) && result.turn.toolCalls.some(c => c.name === "send_file" && c.status === "completed"),
          "approved attachment delivered at channel level " + name);
      }
    });
  },
});
