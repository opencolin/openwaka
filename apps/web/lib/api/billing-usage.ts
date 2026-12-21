import { CHARGE_ROW_ID_PREFIX, UNATTRIBUTED_CHARGE_CHANNEL, db, type Database } from "@waka/db";
import { readCreditMarkup, roundRatio } from "@waka/db/credits";
import { sql } from "drizzle-orm";

import { captureProductEvent } from "../analytics/product-server";
import type { UsageRange } from "../billing-model";
import type { OrgActor } from "./org-context";
import { isOrgAdminRole } from "./org-role";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function markedUpCost() {
  return sql`ROUND(m."costMicrosUsd" * ${readCreditMarkup()}::numeric)`;
}

export async function readRunway(db: Database, organizationId: string, balance: bigint, now: Date) {
  const since = new Date(now.getTime() - WEEK_MS);
  const [row] = await db.execute<{ spent: string }>(sql`
    SELECT COALESCE(SUM(${markedUpCost()}), 0)::text AS spent
    FROM message m WHERE "organizationId" = ${organizationId} AND role = 'assistant'
      AND "createdAt" >= ${since.toISOString()} AND "createdAt" <= ${now.toISOString()} AND "costMicrosUsd" IS NOT NULL
  `, "objects");
  const spent = BigInt(row!.spent);
  if (spent === BigInt(0)) return { dailyMicros: "0", runOutAt: null };
  const runOutAt = now.getTime() + Number(balance * BigInt(WEEK_MS) / spent);
  return {
    dailyMicros: roundRatio(spent, BigInt(7)).toString(),
    runOutAt: new Date(Math.min(runOutAt, 8.64e15)).toISOString(),
  };
}

type Spend = { totalMicros: string; turnCount: number };
type MemberSpend = Spend & { userId: string | null; name: string; email: string | null };
type TaskSpend = {
  reminderId: string | null; title: string; visibility: "team" | "personal"; totalMicros: string; runCount: number;
};

export type UsageBreakdown = {
  range: UsageRange;
  effectiveRange: UsageRange;
  from: string;
  to: string;
  totals: Spend;
  daily: { date: string; totalMicros: string }[];
  byTask: TaskSpend[];
  byChannel: (Spend & { channel: string })[];
} & ({ scope: "team"; byMember: MemberSpend[] } | { scope: "self" });

type Group = Spend & {
  kind: "total" | "day" | "member" | "task" | "channel";
  day: string;
  userId: string | null;
  name: string | null;
  email: string | null;
  channel: string;
  reminderId: string | null;
  title: string | null;
  visibility: "org" | "personal" | null;
};

type Period = { periodStart: Date | null; periodEnd: Date | null } | null;

export async function readUsageBreakdown(
  actor: OrgActor, range: UsageRange, period: Period,
  { now = new Date(), sharedRoom = false, source = "web" }: { now?: Date; sharedRoom?: boolean; source?: "web" | "agent" } = {},
): Promise<UsageBreakdown> {
  const admin = isOrgAdminRole(actor.role);
  const record = (outcome: "loaded" | "empty" | "failed") => captureProductEvent("waka_usage_read",
    { orgId: actor.organizationId, userId: actor.userId, source }, { range, scope: admin ? "team" : "self", outcome });
  try {
    const usage = await aggregateUsage(actor, range, period, now, sharedRoom, admin);
    record(usage.totals.totalMicros === "0" ? "empty" : "loaded");
    return usage;
  } catch (error) {
    record("failed");
    throw error;
  }
}

async function aggregateUsage(
  actor: OrgActor, range: UsageRange, period: Period,
  now: Date, sharedRoom: boolean, admin: boolean,
): Promise<UsageBreakdown> {
  const start = period?.periodStart;
  const current = start && start <= now && (!period.periodEnd || period.periodEnd > now);
  const effectiveRange = range === "cycle" && !current ? "30d" : range;
  // Fixed windows include today and the preceding N-1 UTC calendar days.
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const from = effectiveRange === "cycle" ? start! : new Date(today - (parseInt(effectiveRange, 10) - 1) * DAY_MS);
  const dates = new Map<string, string>();
  for (let day = Math.floor(from.getTime() / DAY_MS) * DAY_MS; day <= today; day += DAY_MS) {
    dates.set(new Date(day).toISOString().slice(0, 10), "0");
  }

  // Both model and paid data IDs are opaque hashes. Sum every cost once, counting the
  // shared user anchor (not each step or data chunk) as one turn. Never infer a task by time.
  const author = sql`COALESCE(m."createdByUserId", anchor."createdByUserId")`;
  const rows = await db.execute<Group>(sql`
    WITH charges AS (
      SELECT m."turnId", m."createdAt"::date AS day, ${markedUpCost()} AS cost,
        ${author} AS author,
        CASE WHEN r.id IS NOT NULL THEN 'scheduled'
             WHEN c."channelId" = ${UNATTRIBUTED_CHARGE_CHANNEL} THEN 'other' ELSE c.platform END AS channel,
        r.visibility,
        CASE WHEN r.visibility = 'org' OR (NOT ${sharedRoom} AND r."createdByUserId" = ${actor.userId}) THEN r.id END AS task
      FROM message m
      JOIN message anchor ON anchor.id = m."turnId" AND anchor."organizationId" = m."organizationId"
      JOIN chat c ON c.id = m."chatId" AND c."organizationId" = m."organizationId"
      LEFT JOIN reminder_occurrence direct ON direct."messageId" = m.id
      LEFT JOIN reminder_occurrence run ON run."messageId" = CASE
        WHEN starts_with(anchor.id, ${CHARGE_ROW_ID_PREFIX}) THEN substr(anchor.id, ${CHARGE_ROW_ID_PREFIX.length + 1})
        ELSE anchor.id END
      LEFT JOIN reminder r ON r.id = COALESCE(direct."reminderId", run."reminderId") AND r."organizationId" = m."organizationId"
        ${admin ? sql`` : sql`AND r."createdByUserId" = ${actor.userId}`}
      WHERE m."organizationId" = ${actor.organizationId} AND m.role = 'assistant'
        AND m."createdAt" BETWEEN ${from.toISOString()} AND ${now.toISOString()} AND m."costMicrosUsd" IS NOT NULL
        ${admin ? sql`` : sql`AND ${author} = ${actor.userId}`}
    ), grouped AS (
      SELECT CASE WHEN grouping(day) = 0 THEN 'day' WHEN grouping(channel) = 0 THEN 'channel'
             WHEN grouping(task) = 0 THEN 'task' ${admin ? sql`WHEN grouping(author) = 0 THEN 'member'` : sql``}
             ELSE 'total' END AS kind,
        day, channel, task, visibility, ${admin ? sql`author` : sql`NULL::text`} AS "userId",
        COALESCE(SUM(cost), 0) AS total, COUNT(DISTINCT "turnId")::int AS "turnCount"
      FROM charges
      GROUP BY GROUPING SETS ((), (day), (channel), (task, visibility) ${admin ? sql`, (author)` : sql``})
    )
    SELECT g.kind, g.day::text, g.channel, g.task AS "reminderId", g.visibility, r.title, g."userId",
      ${admin ? sql`u.name, u.email` : sql`NULL AS name, NULL AS email`},
      g.total::text AS "totalMicros", g."turnCount"
    FROM grouped g
    LEFT JOIN reminder r ON r.id = g.task AND r."organizationId" = ${actor.organizationId}
    ${admin ? sql`LEFT JOIN "user" u ON u.id = g."userId"` : sql``}
    ORDER BY g.total DESC, g."userId", g.task, g.channel
  `, "objects");

  const byMember: MemberSpend[] = [];
  const byTask: TaskSpend[] = [];
  const byChannel: UsageBreakdown["byChannel"] = [];
  let totals: Spend = { totalMicros: "0", turnCount: 0 };
  for (const row of rows) {
    const { totalMicros, turnCount } = row;
    switch (row.kind) {
      case "total": totals = { totalMicros, turnCount }; break;
      case "day": dates.set(row.day, totalMicros); break;
      case "member":
        byMember.push({ userId: row.userId, name: row.name ?? "Unattributed usage", email: row.email, totalMicros, turnCount });
        break;
      case "task":
        if (row.visibility) byTask.push({
          reminderId: row.reminderId, title: row.title ?? "Private scheduled tasks",
          visibility: row.visibility === "org" ? "team" : "personal", totalMicros, runCount: turnCount,
        });
        break;
      case "channel": byChannel.push({ channel: row.channel, totalMicros, turnCount }); break;
    }
  }
  return {
    range, effectiveRange, from: from.toISOString(), to: now.toISOString(), totals, byTask, byChannel,
    daily: Array.from(dates, ([date, totalMicros]) => ({ date, totalMicros })),
    ...(admin ? { scope: "team" as const, byMember } : { scope: "self" as const }),
  };
}
