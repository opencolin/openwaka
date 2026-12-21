import { defineState } from "eve/context";

/** What one turn may use before it pauses for a continuation prompt. 0 turns a rule off. */
export type TurnLimits = { usd: number; minutes: number };

/**
 * Where the current turn started: the session's model cost then, and when it started or a member last answered one
 * of its prompts. Set by the turn-limits hook; null before a turn has started in this session.
 */
export type TurnMark = { costUsd: number; activeSinceMs: number };

export const turnMark = defineState<TurnMark | null>("waka.turnMark", () => null);

/** The turn limits from WAKA_TURN_USD_LIMIT (off by default) and WAKA_TURN_MINUTES_LIMIT (default 15). */
export function readTurnLimits(env: Record<string, string | undefined> = process.env): TurnLimits {
  return { usd: nonNegative(env.WAKA_TURN_USD_LIMIT, 0), minutes: nonNegative(env.WAKA_TURN_MINUTES_LIMIT, 15) };
}

function nonNegative(value: string | undefined, fallback: number) {
  const number = Number(value);
  return value?.trim() && Number.isFinite(number) && number >= 0 ? number : fallback;
}

type Usage = { costUsd?: number };

/**
 * Whether the turn must pause for a continuation prompt. It asks once the turn has spent `usd` of model cost since it
 * started or since the last approved continuation, or once `minutes` have passed since it started or a member last
 * answered it. An approval starts a new window for both rules. Eve calls this before each model call, from the
 * session's state as of its last checkpoint, so a step that is replayed after a crash still sees when the turn began.
 */
export function turnLimitReached(
  limits: TurnLimits,
  mark: TurnMark | null,
  { total, window }: { total: Usage; window: Usage },
  nowMs: number,
): boolean {
  if (!mark) return false;
  const used = total.costUsd ?? 0;
  // Total cost when the last continuation was approved; 0 before the first.
  const approvedAt = used - (window.costUsd ?? 0);
  if (limits.usd > 0 && used - Math.max(mark.costUsd, approvedAt) >= limits.usd) return true;
  return limits.minutes > 0 && nowMs - mark.activeSinceMs >= limits.minutes * 60_000;
}

/** The current turn's mark, or null where Eve has no session state to read. */
export function currentTurnMark(): TurnMark | null {
  try {
    return turnMark.get();
  } catch {
    return null;
  }
}
