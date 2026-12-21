import { usesModelEndpoint } from "./model-endpoint";

type Env = Readonly<Record<string, string | undefined>>;
export const DEFAULT_WORKSPACE_MODEL_ID = "anthropic/claude-sonnet-5.5";
export const DEFAULT_FAST_MODEL_ID = "anthropic/claude-haiku-5.5";
export const DEFAULT_DEEP_MODEL_ID = "anthropic/claude-opus-5.5";
export const MODEL_USE_DEFAULT = "default";

export type ModelOption = { id: string; name: string; tier?: "balanced" | "fast" | "deep" };
export const CURATED_MODELS: readonly ModelOption[] = [
  { id: DEFAULT_WORKSPACE_MODEL_ID, name: "Claude Sonnet 5.5", tier: "balanced" },
  { id: DEFAULT_FAST_MODEL_ID, name: "Claude Haiku 5.5", tier: "fast" },
  { id: DEFAULT_DEEP_MODEL_ID, name: "Claude Opus 5.5", tier: "deep" },
  { id: "openai/gpt-6.3-astra", name: "GPT-6.3 Astra", tier: "deep" },
  { id: "google/gemini-4-neon", name: "Gemini 4 Neon", tier: "balanced" },
  { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", tier: "fast" },
];

export function modelDisplayName(id: string) {
  return CURATED_MODELS.find(model => model.id === id)?.name ?? (id.split("/").at(-1) || id);
}

export function selectableModels(env: Env): readonly ModelOption[] {
  if (usesModelEndpoint(env)) return [];
  const id = env.WAKA_MODEL?.trim();
  return id && id !== MODEL_USE_DEFAULT && !CURATED_MODELS.some(model => model.id === id)
    ? [...CURATED_MODELS, { id, name: modelDisplayName(id) }] : CURATED_MODELS;
}

export function isAllowedModelId(value: unknown, env: Env): value is string {
  return typeof value === "string" && selectableModels(env).some(model => model.id === value);
}

export function deploymentModels(env: Env) {
  return {
    workspace: env.WAKA_MODEL?.trim() || DEFAULT_WORKSPACE_MODEL_ID,
    fast: env.WAKA_MODEL_FAST?.trim() || DEFAULT_FAST_MODEL_ID,
    deep: env.WAKA_MODEL_DEEP?.trim() || DEFAULT_DEEP_MODEL_ID,
  };
}

export type ModelPreferences = {
  personalDefaultModel: string | null;
  workspaceDefaultModel: string | null;
  fastModel: string | null;
  deepModel: string | null;
};

export type ModelSettings = ModelPreferences & {
  multiModelEnabled: boolean;
  catalog: readonly ModelOption[];
  deployment: ReturnType<typeof deploymentModels>;
  effectiveFastModel: string;
  effectiveDeepModel: string;
  isAdmin: boolean;
  slackConnected: boolean;
  channelModels: Record<string, string>;
};
