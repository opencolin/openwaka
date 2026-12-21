import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { agentTraceConfig } from "../agent/lib/agent-trace";
import { adChannels, analyticsConfig } from "./analytics/config";
import { metaPixelId } from "./analytics/meta-pixel";
import { eventLogsEnabled } from "./event-log";
import { eventMetricsEnabled } from "./event-metrics";
import { speedInsightsEnabled, webTelemetryEnabled } from "./telemetry";

/**
 * Guards the promise in docs/privacy.md: a deployment with no telemetry variables sends nothing to an observability or
 * analytics service. Each switch below has its own detailed tests next to its module; this file checks them together
 * against an empty environment and the shipped .env.example, and fails when a new reporting SDK appears in the code
 * without being listed here and in docs/privacy.md.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
type Env = Record<string, string | undefined>;

/** Every outbound telemetry switch, evaluated against one environment. */
function telemetrySwitches(env: Env) {
  return {
    "OpenTelemetry request traces": webTelemetryEnabled(env),
    "OpenTelemetry event logs": eventLogsEnabled(env),
    "OpenTelemetry alert metrics": eventMetricsEnabled(env),
    "OpenTelemetry agent traces": agentTraceConfig(env) !== null,
    "PostHog server events": analyticsConfig(env.POSTHOG_KEY, env.POSTHOG_HOST) !== null,
    "PostHog browser events": analyticsConfig(env.NEXT_PUBLIC_POSTHOG_KEY, env.NEXT_PUBLIC_POSTHOG_HOST) !== null,
    "Meta Pixel": metaPixelId(env.NEXT_PUBLIC_META_PIXEL_ID) !== null,
    "Vercel Speed Insights": speedInsightsEnabled(env.WAKA_SPEED_INSIGHTS),
  };
}

const allOff = (env: Env) => Object.fromEntries(Object.keys(telemetrySwitches(env)).map((name) => [name, false]));

test("each ad channel needs its own opt-in and server analytics", () => {
  const config = { POSTHOG_KEY: "phc_test", POSTHOG_HOST: "http://posthog.test" };
  assert.equal(adChannels(config).enabled, false);
  assert.equal(adChannels({ WAKA_GOOGLE_ADS_ATTRIBUTION: "1", WAKA_META_ADS_ATTRIBUTION: "1" }).enabled, false);
  assert.deepEqual(adChannels({ ...config, WAKA_GOOGLE_ADS_ATTRIBUTION: "1" }), { google: true, meta: false, enabled: true });
  assert.deepEqual(adChannels({ ...config, WAKA_META_ADS_ATTRIBUTION: "1" }), { google: false, meta: true, enabled: true });
  assert.equal(adChannels({ ...config, NEXT_PUBLIC_META_PIXEL_ID: "123456" }).meta, false);
});

test("every telemetry export is off when no variable is set", () => {
  assert.deepEqual(telemetrySwitches({}), allOff({}));
});

test("every telemetry export is off with the shipped .env.example", () => {
  const env: Env = {};
  for (const line of readFileSync(join(ROOT, ".env.example"), "utf8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=(.*)$/.exec(line);
    if (match) env[match[1]] = match[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  assert.deepEqual(telemetrySwitches(env), allOff(env));
});

test("blank values and one half of a key pair keep telemetry off", () => {
  const env: Env = {
    OTEL_EXPORTER_OTLP_ENDPOINT: " ",
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "",
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: "",
    OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "",
    VERCEL_OTEL_ENDPOINTS: "",
    WAKA_AGENT_TRACES_ENDPOINT: " ",
    WAKA_AGENT_TRACES_HEADERS: "Authorization=Bearer%20phc_test",
    POSTHOG_KEY: "phc_test",
    NEXT_PUBLIC_POSTHOG_HOST: "https://us.i.posthog.com",
    NEXT_PUBLIC_META_PIXEL_ID: " ",
    WAKA_SPEED_INSIGHTS: "true",
  };
  assert.deepEqual(telemetrySwitches(env), allOff(env));
});

test("each switch turns on only with its own variables", () => {
  const on: Record<keyof ReturnType<typeof telemetrySwitches>, Env> = {
    "OpenTelemetry request traces": { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://collector.test/v1/traces" },
    "OpenTelemetry event logs": { OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: "http://collector.test/v1/logs" },
    "OpenTelemetry alert metrics": { OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "http://collector.test/v1/metrics" },
    "OpenTelemetry agent traces": { WAKA_AGENT_TRACES_ENDPOINT: "http://collector.test/v1/traces" },
    "PostHog server events": { POSTHOG_KEY: "phc_test", POSTHOG_HOST: "http://posthog.test" },
    "PostHog browser events": { NEXT_PUBLIC_POSTHOG_KEY: "phc_test", NEXT_PUBLIC_POSTHOG_HOST: "http://posthog.test" },
    "Meta Pixel": { NEXT_PUBLIC_META_PIXEL_ID: "123456789012345" },
    "Vercel Speed Insights": { WAKA_SPEED_INSIGHTS: "1" },
  };
  for (const [name, env] of Object.entries(on)) {
    const expected = { ...allOff(env), [name]: true };
    assert.deepEqual(telemetrySwitches(env), expected, name);
  }
});

/**
 * Modules allowed to load an observability or analytics SDK, each behind a switch above. Adding an SDK elsewhere means
 * adding its off-by-default switch to telemetrySwitches and documenting it in docs/privacy.md first.
 */
const REPORTING_SDK = /^(?:posthog-|@vercel\/speed-insights|@vercel\/analytics|@vercel\/otel|@opentelemetry\/(?:exporter-|sdk-|otlp-)|eve\/instrumentation\/otel|@sentry\/|@datadog\/|dd-trace|newrelic|@segment\/|@amplitude\/|mixpanel|@bugsnag\/|rollbar|logrocket|@honeycombio\/|@highlight-run\/)/;
const ALLOWED: Record<string, string> = {
  "apps/web/instrumentation.ts": "OpenTelemetry request traces",
  "apps/web/lib/event-log.ts": "OpenTelemetry event logs",
  "apps/web/lib/event-metrics.ts": "OpenTelemetry alert metrics",
  "apps/web/agent/instrumentation/traces.ts": "OpenTelemetry agent traces",
  "apps/web/agent/instrumentation/otel.ts": "OpenTelemetry agent traces",
  "apps/web/agent/lib/agent-trace.ts": "OpenTelemetry agent traces",
  "apps/web/agent/lib/otlp-trace-exporter.ts": "OpenTelemetry agent traces",
  "apps/web/lib/analytics/server.ts": "PostHog server events",
  "apps/web/lib/deploy-link.ts": "PostHog server events",
  "apps/web/lib/analytics/client.ts": "PostHog browser events",
  "apps/web/components/html-document.tsx": "Vercel Speed Insights",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:[cm]?[jt]sx?)$/.test(entry.name) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

function importedModules(source: string): string[] {
  const specifiers = source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g);
  return Array.from(specifiers, (match) => match[1]);
}

test("only listed modules load a reporting SDK", () => {
  const found: Record<string, string[]> = {};
  for (const top of ["apps", "packages"]) {
    for (const file of sourceFiles(join(ROOT, top))) {
      const sdks = importedModules(readFileSync(file, "utf8")).filter((name) => REPORTING_SDK.test(name));
      if (sdks.length) found[relative(ROOT, file)] = sdks;
    }
  }
  const unlisted = Object.keys(found).filter((file) => !(file in ALLOWED));
  assert.deepEqual(unlisted, [], `New reporting SDK imports: ${JSON.stringify(Object.fromEntries(unlisted.map((f) => [f, found[f]])))}`);
  // A listed module that no longer loads an SDK is stale: drop it from the list and from docs/privacy.md.
  assert.deepEqual(Object.keys(ALLOWED).filter((file) => !(file in found)), []);
});

test("docs/privacy.md names every switch variable", () => {
  const doc = readFileSync(join(ROOT, "docs/privacy.md"), "utf8");
  const variables = [
    "OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT",
    "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT", "VERCEL_OTEL_ENDPOINTS", "OTEL_SDK_DISABLED",
    "WAKA_AGENT_TRACES_ENDPOINT", "WAKA_AGENT_TRACES_HEADERS", "WAKA_TRACE_CONTENT",
    "POSTHOG_KEY", "POSTHOG_HOST", "NEXT_PUBLIC_POSTHOG_KEY", "NEXT_PUBLIC_POSTHOG_HOST",
    "WAKA_GOOGLE_ADS_ATTRIBUTION", "WAKA_META_ADS_ATTRIBUTION", "NEXT_PUBLIC_META_PIXEL_ID", "WAKA_SPEED_INSIGHTS", "WAKA_AGENT_TELEMETRY", "NEXT_TELEMETRY_DISABLED", "EVE_TELEMETRY_DISABLED",
  ];
  assert.deepEqual(variables.filter((name) => !doc.includes(`\`${name}`)), []);
});
