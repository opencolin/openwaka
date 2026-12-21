import { billingEnabled } from "@waka/db/credits";
import { z } from "zod";

import { readUsageBreakdown } from "@/lib/api/billing-usage";
import { json, requireOrgMember } from "@/lib/api/org-context";
import { usageRanges } from "@/lib/billing-model";
import { findCurrentSubscription } from "@/lib/billing/stripe";

export async function GET(request: Request, { params }: { params: Promise<{ orgId: string }> }) {
  if (!billingEnabled()) return json({ error: "not_found" }, 404);
  const { orgId } = await params;
  const ctx = await requireOrgMember(request, orgId);
  if (!ctx.ok) return json({ error: ctx.error }, ctx.status);

  const ranges = new URL(request.url).searchParams.getAll("range");
  const range = z.enum(usageRanges).safeParse(ranges[0] ?? "30d");
  if (!range.success || ranges.length > 1) return json({ error: "invalid_range" }, 400);
  const period = range.data === "cycle" ? await findCurrentSubscription(orgId) : null;
  const response = json(await readUsageBreakdown(ctx.actor, range.data, period));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
