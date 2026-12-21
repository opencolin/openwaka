import { db, tables } from "@waka/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { captureProductEvent } from "@/lib/analytics/product-server";
import { json, requireOrgMember, type OrgActor } from "@/lib/api/org-context";
import { isOrgAdminRole } from "@/lib/api/org-role";
import { deploymentModels, isAllowedModelId, MODEL_USE_DEFAULT, selectableModels, type ModelSettings } from "@/lib/model-catalog";
import { usesModelEndpoint } from "@/lib/model-endpoint";

type Params = { params: Promise<{ orgId: string }> };
const modelId = z.string().refine(id => isAllowedModelId(id, process.env));
const override = z.union([modelId, z.literal(MODEL_USE_DEFAULT)]).nullable().optional();
const patch = z.strictObject({
  personalDefaultModel: modelId.nullable().optional(),
  workspaceDefaultModel: modelId.nullable().optional(),
  fastModel: override,
  deepModel: override,
});

async function settings({ organizationId, userId, role }: OrgActor) {
  const isAdmin = isOrgAdminRole(role);
  const org = await db.query.organization.findFirst({
    where: { id: organizationId },
    columns: { defaultModel: true, fastModel: true, deepModel: true },
    with: {
      members: { where: { userId }, columns: { defaultModel: true } },
      slackConnection: { columns: { slackTeamId: true } },
      // Never disclose private channel IDs to members.
      slackChannelPolicies: { where: { defaultModel: { isNotNull: true } }, columns: { slackChannelId: true, defaultModel: true, slackTeamId: true } },
    },
  });
  if (!org?.members[0]) return json({ error: "not_found" }, 404);
  const multiModelEnabled = !usesModelEndpoint(process.env);
  const deployment = deploymentModels(process.env);
  const allowed = (value: string | null) => isAllowedModelId(value, process.env) ? value : null;
  const command = (value: string | null) => value === MODEL_USE_DEFAULT ? value : allowed(value);
  const personalDefaultModel = allowed(org.members[0].defaultModel);
  const workspaceDefaultModel = allowed(org.defaultModel);
  const fallback = personalDefaultModel ?? workspaceDefaultModel ?? deployment.workspace;
  const fastModel = command(org.fastModel);
  const deepModel = command(org.deepModel);
  return json({
    multiModelEnabled, catalog: selectableModels(process.env), deployment,
    personalDefaultModel, workspaceDefaultModel, fastModel, deepModel,
    effectiveFastModel: !multiModelEnabled || fastModel === MODEL_USE_DEFAULT ? fallback : fastModel ?? deployment.fast,
    effectiveDeepModel: !multiModelEnabled || deepModel === MODEL_USE_DEFAULT ? fallback : deepModel ?? deployment.deep,
    isAdmin, slackConnected: !!org.slackConnection,
    channelModels: isAdmin ? Object.fromEntries(org.slackChannelPolicies
      .filter(row => row.slackTeamId === org.slackConnection?.slackTeamId && allowed(row.defaultModel))
      .map(row => [row.slackChannelId, row.defaultModel!])) : {},
  } satisfies ModelSettings);
}

export async function GET(request: Request, { params }: Params) {
  const ctx = await requireOrgMember(request, (await params).orgId);
  return ctx.ok ? settings(ctx.actor) : json({ error: ctx.error }, ctx.status);
}

export async function PATCH(request: Request, { params }: Params) {
  const ctx = await requireOrgMember(request, (await params).orgId);
  if (!ctx.ok) return json({ error: ctx.error }, ctx.status);
  const { organizationId: orgId, userId, role } = ctx.actor;
  const body = await request.json().catch(() => null);
  if (!isOrgAdminRole(role) && body && ["workspaceDefaultModel", "fastModel", "deepModel"].some(key => Object.hasOwn(body, key))) {
    return json({ error: "forbidden_role" }, 403);
  }
  if (usesModelEndpoint(process.env)) return json({ error: "single_model_endpoint" }, 409);
  const parsed = patch.safeParse(body);
  if (!parsed.success || !Object.keys(parsed.data).length) return json({ error: "invalid_request" }, 400);
  const { personalDefaultModel, workspaceDefaultModel, fastModel, deepModel } = parsed.data;
  await db.transaction(async tx => {
    if (personalDefaultModel !== undefined) {
      await tx.update(tables.member).set({ defaultModel: personalDefaultModel })
        .where(and(eq(tables.member.organizationId, orgId), eq(tables.member.userId, userId)));
    }
    if (workspaceDefaultModel !== undefined || fastModel !== undefined || deepModel !== undefined) {
      await tx.update(tables.organization).set({ defaultModel: workspaceDefaultModel, fastModel, deepModel })
        .where(eq(tables.organization.id, orgId));
    }
  });
  for (const setting of Object.keys(parsed.data)) {
    captureProductEvent("waka_preference_changed", { orgId, userId }, {
      scope: setting === "personalDefaultModel" ? "member" : "team", setting_class: setting,
    });
  }
  return settings(ctx.actor);
}
