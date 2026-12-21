import type { ModelOption } from "./model-catalog";

export type SlackPostMode = "preview" | "auto";

export type SlackChannelPolicy = {
  defaultModel?: string | null;
  allowExternalPrompt: boolean;
  threadReplyMode: SlackPostMode;
  newPostsMode: SlackPostMode;
};

export type SlackManagedChannel = {
  id: string;
  name: string;
  isPrivate: boolean;
  isExternal: boolean;
  policy: SlackChannelPolicy;
};

export type SlackChannelsResponse = {
  catalog?: readonly ModelOption[];
  externalPermissionsEnabled?: boolean;
  workspaceName: string;
  slackTeamId: string;
  allowExternalChannels: boolean;
  channels: SlackManagedChannel[];
};

type SlackChannelPolicyUpdate = { channelId: string } & Partial<SlackChannelPolicy>;

export type SlackChannelsPatchPayload = {
  allowExternalChannels?: boolean;
  updates?: SlackChannelPolicyUpdate[];
};

export type SlackChannelsPatchResponse = {
  allowExternalChannels: boolean;
  policies: Record<string, SlackChannelPolicy>;
};

export type SlackChannelFilterTab = "external" | "all";

function isPostMode(value: unknown): value is SlackPostMode {
  return value === "preview" || value === "auto";
}

/**
 * Enforces the server and Slack platform invariant: when external participants can prompt Waka,
 * thread replies must auto-send because bots cannot send DM review cards to external accounts.
 */
export function normalizeChannelPolicy(policy: SlackChannelPolicy): SlackChannelPolicy {
  return policy.allowExternalPrompt
    ? { ...policy, threadReplyMode: "auto" }
    : { ...policy };
}

function parseChannelPolicy(raw: unknown): SlackChannelPolicy | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.allowExternalPrompt !== "boolean" ||
    !isPostMode(value.threadReplyMode) ||
    !isPostMode(value.newPostsMode)
  ) {
    return null;
  }
  return normalizeChannelPolicy({
    ...(typeof value.defaultModel === "string" || value.defaultModel === null ? { defaultModel: value.defaultModel } : {}),
    allowExternalPrompt: value.allowExternalPrompt,
    threadReplyMode: value.threadReplyMode,
    newPostsMode: value.newPostsMode,
  });
}

function parseManagedChannel(raw: unknown): SlackManagedChannel | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.id !== "string" ||
    !value.id.trim() ||
    typeof value.name !== "string" ||
    typeof value.isPrivate !== "boolean" ||
    typeof value.isExternal !== "boolean"
  ) {
    return null;
  }
  const policy = parseChannelPolicy(value.policy);
  if (!policy) return null;
  return {
    id: value.id,
    name: value.name,
    isPrivate: value.isPrivate,
    isExternal: value.isExternal,
    policy,
  };
}

/** Parses `GET /api/orgs/{orgId}/channels/slack/channels`; returns null on malformed payloads. */
export function parseSlackChannelsResponse(body: unknown): SlackChannelsResponse | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  if (
    typeof value.workspaceName !== "string" ||
    typeof value.slackTeamId !== "string" ||
    !value.slackTeamId.trim() ||
    typeof value.allowExternalChannels !== "boolean" ||
    !Array.isArray(value.channels)
  ) {
    return null;
  }
  const channels: SlackManagedChannel[] = [];
  for (const item of value.channels) {
    const channel = parseManagedChannel(item);
    if (!channel) return null;
    channels.push(channel);
  }
  return {
    catalog: Array.isArray(value.catalog) ? value.catalog : [],
    externalPermissionsEnabled: value.externalPermissionsEnabled === true,
    workspaceName: value.workspaceName,
    slackTeamId: value.slackTeamId,
    allowExternalChannels: value.allowExternalChannels,
    channels,
  };
}

/** Parses `PATCH /api/orgs/{orgId}/channels/slack/channels` 200 response. */
export function parseSlackChannelsPatchResponse(body: unknown): SlackChannelsPatchResponse | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  if (typeof value.allowExternalChannels !== "boolean" || !value.policies || typeof value.policies !== "object" || Array.isArray(value.policies)) {
    return null;
  }
  const policies: Record<string, SlackChannelPolicy> = {};
  for (const [channelId, rawPolicy] of Object.entries(value.policies as Record<string, unknown>)) {
    const parsed = parseChannelPolicy(rawPolicy);
    if (!parsed) return null;
    policies[channelId] = parsed;
  }
  return {
    allowExternalChannels: value.allowExternalChannels,
    policies,
  };
}

export function policiesEqual(a: SlackChannelPolicy, b: SlackChannelPolicy): boolean {
  const left = normalizeChannelPolicy(a);
  const right = normalizeChannelPolicy(b);
  return (
    (left.defaultModel ?? null) === (right.defaultModel ?? null) &&
    left.allowExternalPrompt === right.allowExternalPrompt &&
    left.threadReplyMode === right.threadReplyMode &&
    left.newPostsMode === right.newPostsMode
  );
}

/**
 * Returns true when `after` widens external channel permissions compared to `before`:
 * enabling external prompts, or switching thread replies or new posts to auto-send.
 */
export function isPermissiveDelta(before: SlackChannelPolicy, after: SlackChannelPolicy): boolean {
  const prev = normalizeChannelPolicy(before);
  const next = normalizeChannelPolicy(after);
  return (
    (!prev.allowExternalPrompt && next.allowExternalPrompt) ||
    (prev.threadReplyMode !== "auto" && next.threadReplyMode === "auto") ||
    (prev.newPostsMode !== "auto" && next.newPostsMode === "auto")
  );
}

/**
 * Computes only the actual differences between the server baseline and local drafts
 * so the save bar count and PATCH payload never include unchanged rows.
 */
export function computePendingPatch(
  initial: SlackChannelsResponse,
  draftToggle: boolean,
  draftPolicies: Record<string, SlackChannelPolicy>,
): { changeCount: number; payload: SlackChannelsPatchPayload } {
  const toggleChanged = draftToggle !== initial.allowExternalChannels;
  const updates: SlackChannelPolicyUpdate[] = [];

  for (const channel of initial.channels) {
    const draft = draftPolicies[channel.id];
    if (!draft) continue;
    const normalized = normalizeChannelPolicy(draft);
    const update: SlackChannelPolicyUpdate = { channelId: channel.id };
    if ((channel.policy.defaultModel ?? null) !== (normalized.defaultModel ?? null)) {
      update.defaultModel = normalized.defaultModel ?? null;
    }
    if (initial.externalPermissionsEnabled !== false && channel.isExternal &&
        !policiesEqual({ ...channel.policy, defaultModel: normalized.defaultModel }, normalized)) {
      update.allowExternalPrompt = normalized.allowExternalPrompt;
      update.threadReplyMode = normalized.threadReplyMode;
      update.newPostsMode = normalized.newPostsMode;
    }
    if (Object.keys(update).length > 1) updates.push(update);
  }

  const payload: SlackChannelsPatchPayload = {};
  if (toggleChanged) payload.allowExternalChannels = draftToggle;
  if (updates.length > 0) payload.updates = updates;

  return {
    changeCount: (toggleChanged ? 1 : 0) + updates.length,
    payload,
  };
}

export function filterSlackChannels(
  channels: readonly SlackManagedChannel[],
  query: string,
  tab: SlackChannelFilterTab,
): SlackManagedChannel[] {
  const needle = query.trim().toLowerCase();
  return channels.filter((channel) => {
    if (tab === "external" && !channel.isExternal) return false;
    if (needle && !channel.name.toLowerCase().includes(needle)) return false;
    return true;
  });
}

/** Builds the initial draft map keyed by channel id from a server response. */
export function buildDraftPolicies(channels: readonly SlackManagedChannel[]): Record<string, SlackChannelPolicy> {
  const map: Record<string, SlackChannelPolicy> = {};
  for (const channel of channels) {
    map[channel.id] = normalizeChannelPolicy(channel.policy);
  }
  return map;
}

/** Merges a saved PATCH response into the current channel list baseline. */
export function applyPatchResponse(
  initial: SlackChannelsResponse,
  patch: SlackChannelsPatchResponse,
): SlackChannelsResponse {
  return {
    ...initial,
    allowExternalChannels: patch.allowExternalChannels,
    channels: initial.channels.map((channel) => {
      const updated = patch.policies[channel.id];
      return updated ? { ...channel, policy: normalizeChannelPolicy(updated) } : channel;
    }),
  };
}
