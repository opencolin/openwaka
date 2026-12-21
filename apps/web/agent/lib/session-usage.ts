/** The usage records Eve passes to `limits.sessionUsage`; only the cost matters here. */
type Usage = { costUsd?: number };

/** A positive WAKA_SESSION_USD_LIMIT opts into a doubling session spend check. */
export function readSessionUsdLimit(env: Record<string, string | undefined>): number {
  const amount = Number(env.WAKA_SESSION_USD_LIMIT);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

/**
 * Whether a session must pause for a continuation prompt. It first asks at `limitUsd` of model cost, then the
 * threshold doubles past the cost at the last approval ($20, $40, $80, ...). Sessions here are long-lived (one per
 * member and chat), so a fixed cap on the window would ask before every turn once a member had spent `limitUsd` in
 * total. This is the doubling example from Eve's agent-config docs, on cost instead of input tokens.
 */
export function sessionUsageReached(limitUsd: number, { total, window }: { total: Usage; window: Usage }): boolean {
  if (limitUsd <= 0) return false; // Zero would never grow in the doubling loop.
  const used = total.costUsd ?? 0;
  // Total cost when the last continuation was approved; 0 before the first.
  const approvedAt = used - (window.costUsd ?? 0);
  let next = limitUsd;
  while (next <= approvedAt) next *= 2;
  return used >= next;
}
