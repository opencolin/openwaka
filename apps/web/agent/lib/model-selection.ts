import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { db } from "@waka/db";
import type { LanguageModel } from "ai";
import { defineState } from "eve/context";
import type { DynamicContext } from "eve/tools";

import { captureProductEvent } from "../../lib/analytics/product-server";
import { isLocale, type Locale } from "../../lib/locale";
import { deploymentModels, isAllowedModelId, modelDisplayName, MODEL_USE_DEFAULT } from "../../lib/model-catalog";
import { parseModelCommand, type ModelCommand } from "../../lib/model-command";
import { modelEndpoint, statedContextWindow, usesModelEndpoint } from "../../lib/model-endpoint";
import { chatAudience, teamAudience } from "./chat-audience";
import { memberScope } from "./tool-support";

type Env = Readonly<Record<string, string | undefined>>;

/** An AI Gateway model ID, or the model of WAKA_MODEL_BASE_URL, with its context window when WAKA_MODEL_CONTEXT_TOKENS states one. */
export type ModelSelection = string | { model: string | LanguageModel; modelContextWindowTokens: number };

export { parseModelCommand, statedContextWindow };

export type TurnModel = {
  modelId: string;
  command: ModelCommand | null;
  commandApplied: boolean;
  displayName: string;
  locale: Locale;
  internal: boolean;
};

export const turnModel = defineState<(TurnModel & { turnId: string }) | null>("waka.turnModel", () => null);
type ModelContext = Pick<DynamicContext, "messages" | "session" | "turn" | "memo">;

async function latestCommand(ctx: ModelContext) {
  const attrs = ctx.session.auth.current?.attributes;
  // Slack wraps prior replies and channel history in the same user message. Only the signed trigger counts.
  if (ctx.session.auth.current?.authenticator === "waka-slack" && attrs?.slackMessageTs) {
    const name = attrs.slackModelCommand;
    return name === "fast" || name === "deep" ? name : null;
  }
  const latest = (await ctx.messages()).findLast(message => message.role === "user");
  const content = latest?.content;
  const text = typeof content === "string" ? content : content?.map(part => part.type === "text" ? part.text : "").join("\n");
  if (ctx.session.auth.current?.authenticator === "waka-slack" && text?.includes("<slack_message")) return null;
  return parseModelCommand(text ?? "");
}

/** Memoize JSON only. A provider instance must be constructed in the process making the call. */
export function resolveTurnModel(ctx: ModelContext, env: Env): Promise<TurnModel> {
  return ctx.memo(["model-selection", ctx.turn?.id ?? null], async (): Promise<TurnModel> => {
    const deployment = deploymentModels(env);
    const auth = ctx.session.auth.current;
    const scope = memberScope(ctx.session.auth);
    if (!auth || !scope || usesModelEndpoint(env)) {
      return { modelId: deployment.workspace, displayName: modelDisplayName(deployment.workspace),
        command: null, commandApplied: false, locale: "en", internal: false };
    }
    const { scheduledOccurrenceId, slackTeamId, threadId, slackThreadId } = auth.attributes;
    const slack = auth.authenticator === "waka-slack";
    const target = scheduledOccurrenceId ? threadId : slackThreadId;
    const channelId = slack && typeof target === "string" ? /^([CG][A-Z0-9]+)(?::|$)/.exec(target)?.[1] : undefined;
    const command = scheduledOccurrenceId ? null : await latestCommand(ctx);
    const internal = !slack || (!scheduledOccurrenceId && auth.principalType === "user" && teamAudience((await chatAudience(ctx.session.auth, ctx.turn)).audience));
    const org = await db.query.organization.findFirst({
      where: { id: scope.orgId },
      columns: { defaultModel: true, fastModel: true, deepModel: true, replyLanguage: true },
      with: {
        members: {
          where: { id: !scheduledOccurrenceId && internal && scope.memberId ? scope.memberId : "", userId: scope.userId ?? "" },
          columns: { defaultModel: true },
          with: { user: { columns: { locale: true } } },
        },
        slackChannelPolicies: {
          where: { slackTeamId: typeof slackTeamId === "string" ? slackTeamId : "", slackChannelId: channelId ?? "" },
          columns: { defaultModel: true },
        },
      },
    });
    const member = org?.members[0];
    const locale = isLocale(org?.replyLanguage) ? org.replyLanguage : isLocale(member?.user.locale) ? member.user.locale : "en";
    const allowed = (id?: string | null) => isAllowedModelId(id, env) ? id : undefined;
    const fallback = allowed(org?.slackChannelPolicies[0]?.defaultModel) ?? allowed(member?.defaultModel)
      ?? allowed(org?.defaultModel) ?? deployment.workspace;
    const override = command === "fast" ? org?.fastModel : org?.deepModel;
    const apply = command && override !== MODEL_USE_DEFAULT && (command === "fast" || (internal && member));
    const modelId = apply ? allowed(override) ?? deployment[command] : fallback;
    if (command) captureProductEvent("waka_model_command", {
      orgId: scope.orgId, userId: scope.userId, source: "agent", key: ctx.session.id + ":" + ctx.turn?.id,
    }, { command, stage: apply ? "applied" : "ignored" });
    return { modelId, command, commandApplied: Boolean(apply), displayName: modelDisplayName(modelId), locale, internal };
  });
}

/**
 * The agent's model. Eve reads a model's context window from the AI Gateway catalog recorded by `eve build`, and
 * fails every turn for a model that catalog does not list: one published after the build, or any model when the
 * build could not reach the gateway. A stated window makes the selection independent of the catalog. With
 * WAKA_MODEL_BASE_URL the model is served by that OpenAI-compatible endpoint instead of the AI Gateway.
 */
export function modelSelection(env: Env, decision?: TurnModel): ModelSelection {
  const endpoint = modelEndpoint(env);
  if (endpoint) {
    const provider = createOpenAICompatible({ name: "waka-model", baseURL: endpoint.baseURL, apiKey: endpoint.apiKey, includeUsage: true });
    return { model: provider(endpoint.model), modelContextWindowTokens: endpoint.contextWindowTokens };
  }
  const deployment = deploymentModels(env);
  const model = decision?.modelId ?? deployment.workspace;
  const tokens = model === deployment.workspace ? statedContextWindow(env)
    : model === deployment.fast ? statedContextWindow({ WAKA_MODEL_CONTEXT_TOKENS: env.WAKA_MODEL_FAST_CONTEXT_TOKENS })
    : model === deployment.deep ? statedContextWindow({ WAKA_MODEL_CONTEXT_TOKENS: env.WAKA_MODEL_DEEP_CONTEXT_TOKENS })
    : undefined;
  return tokens === undefined ? model : { model, modelContextWindowTokens: tokens };
}
