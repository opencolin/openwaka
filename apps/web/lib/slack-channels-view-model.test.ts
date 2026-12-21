import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { readSlackChannels, updateSlackChannels } from "@/lib/api/real-client";

import {
  applyPatchResponse,
  buildDraftPolicies,
  computePendingPatch,
  filterSlackChannels,
  isPermissiveDelta,
  normalizeChannelPolicy,
  parseSlackChannelsPatchResponse,
  parseSlackChannelsResponse,
  type SlackChannelPolicy,
  type SlackChannelsResponse,
} from "@/lib/slack-channels-view-model";
import { parseSlackConnection } from "@/lib/slack-connection-view";

const SAFE_POLICY: SlackChannelPolicy = {
  allowExternalPrompt: false,
  threadReplyMode: "preview",
  newPostsMode: "preview",
};

const SAMPLE_RESPONSE: SlackChannelsResponse = {
  workspaceName: "Acme Workspace",
  slackTeamId: "T01234567",
  allowExternalChannels: true,
  channels: [
    {
      id: "C_EXT_1",
      name: "ext-partner-alpha",
      isPrivate: true,
      isExternal: true,
      policy: { ...SAFE_POLICY },
    },
    {
      id: "C_EXT_2",
      name: "ext-partner-beta",
      isPrivate: false,
      isExternal: true,
      policy: {
        allowExternalPrompt: true,
        threadReplyMode: "auto",
        newPostsMode: "preview",
      },
    },
    {
      id: "C_INT_1",
      name: "general",
      isPrivate: false,
      isExternal: false,
      policy: {
        allowExternalPrompt: false,
        threadReplyMode: "auto",
        newPostsMode: "auto",
      },
    },
  ],
};

describe("parseSlackChannelsResponse", () => {
  it("parses a valid channels payload and enforces the auto-lock invariant", () => {
    const parsed = parseSlackChannelsResponse({
      workspaceName: "Acme Workspace",
      slackTeamId: "T01234567",
      allowExternalChannels: true,
      channels: [
        {
          id: "C1",
          name: "ext-shared",
          isPrivate: true,
          isExternal: true,
          policy: {
            allowExternalPrompt: true,
            threadReplyMode: "preview",
            newPostsMode: "preview",
          },
        },
        {
          id: "C2",
          name: "engineering",
          isPrivate: false,
          isExternal: false,
          policy: {
            allowExternalPrompt: false,
            threadReplyMode: "auto",
            newPostsMode: "auto",
          },
        },
      ],
    });

    assert.ok(parsed);
    assert.equal(parsed.workspaceName, "Acme Workspace");
    assert.equal(parsed.channels.length, 2);
    assert.equal(parsed.channels[0]?.policy.threadReplyMode, "auto");
  });

  it("rejects malformed payloads", () => {
    assert.equal(parseSlackChannelsResponse(null), null);
    assert.equal(parseSlackChannelsResponse({ error: "forbidden" }), null);
    assert.equal(
      parseSlackChannelsResponse({
        workspaceName: "Acme",
        slackTeamId: "",
        allowExternalChannels: true,
        channels: [],
      }),
      null,
    );
    assert.equal(
      parseSlackChannelsResponse({
        workspaceName: "Acme",
        slackTeamId: "T1",
        allowExternalChannels: true,
        channels: [
          {
            id: "C1",
            name: "ext-bad",
            isPrivate: false,
            isExternal: true,
            policy: {
              allowExternalPrompt: false,
              threadReplyMode: "invalid",
              newPostsMode: "preview",
            },
          },
        ],
      }),
      null,
    );
    assert.equal(
      parseSlackChannelsResponse({
        workspaceName: "Acme",
        slackTeamId: "T1",
        allowExternalChannels: true,
        channels: [
          {
            id: "C1",
            name: "ext-invalid-posts",
            isPrivate: false,
            isExternal: true,
            policy: {
              allowExternalPrompt: false,
              threadReplyMode: "preview",
              newPostsMode: "invalid",
            },
          },
        ],
      }),
      null,
    );
  });
});

describe("normalizeChannelPolicy", () => {
  it("forces threadReplyMode to auto when allowExternalPrompt is true", () => {
    const normalized = normalizeChannelPolicy({
      allowExternalPrompt: true,
      threadReplyMode: "preview",
      newPostsMode: "preview",
    });
    assert.deepEqual(normalized, {
      allowExternalPrompt: true,
      threadReplyMode: "auto",
      newPostsMode: "preview",
    });
  });

  it("preserves preview mode when allowExternalPrompt is false", () => {
    const normalized = normalizeChannelPolicy(SAFE_POLICY);
    assert.deepEqual(normalized, SAFE_POLICY);
  });
});

describe("isPermissiveDelta", () => {
  it("returns true when enabling external prompts", () => {
    assert.equal(
      isPermissiveDelta(SAFE_POLICY, { ...SAFE_POLICY, allowExternalPrompt: true }),
      true,
    );
  });

  it("returns true when switching thread replies or new posts to auto", () => {
    assert.equal(
      isPermissiveDelta(SAFE_POLICY, { ...SAFE_POLICY, threadReplyMode: "auto" }),
      true,
    );
    assert.equal(
      isPermissiveDelta(SAFE_POLICY, { ...SAFE_POLICY, newPostsMode: "auto" }),
      true,
    );
  });

  it("returns false when tightening or keeping the same permission posture", () => {
    const permissive: SlackChannelPolicy = {
      allowExternalPrompt: true,
      threadReplyMode: "auto",
      newPostsMode: "auto",
    };
    assert.equal(isPermissiveDelta(permissive, SAFE_POLICY), false);
    assert.equal(isPermissiveDelta(SAFE_POLICY, { ...SAFE_POLICY }), false);
  });
});

describe("computePendingPatch", () => {
  it("sends only the model for joined internal and external channels even with posting controls off", () => {
    const drafts = buildDraftPolicies(SAMPLE_RESPONSE.channels);
    const defaultModel = "google/gemini-4-neon";
    for (const id of ["C_INT_1", "C_EXT_2"]) drafts[id].defaultModel = defaultModel;
    const { payload } = computePendingPatch({ ...SAMPLE_RESPONSE, externalPermissionsEnabled: false }, true, drafts);
    assert.deepEqual(payload, { updates: [{ channelId: "C_EXT_2", defaultModel }, { channelId: "C_INT_1", defaultModel }] });
  });

  it("returns zero changes when drafts match baseline", () => {
    const drafts = buildDraftPolicies(SAMPLE_RESPONSE.channels);
    const result = computePendingPatch(SAMPLE_RESPONSE, true, drafts);
    assert.equal(result.changeCount, 0);
    assert.deepEqual(result.payload, {});
  });

  it("includes only the workspace toggle when only the kill-switch changes", () => {
    const drafts = buildDraftPolicies(SAMPLE_RESPONSE.channels);
    const result = computePendingPatch(SAMPLE_RESPONSE, false, drafts);
    assert.equal(result.changeCount, 1);
    assert.deepEqual(result.payload, { allowExternalChannels: false });
  });

  it("includes only modified external channels and normalizes invariants", () => {
    const drafts = buildDraftPolicies(SAMPLE_RESPONSE.channels);
    drafts.C_EXT_1 = {
      allowExternalPrompt: true,
      threadReplyMode: "preview", // should normalize to auto
      newPostsMode: "preview",
    };
    // Modifying an internal channel entry in drafts should be ignored.
    drafts.C_INT_1 = {
      allowExternalPrompt: true,
      threadReplyMode: "auto",
      newPostsMode: "auto",
    };

    const result = computePendingPatch(SAMPLE_RESPONSE, false, drafts);
    assert.equal(result.changeCount, 2);
    assert.deepEqual(result.payload, {
      allowExternalChannels: false,
      updates: [
        {
          channelId: "C_EXT_1",
          allowExternalPrompt: true,
          threadReplyMode: "auto",
          newPostsMode: "preview",
        },
      ],
    });
  });
});

describe("filterSlackChannels", () => {
  it("filters by external vs all tabs", () => {
    assert.deepEqual(
      filterSlackChannels(SAMPLE_RESPONSE.channels, "", "external").map((ch) => ch.id),
      ["C_EXT_1", "C_EXT_2"],
    );
    assert.deepEqual(
      filterSlackChannels(SAMPLE_RESPONSE.channels, "", "all").map((ch) => ch.id),
      ["C_EXT_1", "C_EXT_2", "C_INT_1"],
    );
  });

  it("filters case-insensitively by channel name query", () => {
    assert.deepEqual(
      filterSlackChannels(SAMPLE_RESPONSE.channels, "  BETA ", "external").map((ch) => ch.id),
      ["C_EXT_2"],
    );
    assert.deepEqual(
      filterSlackChannels(SAMPLE_RESPONSE.channels, "GEN", "all").map((ch) => ch.id),
      ["C_INT_1"],
    );
    assert.deepEqual(
      filterSlackChannels(SAMPLE_RESPONSE.channels, "GEN", "external").map((ch) => ch.id),
      [],
    );
  });
});

describe("parseSlackChannelsPatchResponse & applyPatchResponse", () => {
  it("parses a PATCH 200 response and merges updated policies into baseline", () => {
    const parsed = parseSlackChannelsPatchResponse({
      allowExternalChannels: false,
      policies: {
        C_EXT_1: {
          allowExternalPrompt: true,
          threadReplyMode: "preview",
          newPostsMode: "auto",
        },
      },
    });
    assert.ok(parsed);
    assert.equal(parsed.allowExternalChannels, false);
    assert.equal(parsed.policies.C_EXT_1?.threadReplyMode, "auto");

    const merged = applyPatchResponse(SAMPLE_RESPONSE, parsed);
    assert.equal(merged.allowExternalChannels, false);
    assert.deepEqual(merged.channels[0]?.policy, {
      allowExternalPrompt: true,
      threadReplyMode: "auto",
      newPostsMode: "auto",
    });
    assert.deepEqual(merged.channels[1]?.policy, SAMPLE_RESPONSE.channels[1]?.policy);
  });
});

describe("parseSlackConnection external permission fields", () => {
  it("defaults omitted flags and parses explicit booleans", () => {
    const base = {
      configured: true,
      connected: true,
      workspaceName: "Acme",
      connectedAt: "2026-12-01T10:00:00.000Z",
      canManage: true,
      installUrl: null,
      openUrl: null,
    };

    const omitted = parseSlackConnection(base);
    assert.equal(omitted?.externalPermissionsEnabled, false);
    assert.equal(omitted?.allowExternalChannels, true);

    const explicit = parseSlackConnection({
      ...base,
      externalPermissionsEnabled: true,
      allowExternalChannels: false,
    });
    assert.equal(explicit?.externalPermissionsEnabled, true);
    assert.equal(explicit?.allowExternalChannels, false);
  });
});

describe("Slack channels client endpoints", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("calls GET and PATCH /api/orgs/{orgId}/channels/slack/channels", async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return Response.json({ allowExternalChannels: true, policies: {} });
    };

    await readSlackChannels("org/1");
    await updateSlackChannels("org/1", {
      allowExternalChannels: false,
      updates: [
        {
          channelId: "C_EXT_1",
          allowExternalPrompt: true,
          threadReplyMode: "auto",
          newPostsMode: "preview",
        },
      ],
    });

    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], {
      url: "/api/orgs/org%2F1/channels/slack/channels",
      method: "GET",
      body: undefined,
    });
    assert.equal(calls[1]?.url, "/api/orgs/org%2F1/channels/slack/channels");
    assert.equal(calls[1]?.method, "PATCH");
    assert.deepEqual(JSON.parse(calls[1]?.body ?? "{}"), {
      allowExternalChannels: false,
      updates: [
        {
          channelId: "C_EXT_1",
          allowExternalPrompt: true,
          threadReplyMode: "auto",
          newPostsMode: "preview",
        },
      ],
    });
  });
});
