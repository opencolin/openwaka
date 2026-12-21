import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const webRequire = createRequire(join(root, "apps/web/package.json"));
const eveRoot = dirname(webRequire.resolve("eve/package.json"));
const eveModule = (relPath) => pathToFileURL(join(eveRoot, relPath)).href;

test("Patch 1 (web_fetch): accepts http:// URLs while preserving SSRF guard and rejecting non-HTTP schemes", async () => {
  const { requestPublicUrl } = await import(eveModule("dist/src/execution/web-fetch/request.js"));

  await assert.rejects(
    () => requestPublicUrl("ftp://example.com/file.txt", { headers: {}, maxResponseSize: 1024 }),
    /URL must start with http:\/\/ or https:\/\//,
  );

  // An http:// loopback address must pass URL scheme validation and fail on the public-hostname SSRF guard,
  // not with Eve's upstream "URL must start with https://" rejection.
  await assert.rejects(
    () => requestPublicUrl("http://127.0.0.1/", { headers: {}, maxResponseSize: 1024 }),
    (err) => {
      assert.ok(err instanceof Error);
      assert.doesNotMatch(err.message, /URL must start with https:\/\//);
      return true;
    },
  );
});

test("Patch 2 (web stream): /eve/v1/web gets vercelFunction web-stream with maxDuration max", async () => {
  const { createHostRouteTable } = await import(eveModule("dist/src/internal/nitro/host/host-routes.js"));
  const { createEveVercelOptions } = await import(eveModule("dist/src/internal/nitro/host/vercel-build-output-config.js"));

  const routeTable = createHostRouteTable({
    mode: "production",
    vercel: true,
    vercelService: false,
    scheduleRegistrations: [],
    channelRoutes: {
      effective: [
        { method: "POST", urlPath: "/eve/v1/web", name: "web" },
        { method: "POST", urlPath: "/eve/v1/slack", name: "slack" },
      ],
      preflight: [],
    },
    graph: {
      root: {
        agent: {
          config: { name: "waka" },
          connections: [],
          definitions: [],
          schedules: [],
        },
        channels: [],
      },
    },
  });

  const webRoute = routeTable.routes.find((r) => r.method === "POST" && r.path === "/eve/v1/web");
  assert.equal(webRoute?.vercelFunction, "web-stream");

  const vercelOpts = createEveVercelOptions({
    enabled: true,
    agentName: "waka",
    routeTable,
  });
  assert.deepEqual(vercelOpts.functionRules["/eve/v1/web"], { maxDuration: "max" });
});

test("Patch 3 (compaction): skips prompt measurement on provider-executed web_search and preserves it otherwise", async () => {
  const { handleStepResult } = await import(eveModule("dist/src/execution/step/after-model.js"));

  const runAfterModel = async (toolCalls) => {
    const initialCompaction = { sentinel: "prior-measurement" };
    let currentSession = { compaction: initialCompaction, history: [], outputSchema: undefined };
    const compactionWrites = [];

    const env = {
      ctx: {},
      hostPorts: {
        attachments: {
          stageToolResultMedia: async (messages) => messages,
        },
      },
    };
    const harness = {
      session: () => currentSession,
      setSession: (next) => {
        if (next.compaction !== currentSession.compaction) {
          compactionWrites.push(next.compaction);
        }
        currentSession = next;
      },
      position: () => ({ index: 0, line: 0 }),
      view: () => ({ facts: [], tables: { calls: {}, tasks: {}, turns: {}, interactions: {}, responses: {} }, position: { index: 0, line: 0 } }),
      apply: async () => undefined,
    };

    // Pass a minimal parked approval request so handleStepResult stops cleanly after prompt measurement,
    // without needing full turn-settlement machinery.
    await handleStepResult(env, harness, {
      promptMessages: [{ role: "user", content: "hi" }],
      durableModelPromptMessageCount: 1,
      modelId: "openai/gpt-5.4",
      requestEnvelopeTokens: 100,
      profile: {},
      endsTurnTools: new Map(),
      catalog: {},
      result: {
        text: "",
        finishReason: "tool-calls",
        usage: { inputTokens: 12345 },
        toolCalls,
        toolResults: [],
        content: [],
        response: { messages: [] },
        approvalRequests: [{ callId: "park-1", toolName: "noop", input: {}, prompt: "Approve?" }],
      },
    }).catch(() => undefined);

    return { compactionWrites, finalCompaction: currentSession.compaction, initialCompaction };
  };

  const webSearchRun = await runAfterModel([
    { toolCallId: "ws-1", toolName: "web_search", providerExecuted: true, input: { query: "openwaka" } },
  ]);
  assert.equal(webSearchRun.compactionWrites.length, 0);
  assert.equal(webSearchRun.finalCompaction, webSearchRun.initialCompaction);

  const regularToolRun = await runAfterModel([
    { toolCallId: "rf-1", toolName: "read_file", providerExecuted: false, input: { path: "README.md" } },
  ]);
  assert.equal(regularToolRun.compactionWrites.length, 1);
  assert.notEqual(regularToolRun.finalCompaction, regularToolRun.initialCompaction);
});

test("Eve 1.18.0 checkpoint migration upgrades v19 (1.6.1) history and suspended approval state to v20", async () => {
  const { migrateSessionCheckpoint } = await import(eveModule("dist/src/backcompat/checkpoints/checkpoint-migrations.js"));
  const { SESSION_CHECKPOINT_VERSION } = await import(eveModule("dist/src/execution/session/checkpoint.js"));
  const { SESSION_STATE_KEYS } = await import(eveModule("dist/src/kernel/session-state.js"));

  assert.equal(SESSION_CHECKPOINT_VERSION, 20);

  const v19 = {
    version: 19,
    admittedDeliveryKeys: ["del-1"],
    history: [
      { role: "user", content: "Remember marker ALPHA-19" },
      { role: "assistant", content: "Noted ALPHA-19." },
    ],
    serializedContext: {},
    sessionState: {
      snapshot: {
        session: {
          state: {
            [SESSION_STATE_KEYS.turnState]: {
              suspended: [
                {
                  event: "evt-1",
                  messages: [
                    {
                      role: "assistant",
                      content: [{ type: "tool-call", toolCallId: "call-1", toolName: "schedule_task", input: { title: "Check" } }],
                    },
                  ],
                  requests: [
                    {
                      interactionId: "int-1",
                      call: { callId: "call-1", toolName: "schedule_task", input: { title: "Check" } },
                      request: { prompt: "Approve schedule?" },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  };

  const migrated = migrateSessionCheckpoint(v19);
  assert.equal(migrated.kind, "current");
  assert.equal(migrated.checkpoint.version, 20);
  assert.deepEqual(migrated.checkpoint.history, v19.history);
  const migratedTurn = migrated.checkpoint.sessionState.snapshot.session.state[SESSION_STATE_KEYS.turnState];
  assert.equal(migratedTurn.suspended, undefined);
  assert.equal(Array.isArray(migratedTurn.batches), true);
  assert.equal(migratedTurn.batches.length, 1);
  assert.equal(migratedTurn.batches[0].work["call-1"].phase.kind, "awaiting_approval");
  assert.equal(migratedTurn.batches[0].work["call-1"].phase.approval.interactionId, "int-1");
});

// The fake runs this machine's `head`. BSD `head` on macOS reads past its byte count; the sandbox is always Linux.
const linuxOnly = { skip: process.platform === "linux" ? false : "needs GNU head, as in the sandbox" };

// Runs Eve's real Docker CLI wrapper against a fake `docker` that executes `exec` commands on this machine.
async function fakeDocker(t) {
  const { createDockerCli } = await import(eveModule("dist/src/sandbox/runtime/bindings/docker-cli.js"));
  const { createDockerConnection } = await import(eveModule("dist/src/sandbox/runtime/bindings/docker-connection.js"));
  const dir = await mkdtemp(join(tmpdir(), "eve-docker-write-"));
  const docker = join(dir, "docker");
  const log = join(dir, "execs.log");
  const down = join(dir, "down");
  await writeFile(docker, `#!/bin/sh
if [ -e '${down}' ]; then echo "container is not running" >&2; exit 1; fi
echo exec >> '${log}'
shift 3
exec "$@"
`, { mode: 0o755 });
  const previous = process.env.EVE_DOCKER_PATH;
  process.env.EVE_DOCKER_PATH = docker;
  t.after(async () => {
    if (previous === undefined) delete process.env.EVE_DOCKER_PATH;
    else process.env.EVE_DOCKER_PATH = previous;
    await rm(dir, { recursive: true, force: true });
  });
  return {
    dir: join(dir, "workspace"),
    connection: createDockerConnection({ cli: createDockerCli(), containerIdentity: "test-container" }),
    stop: () => writeFile(down, ""),
    execCount: async () => (await readFile(log, "utf8")).trim().split("\n").length,
  };
}

test("Patch 6 (Docker sandbox): writes a skill-sized set of files with one exec and exact contents", linuxOnly, async (t) => {
  const { dir, connection, execCount } = await fakeDocker(t);
  const files = Array.from({ length: 241 }, (_, i) => ({
    path: join(dir, `skills/skill-${i % 16}/references/file-${i}.bin`),
    content: Buffer.alloc((i * 977) % 60_000, i),
  }));
  files.push(
    { path: join(dir, "it's a $HOME `file`.md"), content: "no trailing newline: 你好" },
    { path: join(dir, "empty.txt"), content: "" },
  );
  await connection.writeFiles({ files });

  assert.equal(await execCount(), 1);
  for (const { path, content } of files) assert.deepEqual(await readFile(path), Buffer.from(content), path);
});

test("Patch 6 (Docker sandbox): splits path lists that exceed one argument", linuxOnly, async (t) => {
  const { dir, connection, execCount } = await fakeDocker(t);
  const files = Array.from({ length: 1200 }, (_, i) => ({
    path: join(dir, `${"d".repeat(100)}-${i}`, `${i}.txt`),
    content: `file ${i}`,
  }));
  await connection.writeFiles({ files });

  const execs = await execCount();
  assert.ok(execs > 1 && execs < 10, `${execs} execs`);
  for (const { path, content } of files) assert.equal(await readFile(path, "utf8"), content);
});

test("Patch 6 (Docker sandbox): overwrites in order and keeps file modes", linuxOnly, async (t) => {
  const { dir, connection } = await fakeDocker(t);
  const script = join(dir, "run.sh");
  await mkdir(dir);
  await writeFile(script, "old contents that are longer", { mode: 0o755 });
  await connection.writeFiles({ files: [
    { path: script, content: "new" },
    { path: join(dir, "cleared.txt"), content: "hello" },
    { path: join(dir, "cleared.txt"), content: "" },
  ] });
  assert.equal(await readFile(script, "utf8"), "new");
  assert.equal((await stat(script)).mode & 0o777, 0o755);
  assert.equal(await readFile(join(dir, "cleared.txt"), "utf8"), "");
});

test("Patch 6 (Docker sandbox): a failed write rejects even with unread stdin", async (t) => {
  const { dir, connection, stop } = await fakeDocker(t);
  const large = { path: join(dir, "large.bin"), content: Buffer.alloc(4 * 1024 * 1024) };
  await mkdir(join(dir, "taken"), { recursive: true });
  await assert.rejects(
    () => connection.writeFiles({ files: [{ path: join(dir, "taken"), content: "a directory is in the way" }, large] }),
    /write 2 files into sandbox container/,
  );
  await stop();
  await assert.rejects(() => connection.writeFiles({ files: [large] }), /container is not running/);
});

test("Patch 7 (32K length truncation): preserves truncated tool names, guides chunking across all 3 branches, and caps retries", async () => {
  const { assertUsableResponse } = await import(eveModule("dist/src/execution/model-port/call/call.js"));
  const { EmptyModelResponseError, toModelCallError } = await import(eveModule("dist/src/execution/model-port/call/errors.js"));
  const { defaultRecoveryLayers } = await import(eveModule("dist/src/execution/model-port/default-policies.js"));
  const { defaultEveHarness } = await import(eveModule("dist/src/execution/core/default-harness.js"));
  const { toEntryStream } = await import(eveModule("dist/src/harness/execute-call.js"));

  // 1. toEntryStream observes both direct tool names and eve__tool target names on truncated streams
  const observed = [];
  const truncatedStream = (async function* () {
    yield { type: "tool-input-start", id: "c1", toolName: "write_file" };
    yield { type: "tool-input-delta", id: "c1", delta: "{\"path\":\"app.html\",\"content\":\"<html>..." };
    yield { type: "tool-input-start", id: "c2", toolName: "eve__tool" };
    yield { type: "tool-input-delta", id: "c2", delta: "{\"name\":\"publish_doc\",\"input\":{\"body\":\"..." };
    yield { type: "finish-step", finishReason: "length" };
  })();
  for await (const _part of toEntryStream(truncatedStream, () => undefined, (name) => observed.push(name))) {
    // drain stream
  }
  assert.deepEqual(observed, ["write_file", "publish_doc"]);

  // 2. assertUsableResponse carries truncatedToolNames and a clear length-limit error message
  assert.throws(
    () =>
      assertUsableResponse(
        { finishReason: "length", text: "", toolCalls: [], toolResults: [], content: [], response: { messages: [] } },
        [],
        { allowEmptyStop: true, hasInlineResults: false, truncatedToolNames: ["write_file"] },
      ),
    (err) => {
      assert.ok(err instanceof EmptyModelResponseError);
      assert.equal(err.finishReason, "length");
      assert.deepEqual(err.truncatedToolNames, ["write_file"]);
      assert.match(err.message, /single-step output limit/i);
      return true;
    },
  );

  // 3. defaultRecoveryLayers empty-response layer: test all 3 length branches + retry caps
  const emptyRecoveryLayer = defaultRecoveryLayers[0].layers[2];
  const runRecovery = async (errorsToThrow) => {
    const overrides = [];
    let attempt = 0;
    const ctx = {
      purpose: "turn",
      model: {},
      sessionId: "sess-1",
      turnId: "turn-1",
      request: {
        instructions: [],
        messages: [{ role: "user", content: "Build a 3D HTML page" }],
        tools: {},
      },
    };
    let result;
    let thrown;
    try {
      result = await emptyRecoveryLayer.call(ctx, async (override) => {
        overrides.push(override);
        const err = errorsToThrow[attempt++];
        if (err) throw err;
        return { ok: true };
      });
    } catch (err) {
      thrown = err;
    }
    return { overrides, attempts: attempt, result, thrown };
  };

  // Branch A: truncated tool name captured (wrapped via toModelCallError like real runtime)
  const branchA = await runRecovery([
    toModelCallError(new EmptyModelResponseError({ finishReason: "length", truncatedToolNames: ["write_file"] })),
  ]);
  assert.deepEqual(branchA.result, { ok: true });
  assert.equal(branchA.attempts, 2);
  assert.equal(branchA.overrides[1].reasoning, "low");
  const nudgeA = branchA.overrides[1].messages.at(-1).content;
  assert.match(nudgeA, /write_file/);
  assert.match(nudgeA, /output length limit/);
  assert.match(nudgeA, /skeleton|modular/i);

  // Branch B: reasoningTail present without truncated tool name
  const branchB = await runRecovery([
    toModelCallError(new EmptyModelResponseError({ finishReason: "length", reasoningTail: "Plan the Three.js camera..." })),
  ]);
  assert.deepEqual(branchB.result, { ok: true });
  assert.equal(branchB.overrides[1].reasoning, "low");
  const nudgeB = branchB.overrides[1].messages.at(-1).content;
  assert.match(nudgeB, /Plan the Three\.js camera/);
  assert.match(nudgeB, /smaller chunks/);

  // Branch C: hidden thinking (no tool name, no reasoningTail) still gets explicit length + chunking nudge
  const branchC = await runRecovery([
    toModelCallError(new EmptyModelResponseError({ finishReason: "length" })),
  ]);
  assert.deepEqual(branchC.result, { ok: true });
  assert.equal(branchC.overrides[1].reasoning, "low");
  const nudgeC = branchC.overrides[1].messages.at(-1).content;
  assert.match(nudgeC, /single-step output length limit/);
  assert.match(nudgeC, /skeleton|chunks/i);
  assert.doesNotMatch(nudgeC, /Your previous reply was empty/);

  // Length retry cap: stops after 1 retry (2 total attempts) instead of 4 attempts
  const lengthExhausted = await runRecovery([
    toModelCallError(new EmptyModelResponseError({ finishReason: "length", truncatedToolNames: ["write_file"] })),
    toModelCallError(new EmptyModelResponseError({ finishReason: "length", truncatedToolNames: ["write_file"] })),
    toModelCallError(new EmptyModelResponseError({ finishReason: "length", truncatedToolNames: ["write_file"] })),
  ]);
  assert.equal(lengthExhausted.attempts, 2);
  assert.ok(lengthExhausted.thrown);

  // Non-length empty response preserves up to 3 retries (4 total attempts)
  const nonLength = await runRecovery([
    toModelCallError(new EmptyModelResponseError({ finishReason: "stop" })),
    toModelCallError(new EmptyModelResponseError({ finishReason: "stop" })),
    toModelCallError(new EmptyModelResponseError({ finishReason: "stop" })),
  ]);
  assert.deepEqual(nonLength.result, { ok: true });
  assert.equal(nonLength.attempts, 4);
  assert.equal(nonLength.overrides[1].reasoning, undefined);
  assert.match(nonLength.overrides[1].messages.at(-1).content, /Your previous reply was empty/);

  // 4. defaultEveHarness lengthContinuation (Path A: partial text + length) guides chunking and caps at 2
  const lengthContinuation = defaultEveHarness.layers[0].use[2].layers[0].next;
  const firstCont = await lengthContinuation(
    { reason: "model", history: [{ role: "assistant", content: "Writing file..." }], lastStep: { finishReason: "length", endedTurn: false, deliveredFinalOutput: false } },
    async () => ({ settle: { text: "Writing file..." } }),
  );
  assert.ok(firstCont.model?.message);
  assert.match(firstCont.model.message, /compact skeleton|modular/i);

  const contMsg = firstCont.model.message;
  const thirdCont = await lengthContinuation(
    {
      reason: "model",
      history: [
        { role: "assistant", content: "Part 1" },
        { role: "user", content: contMsg },
        { role: "assistant", content: "Part 2" },
        { role: "user", content: contMsg },
        { role: "assistant", content: "Part 3" },
      ],
      lastStep: { finishReason: "length", endedTurn: false, deliveredFinalOutput: false },
    },
    async () => ({ settle: { text: "Part 3" } }),
  );
  assert.deepEqual(thirdCont, { settle: { text: "Part 3" } });
});

function signedSummary(text) {
  return {
    role: "assistant",
    content: [{ type: "text", text, providerOptions: { anthropic: { type: "compaction", signature: "signed-" + text } } }],
  };
}

test("Patch 9 (Anthropic): a mid-turn compaction keeps client context after the signed block", async () => {
  const { compactPrompt, withClientContext, projectPrompt } = await import(eveModule("dist/src/execution/step/prompt.js"));
  const { getTurnClientContextState } = await import(eveModule("dist/src/harness/turn-client-context.js"));
  const { prepareNativeCompactionRequest, resolveModelProfile } = await import(eveModule("dist/src/execution/model-port/model-profile.js"));
  const profile = resolveModelProfile("anthropic/claude-haiku-5.5");
  const summary = signedSummary("summary");
  const current = { role: "user", kind: "user", content: "Next step" };
  const prompt = {
    messages: [{ role: "user", kind: "user", content: "Start" }, { role: "assistant", content: "Working" }, current],
    clientContext: { insertionIndex: 1, messages: ["Client context"], turnId: "turn" },
  };
  const compacted = await profile.nativeCompaction.compact({
    history: prompt.messages,
    model: { contextWindowTokens: 1_000_000 },
    tokens: 318_355,
    call: async ({ messages }) => {
      assert.deepEqual(messages, prompt.messages.slice(0, 2));
      return { finishReason: "other", messages: [summary] };
    },
  }, 0.2);
  const session = compactPrompt({}, prompt, compacted);
  const expected = [summary, { role: "user", kind: "context.instruction", content: "Client context" }, current];
  assert.deepEqual(withClientContext(prompt), expected);
  assert.equal(getTurnClientContextState(session.state, "turn").insertionIndex, 1);
  assert.deepEqual(prepareNativeCompactionRequest(profile, { messages: projectPrompt(prompt) }).messages, expected);
  // A checkpoint saved by the previous version may still have index zero.
  assert.deepEqual(withClientContext({ ...prompt, clientContext: { ...prompt.clientContext, insertionIndex: 0 } }), expected);
});

test("Patch 9 (Anthropic): recalled memory whose turn was summarized follows the block on later turns", async () => {
  const { stepMessages } = await import(eveModule("dist/src/definitions/harness/stack.js"));
  const { projectPrompt } = await import(eveModule("dist/src/execution/step/prompt.js"));
  const { prepareNativeCompactionRequest, resolveModelProfile } = await import(eveModule("dist/src/execution/model-port/model-profile.js"));
  const summary = signedSummary("summary");
  const memory = { role: "user", kind: "memory.load", content: "Remember this" };
  const history = [summary];
  for (const turnId of ["first", "second"]) {
    const input = { role: "user", kind: "user", content: turnId, metadata: { "eve.turn": turnId } };
    history.push(input);
    const { view } = await stepMessages({
      announcements: async () => ({ clock: { value: turnId, render: () => "Current time" } }),
      tools: async () => ({ entries: new Map() }),
      context: async () => [{ message: memory, turnId: "summarized" }],
    }, {
      call: { record: history, currentInput: new Set([input]), historyState: {} },
      project: (messages) => projectPrompt({ messages }),
    });
    const profile = resolveModelProfile("anthropic/claude-sonnet-5.5");
    const { messages } = prepareNativeCompactionRequest(profile, { messages: view });
    assert.deepEqual(messages, [summary, memory, ...history.slice(1, -1), { role: "user", kind: "context.state", content: "Current time" }, input]);
    history.push({ role: "assistant", content: "Reply" });
  }
});

test("Patch 9 (Anthropic): keep only the latest record and its tail in compaction results and requests", async () => {
  const { prepareNativeCompactionRequest, resolveModelProfile } = await import(eveModule("dist/src/execution/model-port/model-profile.js"));
  const old = signedSummary("old");
  const summary = signedSummary("latest");
  const prior = { role: "user", kind: "user", content: "Summarized" };
  const tail = { role: "user", kind: "user", content: "Still needed" };
  const reply = { role: "assistant", content: "Reply" };
  const mixed = { role: "assistant", content: [{ type: "text", text: "Earlier" }, ...summary.content] };
  for (const family of ["sonnet", "haiku", "opus"]) {
    const profile = resolveModelProfile(`anthropic/claude-${family}-5.5`);
    const result = prepareNativeCompactionRequest(profile, { messages: [old, prior, mixed, tail] });
    assert.deepEqual(result.messages, [summary, tail]);
    assert.deepEqual(result.providerOptions.gateway.only, ["anthropic"]);
    assert.deepEqual(prepareNativeCompactionRequest(profile, { messages: [prior, summary] }).messages,
      [summary, { role: "user", content: "Continue." }]);
    const compacted = await profile.nativeCompaction.compact({
      history: [prior, old, prior, reply, tail],
      model: {}, requested: true,
      call: async ({ messages }) => {
        assert.deepEqual(messages, [old, prior, reply]);
        return { messages: [prior, mixed, reply] };
      },
    }, 0.9);
    assert.deepEqual(compacted, [summary, reply, tail]);
  }
});

test("Patch 9 (Anthropic): a missing or unsigned compaction reply still fails validation", async () => {
  const { anthropicNativeCompaction } = await import(eveModule("dist/src/execution/compaction/anthropic.js"));
  const reply = { role: "assistant", content: "Plain text" };
  const compact = (messages) => anthropicNativeCompaction.compact({
    history: [reply], model: {}, requested: true, call: async () => ({ messages }),
  }, 0.9);
  await assert.rejects(compact([reply]), /without a compaction block/);
  const unsigned = signedSummary("unsigned");
  delete unsigned.content[0].providerOptions.anthropic.signature;
  await assert.rejects(compact([reply, unsigned]), /unsigned compaction block/);
});

test("Patch 9 (other providers): preserve OpenAI prefixes and strip foreign compaction parts only", async () => {
  const { prepareNativeCompactionRequest, resolveModelProfile } = await import(eveModule("dist/src/execution/model-port/model-profile.js"));
  const prefix = { role: "user", kind: "user", content: "Keep" };
  const record = { role: "assistant", content: [{ type: "custom", kind: "openai.compaction" }] };
  const text = { type: "text", text: "Reply" };
  const mixed = { role: "assistant", content: [...signedSummary("summary").content, text] };
  const messages = [prefix, record, signedSummary("old"), mixed];
  const openai = resolveModelProfile("openai/gpt-5.4");
  assert.deepEqual(prepareNativeCompactionRequest(openai, { messages }), {
    messages: [prefix, record, { role: "user", content: "Continue." }, { role: "assistant", content: [text] }],
    providerOptions: { gateway: { only: ["openai"] } },
  });
  assert.deepEqual(await openai.nativeCompaction.compact({
    model: {}, history: [prefix], requested: true, call: async () => ({ messages: [prefix, record] }),
  }, 0.9), [prefix, record]);
  assert.deepEqual(prepareNativeCompactionRequest(resolveModelProfile("google/gemini-3-pro"), { messages }).messages,
    [prefix, { role: "assistant", content: [text] }]);
});
