import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { turnChatAudience } from "../lib/chat-audience";
import { canPostToSlack, postToSlackChannel } from "../lib/slack-post";

const post = defineTool({
  availableInSubagents: false,
  description: "Only when the current user explicitly asks for a new channel post or a reply to a specific thread in another joined Slack channel or another thread here. " +
    "For ordinary replies, stay in this thread without calling this tool. For a targeted reply, set threadTs. Without a link or timestamp, use read_slack_channel_history in the destination channel first to find the root ts. " +
    "When posting an approved DM draft, replace intended @Name mentions with <@USER_ID> using IDs from Slack context, read_slack_channel_history or list_team_members. " +
    "Waka adds the sender's name for another channel or thread. Briefly confirm in the original conversation without repeating the body. " +
    "For pending_review, tell the requester to approve the DM preview and never claim it was posted. Use #channel names or clickable <#C...> or <#G...> mentions, never bare IDs.",
  inputSchema: z.object({
    text: z.string().trim().min(1).max(36_000).describe("Markdown to post. Tag people with <@USER_ID>. Plain @Name does not notify them. If the ID is unknown, use the plain display name. Never guess an ID."),
    channel: z.string().trim().max(120).optional().describe("Joined channel by #name, name, C/G ID or <#C...|name>. Omit for this channel or when threadTs is a Slack link."),
    threadTs: z.string().trim().min(1).max(500).optional().describe("Thread root ts from read_slack_channel_history or a Slack message permalink, including a link to a reply. Omit for a new top-level post."),
  }).strict(),
  execute({ text, channel, threadTs }, ctx) {
    return postToSlackChannel(ctx.session.auth, text, channel, ctx.abortSignal, ctx.session.id + ":" + ctx.callId, threadTs);
  },
});

export default defineDynamic(async ctx => {
  const auth = ctx.session.auth;
  if (auth.current?.authenticator !== "waka-slack" || auth.current.attributes.scheduledOccurrenceId) return null;
  return canPostToSlack(auth, await turnChatAudience(ctx)) ? { post_to_slack_channel: post } : null;
});
