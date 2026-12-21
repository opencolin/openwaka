import { db } from "@waka/db";

import { json, requireOrgAdmin } from "@/lib/api/org-context";
import { usesModelEndpoint } from "@/lib/model-endpoint";
import { selectableModels } from "@/lib/model-catalog";
import { isSlackExternalPermissionsEnabled } from "@/lib/feature-flags";
import {
  DEFAULT_SLACK_CHANNEL_POLICY, normalizeSlackChannelPolicy, saveSlackChannelPolicies, slackChannelPatchSchema,
} from "@/lib/slack-channel-policy";
import { joinedSlackChannels } from "@/lib/slack-joined-channels";
import { invalidateSlackConnections, slackConnectionForTeam } from "@/lib/slack-connection";

type Params = { params: Promise<{ orgId: string }> };

async function admin(request: Request, { params }: Params) {
  const { orgId } = await params;
  const ctx = await requireOrgAdmin(request, orgId);
  if (!ctx.ok) return json({ error: ctx.error }, ctx.status);
  const externalPermissionsEnabled = await isSlackExternalPermissionsEnabled({ team: { id: orgId } });
  const row = await db.query.slackConnection.findFirst({ where: { organizationId: orgId }, columns: { slackTeamId: true } });
  const connection = await slackConnectionForTeam(row?.slackTeamId, true);
  if (connection?.organizationId !== orgId) return json({ error: externalPermissionsEnabled ? "slack_not_connected" : "not_found" }, 404);
  return { ...ctx.actor, connection, externalPermissionsEnabled };
}

export async function GET(request: Request, params: Params) {
  const actor = await admin(request, params);
  if (actor instanceof Response) return actor;
  const { organizationId, connection, externalPermissionsEnabled } = actor;
  const { slackTeamId, slackTeamName, allowExternalChannels } = connection;
  const joined = await joinedSlackChannels(connection.botToken).catch(() => null);
  if (!joined) return json({ error: "slack_channels_unavailable" }, 502);
  const rows = await db.query.slackChannelPolicy.findMany({ where: { organizationId, slackTeamId } });
  const policies = new Map(rows.map(row => [row.slackChannelId, normalizeSlackChannelPolicy(row)]));
  return json({
    externalPermissionsEnabled, catalog: selectableModels(process.env),
    workspaceName: slackTeamName, slackTeamId, allowExternalChannels,
    channels: joined.map(channel => ({ ...channel, policy: policies.get(channel.id) ?? DEFAULT_SLACK_CHANNEL_POLICY })),
  });
}

export async function PATCH(request: Request, params: Params) {
  const actor = await admin(request, params);
  if (actor instanceof Response) return actor;
  const parsed = slackChannelPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid_request" }, 400);
  const { organizationId, userId } = actor;
  const { allowExternalChannels, updates = [] } = parsed.data;
  const { connection, externalPermissionsEnabled } = actor;
  const posting = (update: (typeof updates)[number]) => update.allowExternalPrompt !== undefined ||
    update.threadReplyMode !== undefined || update.newPostsMode !== undefined;
  if (!externalPermissionsEnabled && (allowExternalChannels !== undefined || updates.some(posting))) {
    return json({ error: "not_found" }, 404);
  }
  if (usesModelEndpoint(process.env) && updates.some(update => update.defaultModel !== undefined)) {
    return json({ error: "single_model_endpoint" }, 409);
  }
  if (updates.length) {
    const joined = await joinedSlackChannels(connection.botToken).catch(() => null);
    if (!joined) return json({ error: "slack_channels_unavailable" }, 502);
    const channels = new Map(joined.map(channel => [channel.id, channel]));
    if (updates.some(update => {
      const room = channels.get(update.channelId);
      return !room || (posting(update) && !room.isExternal);
    })) return json({ error: "invalid_channel" }, 400);
  }
  const result = await saveSlackChannelPolicies(organizationId, userId, {
    connectionId: connection.id, slackTeamId: connection.slackTeamId, allowExternalChannels, updates,
  });
  if (!result) return json({ error: "slack_not_connected" }, 404);
  invalidateSlackConnections();
  return json(result);
}
