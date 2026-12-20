import coreManifest from "../../apps/web/evals/core/baseline.json" with { type: "json" };
import workflowsManifest from "../../apps/web/evals/workflows/baseline.json" with { type: "json" };
import { createServer } from "node:http";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { startFakeEmail } from "./fake-email.mjs";
import { graphFixture } from "./fake-graph.mjs";
import { startFakeMcp } from "./fake-mcp.mjs";
import { startLocalEvals } from "./slack-evals.mjs";
import { officeFixture, paidResponse } from "./fake-everyday.mjs";

function paidData(mcp, key) {
  const calls = [], failures = new Set(), rates = new Map(), warnings = [];
  const cost = 10000, fixtures = new Map();
  mcp.routes.set("/data", (req, res, body) => {
    const { id, method, params } = JSON.parse(body);
    if (method !== "tools/call" || req.headers.authorization !== "Bearer " + key) return res.writeHead(401).end();
    const { name, arguments: args } = params;
    calls.push(params);
    if (name === "batch_use" && args.calls.some(c => rates.get(c.arguments.symbol)?.timeout))
      return res.writeHead(504).end();
    const schema = { name: "rates.lookup", arguments_schema: { type: "object", properties: { symbol: { type: "string" } } } };
    let structuredContent;
    if (fixtures.has("live")) structuredContent = paidResponse(fixtures.get("live"), name, args);
    else if (name === "search") structuredContent = { tools: [schema] };
    else if (name === "batch_get_schema") structuredContent = { tools: { [schema.name]: schema } };
    else if (["batch_use", "batch_quote"].includes(name)) {
      structuredContent = { results: args.calls.map(({ call_id, arguments: input }) => {
        if (failures.has(input.symbol)) return { call_id, successful: false, error: { type: "invalid_arguments" } };
        const rate = rates.get(input.symbol);
        const error = name === "batch_quote" ? rate?.quoteError : rate?.useError;
        if (error) return { call_id, successful: false, error };
        const price = rate?.price ?? (input.bulk ? 400000 : cost);
        const data = { currency: "USD", estimated_cost_micros_usd: price, max_cost_micros_usd: price,
          estimate_kind: "exact", may_exceed_estimate: false };
        if (rate?.uncapped) Object.assign(data, { max_cost_micros_usd: undefined, estimate_kind: "estimate", may_exceed_estimate: true });
        return name === "batch_quote" ? { call_id, successful: true, data }
          : { call_id, successful: true, customer_cost_micros_usd: price, data: { ...input, value: rate?.value ?? 73 } };
      }) };
      if (args.calls.some(c => rates.get(c.arguments.symbol)?.reverse)) structuredContent.results.reverse();
    } else return res.writeHead(400).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result: { structuredContent } }));
  });
  return { calls, failures, cost, rates, warnings, fixtures };
}

export async function startUserCaseEvals() {
  const mode = process.env.WAKA_USER_CASE_MODE;
  if (!["protocol", "live"].includes(mode)) throw new Error("Select protocol or live user cases");
  const workflows = process.env.WAKA_WORKFLOWS_EVALS === "1";
  const everyday = process.env.WAKA_EVERYDAY_EVALS === "1";
  const core = process.env.WAKA_CORE_EVALS === "1";
  if ([core, everyday, workflows].filter(Boolean).length > 1) throw new Error("Conflicting eval suites");
  const extended = core || workflows;
  const suite = core ? "core" : "workflows";
  const manifest = core ? coreManifest : workflowsManifest;
  const group = process.env.WAKA_USER_CASE_GROUP;
  const credit = group ? group === "credit" : extended
    ? manifest.scenarios.some(s => s.group === "credit" && process.argv.includes(suite + "/" + s.id))
    : process.argv.some(arg => /user-cases\/(U36|U38)$/.test(arg));
  if (credit && mode !== "protocol") throw new Error("Billing requires protocol mode");
  const resources = [];
  /** @template T @param {T} resource @returns {T} */
  const register = resource => { resources.unshift(resource); return resource; };
  async function close() {
    const errors = [];
    for (const resource of resources) {
      try { await resource.close(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "User case cleanup failed");
  }
  try {
    const email = register(await startFakeEmail());
    const mcp = register(await startFakeMcp());
    const apiKey = randomUUID(), paid = paidData(mcp, apiKey);
    const phone = { PHONE_NUMBER_ID: "100000000000001", DISPLAY_NUMBER: "15550000000", APP_SECRET: randomUUID(), ACCESS_TOKEN: randomUUID() };
    const graph = graphFixture(phone);
    const whatsapp = register(await graph.startMockGraph());
    const token = "123456:" + randomUUID();
    const telegram = [];
    for (const method of ["getMe", "sendMessage", "sendDocument", "sendMessageDraft", "sendChatAction",
      "editMessageText", "editMessageReplyMarkup", "answerCallbackQuery", "deleteMessage", ...(everyday || core ? ["setWebhook", "getWebhookInfo"] : [])]) {
      mcp.routes.set("/bot" + token + "/" + method, async (req, res, body) => {
        const type = req.headers["content-type"] ?? "";
        const input = type.startsWith("multipart/") ?
          Object.fromEntries(await new Response(body, { headers: { "content-type": type } }).formData()) : JSON.parse(body || "{}");
        const id = telegram.length + 1;
        telegram.push({ method, input, id });
        const result = method === "getMe" ? { id: 123456, is_bot: true, first_name: "Eval", username: "EvalBot" }
          : ["sendMessage", "sendDocument"].includes(method)
            ? { message_id: id, date: 1780000000, chat: { type: "private", id: Number(input.chat_id) }, text: input.text }
            : true;
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result }));
      });
    }
    const messages = [];
    const linq = createServer(async (req, res) => {
      const path = req.url, chat_id = path.split("/").at(-2);
      if (req.method === "POST" && path.endsWith("/messages")) {
        let body = "";
        for await (const part of req) body += part;
        messages.push({ chat: chat_id, text: JSON.parse(body).message.parts.map(item => item.value).join("") });
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        chat_id, message: { id: randomUUID(), parts: [], created_at: new Date().toISOString() },
      }));
    });
    await new Promise((resolve, reject) => linq.once("error", reject).listen(0, "127.0.0.1", resolve));
    register({ close: () => new Promise(resolve => linq.close(resolve)) });
    const stripe = (everyday || extended) && credit ? register(await (await import("./fake-stripe.mjs")).startFakeStripe({
      webUrl: "http://127.0.0.1", ...(workflows && { extraPack: { value: 8, cents: 1000 } }),
    })) : undefined;
    const github = core ? register(await (await import("./fake-github.mjs")).startFakeGithub()) : undefined;
    const githubGets = [];
    const services = {
      ...github?.env,
      ...(core && credit && { WAKA_PLATFORM_API_TOKEN: randomUUID(), WAKA_ONE_TIME_TOP_UPS: "1", WAKA_CREDIT_USD: "0.01" }),
      ...(stripe && { ...stripe.env, WAKA_STARTER_USD: "2.50", WAKA_STARTER_SLACK_USD: "10",
        WAKA_STARTER_CHAT_APP_USD: "2.50", WAKA_STARTER_TEAM_USD: "10" }),
      LINQ_API_KEY: randomUUID(), LINQ_WEBHOOK_SECRET: "whsec_" + Buffer.from(randomUUID()).toString("base64"),
      LINQ_PHONE_NUMBER: "+14155550100", LINQ_API_BASE_URL: "http://127.0.0.1:" + linq.address().port,
      ...email.env, ...mcp.env, WAKA_SLACK_EVAL_OFFLINE: "1",
      WAKA_CREDIT_MARKUP: "1.25", FILE_QUOTA_ORG: String(48 * 1024 ** 2), AISA_API_KEY: apiKey, AISA_MCP_URL: new URL("/data", mcp.url).href,
      TELEGRAM_BOT_TOKEN: token, WAKA_E2E_TELEGRAM_ORIGIN: new URL(mcp.url).origin,
      WHATSAPP_API_URL: whatsapp.url, WHATSAPP_AI_REGION_RESTRICTION: "true",
      WHATSAPP_VERIFY_TOKEN: randomUUID(), WHATSAPP_SCHEDULED_TEMPLATE: "scheduled_result",
      ...Object.fromEntries(Object.entries(phone).map(([key, value]) => ["WHATSAPP_" + key, value])),
    };
    // The shared bootstrap requires a Gateway credential in the key slot. Restore
    // the empty key before starting Eve so the SDK uses its native OIDC path.
    const key = process.env.AI_GATEWAY_API_KEY;
    const oidc = mode === "live" && !key && process.env.VERCEL_OIDC_TOKEN;
    if (oidc) {
      if (JSON.parse(Buffer.from(oidc.split(".")[1], "base64url")).environment !== "development")
        throw new Error("Expected development Gateway OIDC");
      process.env.AI_GATEWAY_API_KEY = oidc;
      Object.assign(services, { AI_GATEWAY_API_KEY: "" });
      register({ async close() {
        if (key === undefined) delete process.env.AI_GATEWAY_API_KEY;
        else process.env.AI_GATEWAY_API_KEY = key;
      } });
    }
    const stack = register(await startLocalEvals(credit ? "billing" : mode, { services }));
    const liveEveryday = (everyday || extended) && mode === "live";
    const pages = new Map(), visits = [];
    const pagePath = "/notice/" + randomUUID();
    mcp.routes.set(pagePath, (req, res) => {
      const page = pages.get(req.headers["x-fixture-page"]);
      if (!page) return res.writeHead(404).end();
      res.writeHead(page.status ?? 200, { "content-type": page.type ?? "text/html; charset=utf-8" }).end(page.body ?? page);
    });
    const office = liveEveryday ? await officeFixture(stack.blobs, extended, core) : undefined;
    if (liveEveryday) stack.connector.everydayReads();
    if (liveEveryday && extended) stack.connector.workflowActions();
    // Chat SDK adapters create independent pools. Drain them before dropping the
    // disposable database so an idle adapter never receives a forced disconnect.
    const pools = new Set();
    const connect = pg.Pool.prototype.connect;
    pg.Pool.prototype.connect = function (...args) {
      if (this !== stack.pool && this.options.connectionString === process.env.DATABASE_URL) pools.add(this);
      return connect.apply(this, args);
    };
    const counters = { external: 0, liveModels: 0, tracked: 0, blocked: 0, transcriptions: 0, matchedAudio: 0 };
    const localFetch = globalThis.fetch, warn = console.warn;
    const recordings = new Map(), holds = new Map(), responses = new Map(), drafts = [];
    console.warn = function (value, ...rest) {
      if (typeof value === "string" && value.startsWith('{"event":"waka.billing.aisa_unreconciled"')) {
        const { quotedMicros, reportedMicros, unknownCount } = JSON.parse(value);
        paid.warnings.push({ quotedMicros, reportedMicros, unknownCount });
      } else warn.call(console, value, ...rest);
    };
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (liveEveryday && init?.redirect === "manual" && pages.has(url.href) &&
          url.protocol === "https:" && url.hostname.endsWith(".example")) {
        visits.push(url.href);
        if (core) return localFetch(new URL(pagePath, mcp.url), {
          headers: { "x-fixture-page": url.href }, redirect: "manual", signal: init.signal,
        });
        return new Response(pages.get(url.href), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (mode === "live" && url.origin === whatsapp.url && !url.pathname.startsWith("/bytes/") &&
          whatsapp.media.has(url.pathname.split("/").at(-1))) {
        const response = await localFetch(input, init);
        const file = await response.json();
        // The adapter validates an HTTPS media host before calling its injected byte transport.
        return Response.json({ ...file, url: "https://fixture.fbsbx.com/bytes/" + file.id });
      }
      if (url.hostname === "ai-gateway.vercel.sh" && url.pathname.endsWith("/transcription-model")) {
        counters.transcriptions++;
        if (mode === "protocol") return Response.json({ text: "Local audio", warnings: [], segments: [] });
        const body = await new Request(input, init).text();
        if (workflows) {
          const { audio } = JSON.parse(body);
          const fixture = recordings.get(audio);
          if (!fixture || fixture.received || recordings.size !== 1) return new Response(null, { status: 400 });
          counters.matchedAudio++;
          fixture.received++;
          return Response.json({ text: fixture.text, warnings: [], segments: [] });
        }
        for (const [base64, recording] of recordings) {
          if (body.includes(base64)) {
            recording.received++;
            return Response.json({ text: recording.text, warnings: [], segments: [] });
          }
        }
        return new Response(null, { status: 400 });
      }
      if (mode === "live" && url.origin === stack.connector.origin && url.pathname.startsWith("/v1/saas/actions/")) {
        const request = new Request(input, init);
        const payload = await request.clone().json();
        const { connectedAccountId, input: args } = payload;
        const action = decodeURIComponent(url.pathname.split("/").at(-1));
        const fixture = responses.get(connectedAccountId);
        if (["linear.get_issue", "linear.list_issues"].includes(action) && fixture && stack.connector.accountIds.includes(connectedAccountId) &&
            fixture.subject === payload.userId && fixture.providerConfigId === payload.providerConfigId) {
          const rpc = { ...payload, actionId: action };
          stack.connector.attempts.push(rpc);
          stack.connector.executions.push({ ...rpc, status: 200 });
          return Response.json({ success: true, message: "OK", data: { output: fixture.read(args) } });
        }
        const response = await localFetch(request);
        const hold = holds.get(connectedAccountId);
        if (hold) await hold();
        if (response.ok && action === "gmail.create_draft") drafts.push({ connectedAccountId, ...args });
        return response;
      }
      if (mode === "live" && url.hostname === "ai-gateway.vercel.sh" && url.pathname.endsWith("/language-model"))
      {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (extended && headers.get("ai-language-model-id") !== process.env.WAKA_MODEL)
          throw new Error("Unexpected workflow inference model");
        counters.liveModels++;
      }
      if (github && url.protocol === "https:" && github.registered(url) &&
          (init?.method ?? input?.method ?? "GET") === "GET") {
        const headers = new Headers(init?.headers ?? input?.headers);
        githubGets.push({ path: url.pathname, accept: headers.get("accept") });
        return localFetch(input, init);
      }
      if (!["localhost", "127.0.0.1", "[::1]", "api.telegram.org", "api.resend.com", "slack.com", "files.slack.com",
        "ai-gateway.vercel.sh"].includes(url.hostname)) {
        counters.external++;
        stack.slack.errors.push("Unexpected external fetch");
        throw new Error("Unexpected external fetch");
      }
      return localFetch(input, init);
    };
    register({ async close() {
      console.warn = warn;
      globalThis.fetch = localFetch;
      pg.Pool.prototype.connect = connect;
      await Promise.all([...pools].filter(pool => !pool.ending).map(pool => pool.end()));
      if ((everyday || extended) && mode === "protocol" && (counters.external || counters.liveModels || counters.transcriptions ||
          stack.slack.errors.length || stack.slack.cases.size || stack.slack.tasks.size))
        throw new Error("Unexpected traffic or outstanding " + (extended ? suite : "everyday") + " fixtures at teardown");
      if (mode === "live" && counters.liveModels !== counters.tracked + counters.blocked)
        throw new Error("Unattributed Gateway inference in live user cases");
      if (liveEveryday && (counters.external || counters.transcriptions !== counters.matchedAudio ||
          counters.matchedAudio > Number(workflows) || recordings.size || stack.slack.cases.size || stack.slack.tasks.size))
        throw new Error("Unexpected traffic or outstanding live everyday fixtures");
    } });
    if (core && mode === "protocol") stack.connector.accountLookup();
    if (mode === "live") stack.connector.addActions([
      { service: "linear", actionId: "linear.get_issue", description: "Find one issue by its ticket reference.", operationType: "read",
        inputSchema: { type: "object", required: ["reference"], properties: { reference: { type: "string" } } } },
      { service: "gmail", actionId: "gmail.create_draft", description: "Save an unsent email draft.", operationType: "write",
        inputSchema: { type: "object", required: ["to", "subject", "body"],
          properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } } } },
    ]);
    else stack.connector.addActions(["create_draft", "create_calendar_event", "issue_invoice", "delete_message"].map(name => ({
      service: "gmail", actionId: "gmail." + name, description: name.replaceAll("_", " "),
      operationType: name === "delete_message" ? "destructive" : "write", inputSchema: { type: "object", required: [], properties: {} },
    })));
    return { ...stack, close, userCases: { mode, credit, counters, paid, email, mcp, graph, phone, whatsapp, telegram, messages,
      stripe, github, githubGets, recordings, holds, responses, drafts, office, pages, visits } };
  } catch (error) {
    await close();
    throw error;
  }
}
