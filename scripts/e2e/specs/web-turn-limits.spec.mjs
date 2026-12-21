import { createServer } from "node:http";
import { once } from "node:events";

import { test } from "../harness.mjs";

const modelId = "anthropic/claude-sonnet-5.5";
const INTRO = "Hi, I'm Waka, your team's AI coworker.";
const PROMPT = "Waka paused this conversation as a safety check";

const sse = (part) => `data: ${JSON.stringify(part)}\n\n`;

/** The latest user text in an AI Gateway language-model request. */
function lastUserText(prompt) {
  const user = prompt.filter((message) => message.role === "user").at(-1);
  const content = Array.isArray(user?.content) ? user.content : [{ type: "text", text: String(user?.content ?? "") }];
  return content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
}

/**
 * A fake AI Gateway. `plan(said, prompt)` returns { tool, cost, delayMs } for a tool call, or { text, cost }
 * for the reply. Every language-model request is recorded with the member text it answers.
 */
async function startGateway(plan) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const json = (body) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/v1/models/catalog") {
      return json({ models: [{ slug: modelId, providers: [{ provider: "anthropic", providerModelId: "claude-sonnet-5.5", contextWindowTokens: 200_000 }] }], providerAliases: {} });
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.method !== "POST" || !req.url.endsWith("/language-model")) return res.writeHead(404).end();
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const said = lastUserText(body.prompt);
    requests.push(said);
    const step = said.includes("opened web chat") ? { text: INTRO, cost: "0.000080" } : plan(said, JSON.stringify(body.prompt));
    if (step.delayMs) await new Promise((resolve) => setTimeout(resolve, step.delayMs));
    const usage = { inputTokens: { total: 10, noCache: 10 }, outputTokens: { total: 5, text: 5 } };
    const parts = step.tool
      ? [{ type: "tool-call", toolCallId: step.tool, toolName: step.name ?? "manual", input: JSON.stringify(step.input ?? { action: "list" }) }]
      : [{ type: "text-start", id: "r" }, { type: "text-delta", id: "r", delta: step.text }, { type: "text-end", id: "r" }];
    parts.push({ type: "finish", finishReason: { unified: step.tool ? "tool-calls" : "stop" }, providerMetadata: { gateway: { cost: step.cost } }, usage });
    res.writeHead(200, { "content-type": "text/event-stream" }).end(parts.map(sse).join(""));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    requests,
    calls: (text) => requests.filter((said) => said === text).length,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function startTurnLimitWeb(t, gateway, limits) {
  const { PORT, BETTER_AUTH_URL, WAKA_NEXT_DIST_DIR, ...stackEnv } = t.stack.env;
  return t.stack.startWeb("web-turn-limits", {
    ...stackEnv,
    WAKA_E2E_GATEWAY_ORIGIN: gateway.origin,
    WAKA_MODEL: modelId,
    AI_GATEWAY_API_KEY: "test-gateway-key",
    WAKA_E2E_BASE_SANDBOX: "1",
    // Keep the session-wide limit out of the way: only the turn limits may ask.
    WAKA_SESSION_USD_LIMIT: "100",
    RESEND_API_KEY: "",
    ...limits,
  }, { cleanEnv: true });
}

async function openChat(t, web, owner) {
  const page = await t.page(owner, { viewport: { width: 1280, height: 900 } });
  await page.goto(web.url + "/chat");
  const replies = page.locator(".is-assistant");
  await replies.filter({ hasText: INTRO }).waitFor({ timeout: 90_000 });
  const send = async (text) => {
    await page.getByRole("textbox", { name: "Message Waka" }).fill(text);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };
  return { page, replies, send };
}

test("a turn pauses once it spends its own limit, continues on Approve, and the next turn starts a fresh count", async (t) => {
  const owner = await t.user("Turn Spend Owner");
  await t.team(owner, "Turn Spend");
  const task = "#e2e costly loop";
  const followUp = "#e2e one more question";
  // Three US$0.40 tool steps, then the reply: the check before the fourth call sees US$1.20 spent in this turn.
  const gateway = await startGateway((said, prompt) => {
    if (said === task) {
      for (const id of ["loop-1", "loop-2", "loop-3"]) if (!prompt.includes(id)) return { tool: id, cost: "0.40" };
      return { text: "Loop finished.", cost: "0.40" };
    }
    return { text: "Fresh turn answered.", cost: "0.40" };
  });
  let web;
  try {
    web = await startTurnLimitWeb(t, gateway, { WAKA_TURN_USD_LIMIT: "1", WAKA_TURN_MINUTES_LIMIT: "0" });
    const { page, replies, send } = await openChat(t, web, owner);
    await send(task);
    const prompt = replies.filter({ hasText: PROMPT });
    await prompt.getByRole("button", { name: "Approve", exact: true }).waitFor({ timeout: 60_000 });
    t.assert.equal(gateway.calls(task), 3, "the turn pauses before its fourth model call");
    await t.screenshot(page, "turn-spend-paused", { caption: "With a custom US$1 limit, Waka pauses after three US$0.40 steps." });

    await prompt.getByRole("button", { name: "Approve", exact: true }).click();
    await replies.filter({ hasText: "Loop finished." }).waitFor({ timeout: 30_000 });
    t.assert.equal(gateway.calls(task), 4);

    // The session has now spent US$1.60, but the new turn has spent nothing yet.
    await send(followUp);
    await replies.filter({ hasText: "Fresh turn answered." }).waitFor({ timeout: 30_000 });
    t.assert.equal(await replies.filter({ hasText: PROMPT }).count(), 1, "a new turn does not inherit the earlier turn's spend");
    await t.screenshot(page, "turn-spend-approved", { caption: "Approving finishes the task. The next message starts a fresh per-turn count." });
    t.assert.deepEqual(page.errors, []);
  } finally {
    await web?.stop();
    await gateway.stop();
  }
}, { timeout: 300_000 });

test("a scheduled turn at its usage limit fails with one notice and no continuation prompt", async (t) => {
  const owner = await t.user("Scheduled Limit Owner");
  const team = await t.team(owner, "Scheduled Limit");
  const instruction = "#e2e costly scheduled check";
  const gateway = await startGateway((said, prompt) => said.includes(instruction) && !prompt.includes("limit-step")
    ? { tool: "limit-step", name: "list_docs", input: {}, cost: "1.20" } : { text: "Unexpected continuation.", cost: "0.001" });
  let web;
  try {
    web = await startTurnLimitWeb(t, gateway, { WAKA_TURN_USD_LIMIT: "1" });
    const path = `/api/orgs/${team.id}/reminders`;
    const { reminder } = await t.api(owner, path, {
      method: "POST",
      body: { title: "Digest", instruction, schedule: { kind: "interval", everyMinutes: 60 }, platform: "web" },
    });
    await t.api(owner, `${path}/${reminder.id}/run`, { method: "POST" });
    const tick = await fetch(web.url + "/eve/v1/dev/schedules/reminders", { method: "POST" });
    t.assert.equal(tick.status, 200, await tick.text());
    const messages = await t.waitFor(async () => {
      const { messages } = await t.api(owner, "/eve/v1/web");
      return messages.length > 0 && messages;
    }, { timeout: 60_000, message: "scheduled limit notice" });
    t.assert.equal(messages.length, 1);
    t.assert.match(messages[0].parts[0].text, /Digest.*usage limit.*smaller steps.*admin/);
    const run = (await t.api(owner, path)).items.find(item => item.id === reminder.id).runs[0];
    t.assert.equal(run.status, "failed");
    t.assert.equal(run.reason, "turn_limit_reached");
    t.assert.equal(gateway.requests.filter(said => said.includes(instruction)).length, 1);
  } finally {
    await web?.stop();
    await gateway.stop();
  }
}, { timeout: 180_000 });

test("a turn that works past its time limit pauses, and an approval restarts the clock", async (t) => {
  const owner = await t.user("Turn Time Owner");
  const team = await t.team(owner, "Turn Time");
  await t.query('UPDATE organization SET "replyLanguage" = $1 WHERE id = $2', ["zh", team.id]);
  const task = "#e2e slow work";
  // The first model call takes 8 seconds against a 6-second limit. After the approval, two quick steps finish the turn.
  const gateway = await startGateway((said, prompt) => {
    if (said !== task) return { text: "Unexpected message.", cost: "0.0001" };
    if (!prompt.includes("slow-1")) return { tool: "slow-1", cost: "0.0001", delayMs: 8_000 };
    if (!prompt.includes("quick-2")) return { tool: "quick-2", cost: "0.0001" };
    return { text: "Slow work finished.", cost: "0.0001" };
  });
  let web;
  try {
    web = await startTurnLimitWeb(t, gateway, { WAKA_TURN_USD_LIMIT: "0", WAKA_TURN_MINUTES_LIMIT: "0.1" });
    const { page, replies, send } = await openChat(t, web, owner);
    await send(task);
    const prompt = replies.filter({ hasText: "当前会话" });
    await prompt.getByRole("button", { name: "批准", exact: true }).waitFor({ timeout: 60_000 });
    t.assert.equal(gateway.calls(task), 1, "the turn pauses before its second model call");
    await t.screenshot(page, "turn-time-paused", { caption: "A turn that has worked past its time limit pauses for the member to continue or stop." });

    await page.reload();
    await prompt.getByRole("button", { name: "停止", exact: true }).waitFor();
    await prompt.getByRole("button", { name: "批准", exact: true }).click();
    await replies.filter({ hasText: "Slow work finished." }).waitFor({ timeout: 30_000 });
    t.assert.equal(gateway.calls(task), 3);
    await prompt.getByText("已批准", { exact: true }).waitFor();
    await t.screenshot(page, "turn-time-approved", { caption: "The Chinese approval survives a page reload and the task finishes after the member approves." });
    t.assert.equal(await replies.filter({ hasText: "当前会话" }).count(), 1, "the approval restarts the turn's clock");
    t.assert.deepEqual(page.errors, []);
  } finally {
    await web?.stop();
    await gateway.stop();
  }
}, { timeout: 300_000 });

test("the default limits let costly turns finish even above US$20 in the session", async (t) => {
  const owner = await t.user("Research Owner");
  await t.team(owner, "Research");
  const task = "#e2e research";
  const followUp = "#e2e extended research";
  const gateway = await startGateway((said, prompt) => {
    if (said === task) {
      if (!prompt.includes("research-1")) return { tool: "research-1", cost: "1.70" };
      return { text: "Research complete.", cost: "1.70" };
    }
    if (!prompt.includes("research-2")) return { tool: "research-2", cost: "16.60" };
    return { text: "Extended research complete.", cost: "0.10" };
  });
  let web;
  try {
    web = await startTurnLimitWeb(t, gateway, { WAKA_SESSION_USD_LIMIT: "", WAKA_TURN_USD_LIMIT: "", WAKA_TURN_MINUTES_LIMIT: "" });
    const { page, replies, send } = await openChat(t, web, owner);
    await send(task);
    await replies.filter({ hasText: "Research complete." }).waitFor({ timeout: 60_000 });
    t.assert.equal(gateway.calls(task), 2);
    await send(followUp);
    await replies.filter({ hasText: "Extended research complete." }).waitFor({ timeout: 60_000 });
    t.assert.equal(gateway.calls(followUp), 2);
    t.assert.equal(await page.locator('[data-slot="chat-approval-card"]').count(), 0);
    await t.screenshot(page, "session-no-spend-pause", { caption: "A US$3.40 request and a follow-up taking the total over US$20 both finish with the default settings." });
    t.assert.deepEqual(page.errors, []);
  } finally {
    await web?.stop();
    await gateway.stop();
  }
}, { timeout: 300_000 });
