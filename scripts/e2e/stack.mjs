// Disposable local stack: a waka_e2e_<run> database on the local Postgres, migrated, with one `next dev` process for
// web and the fake external services in this process. The environment is derived from the root .env (development
// values) and overlaid with safe overrides; the stack refuses to start when any address is not local.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import pg from "pg";

import { LOCAL_HOSTS, createMigratedDatabase, dropDatabase, ensurePostgres, localDatabaseUrl } from "../local-db.mjs";
import { envPath, loadRootEnv, root } from "../root-env.mjs";
import { startFakeMcp } from "./fake-mcp.mjs";
import { startFakeConnector } from "./fake-connector.mjs";
import { startFakeDub } from "./fake-dub.mjs";
import { startFakeEmail } from "./fake-email.mjs";
import { startFakeGithub } from "./fake-github.mjs";
import { startFakeOtlp } from "./fake-otlp.mjs";
import { startFakePosthog } from "./fake-posthog.mjs";
import { startFakeStripe } from "./fake-stripe.mjs";

/** Clear these variables for e2e because they contact external services or change sign-in or channel behavior. */
const BLANKED = [
  "DUB_API_KEY", "DUB_REFERRAL_DOMAIN", "WAKA_E2E_DUB_ORIGIN",
  "FLAGS", "WAKA_FLAG_SLACK_EXTERNAL_UX",
  "WAKA_AGENT_TRACES_ENDPOINT", "WAKA_AGENT_TRACES_HEADERS",
  "TELEGRAM_BOT_TOKEN",
  "LINQ_PHONE_NUMBER", "LINQ_API_KEY", "LINQ_WEBHOOK_SECRET", "LINQ_API_BASE_URL",
  "PHOTON_PROJECT_ID", "PHOTON_API_KEY", "PHOTON_WEBHOOK_SECRET", "PHOTON_PHONE_NUMBER", "PHOTON_API_BASE_URL",
  // Photon's adapter reads these itself when an option is left out.
  "PHOTON_API_URL", "PHOTON_AGENT_USER_ID",
  "WAKA_E2E_TELEGRAM_ORIGIN",
  "WAKA_E2E_SLACK_ORIGIN",
  "SLACK_CLIENT_ID",
  "SLACK_CLIENT_SECRET",
  "SLACK_SIGNING_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "EVE_LOCAL_ORIGIN",
  "EVE_BASE_URL",
  "WAKA_DEV_HEADER_AUTH",
  "WAKA_DEV_DEMO_ORG_ID",
  "WAKA_DEV_DEMO_USER_ID",
  "OOMOL_PERSONAL_API_KEY",
  "OOMOL_PROJECT_API_KEY",
  "OOMOL_PROJECT_ID",
  "OOMOL_ORGANIZATION_NAME",
  "OOMOL_CONNECTOR_BASE_URL",
  // Signing in starts an introduction turn. Specs that need model replies start their own web and Eve with a fake AI Gateway.
  "AI_GATEWAY_API_KEY",
  "VERCEL_OIDC_TOKEN",
  "AISA_API_KEY",
  "AISA_MCP_URL",
  "AISA_API_URL",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_API_URL",
  // Allow private networking only for this process's fake MCP (fake-mcp.mjs), configured by the extra below.
  "WAKA_MCP_ALLOW_PRIVATE",
  "WAKA_GOOGLE_ADS_ATTRIBUTION",
  "WAKA_META_ADS_ATTRIBUTION",
  "NEXT_PUBLIC_META_PIXEL_ID",
  "POSTHOG_KEY",
  "NEXT_PUBLIC_POSTHOG_KEY",
  "POSTHOG_HOST",
  "NEXT_PUBLIC_POSTHOG_HOST",
  "GOOGLE_SITE_VERIFICATION",
  "S3_BUCKET_NAME",
  "WAKA_S3_BUCKET_NAME",
  "WAKA_AWS_REGION",
  "WAKA_AWS_ROLE_ARN",
  "AWS_ENDPOINT_URL_S3",
  "AWS_REGION",
  "AWS_ROLE_ARN",
  "WAKA_S3_ENDPOINT",
  "WAKA_S3_FORCE_PATH_STYLE",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "WAKA_LOCAL_BLOB_DIR",
  "RESEND_API_KEY",
  "RESEND_EMAIL_DOMAIN",
  "NODE_ENV",
  // Send telemetry only to the in-process fake collector at otlpOrigin. Discard endpoints and headers from the development .env.
  "OTEL_EXPORTER_OTLP_HEADERS",
  "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
  "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT",
  "OTEL_SERVICE_NAME",
  "OTEL_SDK_DISABLED",
  "VERCEL_OTEL_ENDPOINTS",
];

/** Inherit only these shell variables. Other values, including a potentially remote DATABASE_URL, stay out. */
const INHERITED = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "TERM", "TZ", "PNPM_HOME", "COREPACK_HOME", "NODE_EXTRA_CA_CERTS"];
const PROXIES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy", "NODE_USE_ENV_PROXY"];

export function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

/** Read the root .env into an object without modifying process.env. */
function readDevEnv() {
  const env = {};
  loadRootEnv(env, envPath);
  return env;
}

/**
 * Derives the web process's environment. Every address-like value in the result must point at this machine.
 * distDir is Next.js's output directory.
 */
export function buildStackEnv({
  dev,
  databaseUrl,
  webPort,
  otlpOrigin,
  billing = false,
  runId,
  blobDir,
  distDir = ".next-e2e",
  extra = {},
  shell = process.env,
}) {
  const env = {};
  for (const key of INHERITED) if (shell[key]) env[key] = shell[key];
  Object.assign(env, dev);
  for (const key of BLANKED) env[key] = "";
  // Test the built-in public link, regardless of any local override. The stack uses a local Dub collector.
  delete env.WAKA_PARTNER_APPLICATION_URL;
  Object.assign(env, {
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_URL: `http://localhost:${webPort}`,
    PORT: String(webPort),
    WAKA_LOCAL_BLOB_DIR: blobDir ?? "",
    NODE_OPTIONS: `--import=${resolve(root, "scripts/e2e/fetch-redirect.mjs")}`,
    NEXT_TELEMETRY_DISABLED: "1",
    WAKA_BILLING: billing ? "1" : "",
    // Specs give every test its own teams, so the shared stack hosts many. team-limit.spec.mjs checks the one-team default.
    WAKA_MULTI_TEAM: "1",
    NO_PROXY: "localhost,127.0.0.1",
    no_proxy: "localhost,127.0.0.1",
    WAKA_NEXT_DIST_DIR: distDir,
    // The deployment has a WhatsApp number, so members can link it (nothing connects to WhatsApp).
    WHATSAPP_ACCESS_TOKEN: "e2e-local-access-token",
    WHATSAPP_APP_SECRET: "e2e-local-app-secret",
    WHATSAPP_PHONE_NUMBER_ID: "100000000000001",
    WHATSAPP_VERIFY_TOKEN: "e2e-local-verify-token",
    WHATSAPP_API_URL: "http://127.0.0.1:1",
    WHATSAPP_SCHEDULED_TEMPLATE: "",
    WHATSAPP_DISPLAY_NUMBER: "15550001111",
    WHATSAPP_AI_REGION_RESTRICTION: "true",
    WHATSAPP_AI_EXEMPT_ORGS: "",
  });
  if (otlpOrigin) {
    Object.assign(env, {
      OTEL_EXPORTER_OTLP_ENDPOINT: otlpOrigin,
      OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
      OTEL_METRIC_EXPORT_INTERVAL: "1000",
      OTEL_BSP_SCHEDULE_DELAY: "200",
    });
  } else {
    env.OTEL_EXPORTER_OTLP_ENDPOINT = "";
  }
  env.BETTER_AUTH_SECRET ||= "e2e-local-only-secret-0123456789abcdef";
  Object.assign(env, extra);
  assertLocalOnly(env);
  return env;
}

export function assertLocalOnly(env) {
  const bad = [];
  for (const [key, value] of Object.entries(env)) {
    if (PROXIES.includes(key)) continue;
    if (typeof value !== "string" || !/^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim())) continue;
    let host;
    try {
      host = new URL(value.trim()).hostname;
    } catch {
      bad.push(key);
      continue;
    }
    if (!LOCAL_HOSTS.has(host)) bad.push(`${key} (${host})`);
  }
  if (!env.DATABASE_URL || !LOCAL_HOSTS.has(new URL(env.DATABASE_URL).hostname)) bad.push("DATABASE_URL");
  if (env.S3_BUCKET_NAME) bad.push("S3_BUCKET_NAME");
  if (env.WAKA_S3_BUCKET_NAME) bad.push("WAKA_S3_BUCKET_NAME");
  if (bad.length > 0) throw new Error(`e2e refuses non-local resources: ${[...new Set(bad)].join(", ")}`);
}

function waitForLine(child, pattern, timeoutMs, name) {
  return new Promise((resolveLine, reject) => {
    const timer = setTimeout(() => reject(new Error(`${name} not ready within ${timeoutMs}ms`)), timeoutMs);
    const onData = (chunk) => {
      if (pattern.test(chunk.toString())) {
        clearTimeout(timer);
        resolveLine();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`${name} exited (${code}) before it was ready`));
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`${name} failed to start: ${error.message}`));
    });
  });
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} not reachable within ${timeoutMs}ms`);
}

function startProcess(name, cmd, args, env, logDir, cwd = root) {
  const log = createWriteStream(join(logDir, `${name}.log`));
  // Use a separate process group so shutdown also stops next and tsx children.
  const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  // waitForLine waits for exit on startup failure (e.g. missing pnpm). Handle error here so an uncaught event cannot interrupt cleanup.
  child.on("error", (error) => log.write(`spawn failed: ${error.message}\n`));
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.logPath = join(logDir, `${name}.log`);
  return child;
}

function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
      resolveStop();
    }, 12_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolveStop();
    });
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      clearTimeout(timer);
      resolveStop();
    }
  });
}

/**
 * Starts the stack. The returned object carries webUrl, db (a pg.Pool), the fakes and stop().
 * opts: { runId, outDir, keep, billing, stripe, oneTimeTopUps, log }.
 */
export async function startStack(opts) {
  const log = opts.log ?? (() => {});
  const dev = readDevEnv();
  const database = `waka_e2e_${opts.runId}`;
  // CI has no root .env. WAKA_E2E_DATABASE_URL points to the service container, with the same loopback restriction and credentials-only lookup.
  const databaseUrl = localDatabaseUrl(process.env.WAKA_E2E_DATABASE_URL || dev.DATABASE_URL, database);
  const logDir = join(opts.outDir, "logs");
  mkdirSync(logDir, { recursive: true });

  const cleanups = [];
  const stack = { databaseUrl, database, logDir };
  stack.stop = async ({ keep = opts.keep } = {}) => {
    for (const fn of cleanups.reverse()) {
      try {
        await fn({ keep });
      } catch (error) {
        console.error(`cleanup failed: ${error.message}`);
      }
    }
    cleanups.length = 0;
  };

  try {
    log("postgres");
    await ensurePostgres(databaseUrl);
    cleanups.push(async ({ keep }) => {
      if (keep) {
        console.log(`kept database ${database}`);
        return;
      }
      await dropDatabase(databaseUrl);
    });

    log(`migrate ${database}`);
    await createMigratedDatabase(databaseUrl);

    const docsRuntime = spawnSync("node", ["apps/web/scripts/build-docs-runtime.mjs"], { cwd: root, encoding: "utf8" });
    if (docsRuntime.status !== 0) throw new Error(`build-docs-runtime failed:\n${docsRuntime.stderr}`);

    stack.db = new pg.Pool({ connectionString: databaseUrl, max: 4 });
    cleanups.push(() => stack.db.end());

    stack.connector = await startFakeConnector();
    cleanups.push(() => stack.connector.close());
    stack.mcp = await startFakeMcp();
    cleanups.push(() => stack.mcp.close());
    stack.otel = await startFakeOtlp();
    cleanups.push(() => stack.otel.close());
    stack.mail = await startFakeEmail();
    cleanups.push(() => stack.mail.close());
    stack.github = await startFakeGithub();
    cleanups.push(() => stack.github.close());
    stack.dub = await startFakeDub();
    cleanups.push(() => stack.dub.close());
    stack.posthog = await startFakePosthog();
    cleanups.push(() => stack.posthog.close());

    const webPort = await freePort();
    if (opts.stripe) {
      stack.stripe = await startFakeStripe({ webUrl: `http://localhost:${webPort}` });
      cleanups.push(() => stack.stripe.close());
    }
    const env = buildStackEnv({
      dev,
      databaseUrl,
      webPort,
      otlpOrigin: stack.otel.origin,
      billing: opts.billing,
      runId: opts.runId,
      blobDir: join(opts.outDir, "blobs"),
      distDir: opts.distDir,
      // Point OOMOL only at the in-process fake connector with fixed dummy keys to keep the real catalog and project isolated.
      // Use a fake Resend key and redirect mail to the in-process inbox. Redirect GitHub archive downloads to fake GitHub too.
      extra: { WAKA_ONE_TIME_TOP_UPS: opts.oneTimeTopUps ? "1" : "", ...stack.stripe?.env, ...stack.connector.env, ...stack.mail.env, ...stack.posthog.env, ...stack.dub.env, ...stack.github.env, ...stack.mcp.env },
    });
    stack.env = env;
    stack.webUrl = `http://localhost:${webPort}`;

    log(`web ${stack.webUrl}`);
    const web = startProcess("web", "pnpm", ["--filter", "@waka/web", "exec", "next", "dev", "--port", String(webPort)], env, logDir);
    cleanups.push(() => stopProcess(web));
    stack.processes = { web };
    stack.startWeb = async (name, extra = {}, { cleanEnv = false, publicDocs = false } = {}) => {
      const port = await freePort();
      const webUrl = `http://localhost:${port}`;
      const childEnv = {
        ...(cleanEnv ? Object.fromEntries(INHERITED.map((key) => [key, env[key]]).filter(([, value]) => value)) : env),
        PORT: String(port),
        BETTER_AUTH_URL: webUrl,
        ...(publicDocs ? { WAKA_DOCS_PUBLIC_ORIGIN: `http://127.0.0.1:${port}` } : {}),
        WAKA_NEXT_DIST_DIR: `.next-e2e-${name}`,
        NEXT_TELEMETRY_DISABLED: "1",
        ...extra,
      };
      assertLocalOnly(childEnv);
      // Next dev shares Eve by project root, so a clean environment needs its own Eve process.
      let eve;
      if (cleanEnv) {
        const evePort = await freePort();
        eve = startProcess(`${name}-eve`, "pnpm", [
          "--filter", "@waka/web", "exec", "eve", "dev", "--no-ui", "--host", "127.0.0.1", "--port", String(evePort),
        ], { ...childEnv, EVE_DEV: "1", EVE_DEV_STATE_DIR: join(opts.outDir, `${name}-eve`) }, logDir);
        cleanups.push(() => stopProcess(eve));
        childEnv.EVE_BASE_URL = `http://127.0.0.1:${evePort}`;
        await Promise.race([
          waitForHttp(`${childEnv.EVE_BASE_URL}/eve/v1/health`, 120_000),
          new Promise((_, reject) => eve.once("exit", (code) => reject(new Error(`${name}-eve exited (${code})`)))),
        ]);
      }
      // Next makes redirects to its bind address relative. Keep the app's localhost redirects absolute on the share host.
      const bind = publicDocs ? ["--hostname", "127.0.0.1"] : [];
      const child = startProcess(name, "pnpm", ["--filter", "@waka/web", "exec", "next", "dev", "--port", String(port), ...bind], childEnv, logDir);
      cleanups.push(() => stopProcess(child));
      await waitForLine(child, /Ready in|✓ Ready/, 120_000, name);
      await waitForHttp(`${webUrl}/login`, 180_000);
      return { url: webUrl, child, stop: async () => {
        await stopProcess(child);
        if (eve) await stopProcess(eve);
      } };
    };
    stack.startEve = async (name, extra) => {
      const port = await freePort();
      const url = `http://127.0.0.1:${port}`;
      const childEnv = { ...env, ...extra, PORT: String(port), EVE_DEV: "1", EVE_DEV_STATE_DIR: join(opts.outDir, name) };
      assertLocalOnly(childEnv);
      const child = startProcess(name, "pnpm", [
        "--filter", "@waka/web", "exec", "eve", "dev", "--no-ui", "--host", "127.0.0.1", "--port", String(port),
      ], childEnv, logDir);
      cleanups.push(() => stopProcess(child));
      await Promise.race([
        waitForHttp(`${url}/eve/v1/health`, 60_000),
        new Promise((_, reject) => child.once("exit", (code) => reject(new Error(`${name} exited with ${code}. See ${child.logPath}`)))),
      ]);
      return { url, stop: () => stopProcess(child) };
    };
    await waitForLine(web, /Ready in|✓ Ready/, 120_000, "web");
    await waitForHttp(`${stack.webUrl}/login`, 180_000);
    for (const [name, child] of Object.entries(stack.processes)) {
      child.on("exit", (code, signal) => {
        if (!stack.stopping && !child.expectedExit) console.error(`\n[${name}] exited unexpectedly (${signal ?? code}); see ${child.logPath}`);
      });
    }
    const stop = stack.stop;
    stack.stop = (o) => {
      stack.stopping = true;
      return stop(o);
    };
    return stack;
  } catch (error) {
    stack.stopping = true;
    for (const name of ["web"]) {
      const path = join(logDir, `${name}.log`);
      try {
        const tail = readFileSync(path, "utf8").split("\n").slice(-25).join("\n");
        if (tail.trim()) console.error(`\n--- ${name}.log (tail) ---\n${tail}`);
      } catch {}
    }
    await stack.stop();
    throw error;
  }
}
