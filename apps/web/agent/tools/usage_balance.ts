import { db, listActiveCreditGrants, readCreditBalance, readCreditPeriod, transaction } from "@waka/db";
import { billingEnabled, readCreditUsd, STARTER_SOURCES } from "@waka/db/credits";
import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { readRunway, readUsageBreakdown } from "../../lib/api/billing-usage";
import { isOrgAdminRole } from "../../lib/api/org-role";
import { usageRanges } from "../../lib/billing-model";
import { findCurrentSubscription } from "../../lib/billing/stripe";
import { formatCredits } from "../../lib/credits";
import { chatAudience, teamAudience, turnChatAudience } from "../lib/chat-audience";
import { memberScope, parseToolInput, requireMember, type MemberAuth } from "../lib/tool-support";

async function verifiedChat(auth: MemberAuth, audience: () => ReturnType<typeof chatAudience>) {
  const attrs = auth.current?.attributes;
  const scope = memberScope(auth);
  if (!scope?.memberId || !scope.userId || attrs?.scheduledOccurrenceId || attrs?.scheduledSegmentId) return null;
  if (!await requireMember(auth).catch(() => null)) return null;
  const room = await audience();
  if (!room.teamAllowed || !teamAudience(room.audience)) return null;
  return { organizationId: scope.orgId, userId: scope.userId, id: scope.memberId, sharedRoom: room.audience !== "direct" };
}

// Match the Billing overview's grant snapshot. Top-ups and rollover must not offset the current allowance's usage.
async function periodSpent(orgId: string) {
  return transaction(async tx => {
    const period = await readCreditPeriod(orgId, tx);
    const grants = await listActiveCreditGrants(orgId, tx);
    const starter = Object.values<string>(STARTER_SOURCES);
    const remaining = grants.filter(g => period.subscriptionGrantIds.size
      ? period.subscriptionGrantIds.has(g.id) : starter.includes(g.source))
      .reduce((sum, g) => sum + g.remainingMicros, BigInt(0));
    return period.amountMicros - remaining;
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

const inputSchema = z.object({ range: z.enum(usageRanges).default("30d") }).strict();

const usageBalance = defineTool({
  description: "Read the current team credit balance, plan and usage for the requested date range. Only admins see team usage. " +
    "In shared rooms report only the requester's own usage or an admin-requested team summary. Never share private task titles.",
  inputSchema,
  async execute(value, ctx) {
    const { range } = parseToolInput(inputSchema, value);
    const verified = await verifiedChat(ctx.session.auth, () => chatAudience(ctx.session.auth));
    if (!verified) throw new Error("Credit checks require a verified internal chat.");
    const { sharedRoom, ...member } = verified;
    const current = await db.query.member.findFirst({ where: member, columns: { role: true } });
    if (!current) throw new Error("A current team member is required.");
    if (!billingEnabled()) return { billingEnabled: false, message: "Workspace usage is unmetered and does not use credits." };

    const { organizationId: orgId, userId } = member;
    const actor = { organizationId: orgId, userId, role: current.role };
    const now = new Date();
    const [balance, subscription] = await Promise.all([readCreditBalance(orgId), findCurrentSubscription(orgId)]);
    const [usage, team] = await Promise.all([
      readUsageBreakdown(actor, range, subscription, { now, sharedRoom, source: "agent" }),
      isOrgAdminRole(current.role) ? Promise.all([
        readRunway(db, orgId, balance, now), periodSpent(orgId),
      ]) : null,
    ]);

    const usd = readCreditUsd();
    const spent = (micros: string | bigint) => formatCredits(micros, "en", usd, { grouping: false, rounding: "nearest" });
    const common = {
      billingEnabled: true,
      balanceCredits: formatCredits(balance, "en", usd, { grouping: false }),
      plan: subscription && { name: subscription.plan, status: subscription.status, periodEnd: subscription.periodEnd?.toISOString() ?? null },
    };
    const summary = {
      range, effectiveRange: usage.effectiveRange, from: usage.from, to: usage.to,
      totalCredits: spent(usage.totals.totalMicros), turnCount: usage.totals.turnCount,
    };
    const byChannel = usage.byChannel.map(({ channel, totalMicros, turnCount }) => ({ channel, totalCredits: spent(totalMicros), turnCount }));
    const tasks = usage.scope === "team" ? usage.byTask.slice(0, 10) : usage.byTask;
    const byTask = tasks.map(({ title, totalMicros, runCount }) => ({ title, totalCredits: spent(totalMicros), runCount }));
    if (usage.scope === "self" || !team) return { ...common, selfUsage: { ...summary, byTask, byChannel } };

    const [runway, periodUsage] = team;
    return {
      ...common, periodSpentCredits: spent(periodUsage),
      dailyAverageCredits: spent(runway.dailyMicros), estimatedRunoutDate: runway.runOutAt,
      range: summary, byTask, byChannel,
      byMember: usage.byMember.slice(0, 10).map(({ name, totalMicros, turnCount }) => ({ name, totalCredits: spent(totalMicros), turnCount })),
    };
  },
});

export default defineDynamic(async ctx => {
  const chat = await verifiedChat(ctx.session.auth, () => turnChatAudience(ctx));
  return chat ? { usage_balance: usageBalance } : null;
});
