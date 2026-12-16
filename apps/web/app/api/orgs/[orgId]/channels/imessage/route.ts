import { captureConversion } from "@/lib/analytics/server";
import { readOwnImessageBinding, startOwnImessageLink, unlinkOwnImessage } from "@/lib/api/imessage-binding";
import { json, requireOrgMember } from "@/lib/api/org-context";
import { readImessageSettings } from "@waka/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ orgId: string }> };

/** The caller's own iMessage link: linked or not, the linked handle, and when the pending code expires. */
export async function GET(request: Request, { params }: Params) {
  const { orgId } = await params;
  const ctx = await requireOrgMember(request, orgId);
  if (!ctx.ok) return json({ error: ctx.error }, ctx.status);
  const settings = readImessageSettings();
  const status = await readOwnImessageBinding(ctx.actor, settings);
  if (!status) return json({ error: "not_found" }, 404);
  return json({ available: Boolean(settings), phoneNumber: settings?.phoneNumber ?? null, ...status });
}

/**
 * A new link code for the caller. 403 imessage_unavailable when the deployment has no iMessage configuration, and
 * email_verification_required while the caller's real email address is unverified.
 */
export async function POST(request: Request, { params }: Params) {
  const { orgId } = await params;
  const ctx = await requireOrgMember(request, orgId);
  if (!ctx.ok) return json({ error: ctx.error }, ctx.status);
  const settings = readImessageSettings();
  if (!settings) return json({ error: "imessage_unavailable" }, 403);
  const started = await startOwnImessageLink(ctx.actor, settings.phoneNumber);
  if (!started) return json({ error: "not_found" }, 404);
  if ("error" in started) return json(started, 403);
  return json(started);
}

/** Unlinks the caller's own iMessage handle, which also removes that chat's history with Waka. */
export async function DELETE(request: Request, { params }: Params) {
  const { orgId } = await params;
  const ctx = await requireOrgMember(request, orgId);
  if (!ctx.ok) return json({ error: ctx.error }, ctx.status);
  const result = await unlinkOwnImessage(ctx.actor);
  if (!result) return json({ error: "not_found" }, 404);
  if (result.wasLinked) captureConversion("waka_channel_disconnected", ctx.actor.userId, undefined, { org_id: ctx.actor.organizationId, channel: "imessage" });
  return json({ removed: result.removed });
}
