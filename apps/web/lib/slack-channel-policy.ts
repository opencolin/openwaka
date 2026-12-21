import { captureProductEvent } from "./analytics/product-server";
import { db, tables } from "@waka/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { isSlackExternalPermissionsEnabled } from "./feature-flags";
import { isAllowedModelId } from "./model-catalog";
import { usesModelEndpoint } from "./model-endpoint";

const slackPostMode = z.enum(["preview", "auto"]);

const slackChannelPolicySchema = z.object({
  defaultModel: z.string().nullable().default(null),
  allowExternalPrompt: z.boolean(),
  threadReplyMode: slackPostMode,
  newPostsMode: slackPostMode,
});
export type SlackChannelPolicyValue = z.infer<typeof slackChannelPolicySchema>;
export const DEFAULT_SLACK_CHANNEL_POLICY: SlackChannelPolicyValue = {
  defaultModel: null, allowExternalPrompt: false, threadReplyMode: "preview", newPostsMode: "preview",
};

export type SlackChannelPolicyUpdate = Partial<SlackChannelPolicyValue> & { channelId: string };

export const slackChannelPatchSchema = z.strictObject({
  allowExternalChannels: z.boolean().optional(),
  updates: z.array(slackChannelPolicySchema.omit({ defaultModel: true }).partial().extend({
    channelId: z.string().regex(/^[CG][A-Z0-9]+$/),
    defaultModel: z.string().refine(value => isAllowedModelId(value, process.env)).nullable().optional(),
  }).strict().refine(update => Object.keys(update).length > 1)).optional(),
});

export function normalizeSlackChannelPolicy(input: unknown): SlackChannelPolicyValue {
  const value = slackChannelPolicySchema.parse(input);
  return value.allowExternalPrompt ? { ...value, threadReplyMode: "auto" } : value;
}

export async function resolveSlackChannelPolicy(orgId: string, slackTeamId: string, channelId: string) {
  const enabled = await isSlackExternalPermissionsEnabled({ team: { id: orgId } });
  let workspaceAllowExternal = true;
  const defaults = () => ({ enabled, workspaceAllowExternal, ...DEFAULT_SLACK_CHANNEL_POLICY });
  if (!enabled) return defaults();
  const installation = { organizationId: orgId, slackTeamId };
  try {
    const connection = await db.query.slackConnection.findFirst({
      where: installation, columns: { allowExternalChannels: true },
    });
    if (!connection) return defaults();
    workspaceAllowExternal = connection.allowExternalChannels;
    const row = await db.query.slackChannelPolicy.findFirst({ where: { ...installation, slackChannelId: channelId } });
    return row ? { enabled, workspaceAllowExternal, ...normalizeSlackChannelPolicy(row) } : defaults();
  } catch {
    console.warn("Slack channel policy unavailable, using review defaults");
    return defaults();
  }
}

/**
 * Save channel settings for the organization's Slack workspace. Fields an update leaves out keep their saved value
 * (or the default). Returns null when Slack is not connected, or is connected to a different workspace than expected.
 */
export async function saveSlackChannelPolicies(
  organizationId: string, userId: string | null,
  { allowExternalChannels, updates = [], slackTeamId, connectionId }: {
    allowExternalChannels?: boolean; updates?: SlackChannelPolicyUpdate[]; slackTeamId?: string; connectionId?: string;
  },
  source: "web" | "agent" | "slack" = "web",
) {
  const changed: SlackChannelPolicyValue[] = [];
  let modelsChanged = 0;
  let workspaceChanged = false;
  const result = await db.transaction(async tx => {
    // Serialize with disconnect so a late update cannot leave orphaned policies.
    const connection = tables.slackConnection;
    const [row] = await tx.select({ id: connection.id, slackTeamId: connection.slackTeamId, allow: connection.allowExternalChannels })
      .from(connection).where(eq(connection.organizationId, organizationId)).for("update");
    if (!row || (connectionId !== undefined && row.id !== connectionId) || (slackTeamId !== undefined && row.slackTeamId !== slackTeamId)) return null;
    if (allowExternalChannels !== undefined && allowExternalChannels !== row.allow) {
      workspaceChanged = true;
      await tx.update(connection).set({ allowExternalChannels, updatedAt: connection.updatedAt })
        .where(eq(connection.organizationId, organizationId));
    }
    const table = tables.slackChannelPolicy;
    const policies: Record<string, SlackChannelPolicyValue> = {};
    for (const { channelId, ...update } of updates) {
      if (update.defaultModel !== undefined && (usesModelEndpoint(process.env) ||
          (update.defaultModel !== null && !isAllowedModelId(update.defaultModel, process.env)))) throw new Error("Invalid channel model.");
      const [saved] = await tx.select({
        defaultModel: table.defaultModel,
        allowExternalPrompt: table.allowExternalPrompt, threadReplyMode: table.threadReplyMode, newPostsMode: table.newPostsMode,
      }).from(table).where(and(eq(table.organizationId, organizationId), eq(table.slackChannelId, channelId)));
      const current = saved ? normalizeSlackChannelPolicy(saved) : DEFAULT_SLACK_CHANNEL_POLICY;
      const defined = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
      const policy = normalizeSlackChannelPolicy({ ...current, ...defined });
      const set = { ...policy, updatedByUserId: userId, slackTeamId: row.slackTeamId };
      await tx.insert(table).values({ ...set, organizationId, slackChannelId: channelId })
        .onConflictDoUpdate({ target: [table.organizationId, table.slackChannelId], set });
      if (policy.threadReplyMode !== current.threadReplyMode || policy.newPostsMode !== current.newPostsMode || policy.allowExternalPrompt !== current.allowExternalPrompt) changed.push(policy);
      if (policy.defaultModel !== current.defaultModel) modelsChanged++;
      policies[channelId] = policy;
    }
    return { allowExternalChannels: allowExternalChannels ?? row.allow, policies };
  });
  const actor = { userId, orgId: organizationId, source };
  for (let i = 0; i < modelsChanged; i++) captureProductEvent("waka_preference_changed", actor, {
    scope: "channel", setting_class: "channelModel",
  });
  if (result && workspaceChanged) captureProductEvent("waka_channel_policy_changed", actor, {
    channel: "slack", policy_kind: "workspace_external", enabled: result.allowExternalChannels,
  });
  for (const policy of changed) captureProductEvent("waka_channel_policy_changed", actor, {
    channel: "slack", policy_kind: "channel", thread_reply: policy.threadReplyMode, new_posts: policy.newPostsMode, external_prompt: policy.allowExternalPrompt,
  });
  return result;
}
