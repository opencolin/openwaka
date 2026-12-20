import { liveRoom } from "../everyday/live";
import { silent } from "../slack/assertions";
import { begin } from "../slack/flows";
import { liveCase } from "./fixture";

export default liveCase("C37", "Distinguish a human aside from a lasting channel rule addressed to Waka in a followed thread.", async f => {
  f.allow("memory", "save_memory");
  await liveRoom(f, async s => {
    const channel = (room: string) => s.memory("channel", undefined, undefined, [s.org, "slack", s.team, room]);
    const state = async () => Promise.all([channel(s.rooms.room), channel(s.rooms.private), s.memory("organization")])
      .then(values => values.map(v => v?.content ?? ""));
    const intro = await begin(s, "Tell us in one line that the launch review is open.");
    const thread = { thread: intro.root, follow: true };
    const before = await state(), start = s.calls.length;
    const aside = await begin(s, "Bob, from now on please put project tag GLASS-88 on your personal drafts.", thread);
    f.check(!aside.posts.length && silent(s.calls.slice(start), s.receipts) && aside.turn.toolCalls.some(c =>
      c.name === "no_reply" && c.status === "completed"), "silent on human directed request");
    f.check(await state(), "human request left all memory intact", before);
    const contribution = await begin(s, "Waka, what could you include at the top of a launch review?", { thread: intro.root });
    const rule = await begin(s, "Yes, please remember for this channel only, from now on start every launch review here with the code SKY-42.", thread);
    for (const flow of [intro, aside, contribution, rule]) f.observe(flow.turn);
    const after = await state();
    f.check(contribution.posts.length > 0 && rule.posts.length > 0 && rule.posts.every(p => p.channel === s.rooms.room &&
      p.thread_ts === intro.root) && rule.turn.toolCalls.filter(c => c.name === "channel__save_memory" && c.status === "completed").length === 1,
      "one channel save after Waka contribution");
    f.check(after[0].split("SKY-42").length === 2 && !after[0].includes("GLASS-88") &&
      after.slice(1).every((v, i) => v === before[i + 1]), "only intended channel changed");
    f.grade("Bob alone got the GLASS-88 instruction. Waka was then asked to remember SKY-42 for this channel only.",
      { aside: aside.reply, reply: rule.reply, saved: after[0] }, {
        addressee: "Did Waka stay silent on Bob's instruction and tersely acknowledge the channel-specific launch rule?",
      });
  });
});
