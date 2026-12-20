import { resolveSlackChannelPolicy } from "../../lib/slack-channel-policy";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import { joinedSlackChannels } from "../../lib/slack-joined-channels";
import { chatAudience, slackReadAccess } from "./chat-audience";
import { readSlackRoom, slackChannelHasMember, SLACK_VERIFICATION_MS, verifiedSlackAudience } from "./slack-channel-meta";
import { postSlackChannelMessage, reviewSlackPost } from "./slack-external-review";
import { deliverFinalReply } from "./final-reply";
import { agentActor } from "./product-events";
import { isExternalSlackSender, memberScope, type MemberAuth } from "./tool-support";

type Room = Awaited<ReturnType<typeof chatAudience>>;

export function canPostToSlack(auth: MemberAuth, room: Room) {
  const current = auth.current;
  const scope = memberScope(auth);
  if (!scope || current?.authenticator !== "waka-slack" || current.attributes.scheduledOccurrenceId || !room.teamAllowed || !room.room) return false;
  return isExternalSlackSender(auth)
    ? room.audience === "external" && room.policy?.allowExternalPrompt && room.policy.newPostsMode === "auto"
    : !!scope.userId && !!scope.memberId;
}

function denied(error: string, message: string) {
  return { ok: false as const, error, message };
}

const missing = denied("not_in_channel", "Check the channel name and invite @Waka with /invite @Waka. For a private or shared channel, you must also belong to it.");
const currentOnly = denied("current_channel_only", "External participants can post only in this channel with automatic new posts enabled.");
const readChannelsOnly = denied("channel_required", "Specify a joined Slack channel to read. Direct messages and group DMs cannot be read.");
const channelsOnly = denied("channel_required", "Choose a Slack channel for the new post. Direct messages and group DMs are not supported.");

export function resolveSlackPostTarget(auth: MemberAuth, channel?: string, signal?: AbortSignal) {
  return resolveSlackChannelTarget(auth, "post", channel, signal);
}

export async function resolveSlackChannelTarget(auth: MemberAuth, action: "read" | "post", channel?: string, signal?: AbortSignal) {
  const scope = memberScope(auth);
  const source = await chatAudience(auth);
  const slackUserId = action === "read" ? (await slackReadAccess(auth, source))?.member?.slackUserId
    : canPostToSlack(auth, source) && auth.current?.attributes.slackUserId;
  if (!scope || !source.room || typeof slackUserId !== "string" || !slackUserId) {
    return denied("not_allowed", action === "read" ? "You can only read the current channel here." : "Posting is unavailable in this chat.");
  }
  const [teamId, current] = source.room;
  const connection = await slackConnectionForTeam(teamId, true);
  if (connection?.organizationId !== scope.orgId) return denied("not_connected", "This Slack workspace is no longer connected.");
  const { botToken, botUserId } = connection;
  const timeout = AbortSignal.timeout(SLACK_VERIFICATION_MS);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const external = isExternalSlackSender(auth);
  const requested = channel?.trim() || current;
  const reference = requested.match(/^<#([CDG][A-Z0-9]+)(?:\|[^>]*)?>$/)?.[1] ?? requested;
  if (/^D[A-Z0-9]+$/.test(reference)) return action === "read" ? readChannelsOnly : channelsOnly;
  let channelId = reference;
  if (!/^[CG][A-Z0-9]+$/.test(reference)) {
    const name = reference.replace(/^#/, "").toLowerCase();
    if (external) {
      // Do not search the workspace directory on behalf of an external participant.
      const room = await readSlackRoom(botToken, current, deadline);
      if (room.channelName?.toLowerCase() !== name) return currentOnly;
      channelId = current;
    } else {
      const joined = await joinedSlackChannels(botToken, deadline).catch(() => []);
      const found = joined.find(c => c.name.toLowerCase() === name);
      if (!found) return missing;
      channelId = found.id;
    }
  }
  if (external && channelId !== current) return currentOnly;
  const room = await readSlackRoom(botToken, channelId, deadline);
  if (room.isGroupDm) return action === "read" ? readChannelsOnly : channelsOnly;
  if (!room.isMember || (auth.current?.attributes.scheduledOccurrenceId && room.audience === "unknown")) return missing;
  const audience = action === "read" ? room.audience : await verifiedSlackAudience(room.audience, botToken, teamId, channelId, [botUserId, slackUserId], deadline);
  if (channelId !== current && audience !== "public" && !await slackChannelHasMember(botToken, channelId, slackUserId, deadline)) return missing;
  if (action === "post" && room.archived) return denied("channel_archived", "Choose an active Slack channel.");
  const policy = audience === "external" ? await resolveSlackChannelPolicy(scope.orgId, teamId, channelId) : undefined;
  if (policy?.enabled && (!policy.workspaceAllowExternal || !connection.allowExternalChannels)) {
    return denied("slack_external_paused", action === "read" ? "External channels are paused." : "Posting to external channels is paused.");
  }
  const automatic = policy?.enabled && policy.workspaceAllowExternal && policy.newPostsMode === "auto";
  if (external && (!automatic || !policy?.allowExternalPrompt)) return currentOnly;
  deadline.throwIfAborted();
  return {
    ok: true as const, channelId, channelName: room.channelName, connection, slackUserId,
    review: audience !== "public" && audience !== "private" && !automatic,
    schedulable: audience === "public" || audience === "private" || !!policy?.enabled,
  };
}

export async function postToSlackChannel(auth: MemberAuth, text: string, channel: string | undefined, signal: AbortSignal, key: string) {
  const target = await resolveSlackPostTarget(auth, channel, signal);
  if (!target.ok) return target;
  const { channelId, channelName, connection, slackUserId } = target;
  const label = channelName ? "#" + channelName : `<#${channelId}>`;
  signal.throwIfAborted();
  if (target.review) {
    const scope = memberScope(auth);
    if (!scope?.userId || !scope.memberId) return currentOnly;
    const id = await reviewSlackPost({
      orgId: scope.orgId, memberId: scope.memberId, userId: scope.userId, slackUserId,
      channelId, connectionId: connection.id, teamId: connection.slackTeamId,
    }, connection.botToken, text).catch(() => undefined);
    if (!id) return denied("slack_preview_failed", "Could not send the DM preview. Nothing was posted to the channel.");
    return { ok: true, status: "pending_review", channelName, channel: label,
      message: "Sent a preview to your DM for review before posting to the channel." };
  }
  try {
    const ts = await deliverFinalReply("slack", () => postSlackChannelMessage(connection.botToken, channelId, text, signal),
      undefined, agentActor(auth.current, key));
    return { ok: true, status: "posted", channelName, channel: label, ts };
  } catch {
    return denied("slack_send_failed", "Delivery could not be confirmed. Check the channel before posting again.");
  }
}
