import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { db, tables } from "@waka/db";
import { eq } from "drizzle-orm";

import { generateText, jsonSchema, stepCountIs, streamText, tool } from "ai";

import { captureProductEvents, ownProperties } from "../../lib/analytics/capture-fixture";
import { CURATED_MODELS, DEFAULT_WORKSPACE_MODEL_ID, isAllowedModelId, modelDisplayName, selectableModels } from "../../lib/model-catalog";
import { modelCommandPrefix } from "../../lib/model-command";
import { modelSelection, parseModelCommand, resolveTurnModel, statedContextWindow } from "./model-selection";
import { slackWorkspace } from "./slack-room-fixture";
import { memberAuth } from "./whatsapp-auth";

after(() => db.$client.end());

test("selects WAKA_MODEL, or the default model, by ID when no context window is given", () => {
  assert.equal(modelSelection({}), "anthropic/claude-sonnet-5.5");
  assert.equal(modelSelection({ WAKA_MODEL: "  " }), DEFAULT_WORKSPACE_MODEL_ID);
  assert.equal(modelSelection({ WAKA_MODEL: " openai/gpt-5.5 " }), "openai/gpt-5.5");
});

test("states the context window for a model the build catalog does not list", () => {
  assert.deepEqual(modelSelection({ WAKA_MODEL: "acme/new-model", WAKA_MODEL_CONTEXT_TOKENS: " 200000 " }), {
    model: "acme/new-model",
    modelContextWindowTokens: 200_000,
  });
  assert.deepEqual(modelSelection({ WAKA_MODEL_CONTEXT_TOKENS: "1000000" }), {
    model: "anthropic/claude-sonnet-5.5",
    modelContextWindowTokens: 1_000_000,
  });
});

test("keeps the catalog lookup when the context window is unset or malformed", () => {
  for (const value of [undefined, "", "  ", "abc", "200k", "0", "-1", "200000.5", "Infinity", "99999999999999999999"]) {
    assert.equal(modelSelection({ WAKA_MODEL: "acme/new-model", WAKA_MODEL_CONTEXT_TOKENS: value }), "acme/new-model", JSON.stringify(value));
    assert.equal(statedContextWindow({ WAKA_MODEL_CONTEXT_TOKENS: value }), undefined, JSON.stringify(value));
  }
  assert.equal(statedContextWindow({ WAKA_MODEL_CONTEXT_TOKENS: " 200000 " }), 200_000);
});

test("calls the configured endpoint with its model ID and key", async (t) => {
  const requests: { url: string; authorization: string | null; body: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), authorization: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
    return Response.json({
      id: "1", object: "chat.completion", created: 0, model: "acme-large",
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "hello" } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  });
  const selection = modelSelection({
    WAKA_MODEL_BASE_URL: "https://models.example.com/v1", WAKA_MODEL_API_KEY: "key",
    WAKA_MODEL: "acme-large", WAKA_MODEL_CONTEXT_TOKENS: "128000",
  });
  assert.ok(typeof selection === "object" && typeof selection.model === "object");
  assert.equal(selection.modelContextWindowTokens, 128_000);
  const { text } = await generateText({ model: selection.model, prompt: "hi" });
  assert.equal(text, "hello");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://models.example.com/v1/chat/completions");
  assert.equal(requests[0].authorization, "Bearer key");
  assert.equal(requests[0].body.model, "acme-large");
});

test("streams text, runs a tool call and returns its result to an endpoint, without the AI Gateway", async (t) => {
  const bodies: { messages: { role: string; content?: unknown }[] }[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw);
      bodies.push(body);
      const last = body.messages.at(-1);
      const delta = last.role === "tool"
        ? { content: `The answer is ${last.content}.` }
        : { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "add", arguments: '{"a":17,"b":25}' } }] };
      const chunks = [
        { choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: last.role === "tool" ? "stop" : "tool_calls" }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } },
      ];
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`${chunks.map((chunk) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "acme-large", ...chunk })}\n\n`).join("")}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const hosts: string[] = [];
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url: string | URL | Request, init?: RequestInit) => {
    hosts.push(new URL(String(url)).host);
    return realFetch(url, init);
  });
  const { port } = server.address() as AddressInfo;
  const selection = modelSelection({ WAKA_MODEL_BASE_URL: `http://127.0.0.1:${port}/v1`, WAKA_MODEL: "acme-large", WAKA_MODEL_CONTEXT_TOKENS: "128000" });
  assert.ok(typeof selection === "object");
  const add = tool({
    inputSchema: jsonSchema<{ a: number; b: number }>({ type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] }),
    execute: ({ a, b }) => String(a + b),
  });
  const result = streamText({ model: selection.model, prompt: "17 plus 25?", tools: { add }, stopWhen: stepCountIs(3) });
  assert.equal(await result.text, "The answer is 42.");
  assert.equal((await result.steps).length, 2);
  assert.deepEqual(hosts, [`127.0.0.1:${port}`, `127.0.0.1:${port}`]);
  assert.equal(bodies[1].messages.at(-1)?.role, "tool");
});

test("model tokens are case insensitive, standalone and outside examples and quoted material", () => {
  for (const [text, result] of [
    ["!fast", "fast"], ["<@UBOT> (!DEEP)…", "deep"], ["!FaSt，!fast", "fast"], ["foo!fast", null],
    ["!deeper", null], ["!deep_foo", null], ["!fast2", null], ["好!fast", null], ["!fast !DEEP", null],
    ["`!fast` !deep", "deep"], ["``!deep``", null], ["`example\n!fast`", null], ["```md\n!deep\n```\n!fast", "fast"],
    ["  > !deep\n> !fast", null], ["!deep\n> !fast", "deep"], ["```\n!fast", null], ["", null],
  ] as const) assert.equal(parseModelCommand(text), result, text);
  assert.deepEqual(modelCommandPrefix("go !d now", 5), { start: 3, end: 5, commands: ["deep"] });
  assert.equal(modelCommandPrefix("!word", 1), null);
  for (const text of ["test!", "> !", "```\n!", "!deeper"]) assert.equal(modelCommandPrefix(text, text.length), null);
});

test("only the curated catalog and the deployment model are selectable", () => {
  const env = { WAKA_MODEL: " vendor/test ", WAKA_MODEL_FAST: "vendor/private" };
  assert.equal(CURATED_MODELS.length, 6);
  assert.equal(selectableModels(env).length, CURATED_MODELS.length + 1);
  assert.equal(isAllowedModelId("vendor/test", env), true);
  assert.equal(modelDisplayName("vendor/test"), "test");
  for (const bad of ["vendor/private", " vendor/test", "default", "bad", null]) assert.equal(isAllowedModelId(bad, env), false);
  assert.deepEqual(selectableModels({ ...env, WAKA_MODEL_BASE_URL: "https://example.test" }), []);
});

function context(current: ReturnType<typeof memberAuth>, text: string) {
  const cache = new Map<string, unknown>();
  let reads = 0;
  const turnId = randomUUID();
  const ctx = {
    session: { id: randomUUID(), auth: { current, initiator: current } },
    turn: { id: turnId, status: "running", input: [{ kind: "text", text }] },
    async messages() {
      reads++;
      return [{ role: "user", content: "!deep" }, { role: "user", content: [{ type: "text", text }] }];
    },
    async memo(key: unknown, read: () => Promise<unknown>) {
      assert.deepEqual(key, ["model-selection", turnId]);
      const k = JSON.stringify(key);
      if (!cache.has(k)) cache.set(k, read());
      return cache.get(k);
    },
  } as unknown as Parameters<typeof resolveTurnModel>[0];
  return { ctx, reads: () => reads };
}

test("the same turn resolves once, in command, channel, personal, workspace and deployment order", async t => {
  const f = await slackWorkspace(t);
  const slack = f.makeContext("CROOM").session.auth.current;
  const web = memberAuth("waka-web", f);
  const env = { WAKA_MODEL: " custom/fallback ", WAKA_MODEL_CONTEXT_TOKENS: "150000", WAKA_MODEL_FAST_CONTEXT_TOKENS: "90000" };
  const pick = (auth = web, text = "hello") => resolveTurnModel(context(auth, text).ctx, env);
  assert.equal((await pick()).modelId, "custom/fallback");
  await db.update(tables.organization).set({ defaultModel: "google/gemini-4-neon" }).where(eq(tables.organization.id, f.orgId));
  assert.equal((await pick()).modelId, "google/gemini-4-neon");
  await db.update(tables.member).set({ defaultModel: "openai/gpt-6.3-astra" }).where(eq(tables.member.id, f.memberId));
  for (const app of ["waka-web", "waka-telegram", "waka-whatsapp", "waka-imessage"] as const) {
    const auth = memberAuth(app, f);
    assert.equal((await pick(auth)).modelId, "openai/gpt-6.3-astra");
    assert.equal((await pick(auth, "!deep")).modelId, "anthropic/claude-opus-5.5");
  }
  assert.equal((await pick(slack)).modelId, "openai/gpt-6.3-astra");
  await db.insert(tables.slackChannelPolicy).values({ organizationId: f.orgId, slackChannelId: "CROOM",
    slackTeamId: f.makeContext("CROOM").channel.metadata.teamId, defaultModel: "google/gemini-3.8-flash" });
  assert.equal((await pick(slack)).modelId, "google/gemini-3.8-flash");
  const run = context(slack, "!fast");
  const decision = await resolveTurnModel(run.ctx, env);
  assert.equal(decision.commandApplied, true);
  assert.deepEqual(modelSelection(env, decision), { model: "anthropic/claude-haiku-5.5", modelContextWindowTokens: 90000 });
  assert.equal(modelSelection(env, await pick(slack)), "google/gemini-3.8-flash");
  await db.update(tables.organization).set({ fastModel: "default", deepModel: "default" }).where(eq(tables.organization.id, f.orgId));
  assert.deepEqual(await resolveTurnModel(run.ctx, env), decision);
  assert.equal(run.reads(), 1);
  for (const command of ["!fast", "!deep"]) {
    const disabled = await pick(slack, command);
    assert.deepEqual([disabled.modelId, disabled.commandApplied], ["google/gemini-3.8-flash", false]);
  }
});

test("scheduled deliveries ignore personal models and commands, and custom endpoints skip all routing", async t => {
  const f = await slackWorkspace(t);
  await db.update(tables.organization).set({ defaultModel: "google/gemini-4-neon" }).where(eq(tables.organization.id, f.orgId));
  await db.update(tables.member).set({ defaultModel: "openai/gpt-6.3-astra" }).where(eq(tables.member.id, f.memberId));
  const slackTeamId = f.makeContext("C1").channel.metadata.teamId;
  await db.insert(tables.slackChannelPolicy).values({ organizationId: f.orgId, slackTeamId, slackChannelId: "G1", defaultModel: "google/gemini-3.8-flash" });
  for (const threadId of ["G1", "C1:123.456"]) {
    const run = context(memberAuth("waka-slack", f, { scheduledOccurrenceId: "run", threadId, slackTeamId }), "!deep");
    const selected = await resolveTurnModel(run.ctx, {});
    assert.equal(selected.modelId, threadId === "G1" ? "google/gemini-3.8-flash" : "google/gemini-4-neon");
    assert.equal(run.reads(), 0);
  }
  const run = context(memberAuth("waka-web", f), "!fast");
  const selected = await resolveTurnModel(run.ctx, { WAKA_MODEL: "one", WAKA_MODEL_BASE_URL: "https://example.test", WAKA_MODEL_CONTEXT_TOKENS: "10000" });
  assert.deepEqual([selected.modelId, selected.commandApplied, run.reads()], ["one", false, 0]);
});

test("Slack outsider, guest and unverified messages cannot select deep or inherit a personal model", async t => {
  const f = await slackWorkspace(t);
  const auth = f.makeContext("CROOM").session.auth.current;
  const outsider = memberAuth("waka-slack", { orgId: f.orgId, userId: null, memberId: null }, {
    slackExternalSender: "true", slackUserId: "UVISITOR", slackTeamId: f.makeContext("CROOM").channel.metadata.teamId, slackThreadId: "CROOM:123.456",
  });
  await db.update(tables.member).set({ defaultModel: "openai/gpt-6.3-astra" }).where(eq(tables.member.id, f.memberId));
  for (const flag of ["external", "guest", "unavailable"] as const) {
    f.room[flag] = true;
    for (const caller of [auth, outsider]) {
      const deep = await resolveTurnModel(context(caller, "!deep").ctx, {});
      assert.deepEqual([deep.modelId, deep.commandApplied], ["anthropic/claude-sonnet-5.5", false]);
      assert.equal((await resolveTurnModel(context(caller, "!fast").ctx, {})).commandApplied, true);
    }
    f.room[flag] = false;
  }
});

test("Slack uses only a signed trigger and records a command once without message content or model IDs", async t => {
  const f = await slackWorkspace(t);
  const auth = f.makeContext("CROOM").session.auth.current;
  const wrapped = "<slack_message>!deep private history</slack_message>";
  const events = captureProductEvents(t);
  const ordinary = await resolveTurnModel(context(auth, wrapped).ctx, {});
  assert.equal(ordinary.command, null);
  const signed = memberAuth("waka-slack", f, {
    ...auth.attributes, slackMessageTs: "123.456", slackModelCommand: "fast",
  });
  const run = context(signed, wrapped);
  for (let i = 0; i < 2; i++) assert.equal((await resolveTurnModel(run.ctx, {})).command, "fast");
  assert.equal(run.reads(), 0);
  const event = await events.next();
  assert.equal(event.event, "waka_model_command");
  assert.deepEqual(ownProperties(event), { product: "waka", org_id: f.orgId, source: "agent", command: "fast", stage: "applied" });
  await events.none();
});
