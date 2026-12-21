import { waitUntil } from "@vercel/functions";
import { CHARGE_ROW_ID_PREFIX, UNATTRIBUTED_CHARGE_CHANNEL, billingEnabled, transaction, db, deductCredits, ensureChat, markedUpMicros, readCreditBalance, readCreditMarkup, readCreditPeriod, requireRow, tables } from "@waka/db";
import { and, eq, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { logEvent } from "../../lib/event-log";
import { notifyCreditBalance } from "../../lib/api/billing-balance";
import { configuredAutoTopUp } from "../../lib/billing/top-ups";
import { creditUsagePercent } from "../../lib/credits";
import { reminderChatOf } from "./identity";
import { memberScope, type MemberAuth } from "./tool-support";

/** PostgreSQL 32-bit integer ceiling on Message.costMicrosUsd ($2,147.483647 per recorded charge row). */
export const MAX_CHARGE_MICROS = 2_147_483_647;
/** Organization balance ceiling ($0.50) below which turns serialize via a single org lease unless card auto-top-up is enabled. */
export const LOW_BALANCE_LEASE_THRESHOLD_MICROS = BigInt(500_000);
export const LOW_BALANCE_LEASE_KEY_PREFIX = "credit-turn-hold";
export const LOW_BALANCE_BUSY_MESSAGE =
  "Your team's credit balance is low and another request is already running. Please retry once it finishes or add credits.";
const DEFAULT_LOW_BALANCE_LEASE_TTL_MS = 10 * 60_000;
let lowBalanceLeaseTtlMsForTests: number | null = null;

/** Override the low-balance org turn lease TTL in unit tests. */
export function setLowBalanceLeaseTtlMsForTests(ms?: number) {
  lowBalanceLeaseTtlMsForTests = ms ?? null;
}

function creditTurnLeaseToken(sessionId: string, turnId: string): string {
  return createHash("sha256").update(JSON.stringify([sessionId, turnId])).digest("hex");
}

export type LowBalanceLeaseResult =
  | { status: "acquired" | "not_needed" | "busy" | "exhausted"; balance: bigint };

/**
 * When a team has a positive but low balance (<= $0.50) and no card auto-top-up configured,
 * serialize paid turns on a single org-scoped lease in `chat_state_locks` (10-minute TTL).
 * Re-calling for the same `(sessionId, turnId)` renews the lease atomically; another active turn gets `busy`.
 */
export async function acquireOrRenewLowBalanceLease(input: {
  orgId: string;
  sessionId: string;
  turnId: string;
}): Promise<LowBalanceLeaseResult> {
  const token = creditTurnLeaseToken(input.sessionId, input.turnId);
  const ttlMs = Math.max(1, Math.trunc(lowBalanceLeaseTtlMsForTests ?? DEFAULT_LOW_BALANCE_LEASE_TTL_MS));
  return transaction(async (tx) => {
    const balance = await readCreditBalance(input.orgId, tx);
    if (balance <= BigInt(0)) return { status: "exhausted" as const, balance };
    if (balance > LOW_BALANCE_LEASE_THRESHOLD_MICROS) {
      return { status: "not_needed" as const, balance };
    }
    const autoTopUp = await configuredAutoTopUp(input.orgId, tx);
    if (autoTopUp?.mode === "card") {
      return { status: "not_needed" as const, balance };
    }
    const rows = await tx.execute<{ token: string }>(sql`
      INSERT INTO chat_state_locks (key_prefix, thread_id, token, expires_at, updated_at)
      VALUES (
        ${LOW_BALANCE_LEASE_KEY_PREFIX},
        ${input.orgId},
        ${token},
        now() + (${ttlMs} * interval '1 millisecond'),
        now()
      )
      ON CONFLICT (key_prefix, thread_id) DO UPDATE
      SET token = EXCLUDED.token,
          expires_at = EXCLUDED.expires_at,
          updated_at = now()
      WHERE chat_state_locks.token = EXCLUDED.token
         OR chat_state_locks.expires_at <= now()
      RETURNING token
    `, "objects");
    return rows.length > 0
      ? { status: "acquired" as const, balance }
      : { status: "busy" as const, balance };
  });
}

/** Release the low-balance org lease ONLY if still owned by `(sessionId, turnId)`. */
export async function releaseLowBalanceLease(input: {
  orgId: string;
  sessionId: string;
  turnId: string;
}): Promise<void> {
  const token = creditTurnLeaseToken(input.sessionId, input.turnId);
  await db
    .delete(tables.chatStateLocks)
    .where(
      and(
        eq(tables.chatStateLocks.keyPrefix, LOW_BALANCE_LEASE_KEY_PREFIX),
        eq(tables.chatStateLocks.threadId, input.orgId),
        eq(tables.chatStateLocks.token, token),
      ),
    );
}

/** True when another active turn currently holds this organization's low-balance concurrency lease. */
export async function hasCompetingLowBalanceLease(input: {
  orgId: string;
  sessionId?: string;
  turnId: string;
}): Promise<boolean> {
  const ownToken = input.sessionId ? creditTurnLeaseToken(input.sessionId, input.turnId) : null;
  const rows = await db.execute<{ token: string }>(sql`
    SELECT token
    FROM chat_state_locks
    WHERE key_prefix = ${LOW_BALANCE_LEASE_KEY_PREFIX}
      AND thread_id = ${input.orgId}
      AND expires_at > now()
    LIMIT 1
  `, "objects");
  const holder = rows[0]?.token;
  if (!holder) return false;
  return ownToken === null ? true : holder !== ownToken;
}

const AISA_CREDIT_HOLD_KEY_PREFIX = "aisa-credit-hold";
const AISA_CREDIT_HOLD_TTL_MS = 10 * 60_000;

/**
 * Reserve an AIsa batch's marked-up quote against the organization's balance before dispatch. Holds from other
 * in-flight batches count against the balance, so parallel sessions cannot each spend the same credits. A hold is
 * released after the call's charge is recorded, and expires on its own if that never happens.
 */
export function aisaCreditHoldId(sessionId: string, callId: string) {
  // Eve call IDs are unique within a session only.
  return createHash("sha256").update(JSON.stringify([sessionId, callId])).digest("hex");
}

export async function reserveAisaCredits(input: { orgId: string; holdId: string; micros: bigint }) {
  const keyPrefix = AISA_CREDIT_HOLD_KEY_PREFIX + ":" + input.orgId;
  return transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${keyPrefix}, 0))`);
    // Read the holds before the balance. Settlement debits the balance first and releases the hold after, so a
    // settlement that lands between these two reads is counted twice (refusing too much), never missed.
    const [row] = await tx.execute<{ held: string | null }>(sql`
      SELECT SUM(value::numeric)::text AS held FROM chat_state_cache
      WHERE key_prefix = ${keyPrefix} AND cache_key <> ${input.holdId} AND expires_at > now()
    `, "objects");
    const held = BigInt(row?.held ?? "0");
    const balance = await readCreditBalance(input.orgId, tx);
    if (input.micros > balance - held) return { ok: false as const, balance, held };
    await tx.execute(sql`
      INSERT INTO chat_state_cache (key_prefix, cache_key, value, expires_at, updated_at)
      VALUES (${keyPrefix}, ${input.holdId}, ${input.micros.toString()}, now() + (${AISA_CREDIT_HOLD_TTL_MS} * interval '1 millisecond'), now())
      ON CONFLICT (key_prefix, cache_key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = now()
    `);
    return { ok: true as const, balance, held };
  });
}

export async function releaseAisaCredits(input: { orgId: string; holdId: string }) {
  await db.execute(sql`
    DELETE FROM chat_state_cache WHERE key_prefix = ${AISA_CREDIT_HOLD_KEY_PREFIX + ":" + input.orgId} AND cache_key = ${input.holdId}
  `);
}

export function costMicros(value: unknown, multiplier = 1): number {
  if (typeof value !== "number") return 0;
  const micros = Math.round(value * multiplier);
  // Message.costMicrosUsd is a PostgreSQL integer.
  if (!Number.isSafeInteger(micros) || micros < 0 || micros > MAX_CHARGE_MICROS) {
    console.warn("Skipping invalid Eve charge");
    return 0;
  }
  return micros;
}

/**
 * Split a non-negative charge into chunks that fit Message.costMicrosUsd (PostgreSQL 32-bit integer)
 * so an exceptionally large tool charge is never silently dropped.
 */
export function splitChargeMicros(value: unknown, multiplier = 1): number[] {
  if (typeof value !== "number") return [];
  const micros = Math.round(value * multiplier);
  if (!Number.isSafeInteger(micros) || micros <= 0) {
    if (micros !== 0) console.warn("Skipping invalid Eve charge");
    return [];
  }
  const chunks: number[] = [];
  let remaining = micros;
  while (remaining > 0) {
    const part = Math.min(remaining, MAX_CHARGE_MICROS);
    chunks.push(part);
    remaining -= part;
  }
  return chunks;
}

export function spendNotification(before: bigint, after: bigint, threshold: bigint | null, period: bigint) {
  const crossedThreshold = threshold !== null && before > threshold && after <= threshold;
  const previousUsage = creditUsagePercent(before, period);
  const usage = creditUsagePercent(after, period);
  const level = ([100, 90, 70] as const).find(level => previousUsage < level && usage >= level);
  if (crossedThreshold || level) {
    return { alertOnly: !crossedThreshold, alert: level ? { level, remainingMicros: after.toString() } : undefined };
  }
}

export async function recordTurnCharge(input: {
  auth: MemberAuth;
  sessionId: string;
  turnId: string;
  chargeId: string;
  costMicrosUsd: number;
  markup?: string;
}, notify = notifyCreditBalance) {
  const { auth, sessionId, turnId, chargeId, costMicrosUsd } = input;
  let orgId: string | undefined;
  try {
    const scope = memberScope(auth);
    if (!scope || costMicrosUsd === 0) return;
    orgId = scope.orgId;

    const key = (...parts: string[]) => CHARGE_ROW_ID_PREFIX + createHash("sha256").update(JSON.stringify([scope.orgId, sessionId, turnId, ...parts])).digest("hex");
    // Keep a separate content-free anchor so account deletion can retain the charge.
    // For a scheduled run, link it to the occurrence's trigger without changing the deduplication key.
    const trigger = auth.current?.attributes.scheduledTurnId;
    const anchorId = typeof trigger === "string" ? CHARGE_ROW_ID_PREFIX + trigger : key();
    const id = key(chargeId);
    const markup = input.markup ?? readCreditMarkup();
    const existing = await db.query.message.findFirst({ where: { id: anchorId }, columns: { chatId: true } }).then((row) => row ?? null);
    const chatId = existing?.chatId ?? await chargeChatId(auth, scope);
    if (!chatId) {
      logEvent("billing.failed", { org_id: scope.orgId, reason: "credit_charge_failed" }, "ERROR");
      console.warn("Skipping Eve charge without a chat", { sessionId, turnId, chargeId });
      return;
    }

    const result = await transaction(async (tx) => {
      const organizationId = scope.orgId;
      // The message foreign key and shape check require an anchor for assistant charge rows.
      await tx
        .insert(tables.message)
        .values({
          id: anchorId,
          turnId: anchorId,
          organizationId,
          chatId,
          role: "user",
          parts: [],
          // The acting account may have been deleted mid-turn; the charge must still land.
          createdByUserId: scope.userId ? sql`(SELECT id FROM "user" WHERE id = ${scope.userId})` : null,
        })
        .onConflictDoNothing();
      const anchor = await tx.query.message.findFirst({ where: { id: anchorId, organizationId }, columns: { chatId: true } }).then(requireRow);
      const inserted = await tx.insert(tables.message).values({
          id, turnId: anchorId, organizationId, chatId: anchor.chatId, role: "assistant", status: "done",
          parts: [], costMicrosUsd, finishedAt: new Date(),
        }).onConflictDoNothing().then(({ rowCount }) => ({ count: rowCount ?? 0 }));
      if (inserted.count !== 1) return;
      const deduction = await deductCredits(tx, organizationId, markedUpMicros(costMicrosUsd, markup), costMicrosUsd);
      if (!billingEnabled() || deduction.before === deduction.after) return { deduction };
      const [settings, period] = await Promise.all([
        configuredAutoTopUp(organizationId, tx), readCreditPeriod(organizationId, tx),
      ]);
      return { deduction, notification: spendNotification(deduction.before, deduction.after, settings?.thresholdMicros ?? null, period.amountMicros) };
    });
    if (result?.notification) {
      const sent = notify({ organizationId: scope.orgId, ...result.notification }).catch(() => {
        console.error("[billing] Balance notification failed", scope.orgId);
      });
      if (process.env.VERCEL) waitUntil(sent);
    }
    return result?.deduction;
  } catch (error) {
    logEvent("billing.failed", { org_id: orgId, reason: "credit_charge_failed" }, "ERROR");
    console.warn("Could not record Eve charge", { sessionId, turnId, chargeId, error: error instanceof Error ? error.name : typeof error });
  }
}

/**
 * Record an AIsa tool call's confirmed billed cost once, idempotently keyed by `callId`.
 * Shared between `call.settled` and post-abort settlement inside `aisa_run` so an aborted call
 * that still received upstream billing never escapes metering or double-bills.
 */
export async function recordAisaCallCharge(input: {
  auth: MemberAuth;
  sessionId: string;
  turnId: string;
  callId: string;
  billedMicros: unknown;
  markup?: string;
}, notify = notifyCreditBalance): Promise<{ exhausted: boolean }> {
  const chunks = splitChargeMicros(input.billedMicros);
  let exhausted = false;
  for (const [index, costMicrosUsd] of chunks.entries()) {
    const charge = await recordTurnCharge({
      auth: input.auth,
      sessionId: input.sessionId,
      turnId: input.turnId,
      chargeId: index === 0 ? "aisa:" + input.callId : "aisa:" + input.callId + ":" + index,
      costMicrosUsd,
      markup: input.markup,
    }, notify);
    if (charge && charge.after <= BigInt(0)) exhausted = true;
  }
  return { exhausted };
}

async function chargeChatId(auth: MemberAuth, scope: NonNullable<ReturnType<typeof memberScope>>) {
  const attrs = auth.current?.attributes;
  if (typeof attrs?.scheduledSegmentId === "string") {
    const segment = await db.query.message
      .findFirst({
        where: { id: attrs.scheduledSegmentId, organizationId: scope.orgId, role: "assistant" },
        columns: { chatId: true },
      })
      .then((row) => row ?? null);
    if (segment) return segment.chatId;
  } else if (scope.memberId && scope.userId && await db.query.user.findFirst({ where: { id: scope.userId }, columns: { id: true } })) {
    const destination = reminderChatOf(auth.current);
    if (destination) return (await ensureChat({ ...destination, organizationId: scope.orgId, threadRootId: scope.memberId })).id;
  }
  // Never skip a charge because its conversation is gone: bill the organization on an unattributed chat.
  return (await ensureChat({ organizationId: scope.orgId, platform: "web", channelId: UNATTRIBUTED_CHARGE_CHANNEL, chatType: "p2p" })).id;
}
