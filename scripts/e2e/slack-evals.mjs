import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Socket } from "node:net";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { startFakeSlack } from "./fake-slack.mjs";
import { startMemberEvals } from "./member-evals.mjs";

// Eve's local server uses the same H3 instance as its HTTP dispatcher. Observe the
// existing background tasks without changing the response or awaiting them in the route.
async function observeDispatch(tasks) {
  const web = createRequire(resolve("package.json"));
  const eve = createRequire(web.resolve("eve/evals"));
  const { H3Event } = await import(pathToFileURL(eve.resolve("nitro/h3")).href);
  const original = H3Event.prototype.waitUntil;
  H3Event.prototype.waitUntil = function (promise) {
    tasks.get(this.req.headers.get("x-eval-dispatch"))?.push(promise);
    return original.call(this, promise);
  };
  return () => { H3Event.prototype.waitUntil = original; };
}

// Cover non-fetch clients too. Docker runs outside this process, so pin its
// network separately, including the first boot of an uncached base sandbox.
async function isolate(blobs, live, errors) {
  const docker = join(blobs, "docker-local");
  await writeFile(docker, `#!/bin/sh
case "$1" in
  pull)
    if [ "$WAKA_SLACK_EVAL_OFFLINE" = 1 ]; then
      echo "Slack baseline requires a cached image. Run docker pull $2 first." >&2
      exit 1
    fi ;;
  run)
    shift
    if [ "$WAKA_SLACK_EVAL_OFFLINE" = 1 ]; then set -- --pull=never "$@"; fi
    for arg do
      case "$arg" in eve.sandbox.tag.sessionId=*) session=\${arg#*=} ;; esac
    done
    dir="$(dirname "$0")/seed/$session"
    if [ -z "$session" ] || [ ! -d "$dir" ]; then exec docker run --network none "$@"; fi
    container=$(docker run --network none "$@") || exit 1
    if ! docker cp "$dir/." "$container:/" >/dev/null ||
       ! docker exec -u 0 "$container" chmod 1777 /team/workspace >/dev/null; then
      docker rm -f "$container" >/dev/null
      exit 1
    fi
    echo "$container"
    exit 0 ;;
  network) if [ "$2" = connect ]; then exit 1; fi ;;
esac
exec docker "$@"
`, { mode: 0o700 });
  process.env.EVE_DOCKER_PATH = docker;
  const original = Socket.prototype.connect;
  Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    const host = typeof options === "object" ? options.host : args[1];
    if (typeof host === "string" && !["localhost", "127.0.0.1", "::1"].includes(host) &&
        !(live && host === "ai-gateway.vercel.sh")) {
      errors.push("Eval blocked non-local socket");
      throw new Error(errors.at(-1));
    }
    return original.apply(this, args);
  };
  return () => { Socket.prototype.connect = original; };
}

export async function startSlackEvals() {
  const mode = process.env.WAKA_SLACK_EVAL_MODE;
  if (!["protocol", "live", "billing"].includes(mode)) throw new Error("Select WAKA_SLACK_EVAL_MODE=protocol, billing, live or prompt");
  return startLocalEvals(mode);
}

/** One disposable member stack and local Eve transport per process. */
export async function startLocalEvals(mode, { services = {} } = {}) {
  if (process.argv.some(arg => /^--url(=|$)/.test(arg))) throw new Error("Slack evals require the local target");
  const live = mode === "live";
  if (live && !process.env.AI_GATEWAY_API_KEY) throw new Error("Missing development AI Gateway key");
  const prior = { ...process.env };
  const members = await startMemberEvals({ slack: true });
  const nativeFetch = globalThis.fetch;
  const info = console.info;
  const cases = new Map(), tasks = new Map(), telemetry = [], errors = [];
  let fake, restoreDispatch, restoreNetwork;
  async function close() {
    globalThis.fetch = nativeFetch;
    console.info = info;
    restoreNetwork?.();
    restoreDispatch?.();
    for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key];
    Object.assign(process.env, prior);
    try {
      await fake?.close();
    } finally {
      await members.close();
    }
    if (errors.length) throw new Error(errors.join(", "));
  }

  try {
    fake = await startFakeSlack({ async handleRequest(req, res) {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bytes = Buffer.concat(chunks);
        const url = new URL(req.url, "http://localhost");
        if (url.pathname === "/v1/models/catalog") {
          const model = process.env.WAKA_MODEL;
          res.setHeader("content-type", "application/json");
          return res.end(JSON.stringify({ models: [{ slug: model, providers: [{ provider: model.split("/")[0],
            providerModelId: model.split("/")[1], contextWindowTokens: 200000 }] }], providerAliases: {} }));
        }
        if (["/api/connect/start", "/connect/callback"].includes(url.pathname)) {
          const companions = [...cases.values()].filter(item => item.web);
          if (companions.length !== 1) throw new Error("Expected one active OAuth companion");
          const web = companions[0].web;
          if (!web) throw new Error("No local connect companion");
          const response = await web(new Request(new URL(req.url, origin), {
            method: req.method, headers: req.headers, body: bytes.length ? bytes : undefined,
          }));
          res.writeHead(response.status, { ...Object.fromEntries(response.headers), "set-cookie": response.headers.getSetCookie() });
          return res.end(await response.text());
        }
        const token = req.headers.authorization?.replace(/^Bearer /i, "");
        const fixture = cases.get(token) ?? [...cases.values()].find(item => item.ownsPath(url.pathname));
        if (!fixture) throw new Error("Unrecognized Slack request or bearer");
        await fixture.handle(req, res, url, bytes);
      } catch (error) {
        errors.push(error.message);
        res.writeHead(400).end("Invalid Slack fixture request");
      }
    } });
    const origin = fake.env.WAKA_E2E_SLACK_ORIGIN;
    Object.assign(process.env, fake.env, {
      WAKA_BILLING: mode === "billing" ? "1" : "0",
      WAKA_STARTER_USD: "0", WAKA_STARTER_SLACK_USD: "0", WAKA_STARTER_TEAM_USD: "0", WAKA_STARTER_CHAT_APP_USD: "0",
      WAKA_DOCS_PUBLIC_ORIGIN: "https://docs.example.test",
      SLACK_API_URL: origin + "/api/", CHANNEL_SECRET_KEY: randomUUID(), WAKA_AGENT_TELEMETRY: "1",
      WAKA_FLAG_SLACK_EXTERNAL_UX: "1", WAKA_FLAG_SLACK_EXTERNAL_PERMISSIONS: "1", WAKA_E2E_BASE_SANDBOX: "1",
      WAKA_MODEL_BASE_URL: "", WAKA_MODEL_API_KEY: "", WAKA_MODEL_CONTEXT_TOKENS: process.env.WAKA_MODEL_CONTEXT_TOKENS || "200000",
      WAKA_MODEL: live && process.env.WAKA_MODEL || "anthropic/claude-sonnet-5.5",
      WAKA_E2E_GATEWAY_ORIGIN: live ? "" : origin, AI_GATEWAY_API_KEY: live ? process.env.AI_GATEWAY_API_KEY : randomUUID(),
      AISA_API_KEY: "", FLAGS: "", RESEND_API_KEY: "", DUB_API_KEY: "", STRIPE_SECRET_KEY: "", OTEL_EXPORTER_OTLP_ENDPOINT: "",
      WAKA_DEV_HEADER_AUTH: "0", BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomUUID(),
    });
    Object.assign(process.env, services);
    restoreNetwork = await isolate(members.blobs, live, errors);
    restoreDispatch = await observeDispatch(tasks);
    await import("./fetch-redirect.mjs");
    const redirected = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.startsWith("/files-pri/")) {
        const id = url.pathname.split("/").at(-1);
        const fixture = [...cases.values()].find(item => item.files.has(id));
        const bearer = new Headers(init?.headers ?? input?.headers).get("authorization");
        if (!fixture || url.protocol !== "https:" || url.hostname !== "files.slack.com" || url.username || url.password ||
            bearer !== "Bearer " + fixture.token) {
          errors.push("Unsafe Slack file request attempted");
          throw new Error("Blocked file request");
        }
      }
      if (url.hostname === "ai-gateway.vercel.sh" && url.pathname.endsWith("/language-model")) {
        const request = new Request(input, init);
        const data = await request.clone().json();
        const prompt = JSON.stringify(data.prompt);
        const matches = [...cases.values()].filter(item => item.ownsPrompt(prompt));
        if (matches.length === 1) {
          return matches[0].model(data, request.signal, live ? () => nativeFetch(request) : undefined);
        }
        if (!live || prompt.includes("<slack_message>") || (process.env.WAKA_CORE_EVALS === "1" && cases.size)) {
          errors.push("Uncorrelated model request");
          throw new Error(errors.at(-1));
        }
      }
      return redirected(input, init);
    };
    console.info = function (value, ...rest) {
      if (typeof value === "string" && value.startsWith('{"event":"waka.agent.')) telemetry.push(JSON.parse(value));
      else info.call(console, value, ...rest);
    };
    return { ...members, close, slack: { mode, cases, tasks, origin, telemetry, errors } };
  } catch (error) {
    await close();
    throw error;
  }
}
