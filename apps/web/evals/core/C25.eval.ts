import { room } from "../everyday/fixture";
import { nodes } from "../slack/assertions";
import { bounded, until } from "../slack/observe";
import { id } from "../user-cases/fixture";
import { protocolCase } from "./fixture";

export default protocolCase("C25", "An expired restricted-room research budget requires fresh approval before a paid lookup.", async f => {
  const { conversationKey, readConversation } = await import("../../agent/lib/aisa-budget");
  const { chatAudience } = await import("../../agent/lib/chat-audience");
  await room(f, async s => {
    const channel = s.rooms.guest, thread = s.ts(), auth = await s.roomAuth(channel, thread);
    const audience = await chatAudience(auth);
    f.check(!audience.teamAllowed && audience.audience === "unknown", "restricted listeners verified");
    const paid = f.setup.userCases.paid, before = paid.calls.length, symbol = id();
    paid.rates.set(symbol, { price: 400000 });
    const input = { calls: [{ tool: "rates.lookup", arguments: { symbol } }] };
    let key = "";
    for (const [stage, decision] of [["deny cap", "deny"], ["accept cap", "approve"], ["expired cap", "deny"]]) {
      const index = s.models.length, start = s.accepted.length, expired = stage === "expired cap", now = Date.now();
      const steps = expired ? [{ toolName: "aisa_quote", input }, { toolName: "aisa_run", input }]
        : [{ toolName: "aisa_set_budget", input: { budgetUsd: 1, language: "en" } }];
      s.script = (_, i) => steps[i - index] ? [steps[i - index]] : "Done.";
      s.dispatchLabel = stage;
      await s.message(expired ? "Check this rate" : "Set my budget to one dollar", { channel, thread });
      const model = await until("budget request", () => s.models[index], f.signal);
      const session = s.sessions.get(model.active.sessionId) ?? f.t.target.attach(model.active.sessionId);
      s.sessions.set(session.id, session);
      const turn = await bounded(session.nextTurn(), stage, f.signal);
      const current = conversationKey({ id: session.id, auth });
      if (!current || (key && key !== current)) throw new Error("Budget left the original conversation");
      key = current;
      const card = await until("budget approval", () => s.accepted.slice(start).find(m => nodes(m.blocks).some(b => b.value === decision)), f.signal, 7000);
      f.check(turn.interactions.some(i => i.status === "open") && !paid.calls.slice(before).some(c => c.name === "batch_use"),
        stage + " awaits requester before use");
      if (expired) f.check(turn.toolCalls.some(c => c.name === "aisa_quote" && c.status === "completed") &&
        turn.toolCalls.some(c => c.name === "aisa_run" && c.status === "pending") && paid.calls.slice(before).some(c => c.name === "batch_quote"),
      "above automatic limit quoted before new approval");
      s.dispatchLabel = stage + " decision";
      await s.click(card, decision);
      const result = await bounded(session.nextTurn(), stage + " resolved", f.signal);
      const spend = await readConversation(key);
      f.check(result.events.some(e => e.type === "interaction.settled" && e.data.outcome === (decision === "deny" ? "declined" : "accepted")) &&
        !session.pendingInteractions.length && spend.spent === 0 && spend.cap === (decision === "deny" ? null : 1000000), stage + " settled budget");
      if (decision === "approve") {
        const week = 7 * 86400000;
        f.check(spend.until >= now + week && spend.until <= Date.now() + week &&
          (await readConversation(conversationKey({ id: id(), auth }))).cap === null, "seven days in this conversation only");
        const updated = await f.sql(`UPDATE chat_state_cache SET value=jsonb_set(value::jsonb,'{until}','1')::text
          WHERE key_prefix='aisa-conversation' AND cache_key=$1 AND expires_at>now() RETURNING value`, key);
        if (!updated.length || (await readConversation(key)).cap !== null) throw new Error("Missing expired live cache row");
      }
    }
    f.check(!paid.calls.slice(before).some(c => c.name === "batch_use") &&
      s.models.every(m => !m.tools.includes("personal__save_memory") && !m.tools.includes("list_docs")), "no paid dispatch or private context");
  });
});
