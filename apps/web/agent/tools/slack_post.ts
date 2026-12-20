import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { turnChatAudience } from "../lib/chat-audience";
import { canPostToSlack, postToSlackChannel } from "../lib/slack-post";

const post = defineTool({
  availableInSubagents: false,
  description: "Only when the current user explicitly asks to post a new top-level message in the main Slack channel or another joined channel. " +
    "For ordinary replies, stay in this thread without calling this tool. Afterward briefly confirm in the original conversation, without repeating the body. " +
    "For pending_review, tell the requester to approve the DM preview and never claim it was posted. Use #channel names or clickable <#C...> or <#G...> mentions, never bare IDs.",
  inputSchema: z.object({
    text: z.string().trim().min(1).max(36_000).describe("The Markdown message to post."),
    channel: z.string().trim().max(120).optional().describe("Omit for this channel. From a DM, specify a joined channel by #name, name, C/G ID or <#C...|name>."),
  }).strict(),
  execute({ text, channel }, ctx) {
    return postToSlackChannel(ctx.session.auth, text, channel, ctx.abortSignal, ctx.session.id + ":" + ctx.callId);
  },
});

export default defineDynamic(async ctx => {
  const auth = ctx.session.auth;
  if (auth.current?.authenticator !== "waka-slack" || auth.current.attributes.scheduledOccurrenceId) return null;
  return canPostToSlack(auth, await turnChatAudience(ctx)) ? { post_to_slack_channel: post } : null;
});
