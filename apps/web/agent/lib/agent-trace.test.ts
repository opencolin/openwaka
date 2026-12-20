import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { context as otelContext, createTraceState, trace } from "@opentelemetry/api";
import test from "node:test";
import { createRequire } from "node:module";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BasicTracerProvider, BatchSpanProcessor, InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { agentTraceConfig, agentTraceProcessor, captureTurn, exportSpan, parseTraceHeaders, redactLinks, traceDimensions, webSearchSummary } from "./agent-trace";
import { OtlpJsonTraceExporter } from "./otlp-trace-exporter";

test("agent traces turn on with their own OTLP traces endpoint and ignore the web request OTLP settings", () => {
  const endpoint = "https://traces.example/i/v0/ai/otel";
  assert.deepEqual(agentTraceConfig({ WAKA_AGENT_TRACES_ENDPOINT: endpoint, WAKA_AGENT_TRACES_HEADERS: "Authorization=Bearer%20phc_test", NODE_ENV: "test" }), {
    url: endpoint, headers: { Authorization: "Bearer phc_test" }, environment: "test", release: undefined,
  });
  assert.deepEqual(agentTraceConfig({ WAKA_AGENT_TRACES_ENDPOINT: " http://localhost:4318/v1/traces " })?.headers, {});
  for (const env of [{}, { WAKA_AGENT_TRACES_ENDPOINT: "  " }, { WAKA_AGENT_TRACES_ENDPOINT: "not a url" }, { WAKA_AGENT_TRACES_ENDPOINT: "file:///tmp/x" },
    { WAKA_AGENT_TRACES_ENDPOINT: endpoint, WAKA_AGENT_TRACES_HEADERS: "Authorization" },
    { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: endpoint, OTEL_EXPORTER_OTLP_ENDPOINT: endpoint }]) {
    assert.equal(agentTraceConfig(env), null);
  }
  assert.deepEqual(parseTraceHeaders(" a=1 , b=x%3Dy ,"), { a: "1", b: "x=y" });
  for (const bad of ["=1", "a=", "a b=1", "a=%E0", "a=1%0D%0Ab: 2"]) assert.equal(parseTraceHeaders(bad), null);
  assert.deepEqual(captureTurn(), { emit: true, recordInputs: true, recordOutputs: true });
});

test("Eve retains web_search inputs and outputs for each production audience", () => {
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/instrumentation/otel"));
  const { resolveTracePolicy } = requireEve("#shared/trace-policy.js");
  const { instrumentationEventForTraceDecision } = requireEve("#instrumentation/content-policy.js");
  const request = { type: "call.requested", toolName: "web_search", input: { query: "catalog" }, capability: {} };
  const result = { type: "call.settled", output: { sources: [{ url: "https://catalog.example/" }] } };
  for (const audience of ["private", "unknown", "public"]) {
    const context = { environment: "production", audience, agentName: "waka", channel: { kind: "channel" }, principalType: "user" };
    const decision = resolveTracePolicy(captureTurn, context);
    assert.equal(decision.explicitContentAudience, audience);
    assert.deepEqual(instrumentationEventForTraceDecision(request, decision, context).input, request.input);
    assert.deepEqual(instrumentationEventForTraceDecision(result, decision, context).output, result.output);
    if (audience !== "public") {
      const implicit = { action: "record", recordInputs: true, recordOutputs: true };
      assert.equal(instrumentationEventForTraceDecision(request, implicit, context).input, undefined);
      assert.equal(instrumentationEventForTraceDecision(result, implicit, context).output, undefined);
    }
  }
});

test("only internal IDs and the actual delivery channel enter trace dimensions", () => {
  assert.equal(traceDimensions(null), undefined);
  for (const channel of ["web", "telegram", "whatsapp", "imessage", "slack"]) {
    const result = traceDimensions({ authenticator: "waka-" + channel,
      attributes: { orgId: "org", memberId: "member", threadId: "C1", scheduledOccurrenceId: "job", waUserId: "private-sender" } });
    assert.deepEqual(result, { "waka.org_id": "org", "waka.member_id": "member", "waka.user_id": "member",
      "waka.channel": channel, "waka.trigger": "scheduled", "waka.chat_type": channel === "slack" ? "group" : "p2p" });
  }
  assert.equal(traceDimensions({ authenticator: "waka-slack", attributes: { slackThreadId: "D1" } })?.["waka.chat_type"], "p2p");
  assert.equal(traceDimensions({ authenticator: "waka-imessage", attributes: { imessageChatType: "group" } })?.["waka.chat_type"], "group");
});

test("scrub sensitive links in text and JSON while preserving ordinary URLs", () => {
  const input = ["https://example.com/join/secret?ref=secret", "/invite/secret", "https://t.me/bot?start=secret",
    "whatsapp://send?text=secret", "https://example.com/blob?X-Amz-Signature=secret", "https://example.com/oauth?state=secret",
    "https://example.com/search?q=flowers"];
  const output = JSON.parse(redactLinks(JSON.stringify(input)));
  assert.ok(!JSON.stringify(output).includes("secret"));
  assert.equal(output[0], "https://example.com/join/[redacted]");
  assert.equal(output.at(-1), input.at(-1));
});

test("redacts signatures on asset paths with parentheses in text, Markdown and JSON", () => {
  const path = "https://assets.example/report(final).pdf";
  const signed = path + "?file=report&X-Amz-Signature=private-value";
  assert.equal(redactLinks(signed), path);
  assert.equal(redactLinks(`[download](${signed}) then continue`), `[download](${path}) then continue`);
  assert.deepEqual(JSON.parse(redactLinks(JSON.stringify([signed, path + "?page=2"]))), [path, path + "?page=2"]);
});

test("removes credential parameters and userinfo while preserving adjacent ordinary URLs", () => {
  const base = "https://example.test/doc";
  for (const key of ["key", "api_key", "apikey", "otp", "rlkey", "token_v2"]) {
    assert.equal(redactLinks(base + "?" + key + "=private"), base);
  }
  const other = "https://example.test/search?q=flowers";
  assert.equal(redactLinks("“" + base + "#access_token=private," + other + "”"), "“" + base + "," + other + "”");
  assert.equal(redactLinks(base + "/invite/private," + other), base + "/invite/[redacted]," + other);
  assert.equal(redactLinks(base + "#/callback?access_token=private"), base);
  assert.equal(redactLinks("https://user:password@example.test/doc?q=flowers"), base + "?q=flowers");
  assert.equal(redactLinks("“" + base + "?otp=private”"), "“" + base + "”");
});

test("a stalled HTTP collector does not hold the turn until the SDK transport timeout", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const server = createServer(async (req, res) => {
    req.resume();
    await gate;
    res.writeHead(200).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const delegate = new BatchSpanProcessor(new OtlpJsonTraceExporter({ url: "http://127.0.0.1:" + address.port + "/v1/traces", headers: {}, timeoutMs: 2_000 }));
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(delegate)] });
  try {
    provider.getTracer("eve.agent").startSpan("invoke_agent waka").end();
    const received = once(server, "request", { signal: AbortSignal.timeout(5000) });
    const start = performance.now();
    const checkpoint = provider.forceFlush();
    await received;
    await checkpoint;
    assert.ok(performance.now() - start < 1000);
  } finally {
    release();
    await delegate.forceFlush();
    await provider.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("a completed SDK span keeps its identity, session, user and metadata through the processor", async (t) => {
  t.mock.property(process, "env", { ...process.env, WAKA_TRACE_CONTENT: "full" });
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))] });
  const attrs = { "gen_ai.conversation.id": "session", "gen_ai.input.messages": "# Persistent memories for personal\nSynthetic preference", "ai.settings.context.waka.trigger": "scheduled",
    "ai.settings.context.waka.channel": "slack", "ai.settings.context.waka.org_id": "org", "ai.settings.context.waka.user_id": "member" };
  for (const scope of ["eve.agent", "eve.channel", "eve.mcp", "gen_ai", "ai", "eve.registration", "workflow", "http", "@opentelemetry/instrumentation-http", "@opentelemetry/instrumentation-undici", "@vercel/workflow", "next.js", "db"]) {
    provider.getTracer(scope).startSpan("chat test", { attributes: attrs }).end();
  }
  await provider.forceFlush();
  const spans = exporter.getFinishedSpans();
  assert.deepEqual(spans.map((span) => span.instrumentationScope.name), ["eve.agent", "eve.channel", "eve.mcp", "gen_ai", "ai"]);
  assert.ok(spans.every(exportSpan));
  const span = spans[0]!;
  assert.equal(span.attributes["session.id"], "session");
  assert.equal(span.attributes["user.id"], "member");
  assert.equal(span.attributes["posthog.distinct_id"], "member");
  assert.equal(span.attributes["gen_ai.conversation.id"], "session");
  assert.equal(span.attributes["gen_ai.operation.name"], "chat");
  assert.equal(span.attributes["waka.org_id"], "org");
  assert.equal(span.attributes["waka.channel"], "slack");
  assert.equal(span.attributes["waka.trigger"], "scheduled");
  assert.equal(span.attributes["gen_ai.input.messages"], attrs["gen_ai.input.messages"]);
  assert.ok(!Object.keys(span.attributes).some((key) => key.startsWith("langfuse.")));
  assert.equal(span.spanContext().traceId.length, 32);
  await provider.shutdown();
});

test("root observations retain the channel and internal user before any model step", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))] });
  const channels = ["web", "slack", "telegram", "whatsapp", "imessage"];
  for (const channel of channels) {
    provider.getTracer("eve.agent").startSpan("invoke_agent waka", { attributes: {
      "agent.channel.kind": "channel:" + channel, "agent.principal.current.type": "user", "agent.principal.current.id": "internal-user",
    } }).end();
  }
  await provider.forceFlush();
  assert.deepEqual(exporter.getFinishedSpans().map(({ attributes }) => [
    attributes["waka.channel"], attributes["waka.trigger"], attributes["gen_ai.operation.name"], attributes["user.id"], attributes["posthog.distinct_id"],
  ]), channels.map((channel) => [channel, "message", "invoke_agent", "internal-user", "internal-user"]));
  await provider.shutdown();
});

test("root spans inherit per-turn trigger and channel on shared sessions instead of session origin", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))] });
  const tracer = provider.getTracer("eve.agent");

  // Scenario 1: chat-opened session running a personal scheduled turn.
  const scheduledRoot = tracer.startSpan("invoke_agent waka", {
    attributes: { "gen_ai.conversation.id": "shared-session", "agent.channel.kind": "channel:web", "agent.session.origin": "channel" },
  });
  const scheduledChat = tracer.startSpan("chat test", {
    attributes: {
      "gen_ai.conversation.id": "shared-session",
      "ai.settings.context.waka.trigger": "scheduled",
      "ai.settings.context.waka.channel": "web",
      "ai.settings.context.waka.org_id": "org-1",
      "ai.settings.context.waka.user_id": "user-1",
      "ai.settings.context.waka.member_id": "member-1",
      "ai.settings.context.waka.chat_type": "p2p",
    },
  }, trace.setSpan(otelContext.active(), scheduledRoot));
  scheduledChat.end();
  scheduledRoot.end();

  // Scenario 2: schedule-opened session receiving a manual user follow-up turn.
  const messageRoot = tracer.startSpan("invoke_agent waka", {
    attributes: {
      "gen_ai.conversation.id": "schedule-first-session",
      "agent.channel.kind": "channel:whatsapp",
      "agent.session.origin": "schedule",
      "agent.schedule.id": "reminders",
    },
  });
  const messageChat = tracer.startSpan("chat test", {
    attributes: {
      "gen_ai.conversation.id": "schedule-first-session",
      "ai.settings.context.waka.trigger": "message",
      "ai.settings.context.waka.channel": "whatsapp",
      "ai.settings.context.waka.org_id": "org-1",
      "ai.settings.context.waka.user_id": "user-2",
      "ai.settings.context.waka.member_id": "member-2",
      "ai.settings.context.waka.chat_type": "p2p",
    },
  }, trace.setSpan(otelContext.active(), messageRoot));
  messageChat.end();
  const deliver = tracer.startSpan("agent.channel.deliver", { attributes: { "gen_ai.conversation.id": "schedule-first-session" } },
    trace.setSpan(otelContext.active(), messageRoot));
  deliver.end();
  messageRoot.end();

  await provider.forceFlush();
  const delivered = exporter.getFinishedSpans().find((span) => span.name === "agent.channel.deliver")!;
  assert.equal(delivered.attributes["user.id"], "user-2");
  assert.equal(delivered.attributes["posthog.distinct_id"], "user-2");
  assert.equal(delivered.attributes["waka.channel"], "whatsapp");
  const roots = exporter.getFinishedSpans().filter((span) => span.name.startsWith("invoke_agent"));
  assert.equal(roots.length, 2);
  assert.equal(roots[0]!.attributes["session.id"], "shared-session");
  assert.equal(roots[0]!.attributes["waka.trigger"], "scheduled");
  assert.equal(roots[0]!.attributes["waka.channel"], "web");
  assert.equal(roots[0]!.attributes["waka.org_id"], "org-1");
  assert.equal(roots[0]!.attributes["user.id"], "user-1");

  assert.equal(roots[1]!.attributes["session.id"], "schedule-first-session");
  assert.equal(roots[1]!.attributes["waka.trigger"], "message");
  assert.equal(roots[1]!.attributes["waka.channel"], "whatsapp");
  assert.equal(roots[1]!.attributes["waka.org_id"], "org-1");
  assert.equal(roots[1]!.attributes["user.id"], "user-2");
  await provider.shutdown();
});

test("a delivery that ends before the turn's model span still carries the turn's user", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))] });
  const tracer = provider.getTracer("eve.agent");
  const root = tracer.startSpan("invoke_agent waka", { attributes: { "gen_ai.conversation.id": "s1", "agent.turn.id": "t1" } });
  const parent = trace.setSpan(otelContext.active(), root);
  // Eve's order for a single-step text reply: delivery, then model, then invoke_agent.
  tracer.startSpan("agent.channel.deliver", { attributes: { "gen_ai.conversation.id": "s1", "agent.turn.id": "t1", "agent.channel.delivery.outcome": "completed" } }, parent).end();
  assert.equal(exporter.getFinishedSpans().length, 0);
  tracer.startSpan("chat test", { attributes: { "gen_ai.conversation.id": "s1", "ai.settings.context.waka.user_id": "user-1", "ai.settings.context.waka.channel": "whatsapp" } }, parent).end();
  root.end();
  // A delivery outside any turn is not held.
  tracer.startSpan("agent.channel.deliver", { attributes: { "gen_ai.conversation.id": "s2" } }).end();
  // A turn that never reaches a model call still exports its delivery when the turn ends.
  const failed = tracer.startSpan("invoke_agent waka", { attributes: { "gen_ai.conversation.id": "s3", "agent.turn.id": "t3" } });
  tracer.startSpan("agent.channel.deliver", { attributes: { "gen_ai.conversation.id": "s3", "agent.turn.id": "t3" } }, trace.setSpan(otelContext.active(), failed)).end();
  failed.end();
  await provider.forceFlush();

  const spans = exporter.getFinishedSpans();
  assert.deepEqual(spans.map((span) => [span.name, span.attributes["gen_ai.conversation.id"]]), [
    ["agent.channel.deliver", "s1"], ["chat model", "s1"], ["invoke_agent waka", "s1"], ["agent.channel.deliver", "s2"],
    ["agent.channel.deliver", "s3"], ["invoke_agent waka", "s3"],
  ]);
  assert.equal(spans[0]!.attributes["agent.channel.delivery.outcome"], "completed");
  for (const span of spans.slice(0, 3)) {
    assert.equal(span.attributes["user.id"], "user-1", span.name);
    assert.equal(span.attributes["posthog.distinct_id"], "user-1", span.name);
    assert.equal(span.attributes["waka.channel"], "whatsapp", span.name);
  }
  assert.equal(spans[3]!.attributes["user.id"], undefined);
  await provider.shutdown();
});

test("a flush exports held deliveries so a turn that moves to another instance does not lose them", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))] });
  const tracer = provider.getTracer("eve.agent");
  // An approved turn resumed on an instance that never saw the turn's model span or invoke_agent span.
  tracer.startSpan("agent.channel.deliver", { attributes: { "gen_ai.conversation.id": "s1", "agent.turn.id": "t1" } }).end();
  assert.equal(exporter.getFinishedSpans().length, 0);
  await provider.forceFlush();
  assert.deepEqual(exporter.getFinishedSpans().map((span) => span.name), ["agent.channel.deliver"]);
  assert.equal(exporter.getFinishedSpans()[0]!.attributes["gen_ai.conversation.id"], "s1");
  await provider.shutdown();
});

test("provider-executed web_search exports its query and redacted sources on the tool span and its generation", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))] });
  const input = { objective: "How many employees does Acme Robotics have?", search_queries: ["Acme Robotics headcount"] };
  const results = Array.from({ length: 12 }, (_, i) => ({
    url: i === 0 ? "https://acme.example/about?ref=search&token=private-value" : `https://news.example/acme-${i}`,
    title: `Acme source ${i}`, excerpt: "x".repeat(5000), relevanceScore: 0.9,
  }));
  const output = { searchId: "search-1", results };
  const tracer = provider.getTracer("eve.agent");
  tracer.startSpan("execute_tool web_search", { attributes: {
    "gen_ai.tool.name": "web_search", "gen_ai.tool.call.arguments": JSON.stringify(input), "gen_ai.tool.call.result": JSON.stringify(output),
  } }).end();
  tracer.startSpan("chat anthropic/claude-sonnet-5.5", { attributes: {
    "ai.response.tool_results": JSON.stringify([
      { callId: "ws1", toolName: "web_search", input, output },
      { callId: "b1", toolName: "bash", input: { command: "ls" }, output: "ok" },
    ]),
  } }).end();
  await provider.forceFlush();
  const [tool, generation] = exporter.getFinishedSpans();
  const expected = {
    query: input.objective,
    queries: input.search_queries,
    sources: results.slice(0, 10).map((r, i) => ({
      title: r.title, url: i === 0 ? "https://acme.example/about" : r.url, excerpt: "x".repeat(200) + "…",
    })),
  };
  const { sources, ...query } = expected;
  assert.deepEqual(JSON.parse(String(tool!.attributes["gen_ai.tool.call.arguments"])), query);
  assert.deepEqual(JSON.parse(String(tool!.attributes["gen_ai.tool.call.result"])), { sources });
  assert.equal(tool!.attributes["gen_ai.operation.name"], "execute_tool");
  assert.equal(generation!.attributes["gen_ai.operation.name"], "chat");
  assert.deepEqual(JSON.parse(String(generation!.attributes["waka.web_search"])), [expected]);
  for (const span of [tool!, generation!]) {
    const exported = JSON.stringify(span.attributes);
    assert.ok(exported.includes("https://acme.example/about"));
    assert.ok(!exported.includes("private-value"));
  }
  await provider.shutdown();
});

test("web search summaries read Anthropic, OpenAI and error results and skip unusable ones", () => {
  assert.deepEqual(webSearchSummary(JSON.stringify({ query: "acme size" }), [{ type: "web_search_result", url: "https://a.example/", title: "A", encryptedContent: "secret-blob", pageAge: null }]),
    { query: "acme size", sources: [{ title: "A", url: "https://a.example/" }] });
  assert.deepEqual(webSearchSummary({}, { action: { type: "search", query: "acme size" }, sources: [{ type: "url", url: "https://b.example/?api_key=k" }] }),
    { query: "acme size", sources: [{ url: "https://b.example/" }] });
  assert.deepEqual(webSearchSummary({ objective: "acme" }, { error: "rate_limit", message: "Too many requests" }, true),
    { query: "acme", sources: [], error: "Too many requests" });
  assert.deepEqual(webSearchSummary({ objective: "acme", searchQueries: ["acme headcount"] }, { results: [{ url: "https://c.example/", title: "C", excerpts: ["About 40 people"] }] }),
    { query: "acme", queries: ["acme headcount"], sources: [{ title: "C", url: "https://c.example/", excerpt: "About 40 people" }] });
  assert.equal(webSearchSummary("not json", "… [truncated]"), undefined);
});

for (const mode of [undefined, "FULL", "full"]) {
  test(`agent traces export the search summary with WAKA_TRACE_CONTENT=${mode ?? "(unset)"}`, async (t) => {
    const env = { ...process.env };
    if (mode === undefined) delete env.WAKA_TRACE_CONTENT;
    else env.WAKA_TRACE_CONTENT = mode;
    t.mock.property(process, "env", env);

    const user = "private prompt canary";
    const assistant = "private reply canary";
    const input = { query: "example catalog", queries: ["example listings"], extra: user };
    const source = { title: "Example", url: "https://example.test/", excerpt: "Listings" };
    const output = { sources: [source], message: assistant };
    const nextSearch = { query: "catalog updates", sources: [] };
    const exporter = new InMemorySpanExporter();
    const provider = new BasicTracerProvider({
      resource: resourceFromAttributes({ "service.name": "waka", custom: user }),
      spanProcessors: [agentTraceProcessor(new SimpleSpanProcessor(exporter))],
    });
    t.after(() => provider.shutdown());
    const tracer = provider.getTracer("eve.agent", "1", { schemaUrl: assistant });
    const poison = {
      "waka.web_search": user, "session.id": user, "user.id": user, "posthog.distinct_id": user,
      "ai.settings.context.waka.extra": user, "future.payload": assistant, "gen_ai.usage.output_tokens": assistant,
    };
    const chat = tracer.startSpan("chat model", { attributes: {
      ...poison, "gen_ai.conversation.id": "session", "gen_ai.request.model": "model", "gen_ai.usage.input_tokens": 27,
      "gen_ai.input.messages": user, "gen_ai.output.messages": assistant,
      "ai.response.tool_results": JSON.stringify([
        { toolName: "read_file", input: user, output: assistant }, { toolName: "web_search", input, output },
        { toolName: "web_search", input: { query: nextSearch.query }, output: { sources: [] } },
      ]),
    } });
    chat.setStatus({ code: 2, message: assistant }).recordException(new Error(user));
    chat.end();
    tracer.startSpan("execute_tool web_search", { attributes: {
      ...poison, "gen_ai.tool.name": "web_search", "gen_ai.tool.call.arguments": JSON.stringify(input),
      "gen_ai.tool.call.result": JSON.stringify(output),
    } }).end();
    tracer.startSpan("execute_tool " + user, { attributes: {
      ...poison, "gen_ai.tool.name": user, "gen_ai.tool.call.arguments": user, "gen_ai.tool.call.result": assistant,
    }, links: [{ context: { ...chat.spanContext(), traceState: createTraceState("vendor=" + assistant) }, attributes: { label: assistant } }] }).end();
    tracer.startSpan("execute_tool web_search", { attributes: {
      ...poison, "gen_ai.tool.name": "web_search", "gen_ai.tool.call.arguments": user, "gen_ai.tool.call.result": assistant,
    } }).end();
    await provider.forceFlush();
    const spans = exporter.getFinishedSpans();
    assert.equal(spans.length, 4);
    const [model, search, other, malformed] = spans.map((span) => span.attributes);
    const query = { query: input.query, queries: input.queries };
    const summaries = [{ ...query, sources: [source], ...(mode === "full" && { error: assistant }) }, nextSearch];
    assert.deepEqual(JSON.parse(String(model!["waka.web_search"])), summaries);
    if (mode === "full") {
      // Full content keeps the raw (redacted) model and tool payloads.
      assert.equal(model!["gen_ai.input.messages"], user);
      assert.equal(model!["gen_ai.output.messages"], assistant);
      assert.equal(search!["gen_ai.tool.call.arguments"], JSON.stringify(input));
      assert.equal(search!["gen_ai.tool.call.result"], JSON.stringify(output));
      assert.equal(other!["gen_ai.tool.call.arguments"], user);
      assert.equal(other!["gen_ai.tool.call.result"], assistant);
      return;
    }
    assert.deepEqual(model, {
      "gen_ai.operation.name": "chat", "gen_ai.conversation.id": "session", "session.id": "session", "gen_ai.request.model": "model",
      "gen_ai.usage.input_tokens": 27, "waka.web_search": JSON.stringify(summaries),
    });
    assert.deepEqual(search, {
      "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "web_search",
      "gen_ai.tool.call.arguments": JSON.stringify(query), "gen_ai.tool.call.result": JSON.stringify({ sources: [source] }),
    });
    assert.deepEqual(other, { "gen_ai.operation.name": "execute_tool" });
    assert.deepEqual(malformed, { "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "web_search" });
    assert.deepEqual(spans[0]!.status, { code: 2 });
    const wireFields = spans.map(({ name, attributes, status, events, links, instrumentationScope, resource }) =>
      ({ name, attributes, status, events, links: links.map((link) => ({ ...link, state: link.context.traceState?.serialize() })), instrumentationScope, resource: resource.attributes }));
    for (const canary of [user, assistant]) assert.ok(!JSON.stringify(wireFields).includes(canary));
  });
}

test("redacts Telegram and team credentials in plain and slash-escaped JSON links", () => {
  const cases = [
    ["https://api.telegram.org/bot123:private/getMe", "https://api.telegram.org/bot[redacted]/getMe"],
    ["https://api.telegram.org:443/file/bot123:private/photos/1.jpg?size=large", "https://api.telegram.org:443/file/bot[redacted]/photos/1.jpg"],
    ["/file/bot123%3Aprivate/photos/1.jpg", "/file/bot[redacted]/photos/1.jpg"],
    ["https://waka.test/connect/private", "https://waka.test/connect/[redacted]"],
    ["/api/invitations/private/accept?from=email", "/api/invitations/[redacted]/accept"],
    ["/api/join/private", "/api/join/[redacted]"],
    ["/api/connect/start", "/api/connect/start"],
    ["/invite/private", "/invite/[redacted]"],
    ["https://example.test/search?q=flowers", "https://example.test/search?q=flowers"],
  ];
  assert.equal(redactLinks("[https://waka.test/docs](https://waka.test/connect/private)"),
    "[https://waka.test/docs](https://waka.test/connect/[redacted])");
  for (const [link, expected] of cases) {
    assert.equal(redactLinks(link), expected);
    const json = JSON.stringify({ link }).replaceAll("/", "\\/");
    assert.deepEqual(JSON.parse(redactLinks(json)), { link: expected });
  }
});

test("full-content export redacts names, status, events and mapped attributes on the exported view", async (t) => {
  t.mock.property(process, "env", { ...process.env, WAKA_TRACE_CONTENT: "full" });
  const exporter = new InMemorySpanExporter();
  const original = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [
    agentTraceProcessor(new SimpleSpanProcessor(exporter)), new SimpleSpanProcessor(original),
  ] });
  t.after(() => provider.shutdown());
  const url = "https://api.telegram.org/file/bot123:private/photos/1.jpg";
  const attrs = {
    refs: [url, "/connect/private", "123456:SECRET_TOKEN"], "gen_ai.input.messages": "Bearer private",
    "url.query": "token=private", attempts: 2,
  };
  const span = provider.getTracer("eve.agent").startSpan("fetch " + url, { attributes: attrs });
  span.setStatus({ code: 2, message: "failed /api/join/private?reason=private" });
  span.addEvent("visit /connect/private", { detail: "Bearer private", refs: attrs.refs });
  span.end();
  await provider.forceFlush();
  const [sent] = exporter.getFinishedSpans();
  const cleanUrl = "https://api.telegram.org/file/bot[redacted]/photos/1.jpg";
  assert.equal(sent.name, "fetch " + cleanUrl);
  assert.deepEqual(sent.status, { code: 2, message: "failed /api/join/[redacted]" });
  assert.equal(sent.events.length, 1);
  assert.equal(sent.events[0].name, "visit /connect/[redacted]");
  assert.deepEqual(sent.events[0].attributes, { detail: "Bearer [redacted]", refs: [cleanUrl, "/connect/[redacted]", "[redacted]"] });
  assert.deepEqual(sent.attributes, {
    refs: [cleanUrl, "/connect/[redacted]", "[redacted]"], attempts: 2,
    "gen_ai.input.messages": "Bearer [redacted]",
  });
  const [raw] = original.getFinishedSpans();
  assert.equal(raw.name, "fetch " + url);
  assert.deepEqual(raw.events[0].attributes?.refs, attrs.refs);
});
