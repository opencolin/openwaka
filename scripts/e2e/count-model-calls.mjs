// Preload for scripts/e2e/whatsapp-eve.mjs (node --import). Appends one JSON line to $WAKA_E2E_MODEL_LOG for every
// AI Gateway language-model request this process makes, with the cost the gateway reports in its response, so the
// e2e can assert how many model calls a webhook caused. Test-only: never loaded by the app.
import { appendFileSync } from "node:fs";

const log = process.env.WAKA_E2E_MODEL_LOG;
const original = globalThis.fetch;

if (log && original) {
  globalThis.fetch = async function countedFetch(input, init) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const gateway = url.startsWith("https://ai-gateway.vercel.sh/");
    const model = gateway && url.endsWith("/language-model");
    const fake = process.env.WAKA_E2E_FAKE_MODEL === "1";
    if (fake && url === "https://ai-gateway.vercel.sh/v1/models/catalog") {
      const slug = process.env.WAKA_MODEL;
      const [provider, ...modelId] = slug.split("/");
      return Response.json({
        models: [{ slug, providers: [{ provider, providerModelId: modelId.join("/"), contextWindowTokens: 200_000 }] }],
        providerAliases: {},
      });
    }
    if (fake && gateway && !model) return new Response("Unexpected AI Gateway endpoint", { status: 404 });
    const response = fake && model ? fakeModelResponse(JSON.parse(init.body)) : await original(input, init);
    if (model) {
      const at = new Date().toISOString();
      response.clone().text().then(
        (body) => {
          const costs = [...body.matchAll(/"(?:total_)?cost"\s*:\s*"?([0-9.]+)/g)].map((m) => Number(m[1]));
          const tools = body.split("\n").filter((line) => line.startsWith("data: {"))
            .map((line) => JSON.parse(line.slice(6))).filter((part) => part.type === "tool-call");
          const tool = tools[0];
          const request = JSON.parse(init.body);
          const memoryRoles = request.prompt.filter((message) => JSON.stringify(message.content).includes("# Persistent memories for personal")).map((m) => m.role);
          const memoryTools = (request.tools ?? []).map((item) => item.name).filter((name) => name?.endsWith("_memory"));
          const loadedSkill = tool?.toolName === "eve__skill" ? JSON.parse(tool.input).name : undefined;
          const modelId = fake ? new Headers(init.headers).get("ai-language-model-id") : undefined;
          appendFileSync(log, JSON.stringify({ at, pid: process.pid, status: response.status, modelId, loadedSkill, calledTools: tools.map(t => t.toolName), memoryRoles, memoryTools, costUsd: costs.at(-1) ?? null }) + "\n");
        },
        () => appendFileSync(log, JSON.stringify({ at, pid: process.pid, status: response.status, costUsd: null }) + "\n"),
      );
    }
    return response;
  };
}

function fakeModelResponse({ prompt }) {
  const userIndex = prompt.findLastIndex((message) => message.role === "user");
  // Eve can coalesce consecutive deliveries as separate user messages in the same turn.
  let first = userIndex;
  while (prompt[first - 1]?.role === "user") first--;
  const text = prompt.slice(first, userIndex + 1).flatMap(message => message.content)
    .filter(part => part.type === "text").map(part => part.text).join("\n");
  const calls = prompt.slice(userIndex + 1).flatMap((message) => message.content)
    .filter((part) => part.type === "tool-call");
  const step = (type, extra) => ({ type, ...extra });
  let chunks;
  let reason = "stop";
  let inputTokens = 10;
  if (text.includes('First load the "skill-creator" skill with eve__skill') && !calls.length) {
    chunks = [step("tool-call", { toolCallId: "load-creator", toolName: "eve__skill", input: JSON.stringify({ name: "skill-creator" }) })];
    reason = "tool-calls";
  } else if (text.includes('First load the "skill-creator" skill with eve__skill') &&
      JSON.stringify(prompt.slice(userIndex + 1)).includes("/team/skills/")) {
    chunks = [step("text-start", { id: "path" }), step("text-delta", { id: "path", delta: "/team/skills/<name>/SKILL.md" }), step("text-end", { id: "path" })];
  } else if (text.includes("#e2e hosted-search") && !calls.length) {
    const hosted = { toolName: "web_search", toolCallId: "hosted-search", providerExecuted: true };
    chunks = [
      step("tool-call", { ...hosted, input: JSON.stringify({ objective: "Find the example catalog" }) }),
      step("tool-result", { ...hosted, result: { searchId: "mock-search", results: [
        { url: "https://catalog.example/items?token=e2e-private", title: "Example catalog", excerpt: "Catalog of examples." },
      ] } }),
      step("tool-call", { toolCallId: "load-after-search", toolName: "eve__skill", input: JSON.stringify({ name: "skill-creator" }) }),
    ];
    reason = "tool-calls";
    inputTokens = 108_755; // Gateway reports usage across the in-generation search loop.
  } else if (text.includes("#e2e delete-doc ") && !calls.length) {
    const docId = text.match(/#e2e delete-doc ([\da-f-]+)/)?.[1];
    chunks = [step("tool-call", { toolCallId: "delete-doc", toolName: "delete_doc", input: JSON.stringify({ docId }) })];
    reason = "tool-calls";
  } else if (text.includes("#e2e send-file") && calls.length < 2) {
    const name = calls.length === 0 ? "write_file" : "send_file";
    const input = name === "write_file"
      ? { filePath: "outputs/report.txt", content: "Private e2e report." }
      : { path: "outputs/report.txt" };
    chunks = [step("tool-call", { toolCallId: "call-" + name, toolName: name, input: JSON.stringify(input) })];
    reason = "tool-calls";
  } else {
    // Eve can fold messages that arrive together into one turn: answer every marker.
    let reply = text.match(/PONG-[A-Z]+/g)?.join("\n") ?? "File sent.";
    if (text.includes("The test email is ")) reply = "Got it.";
    if (text.includes("what was that email just now?")) {
      const earlierUserText = prompt.slice(0, userIndex).filter(message => message.role === "user")
        .flatMap(message => message.content).map(part => part.text ?? "").join("\n");
      reply = earlierUserText.match(/henry\+[\w-]+@example\.test/)?.[0] ?? "I don't have the address.";
    }
    chunks = [step("text-start", { id: "reply" }), step("text-delta", { id: "reply", delta: reply }), step("text-end", { id: "reply" })];
  }
  chunks.push({
    type: "finish",
    finishReason: { unified: reason, raw: reason },
    usage: { inputTokens: { total: inputTokens, noCache: inputTokens }, outputTokens: { total: 5, text: 5 } },
  });
  return new Response(chunks.map((chunk) => "data: " + JSON.stringify(chunk) + "\n\n").join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}
