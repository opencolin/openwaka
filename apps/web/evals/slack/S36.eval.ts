import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture, schedule } from "./fixture";
import { has, post, preview, question, reject } from "./flows";
import { bounded, until } from "./observe";

export default defineEval<typeof config>({
  description: "Teammates can steer one turn without taking over the requester's identity or live controls.",
  tags: ["slack-protocol"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      for (const follow of [false, true]) {
        const start = f.models.length;
        f.script = call => call.latest.includes("Friday") ? "Due Friday." : "Original deadline.";
        const { observed, answers } = await f.steer("Prepare a brief.", "Due Friday.", {}, follow, "bob");
        const calls = f.models.slice(start);
        const senders = observed.events.flatMap(e => e.type === "delivery.admitted" ? [e.data.principal?.id] : []);
        f.check(calls.length === 2 && calls.every(c => c.active.userId === f.users.alice) &&
          calls[1].latest.includes(f.users.bob) && senders.includes(f.alice.user) && senders.includes(f.bob.user),
          "both senders admitted, one caller retained");
        f.check(observed.events.filter(e => e.type === "turn.started" || e.type === "content.completed").map(e => e.type),
          "one turn and one completed reply", ["turn.started", "content.completed"]);
        f.check(answers.map(m => m.text), "one revised answer", ["Due Friday."]);
        const next = await f.turn("Confirm the deadline.", { actor: "bob", thread: answers[0].thread_ts });
        f.check(next.call.active.sessionId === calls[0].active.sessionId && next.call.active.turnId !== calls[0].active.turnId &&
          next.call.active.userId === f.users.bob && next.observed.events.some(e => e.type === "delivery.admitted" &&
            e.data.principal?.id === f.bob.user), "the next independent turn runs as Bob");
      }
    });
    for (const mode of ["idle", "active", "question"]) {
      await fixture(t, "protocol", async f => {
        // Only personal-account mode can park independent requests in the same root.
        if (mode === "active") await f.sql("UPDATE slack_connection SET allow_team_accounts_in_channels=false WHERE id=$1", f.installation);
        const asking = mode === "question";
        const alice = await f.pending([asking ? question() : schedule()], { channel: f.rooms.room });
        const msg = alice.cards[0], original = JSON.stringify(msg.blocks);
        const bob = mode === "active" ? await f.pending([schedule("Other check")], { actor: "bob", thread: alice.root }) : null;
        const value = asking ? "Stable" : "approve";
        if (!bob) {
          const before = f.models.length, hints = f.ephemeral.length;
          for (const text of ["yes", "1", "Start a separate report"]) {
            await f.message(text, { actor: "bob", thread: alice.root });
            await f.message(text, { actor: "bob", thread: alice.root, follow: true });
          }
          f.check(f.models.length === before && f.ephemeral.length === hints + 3 &&
            JSON.stringify(msg.blocks) === original, "only explicit mentions get a private notice, with no answer or withdrawal");
        }
        const before = f.calls.length;
        await f.click(msg, value, "bob");
        f.check(f.calls.slice(before).some(c => c.op === "chat.postEphemeral" && c.ok &&
          c.fields.text === "Only the person who requested this can respond to an open request." &&
          c.fields.user === f.users.bob && c.fields.channel === f.rooms.room && c.fields.thread_ts === alice.root),
          mode + " bystander gets a private explanation");
        f.check(!(await f.reminders()).length && !f.receipts.length && alice.session.pendingInteractions.length === 1 &&
          (!bob || bob.session.pendingInteractions.length === 1), mode + " cannot settle another member's request");
        if (bob) f.check(has(bob.cards[0], "deny") && f.messages.includes(bob.cards[0]), "Bob keeps his own active controls");
        const live = f.messages.includes(msg) && original === JSON.stringify(msg.blocks);
        f.check(live, "N2 " + mode + " retains original buttons");
        if (live) {
          await f.click(msg, value);
          const resumed = await bounded(alice.session.nextTurn(), "Alice's answer", f.signal, 12_000);
          f.check(resumed.events.some(e => e.type === "interaction.settled") &&
            (asking ? JSON.stringify(resumed.toolCalls).includes("Stable") : (await f.reminders()).length === 1), mode + " Alice succeeds via current message");
        } else f.check(false, mode + " Alice cannot use missing controls");
        f.script = () => "Request closed.";
        for (const [pending, actor] of [[alice, "alice"], [bob, "bob"]] as const) {
          if (!pending) continue;
          if (pending === alice && live) {
            await f.settled(pending.call);
            continue;
          }
          if (actor === "bob" && has(pending.cards[0], "deny")) await f.click(pending.cards[0], "deny", actor);
          else await f.message("Drop that request. New topic: say hello.", { thread: pending.root, actor });
          await bounded(pending.session.nextTurn(), "cleanup after mismatched answer", f.signal);
          await until("stop pending request", async () => !(await f.active()).some(row => row.sessionId === pending.session.id), f.signal);
        }
      });
    }
    await fixture(t, "protocol", async f => {
      const draft = await preview(f, "Private review");
      if (draft.review) {
        await f.click(draft.review, post, "bob");
        f.check(f.messages.includes(draft.review) && !f.messages.some(m => m.thread_ts === draft.root && m.user === f.users.bot),
          "synthetic requester mismatch leaves DM review untouched");
        await f.click(draft.review, reject);
      }
    });
  },
});
