import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

import { compactionThreshold } from "./lib/compaction";
import { modelSelection, resolveTurnModel, statedContextWindow, turnModel } from "./lib/model-selection";
import { readSessionUsdLimit, sessionUsageReached } from "./lib/session-usage";
import { currentTurnMark, readTurnLimits, turnLimitReached } from "./lib/turn-limits";

/** Build-time fraction of the model window at which Eve summarizes older history. */
const compactionAt = compactionThreshold(process.env.WAKA_COMPACTION_TOKENS, statedContextWindow(process.env));
/** Optional session spend check (WAKA_SESSION_USD_LIMIT). Each approval doubles the next threshold. */
const sessionUsdLimit = readSessionUsdLimit(process.env);
/** Spend and working time one turn may use before it asks to continue (WAKA_TURN_USD_LIMIT, WAKA_TURN_MINUTES_LIMIT). */
const turnLimits = readTurnLimits(process.env);

export default defineAgent({
  // Ship the browser and print fonts with their package assets.
  build: { externalDependencies: ["@sparticuz/chromium", "@fontsource-variable/noto-sans-sc", "playwright-core"] },
  // An AI Gateway model id (AI_GATEWAY_API_KEY locally, OIDC on Vercel), read at run time. WAKA_MODEL_CONTEXT_TOKENS
  // states its context window when the catalog recorded by the build does not list it.
  model: defineDynamic(async ctx => {
    const decision = await resolveTurnModel(ctx, process.env);
    const turnId = ctx.turn?.id;
    if (turnId && turnModel.get()?.turnId !== turnId) turnModel.update(() => ({ ...decision, turnId }));
    return modelSelection(process.env, decision);
  }),
  ...(compactionAt !== undefined && { compaction: { threshold: compactionAt } }),
  limits: {
    sessionUsage: (usage) =>
      sessionUsageReached(sessionUsdLimit, usage) || turnLimitReached(turnLimits, currentTurnMark(), usage, Date.now()),
  },
});
