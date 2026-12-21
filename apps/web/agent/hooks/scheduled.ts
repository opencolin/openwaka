import { db, tables, whereSql } from "@waka/db";
import { interaction } from "eve/events";
import { defineHook } from "eve/hooks";
import { reminderChannelName } from "../lib/identity";
import { finishScheduledRun, recordScheduledOutcome } from "../lib/scheduled-result";
import { isIsolatedScheduledAuth } from "../lib/scheduled-run";

export default defineHook({
  events: {
    async "turn.settled"(event, ctx) {
      const auth = ctx.session.auth.current;
      const segmentId = auth?.attributes.scheduledSegmentId;
      if (typeof segmentId !== "string") return;
      // Channels claim failures in failScheduledRun so the handler that wins can send the notice.
      // Web also records completion after writing the final reply to history.
      if (event.data.outcome === "completed" && auth?.authenticator !== "waka-web") {
        await recordScheduledOutcome(segmentId);
        await finishScheduledRun(segmentId, null);
      }
      // Conversation-mode runs share the chat's session; task-mode runs (every team run) retire their own session.
      if (isIsolatedScheduledAuth(auth)) ctx.end("Scheduled run settled.");
    },
    async "turn.paused"({ data }, ctx) {
      const auth = ctx.session.auth.current;
      if (!auth?.attributes.scheduledOccurrenceId) return;
      if (data.awaiting.some(({ interactionId }) => interaction(ctx.view, interactionId)?.request.kind === "budget")) {
        const id = auth.attributes.scheduledSegmentId;
        // Eve cancels without an error code. Preserve the reason before cancellation, leaving the segment open.
        if (typeof id === "string") {
          await db.update(tables.message).set({ error: "turn_limit_reached" })
            .where(whereSql("message", { id, status: "unknown", error: { isNull: true } }));
        }
        ctx.cancel("This scheduled run reached its usage limit.");
        return;
      }
      const channel = reminderChannelName(auth.authenticator);
      ctx.cancel(`This scheduled run requires input. Ask for it in the ${channel} chat.`);
    },
  },
});
