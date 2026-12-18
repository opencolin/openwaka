import { after } from "next/server.js";
import { PostHog } from "posthog-node";

/** The Vercel clone URL behind every Deploy on Vercel button. `/deploy` redirects here; the READMEs link to `/deploy`. */
export const VERCEL_DEPLOY_URL =
  "https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fopenwaka%2Fopenwaka&root-directory=apps%2Fweb&project-name=openwaka&repository-name=openwaka&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22aws%22%2C%22productSlug%22%3A%22aws-s3%22%2C%22protocol%22%3A%22storage%22%2C%22envVarPrefix%22%3A%22WAKA%22%7D%5D";

/** The Wasmer create-app URL behind every Deploy on Wasmer button. `/deploy/wasmer` redirects here. */
export const WASMER_DEPLOY_URL = "https://wasmer.io/apps/create?github=openwaka/openwaka";

export type DeployTarget = "vercel" | "wasmer";

const DEPLOY_URLS: Record<DeployTarget, string> = {
  vercel: VERCEL_DEPLOY_URL,
  wasmer: WASMER_DEPLOY_URL,
};

export const DEPLOY_CLICK_EVENT = "waka_deploy_clicked";

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
const MAX_VALUE = 64;
const CAPTURE_TIMEOUT_MS = 2000;

type Env = Record<string, string | undefined>;
export type DeployClickProperties = Partial<Record<(typeof UTM_KEYS)[number] | "referrer_host", string>> & { provider?: DeployTarget };

/** UTM parameters and the referrer's host, trimmed and cut short. Nothing else from the request is kept. */
export function deployClickProperties(url: URL, referer: string | null): DeployClickProperties {
  const properties: DeployClickProperties = {};
  for (const key of UTM_KEYS) {
    const value = url.searchParams.get(key)?.trim().slice(0, MAX_VALUE);
    if (value) properties[key] = value;
  }
  if (referer) {
    try {
      const host = new URL(referer).host;
      if (host) properties.referrer_host = host.slice(0, MAX_VALUE);
    } catch {
      // Not a URL: leave it out.
    }
  }
  return properties;
}

type Client = Pick<PostHog, "captureImmediate" | "shutdown">;
type ClientFactory = (key: string, host: string, timeoutMs: number) => Client;

const postHogClient: ClientFactory = (key, host, timeoutMs) =>
  new PostHog(key, { host, flushAt: 1, flushInterval: 0, fetchRetryCount: 0, requestTimeout: timeoutMs, disableGeoip: true });

/**
 * Send one personless click event. Does nothing without a server PostHog key and host (self-hosted deployments).
 * Never throws and never waits longer than the timeout.
 */
export async function captureDeployClick(properties: DeployClickProperties, env: Env = process.env, createClient: ClientFactory = postHogClient, timeoutMs = CAPTURE_TIMEOUT_MS): Promise<void> {
  const key = env.POSTHOG_KEY?.trim();
  const host = env.POSTHOG_HOST?.trim();
  if (!key || !host) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs); });
  const send = (async () => {
    const client = createClient(key, host, timeoutMs);
    try {
      await client.captureImmediate({ event: DEPLOY_CLICK_EVENT, properties: { ...properties, product: "waka", source: "web" }, options: { process_person_profile: false } });
    } finally {
      await client.shutdown().catch(() => {});
    }
  })().catch(() => console.warn("Product analytics delivery failed"));
  try {
    await Promise.race([send, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

type Schedule = (task: () => Promise<void>) => void;

/** 302 to the deploy target page. The click is recorded after the response is sent, so it can never delay or fail it. */
export function deployRedirect(
  request: Request,
  schedule: Schedule = after,
  capture: (properties: DeployClickProperties) => Promise<void> = captureDeployClick,
  target: DeployTarget = "vercel",
): Response {
  try {
    const properties = deployClickProperties(new URL(request.url), request.headers.get("referer"));
    if (target !== "vercel") properties.provider = target;
    schedule(() => capture(properties));
  } catch {
    // Recording is best effort.
  }
  return new Response(null, { status: 302, headers: { Location: DEPLOY_URLS[target], "Cache-Control": "no-store" } });
}
