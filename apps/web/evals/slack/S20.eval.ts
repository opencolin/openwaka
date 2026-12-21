import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { checkBeforeFirstPost, checkLateOpen } from "./companions";
import { fixture, schedule } from "./fixture";
import { has } from "./flows";
import { bounded } from "./observe";

export default defineEval<typeof config>({
  description: "Unmentioned revisions supersede pending work while assent and mentions of others preserve the controls.",
  tags: ["slack-protocol"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const variants = [
        [schedule()],
        [{ toolName: "ask_question", input: { question: "Which build?", options: [
          { label: "Nightly", description: "Latest build" }, { label: "Stable", description: "Released build" }] } }],
        [{ toolName: "connector_connect", input: { service: "linear", scope: "team", language: "en" } }],
      ];
      for (const [i, tools] of variants.entries()) {
        const actor = i === 2 ? "bob" : "alice";
        const colleagueId = actor === "alice" ? f.users.bob : f.users.alice;
        const protectedReplies = ["yes", `<@${colleagueId}> Could you check those bullet points?`];
        const before = f.models.length;
        const { root, session, cards } = await checkLateOpen(f, tools, actor, protectedReplies);
        f.check(f.models.length === before + 1, "replies in flight left the newly opened request pending");
        const card = cards[0], original = JSON.stringify(card.blocks);
        if (!await f.cache("follow", f.rooms.room, root)) await f.echo(f.rooms.room, root, "Earlier reply");
        const start = f.models.length;
        for (const text of protectedReplies) {
          await f.message(text, { actor, thread: root, follow: true });
          f.check(f.models.length === start && JSON.stringify(card.blocks) === original && !f.receipts.length,
            "assent or a message to a colleague left controls intact");
        }

        if (i === 0) {
          await f.message("Waka, summarize this thread.", { actor: "bob", thread: root, follow: true });
          f.check(f.models.length === start && session.pendingInteractions.length === 1 &&
            JSON.stringify(card.blocks) === original && !(await f.reminders()).length, "Bob's follow leaves Alice's request pending");
        }
        const value = i === 2 ? "waka_sign_in:cancel" : i === 1 ? "Nightly" : "approve";
        if (i === 2) {
          await f.click(card, value, "alice");
          f.check(session.pendingInteractions.length === 1, "a colleague cannot cancel the sign-in");
          f.check(JSON.stringify(card.blocks) === original, "the original sign-in controls remain available");
        }
        const id = session.pendingInteractions[0].interactionId;
        await f.click(card, value, actor);
        const resumed = await bounded(session.nextTurn(), "original control completion", f.signal, 15_000);
        f.check(resumed.events.some(e => e.type === "interaction.settled" && e.data.interactionId === id),
          "original request settled from Slack");
        if (i === 0) {
          f.check((await f.reminders()).length, "legitimate approval executed exactly once", 1);
          await f.sql('DELETE FROM reminder WHERE "organizationId"=$1', f.org);
        }
        if (i === 1) f.check(JSON.stringify(resumed.toolCalls).includes("Nightly"), "selected answer reached the question");
        if (i === 2) f.check(!f.receipts.length, "cancelled sign-in executed nothing");
      }
      const revision = "Shorten this into bullet points";
      // Eve also accepts option numbers as typed answers. A bare "1" must never approve.
      for (const [text, late] of [[revision, false], [revision, true], ["1", false]] as const) {
        const start = f.models.length;
        const { root, session, cards } = late ? await checkLateOpen(f, [schedule()], "alice", [text]) : await f.pending([schedule()]);
        const id = session.pendingInteractions[0].interactionId;
        if (!late) await f.message(text, { thread: root, follow: true });
        const revised = await bounded(session.nextTurn(), "unmentioned revision", f.signal, 15_000);
        revised.succeeded();
        f.check(revised.events.some(e => e.type === "interaction.settled" && e.data.interactionId === id &&
          e.data.outcome === "withdrawn" && e.data.reason === "superseded-by-message") &&
          !revised.events.some(e => e.type === "response.submitted"), "revision withdrew the pending approval without answering it");
        f.check(f.models.slice(start + 1).some(m => m.active.sessionId === session.id && m.active.userId === f.users.alice &&
          m.latest.includes(text)), "new model request contains the follow-up in the requester's session");
        f.check(!session.pendingInteractions.length && (!f.messages.includes(cards[0]) || !has(cards[0], "approve")),
          "withdrawn approval has no active controls");
        f.check((await f.reminders()).length, "revision did not execute the original request", 0);
      }
      await checkBeforeFirstPost(f);
    });
  },
});
