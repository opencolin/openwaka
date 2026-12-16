import { e164Number } from "./imessage";

type ProviderSettings = {
  /**
   * What a link records (imessage_binding.line) and the Chat SDK state is kept under: the deployment's number in E.164,
   * or the Photon project ID on a project with a shared line, which has no number of its own.
   */
  line: string;
  /** The number members text, in E.164; null on a Photon project with a shared line, whose admin hands the number out. */
  phoneNumber: string | null;
  webhookSecret: string;
  /** Another API endpoint, for a sandbox or a test server. */
  baseURL?: string;
};

export type LinqSettings = ProviderSettings & { provider: "linq"; phoneNumber: string; apiKey: string };
/** Photon: a project ID (`pho_prj_…`) and an API key. */
export type PhotonSettings = ProviderSettings & { provider: "photon"; projectId: string; apiKey: string };
export type ImessageSettings = LinqSettings | PhotonSettings;

const LINQ_VARIABLES = ["LINQ_API_KEY", "LINQ_WEBHOOK_SECRET", "LINQ_PHONE_NUMBER"];
const PHOTON_VARIABLES = ["PHOTON_PROJECT_ID", "PHOTON_API_KEY", "PHOTON_WEBHOOK_SECRET", "PHOTON_PHONE_NUMBER"];

const value = (env: NodeJS.ProcessEnv, name: string) => env[name]?.trim() || undefined;

/** Both Linq and Photon variables are set. A deployment uses one provider, so iMessage stays off until one is removed. */
export function imessageProvidersConflict(env: NodeJS.ProcessEnv = process.env): boolean {
  const set = (name: string) => value(env, name) !== undefined;
  return LINQ_VARIABLES.some(set) && PHOTON_VARIABLES.some(set);
}

/**
 * The iMessage provider the deployment configures, or null. Linq needs its line, API key and webhook secret. Photon
 * needs its project ID, API key and webhook secret; PHOTON_PHONE_NUMBER names a dedicated line, and without it the
 * project uses a shared one. Null when the variables are incomplete or name both providers.
 */
export function readImessageSettings(env: NodeJS.ProcessEnv = process.env): ImessageSettings | null {
  if (imessageProvidersConflict(env)) return null;
  const linqNumber = e164Number(env.LINQ_PHONE_NUMBER ?? "");
  const apiKey = value(env, "LINQ_API_KEY");
  const linqSecret = value(env, "LINQ_WEBHOOK_SECRET");
  if (linqNumber && apiKey && linqSecret) {
    const baseURL = value(env, "LINQ_API_BASE_URL");
    return { provider: "linq", line: linqNumber, phoneNumber: linqNumber, apiKey, webhookSecret: linqSecret, ...(baseURL && { baseURL }) };
  }

  const projectId = value(env, "PHOTON_PROJECT_ID");
  const photonKey = value(env, "PHOTON_API_KEY");
  const webhookSecret = value(env, "PHOTON_WEBHOOK_SECRET");
  if (!projectId || !photonKey || !webhookSecret) return null;
  const rawPhone = value(env, "PHOTON_PHONE_NUMBER");
  const phoneNumber = rawPhone ? e164Number(rawPhone) : null;
  if (rawPhone && !phoneNumber) return null;
  const baseURL = value(env, "PHOTON_API_BASE_URL");
  return {
    provider: "photon", line: phoneNumber ?? projectId, phoneNumber, projectId, apiKey: photonKey, webhookSecret,
    ...(baseURL && { baseURL }),
  };
}
