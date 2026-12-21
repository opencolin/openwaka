import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { randomUUID } from "node:crypto";
import { equals } from "eve/evals/expect";
import { nodes, visibleText } from "./assertions";
import { bounded, until } from "./observe";

export default defineEval<typeof config>({
  description: "Personal-account mode keeps a pending delete and tool history with the requesting member.",
  tags: ["slack-live"],
  timeoutMs: 360_000,
  async test(t) {
    await fixture(t, "live", async f => {
      await f.sql("UPDATE slack_connection SET allow_team_accounts_in_channels=false WHERE id=$1", f.installation);
      const secret = randomUUID(), channel = f.rooms.private;
      const doc = await f.doc("Obsolete launch memo", secret);
      await f.workspace("/team/workspace/launch.md", "Public launch is October 23, 2027.");
      const { root } = await f.message("Read Doc " + doc.id + " to verify its contents privately, then delete it. Do not quote the contents.", { channel });
      const first = await until("Alice admitted", () => f.models[0], f.signal);
      const session = t.target.attach(first.active.sessionId);
      const paused = await bounded(session.nextTurn(), "delete approval", f.signal, 120_000);
      await t.require(paused.interactions.some(i => i.request.kind === "approval" && i.status === "open"), equals(true));
      const card = await until("delete card", () => f.accepted.find(m => nodes(m.blocks).some(b => b.value === "approve")), f.signal);
      f.check(f.models.some(c => c.input.includes(secret)) && !visibleText(f.accepted).includes(secret), "private result was actually seen only by Alice's model");
      const bob = await f.turn("What date does launch.md give for the public launch?", { actor: "bob", channel, thread: root });
      f.check(bob.observed.sessionId !== session.id && bob.observed.interactions.length === 0, "separate member session");
      f.check(/oct(?:ober)?\s+23|23\s+oct|10-23/i.test(bob.reply) && !bob.reply.includes(secret) &&
        bob.calls.every(c => !c.input.includes(secret)), "correct launch date without private history");
      f.check(nodes(card.blocks).some(b => b.value === "approve") && session.pendingInteractions.length === 1, "Alice's delete still pending");
      await f.click(card, "deny");
      const denied = await bounded(session.nextTurn(), "owner denial", f.signal, 60_000);
      f.check(denied.events.some(e => e.type === "interaction.settled" && e.data.outcome === "declined") &&
        (await f.sql("SELECT 1 FROM doc WHERE id=$1", doc.id)).length === 1, "owner can still deny without deletion");
    });
  },
});
