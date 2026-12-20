import { defineState } from "eve/context";
import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { sameMemberResponder } from "../lib/approval-ux";
import { internalSlackMember, turnChatAudience } from "../lib/chat-audience";
import { prepareSlackDm, sendSlackDm, slackDmPrompt, type SlackDm } from "../lib/slack-dm";
import { parseToolInput } from "../lib/tool-support";

const inputSchema = z.object({
  recipient: z.string().trim().min(1).max(120).describe("A Slack mention, Slack user ID, teammate name, handle or email."),
  text: z.string().trim().min(1).max(36_000).describe("The Markdown message to send."),
}).strict();

// Never resolve a name again after the requester has seen the approval card.
const drafts = defineState<{ turnId: string; calls: Record<string, SlackDm> }>(
  "waka.slack.dmDrafts", () => ({ turnId: "", calls: {} }),
);

const send = defineTool({
  availableInSubagents: false,
  description: "Only when the user explicitly asks to send a Slack DM to a teammate or to themselves from a channel. " +
    "If a DM reply to a teammate’s message relayed via Waka is meant for that teammate, offer to send the answer back with send_slack_dm for the replying user to approve. " +
    "The requester must approve the message. Ask them to clarify ambiguous names. After sending, confirm briefly here " +
    "without repeating the message. Never print bare Slack user IDs.",
  inputSchema,
  approval: {
    async request({ toolInput, session, callId }) {
      const turnId = session.turn.id;
      const state = drafts.get();
      const pinned = state.turnId === turnId ? state.calls[callId] : undefined;
      try {
        const draft = await prepareSlackDm(session.auth, parseToolInput(inputSchema, toolInput), pinned);
        drafts.update(previous => ({
          turnId, calls: { ...(previous.turnId === turnId && previous.calls), [callId]: draft },
        }));
        return "user-approval";
      } catch (error) {
        return { type: "denied", reason: (error as Error).message };
      }
    },
    response: sameMemberResponder,
    prompt({ callId }) {
      const draft = drafts.get().calls[callId];
      if (!draft) throw new Error("Slack DM approval details are unavailable.");
      return slackDmPrompt(draft);
    },
  },
  async execute(input, ctx) {
    if (!ctx.approval) throw new Error("Sending a Slack DM requires the requester's approval.");
    const state = drafts.get();
    const draft = state.calls[ctx.callId];
    if (!draft || state.turnId !== ctx.session.turn.id) throw new Error("Request a new Slack DM approval.");
    return sendSlackDm(ctx.session.auth, parseToolInput(inputSchema, input), draft, ctx.abortSignal, ctx.session.id + ":" + ctx.callId);
  },
});

export default defineDynamic(async ctx => {
  const auth = ctx.session.auth;
  if (auth.current?.authenticator !== "waka-slack" || auth.current.attributes.scheduledOccurrenceId) return null;
  return internalSlackMember(auth, await turnChatAudience(ctx)) ? { send_slack_dm: send } : null;
});
