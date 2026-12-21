/**
 * A PostHog SDK starts only with both a project key and an ingestion host. Callers pass the two values themselves so
 * Next.js can still inline NEXT_PUBLIC_* variables in the browser bundle.
 */
export function analyticsConfig(key: string | undefined, host: string | undefined): { key: string; host: string } | null {
  const k = key?.trim();
  const h = host?.trim();
  return k && h ? { key: k, host: h } : null;
}

/** The public layout reads this at build time. Auth and billing check again on the server. */
export function adChannels(env: Record<string, string | undefined> = process.env) {
  const configured = !!analyticsConfig(env.POSTHOG_KEY, env.POSTHOG_HOST);
  const google = configured && env.WAKA_GOOGLE_ADS_ATTRIBUTION === "1";
  const meta = configured && env.WAKA_META_ADS_ATTRIBUTION === "1";
  return { google, meta, enabled: google || meta };
}
