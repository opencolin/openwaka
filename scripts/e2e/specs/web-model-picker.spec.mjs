import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "../harness.mjs";

const models = {
  "Workspace default": ["Gemini 4 Neon", "google/gemini-4-neon"],
  "Your personal default": ["Claude Opus 5.5", "anthropic/claude-opus-5.5"],
  "!fast": ["Gemini 3.8 Flash", "google/gemini-3.8-flash"],
  "!deep": ["GPT-6.3 Astra", "openai/gpt-6.3-astra"],
};

test("model settings survive reload and commands route only the requested Web reply", async t => {
  const user = await t.user("Models Admin");
  const team = await t.team(user, "Models Team");
  const calls = [];
  const gateway = createServer(async (req, res) => {
    if (req.url === "/v1/models/catalog") {
      const ids = ["anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5", ...Object.values(models).map(([, id]) => id)];
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        models: ids.map(slug => {
          const [provider, providerModelId] = slug.split("/");
          return { slug, providers: [{ provider, providerModelId, contextWindowTokens: 200_000 }] };
        }), providerAliases: {},
      }));
      return;
    }
    if (req.method !== "POST" || !req.url?.endsWith("/language-model")) return res.writeHead(404).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { prompt } = JSON.parse(Buffer.concat(chunks).toString());
    const latest = JSON.stringify(prompt.findLast(message => message.role === "user"));
    const marker = latest.match(/#e2e (fast|deep|plain)/)?.[1] ?? "intro";
    calls.push({ marker, model: req.headers["ai-language-model-id"] });
    const parts = [
      { type: "text-start", id: "r" }, { type: "text-delta", id: "r", delta: "Received " + marker },
      { type: "text-end", id: "r" }, { type: "finish", finishReason: { unified: "stop" },
        usage: { inputTokens: { total: 10, noCache: 10 }, outputTokens: { total: 5, text: 5 } } },
    ];
    res.writeHead(200, { "content-type": "text/event-stream" }).end(parts.map(part => `data: ${JSON.stringify(part)}\n\n`).join(""));
  }).listen(0, "127.0.0.1");
  await once(gateway, "listening");
  let web;
  try {
    const { PORT, BETTER_AUTH_URL, WAKA_NEXT_DIST_DIR, ...stackEnv } = t.stack.env;
    web = await t.stack.startWeb("web-model-picker", {
      ...stackEnv, WAKA_E2E_GATEWAY_ORIGIN: `http://127.0.0.1:${gateway.address().port}`,
      // Other offline suites can leave a one-model catalog in Eve's five-minute build cache.
      // Deliberately reverse the command defaults so the request headers prove the saved overrides won.
      WAKA_MODEL: models["Your personal default"][1], WAKA_MODEL_CONTEXT_TOKENS: "200000",
      WAKA_MODEL_FAST: models["!deep"][1], WAKA_MODEL_FAST_CONTEXT_TOKENS: "200000",
      WAKA_MODEL_DEEP: models["!fast"][1], WAKA_MODEL_DEEP_CONTEXT_TOKENS: "200000",
      WAKA_MODEL_BASE_URL: "", AI_GATEWAY_API_KEY: "test-gateway-key",
    }, { cleanEnv: true });
    const page = await t.page(user);
    await page.goto(web.url + "/settings");
    const picker = name => page.getByRole("combobox", { name, exact: true });
    for (const [name, [model]] of Object.entries(models)) {
      await picker(name).click({ timeout: 60_000 });
      const [saved] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith(`/api/orgs/${team.id}/model-settings`) && r.request().method() === "PATCH"),
        page.getByRole("option", { name: model, exact: true }).click({ timeout: 10_000 }),
      ]);
      t.assert.equal(saved.status(), 200);
      await page.getByRole("listbox").waitFor({ state: "hidden" });
      await picker(name).filter({ hasText: model }).waitFor();
    }
    await page.reload();
    for (const [name, [model]] of Object.entries(models)) await picker(name).filter({ hasText: model }).waitFor();
    await t.screenshot(page, "settings", { caption: "Saved personal, workspace and per-reply models after reloading Settings." });
    const member = await t.member(user, team, "Models Member");
    const memberPage = await t.page(member);
    await memberPage.goto(web.url + "/settings");
    const section = memberPage.getByRole("region", { name: "Model", exact: true });
    await section.getByRole("combobox", { name: "Your personal default" }).waitFor();
    t.assert.equal(await section.getByRole("combobox").count(), 1);
    for (const key of ["Workspace default", "!fast", "!deep"]) await section.getByText(models[key][0], { exact: true }).waitFor();
    await t.screenshot(memberPage, "member-settings", { caption: "Members see the workspace and command models and can edit only their own choice." });
    t.assert.deepEqual(memberPage.errors, []);
    await page.goto(web.url + "/chat");
    const input = page.getByRole("textbox", { name: "Message Waka" });
    const replies = page.locator(".is-assistant");
    await replies.filter({ hasText: "Received intro" }).waitFor({ timeout: 60_000 });
    await input.fill("!");
    const menu = page.getByRole("listbox", { name: "Reply model" });
    await menu.getByText("Gemini 3.8 Flash").waitFor();
    await menu.getByText("GPT-6.3 Astra").waitFor();
    await t.screenshot(page, "menu", { caption: "The command menu shows the two models chosen by the admin." });
    await input.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await input.fill("");
    await input.fill("!");
    await menu.waitFor();
    await input.press("ArrowUp");
    await input.press("Enter");
    t.assert.equal(await input.inputValue(), "!deep ");
    for (const marker of ["fast", "deep", "plain"]) {
      if (marker === "plain") await input.fill("#e2e plain");
      else {
        await input.fill("#e2e " + marker + " !");
        await menu.waitFor();
        if (marker === "fast") {
          await input.press("ArrowDown");
          await input.press("Tab");
        } else await menu.getByText("!deep").click();
        t.assert.equal(await input.inputValue(), `#e2e ${marker} !${marker} `);
        await page.locator(`[data-slot="composer-skill-mirror"] [data-model-command="${marker}"]`).waitFor();
        if (marker === "fast") await t.screenshot(page, "composer", { caption: "A command can follow the request in the composer." });
      }
      await input.press("Enter");
      await replies.filter({ hasText: "Received " + marker }).waitFor({ timeout: 60_000 });
      if (marker !== "plain") await page.locator(`.is-user [data-model-command="${marker}"]`).waitFor();
    }
    t.assert.deepEqual(calls.filter(c => c.marker !== "intro"), [
      { marker: "fast", model: models["!fast"][1] }, { marker: "deep", model: models["!deep"][1] },
      { marker: "plain", model: models["Your personal default"][1] },
    ]);
    await t.screenshot(page, "messages", { caption: "The next ordinary reply uses the personal model again." });
    await page.goto(web.url + "/settings");
    for (const [name, [model]] of Object.entries(models)) await picker(name).filter({ hasText: model }).waitFor();
    t.assert.deepEqual(page.errors, []);
  } finally {
    await web?.stop();
    gateway.closeAllConnections();
    await new Promise(resolve => gateway.close(resolve));
  }
}, { timeout: 240_000 });
