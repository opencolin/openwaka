import { e164Number } from "./imessage";

export type ImessageSettings = {
  /**
   * The Linq line members text, in E.164. A link records it (imessage_binding.line), and the Chat SDK state is kept
   * under it.
   */
  line: string;
  apiKey: string;
  webhookSecret: string;
  /** Another Linq API endpoint, for a sandbox or a test server. */
  baseURL?: string;
};

const value = (env: NodeJS.ProcessEnv, name: string) => env[name]?.trim() || undefined;

/** iMessage through Linq, or null until the deployment sets the line, the API key and the webhook secret. */
export function readImessageSettings(env: NodeJS.ProcessEnv = process.env): ImessageSettings | null {
  const line = e164Number(env.LINQ_PHONE_NUMBER ?? "");
  const apiKey = value(env, "LINQ_API_KEY");
  const webhookSecret = value(env, "LINQ_WEBHOOK_SECRET");
  if (!line || !apiKey || !webhookSecret) return null;
  const baseURL = value(env, "LINQ_API_BASE_URL");
  return { line, apiKey, webhookSecret, ...(baseURL && { baseURL }) };
}
