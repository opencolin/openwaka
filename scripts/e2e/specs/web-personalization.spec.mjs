import { once } from "node:events";
import { createServer } from "node:http";

import { visitorPage } from "../analytics-page.mjs";
import { test } from "../harness.mjs";

test("workspace preferences persist for the team and Brand kit opens a draft in chat", async t => {
  const model = "anthropic/claude-sonnet-5.5";
  const prompts = [];
  const gateway = createServer(async (req, res) => {
    if (req.url === "/v1/models/catalog") {
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        models: [{ slug: model, providers: [{ provider: "anthropic", providerModelId: "claude-sonnet-5.5", contextWindowTokens: 200_000 }] }],
        providerAliases: {},
      }));
    }
    if (req.method !== "POST" || !req.url?.endsWith("/language-model")) return res.writeHead(404).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { prompt } = JSON.parse(Buffer.concat(chunks).toString());
    const text = JSON.stringify(prompt);
    prompts.push(text);
    const called = text.includes("reset-style");
    const reset = text.includes("#e2e reset style") && !called;
    const parts = reset ? [{
      type: "tool-call", toolCallId: "reset-style", toolName: "update_workspace_instructions",
      input: JSON.stringify({ personality: "standard", language: "en" }),
    }] : [
      { type: "text-start", id: "r" },
      { type: "text-delta", id: "r", delta: called ? "Style updated." : "How can I help your team?" },
      { type: "text-end", id: "r" },
    ];
    parts.push({ type: "finish", finishReason: { unified: reset ? "tool-calls" : "stop" },
      usage: { inputTokens: { total: 10, noCache: 10 }, outputTokens: { total: 5, text: 5 } } });
    res.writeHead(200, { "content-type": "text/event-stream" }).end(parts.map(part => `data: ${JSON.stringify(part)}\n\n`).join(""));
  }).listen(0, "127.0.0.1");
  await once(gateway, "listening");
  let web;
  try {
    const { PORT, BETTER_AUTH_URL, WAKA_NEXT_DIST_DIR, ...stackEnv } = t.stack.env;
    web = await t.stack.startWeb("personalization", {
      ...stackEnv, WAKA_E2E_GATEWAY_ORIGIN: `http://127.0.0.1:${gateway.address().port}`,
      WAKA_MODEL: model, WAKA_MODEL_CONTEXT_TOKENS: "200000", AI_GATEWAY_API_KEY: "test-gateway-key",
    }, { cleanEnv: true });
    await checkSettings(t, web.url, prompts);
  } finally {
    await web?.stop();
    gateway.closeAllConnections();
    await new Promise(resolve => gateway.close(resolve));
  }
}, { timeout: 180_000 });

async function checkSettings(t, origin, prompts) {
  const admin = await t.user("Team Admin");
  const other = await t.team(admin, "Second team");
  const team = await t.team(admin, "Northwind");
  const page = await visitorPage(t, admin);
  const panel = p => p.getByRole("region", { name: "Waka", exact: true });
  const style = p => panel(p).getByRole("combobox", { name: "Communication style" });
  const instructions = p => panel(p).getByRole("textbox", { name: "Workspace instructions" });
  const save = p => panel(p).getByRole("button", { name: "Save", exact: true });
  const setup = panel(page).getByRole("link", { name: "Set up in chat →" });
  const text = "Use “partners” for customers.\n\nLead with three highlights.";
  const update = async action => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/api/auth/organization/update") && r.request().method() === "POST"),
      action(),
    ]);
    t.assert.equal(response.status(), 200);
  };

  await page.goto(origin + "/team");
  await style(page).filter({ hasText: "Standard" }).waitFor({ timeout: 60_000 });
  await panel(page).getByText("0 / 4,000").waitFor();
  await panel(page).getByText("Brand kit", { exact: true }).waitFor();
  await setup.waitFor();
  t.assert.ok(await save(page).isDisabled());
  await style(page).click();
  await update(() => page.getByRole("option", { name: "Warm", exact: true }).click());
  await style(page).filter({ hasText: "Warm" }).waitFor();

  await instructions(page).fill("📋".repeat(4001));
  await panel(page).getByText("4,001 / 4,000").waitFor();
  t.assert.ok(await save(page).isDisabled());
  await instructions(page).fill(text);
  await instructions(page).blur();
  const row = () => t.query('select personality, "workspaceInstructions" from organization where id = $1', [team.id]);
  t.assert.deepEqual(await row(), [{ personality: "warm", workspaceInstructions: null }]);
  await update(() => save(page).click());
  await page.reload();
  await style(page).filter({ hasText: "Warm" }).waitFor();
  t.assert.equal(await instructions(page).inputValue(), text);
  t.assert.deepEqual(await row(), [{ personality: "warm", workspaceInstructions: text }]);
  await t.screenshot(page, "admin", { locator: panel(page), caption: "The team’s tone and paragraph breaks after saving and reloading." });

  const member = await t.member(admin, team, "Team Member");
  const readOnly = await t.page(member);
  await readOnly.goto(origin + "/team");
  await style(readOnly).filter({ hasText: "Warm" }).waitFor();
  t.assert.ok(await style(readOnly).isDisabled());
  t.assert.ok(await instructions(readOnly).isDisabled());
  t.assert.equal(await instructions(readOnly).inputValue(), text);
  t.assert.equal(await save(readOnly).count(), 0);
  await t.screenshot(readOnly, "member", { locator: panel(readOnly), caption: "Members can read shared preferences and start brand setup." });

  await t.api(admin, "/api/auth/update-user", { method: "POST", body: { locale: "zh" } });
  const zh = await t.page(admin, { locale: "zh", viewport: { width: 390, height: 844 } });
  await zh.goto(origin + "/team");
  await zh.getByRole("combobox", { name: "沟通风格" }).filter({ hasText: "亲切" }).waitFor();
  await zh.getByRole("link", { name: "在聊天中设置 →" }).waitFor();
  t.assert.ok(await zh.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await t.screenshot(zh, "mobile-zh", { caption: "Team settings and the brand setup link on a narrow screen." });

  await t.api(admin, "/api/auth/update-user", { method: "POST", body: { locale: "en" } });
  await instructions(page).fill("Unsaved draft for this team");
  const starter = new URL(await setup.getAttribute("href"), t.base).searchParams.get("prompt");
  t.assert.match(starter, /^\/brand-kit .*\/team\/brand\/DESIGN\.md/);
  await setup.click();
  await page.waitForURL(url => url.pathname === "/chat");
  const composer = page.getByRole("textbox", { name: "Message Waka" });
  await page.locator(".is-assistant").filter({ hasText: "How can I help your team?" }).waitFor({ timeout: 60_000 });
  t.assert.match(prompts[0], /partners/);
  t.assert.match(prompts[0], /warm, friendly/);
  t.assert.match(prompts[0], /team\/brand\/DESIGN.md/);
  t.assert.equal(await composer.inputValue(), starter);
  await t.screenshot(page, "brand-kit", { caption: "The brand setup request is ready to edit before sending." });

  const events = () => t.posthog.events.filter(e => e.properties.org_id === team.id);
  await t.waitFor(() => events().some(e => e.event === "waka_skill_selected" && e.properties.origin === "team_settings"),
    { message: "Brand kit selected from Team settings" });
  const saves = events().filter(e => e.event === "waka_preference_changed" && e.properties.scope === "team");
  t.assert.deepEqual(saves.map(e => e.properties.setting_class).sort(), ["personality", "workspaceInstructions"]);
  t.assert.doesNotMatch(JSON.stringify(saves), /partners|warm/);
  await composer.fill("#e2e reset style");
  await composer.press("Enter");
  const approval = page.locator(".is-assistant").filter({ hasText: "Warm → Standard" });
  const approve = approval.getByRole("button", { name: "Approve", exact: true });
  await approve.waitFor();
  t.assert.equal((await row())[0].personality, "warm");
  await t.screenshot(page, "approval", { caption: "The chat card shows the change before the admin confirms." });
  await approve.click();
  await page.locator(".is-assistant").filter({ hasText: "Style updated." }).waitFor();
  t.assert.deepEqual(await row(), [{ personality: null, workspaceInstructions: text }]);
  const switcher = page.getByRole("button", { name: "Current team" });
  await switcher.click();
  await page.getByTestId("org-switcher-list").getByText(other.name, { exact: true }).click();
  await switcher.filter({ hasText: other.name }).waitFor();
  await page.goBack();
  await style(page).filter({ hasText: "Standard" }).waitFor();
  t.assert.equal(await instructions(page).inputValue(), "");
  t.assert.deepEqual([...page.errors, ...readOnly.errors, ...zh.errors], []);
}
