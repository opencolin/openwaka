import { existsSync, readdirSync, readFileSync } from "node:fs";

import { visitorPage } from "../analytics-page.mjs";
import { test } from "../harness.mjs";

// Skill solution articles are added over time, one skills/<slug>/solution.md each; count them rather than hard-code it.
const skillsDir = new URL("../../../skills/", import.meta.url);
const skillSolutions = readdirSync(skillsDir).filter((slug) => existsSync(new URL(`${slug}/solution.md`, skillsDir))).length;
// The product documentation lists its public, shipped articles, in every Docs language (DOCS_LOCALES).
const manualDir = new URL("../../../knowledge/manual/", import.meta.url);
const publishedDocs = readdirSync(manualDir).filter((file) => {
  const text = readFileSync(new URL(file, manualDir), "utf8");
  return file.endsWith(".md") && /^visibility: public$/m.test(text) && /^status: shipped$/m.test(text);
}).length;

test("web: public pages expose canonical URLs, language alternates and a public-only sitemap", async (t) => {
  const page = await t.page(null);
  const origin = new URL(t.base).origin;
  const pages = [["en", "/", origin], ["zh", "/zh", `${origin}/zh`], ["pt-BR", "/pt-br", `${origin}/pt-br`]];
  for (const [locale, path, url] of pages) {
    const response = await page.goto(path);
    t.assert.equal(response.status(), 200);
    // The language is in the server HTML, not only set after hydration.
    t.assert.match(await response.text(), new RegExp(`<html lang="${locale === "zh" ? "zh-Hans" : locale}"`));
    t.assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), url);
    t.assert.equal(await page.locator('link[hreflang="en"]').getAttribute("href"), origin);
    t.assert.equal(await page.locator('link[hreflang="zh-Hans"]').getAttribute("href"), `${origin}/zh`);
    t.assert.equal(await page.locator('link[hreflang="pt-BR"]').getAttribute("href"), `${origin}/pt-br`);
    t.assert.equal(await page.locator('link[hreflang="x-default"]').getAttribute("href"), origin);
    t.assert.equal(await page.locator('meta[property="og:locale"]').getAttribute("content"), { en: "en_US", zh: "zh_CN", "pt-BR": "pt_BR" }[locale]);
    const image = `${origin}/og/${locale.toLowerCase()}/home.jpg`;
    t.assert.equal(await page.locator('meta[property="og:image"]').getAttribute("content"), image);
    t.assert.equal(await page.locator('meta[name="twitter:card"]').getAttribute("content"), "summary_large_image");
    t.assert.equal(await page.locator('meta[name="twitter:image"]').getAttribute("content"), image);
    t.assert.equal(await page.locator('meta[name="google-site-verification"]').getAttribute("content"), "e2e-google-verification");
    t.assert.ok((await page.locator('meta[name="description"]').getAttribute("content")).length <= 165, `${path} description fits a search snippet`);
    await t.screenshot(page, `seo-${locale}`, { caption: `Public page ${path} includes the deployment's canonical URL, language alternates and Google verification.` });
    const card = await page.goto(image);
    t.assert.equal(card.status(), 200);
    t.assert.equal(card.headers()["content-type"], "image/jpeg");
    const preview = page.locator("img");
    t.assert.deepEqual(await preview.evaluate(img => [img.naturalWidth, img.naturalHeight]), [1200, 630]);
    await t.screenshot(page, `share-${locale}`, { locator: preview, caption: `The ${locale} homepage image shared by Open Graph and X.` });
  }
  const sitemap = await page.request.get(`${t.base}/sitemap.xml`);
  t.assert.equal(sitemap.status(), 200);
  const xml = await sitemap.text();
  // Each language version of the homepage, the product page (it has no subpages), three solution pages, the playbook
  // library, pricing, partners, Slack, integrations, the skill solution articles, the privacy, terms, support and security pages, the Docs index and its published
  // articles.
  t.assert.equal((xml.match(/<loc>/g) ?? []).length, 4 * (1 + 1 + 3 + 1 + skillSolutions + 4 + 1 + 1 + 1 + 1 + 1 + publishedDocs));
  for (const prefix of ["", "/zh", "/pt-br", "/de"]) t.assert.ok(xml.includes(`<loc>${origin}${prefix}/slack</loc>`));
  t.assert.ok(xml.includes(`<loc>${origin}/docs</loc>`) && xml.includes(`<loc>${origin}/docs/link-whatsapp</loc>`), "the Docs are listed");
  t.assert.ok(xml.includes(`<loc>${origin}/zh/docs</loc>`) && xml.includes(`<loc>${origin}/pt-br/docs/link-whatsapp</loc>`), "the Docs are listed in every language");
  t.assert.ok(!xml.includes("unsupported-and-boundaries"), "no internal article");
  for (const path of ["", "/zh", "/pt-br", "/product", "/zh/product", "/pt-br/product", "/solutions/agencies", "/pt-br/solutions/ad-library-spy", "/solutions/amazon-category-report", "/privacy", "/zh/terms", "/pt-br/support", "/security", "/zh/security", "/pt-br/security", "/zh/playbooks", "/experts", "/zh/experts", "/pt-br/experts", "/de/experts"]) {
    t.assert.ok(xml.includes(`<loc>${origin}${path}</loc>`), path);
  }
  t.assert.ok(xml.includes(`<xhtml:link rel="alternate" hreflang="x-default" href="${origin}/product" />`));
  t.assert.ok(!xml.includes("/landing/") && !xml.includes("/integrations/") && !xml.includes("/product/"), "no redirecting addresses (old chat-app or task pages) in the sitemap");
  await page.goto("/product");
  t.assert.equal(await page.locator('meta[property="og:url"]').getAttribute("content"), `${origin}/product`);
  t.assert.equal(await page.locator('meta[property="og:image"]').getAttribute("content"), `${origin}/og/en/product.jpg`);
  const legacyImage = await page.request.get(`${origin}/waka-og.png`);
  t.assert.equal(legacyImage.url(), `${origin}/og/en/home.jpg`);
  t.assert.equal(legacyImage.status(), 200);
  t.assert.ok(!/\/login|\/channels|\/bots/.test(xml));
  const robots = await page.request.get(`${t.base}/robots.txt`);
  t.assert.equal(robots.status(), 200);
  t.assert.ok((await robots.text()).includes(`Sitemap: ${origin}/sitemap.xml`));
  await page.goto("/login");
  t.assert.match(await page.locator('meta[name="robots"]').getAttribute("content"), /noindex/);
  t.assert.deepEqual(page.errors, []);
});

test("web: public pages never redirect by language; a bar offers the visitor's language and old addresses move for good", async (t) => {
  // A Chinese visitor (browser and saved choice) still gets English at an English address, the same HTML a crawler gets.
  const page = await t.page(null, { locale: "zh" });
  const response = await page.goto("/product");
  t.assert.equal(response.status(), 200);
  t.assert.equal(response.request().redirectedFrom(), null, "no redirect by language");
  await page.getByRole("heading", { level: 1, name: "One AI coworker for the whole team." }).waitFor({ timeout: 60_000 });
  const bar = page.getByRole("complementary", { name: "这个页面有简体中文版。" });
  const action = bar.getByRole("link", { name: "切换到简体中文" });
  await action.waitFor({ timeout: 30_000 });
  t.assert.equal(await action.getAttribute("href"), "/zh/product");
  t.assert.equal(await bar.getAttribute("lang"), "zh-Hans");
  t.assert.equal(await bar.evaluate((el) => getComputedStyle(el).position), "fixed", "the bar overlays the page instead of pushing it down");
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    const header = await page.getByRole("banner").boundingBox();
    const prompt = await bar.boundingBox();
    t.assert.ok(prompt.y >= header.y + header.height, "the prompt leaves the navigation usable");
    t.assert.ok(prompt.x >= 0 && prompt.x + prompt.width <= width, "the prompt fits the viewport");
  }
  await t.screenshot(page, "language-bar-zh", { caption: "The Chinese suggestion leaves the product navigation available." });
  await bar.getByRole("button", { name: "关闭" }).click();
  await bar.waitFor({ state: "hidden" });
  await page.reload();
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  t.assert.equal(await bar.count(), 0, "a dismissed suggestion stays dismissed");

  // Following the bar opens the Chinese address and saves the choice for sign-in and the workbench.
  const follower = await t.page(null, { locale: "zh" });
  await follower.goto("/");
  await follower.getByRole("link", { name: "切换到简体中文" }).click({ timeout: 30_000 });
  await follower.getByRole("heading", { level: 1, name: /介绍一下，\s*新同事 Waka。/ }).waitFor({ timeout: 60_000 });
  t.assert.equal(new URL(follower.url()).pathname, "/zh");
  t.assert.equal(await follower.evaluate(() => localStorage.getItem("waka_locale_preference")), "zh");
  await t.screenshot(follower, "language-bar-followed", { caption: "点「切换到简体中文」后打开 /zh，提示条不再出现。" });

  // A visitor already on their language sees no bar.
  const english = await t.page(null, { locale: "en" });
  await english.goto("/");
  await english.getByRole("heading", { level: 1 }).waitFor({ timeout: 60_000 });
  await english.waitForTimeout(1500);
  t.assert.equal(await english.getByRole("link", { name: /^(Ver em português|切换到简体中文)$/ }).count(), 0, "no bar in the visitor's own language");

  // The old per-language addresses and the spare forms of the new ones redirect permanently, keeping campaign parameters.
  // Slack has a dedicated page. Other chat apps lead to the localized homepage demo.
  for (const [from, to] of [
    ["/landing/en", "/"], ["/landing/zh", "/zh"], ["/landing/pt-BR?utm_source=e2e", "/pt-br?utm_source=e2e"],
    ["/landing/zh/integrations/whatsapp", "/zh"], ["/en", "/"], ["/en/integrations/whatsapp", "/integrations/whatsapp"], ["/pt-BR", "/pt-br"],
    ["/integrations/whatsapp", "/"], ["/zh/integrations/slack", "/zh/slack"], ["/pt-br/integrations/telegram?utm_source=e2e", "/pt-br?utm_source=e2e"],
  ]) {
    const moved = await page.request.get(`${t.base}${from}`, { maxRedirects: 0 });
    t.assert.equal(moved.status(), 308, from);
    const location = new URL(moved.headers().location, t.base);
    t.assert.equal(location.pathname + location.search, to, from);
  }
  for (const path of ["/landing/xx", "/zh/nope", "/fr", "/integrations/discord"]) {
    t.assert.equal((await page.request.get(`${t.base}${path}`, { maxRedirects: 0 })).status(), 404, path);
  }
  t.assert.deepEqual([...page.errors, ...follower.errors, ...english.errors], []);
}, { timeout: 150_000 });

test("web: PostHog records the acquisition funnel without credentials or business content", async (t) => {
  const page = await visitorPage(t);
  const events = t.posthog.events;
  await page.goto("/?utm_source=e2e-newsletter&code=private-oauth-code#secret-fragment");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await t.waitFor(() => events.find((event) => event.event === "$pageview" && event.properties.utm_source === "e2e-newsletter"), { timeout: 20_000, message: "anonymous landing pageview" });
  const landing = events.find((event) => event.event === "$pageview" && event.properties.utm_source === "e2e-newsletter");
  const anonymousId = landing.properties.distinct_id;
  await page.locator('section[aria-labelledby="landing-hero"] a[href="/login"]').click();
  await page.waitForURL("**/login");
  await t.waitFor(() => events.some((event) => event.event === "waka_entry_clicked" && event.properties.distinct_id === anonymousId), { timeout: 20_000, message: "landing CTA conversion" });
  const entries = events.filter((event) => event.event === "waka_entry_clicked" && event.properties.distinct_id === anonymousId);
  t.assert.deepEqual(entries.map((event) => event.properties.placement), ["hero"]);
  t.assert.equal(entries[0].properties.destination, "/login");
  await t.screenshot(page, "analytics-login", { caption: "官网入口 → 登录页：已收到匿名访问与入口点击，查询参数中的授权码没有进入统计。" });
  const email = await t.signInInBrowser(page);
  await t.createTeamInBrowser(page, "Analytics Team");
  const user = (await t.query('SELECT id FROM "user" WHERE email = $1', [email]))[0];
  for (const eventName of ["waka_signed_up", "waka_signed_in", "waka_team_created"]) {
    await t.waitFor(() => events.some((event) => event.event === eventName && (event.distinct_id ?? event.properties.distinct_id) === user.id), { timeout: 20_000, message: eventName });
  }
  await t.waitFor(() => events.some((event) => event.event === "$identify" && event.properties.$anon_distinct_id === anonymousId && event.properties.distinct_id === user.id), { timeout: 20_000, message: "anonymous visitor linked to signed-in user" });
  await page.getByRole("link", { name: "Skills", exact: true }).first().click();
  await page.waitForURL("**/skills");
  await t.waitFor(() => events.some((event) => event.event === "$pageview" && event.properties.$pathname === "/skills"), { timeout: 20_000, message: "client navigation pageview" });
  await t.screenshot(page, "analytics-signed-in", { caption: "登录并给团队起名后进入工作台：记录注册、登录、建团队和页面切换，匿名访问合并到内部用户 ID。" });
  const captured = JSON.stringify(t.posthog.requests);
  t.assert.ok(!captured.includes("private-oauth-code"));
  t.assert.ok(!captured.includes("secret-fragment"));
  const signup = events.find((event) => event.event === "waka_signed_up" && event.distinct_id === user.id);
  t.assert.equal(signup.properties.$set.email, email);
  const identify = events.find((event) => event.event === "$identify" && event.properties.distinct_id === user.id);
  t.assert.equal(identify.$set?.email ?? identify.properties.$set?.email, email);
  t.assert.ok(!events.some((event) => Object.hasOwn(event.properties, "email")));
  t.assert.ok(!JSON.stringify(events.filter((event) => event.properties.distinct_id === anonymousId)).includes(email));
  t.assert.ok(!events.some((event) => ["$snapshot", "$autocapture"].includes(event.event)));
  t.assert.ok(events.every((event) => event.properties.product === "waka"));
  t.assert.ok(!t.posthog.requests.some((request) => request.path.includes("flags")));
  await page.getByRole("button", { name: "Account menu", exact: true }).click({ position: { x: 180, y: 22 } });
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await page.waitForURL("**/login");
  await page.getByLabel("Work email").waitFor();
  await page.goto("/");
  await t.waitFor(() => events.some((event) => event.event === "$pageview" && event.properties.$pathname === "/" && event.properties.distinct_id !== user.id && event.properties.distinct_id !== anonymousId), { timeout: 20_000, message: "sign-out resets the visitor identity" });
  t.assert.deepEqual(page.errors, []);
}, { timeout: 180_000 });

test("web: a Google ad click reaches only an opted-in server sign-up", async (t) => {
  const page = await visitorPage(t);
  const events = t.posthog.events;
  const prompt = page.getByRole("complementary", { name: "Google Ads" });
  await page.goto("/?gclid=declined-click");
  await prompt.getByRole("button", { name: "Decline" }).click();
  await page.locator('section[aria-labelledby="landing-hero"] a[href="/login"]').click();
  await page.waitForURL("**/login");
  t.assert.ok(!await page.evaluate(() => document.referrer.includes("declined-click")));
  t.assert.ok(!(await page.context().cookies()).some(c => c.name === "waka_google_click"));
  await page.goto("/?gclid=accepted-click&fbclid=mixed-meta&utm_source=google");
  await prompt.waitFor();
  t.assert.equal(await page.getByRole("complementary", { name: "Meta Ads" }).count(), 0);
  await t.screenshot(page, "ad-permission", { locator: prompt, caption: "Only visitors arriving through a Google ad see the optional measurement prompt." });
  await prompt.getByRole("button", { name: "Allow" }).click();
  await page.locator('section[aria-labelledby="landing-hero"] a[href="/login"]').click();
  await page.waitForURL("**/login");
  const email = await t.signInInBrowser(page);
  const signup = await t.waitFor(() => events.find(e => e.event === "waka_signed_up" && e.properties.$set?.email === email), { message: "server sign-up" });
  t.assert.equal(signup.properties.gclid, "accepted-click");
  t.assert.equal(signup.properties.fbc, undefined);
  t.assert.ok(!JSON.stringify(events).includes("mixed-meta"));
  t.assert.equal(signup.properties.method, "email_otp");
  t.assert.ok(!JSON.stringify(events).includes("declined-click"));
  t.assert.deepEqual(events.filter(e => JSON.stringify(e).includes("accepted-click")).map(e => e.event), ["waka_signed_up"]);
  t.assert.ok(!(await page.context().cookies()).some(c => c.name === "waka_google_click"));
}, { timeout: 120_000 });

test("web: a Meta click reaches only the opted-in signup and keeps campaign tags", async (t) => {
  const page = await visitorPage(t);
  const events = t.posthog.events;
  const prompt = page.getByRole("complementary", { name: "Meta Ads" });
  await page.goto("/?fbclid=declined-meta");
  await prompt.getByRole("button", { name: "Decline" }).click();
  t.assert.ok(!(await page.context().cookies()).some(c => c.name === "waka_meta_click"));
  await page.goto("/?fbclid=consented-Meta&utm_source=facebook&utm_campaign=campaign-meta");
  await prompt.waitFor();
  await t.screenshot(page, "meta-permission", { locator: prompt, caption: "A Meta click asks only for Meta measurement." });
  await prompt.getByRole("button", { name: "Allow" }).click();
  await page.locator('section[aria-labelledby="landing-hero"] a[href="/login"]').click();
  await page.waitForURL("**/login");
  const email = await t.signInInBrowser(page);
  const signup = await t.waitFor(() => events.find(e => e.event === "waka_signed_up" && e.properties.$set?.email === email), { message: "Meta signup" });
  t.assert.match(signup.properties.fbc, /^fb\.1\.\d{13}\.consented-Meta$/);
  t.assert.equal(signup.properties.gclid, undefined);
  t.assert.ok(!JSON.stringify(events).includes("declined-meta"));
  t.assert.deepEqual(events.filter(e => JSON.stringify(e).includes("consented-Meta")).map(e => e.event), ["waka_signed_up"]);
  t.assert.ok(events.some(e => e.event === "$pageview" && e.properties.utm_campaign === "campaign-meta"));
  t.assert.ok(!(await page.context().cookies()).some(c => c.name === "waka_meta_click"));
}, { timeout: 120_000 });

test("web: a revoked session resets analytics when returning to the public landing page", async (t) => {
  const user = await t.user("Revoked analytics visitor");
  await t.team(user);
  const page = await visitorPage(t, user);
  const beforeOverview = t.posthog.events.length;
  await page.goto("/channels");
  const signedInView = await t.waitFor(() => t.posthog.events.slice(beforeOverview).find((event) => event.event === "$pageview" && event.properties.$pathname === "/channels"), { timeout: 20_000, message: "first signed-in pageview" });
  t.assert.equal(signedInView.properties.distinct_id, user.userId);
  const updatedEmail = `updated-${user.email}`;
  for (const email of [user.email, updatedEmail]) {
    if (email === updatedEmail) await t.query('UPDATE "user" SET email = $1 WHERE id = $2', [email, user.userId]);
    const start = t.posthog.events.length;
    await page.reload();
    const view = await t.waitFor(() => t.posthog.events.slice(start).find((event) =>
      event.event === "$pageview" && event.properties.distinct_id === user.userId), { timeout: 20_000, message: "restored account pageview" });
    t.assert.equal(view.properties.$set?.email, email);
    const extraEmailEvents = t.posthog.events.slice(start).filter((event) =>
      event.properties.distinct_id === user.userId &&
      (event.event === "$identify" || (event.event === "$set" && event.properties.$set?.email)));
    t.assert.deepEqual(extraEmailEvents, []);
  }
  await t.query('DELETE FROM session WHERE "userId" = $1', [user.userId]);
  const eventStart = t.posthog.events.length;
  let releaseSession;
  const sessionGate = new Promise((resolve) => { releaseSession = resolve; });
  await page.route("**/api/auth/get-session*", async (route) => {
    await sessionGate;
    await route.continue();
  });
  const sessionRequested = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/auth/get-session");
  try {
    await page.goto("/");
    await sessionRequested;
    await page.getByRole("heading", { level: 1 }).waitFor();
  } finally {
    releaseSession();
  }
  const firstPageview = await t.waitFor(() => t.posthog.events.slice(eventStart).find((event) => event.event === "$pageview" && event.properties.$pathname === "/"), { timeout: 20_000, message: "first pageview after session revocation" });
  const anonymousId = firstPageview.properties.distinct_id;
  t.assert.ok(anonymousId);
  t.assert.notEqual(anonymousId, user.userId);
  t.assert.equal(firstPageview.properties.$is_identified, false);
  t.assert.ok(!JSON.stringify(firstPageview).includes(updatedEmail));
  t.assert.equal(firstPageview.properties.$set?.email, undefined);
  await page.locator('a[href="/login"]').filter({ hasText: "Start free" }).first().click();
  await t.waitFor(() => t.posthog.events.slice(eventStart).some((event) => event.event === "waka_entry_clicked" && event.properties.distinct_id === anonymousId && event.properties.signed_in === false), { timeout: 20_000, message: "entry click shares the pageview's new anonymous identity" });
  await t.screenshot(page, "revoked-session", { caption: "会话被撤销后重访官网：首条页面访问和后续入口点击均使用同一个新匿名身份。" });
  t.assert.deepEqual(page.errors, []);
});

test("web: switching accounts keeps the old email off the new account's events", async (t) => {
  const first = await t.user("First analytics account");
  const second = await t.user("Second analytics account");
  const page = await visitorPage(t, first);
  await page.goto("/");
  await t.waitFor(() => t.posthog.events.some((event) =>
    event.event === "$pageview" && event.properties.distinct_id === first.userId));
  const start = t.posthog.events.length;
  const cookies = await page.context().cookies();
  for (const pair of second.cookies) {
    const index = pair.indexOf("=");
    const original = cookies.find((cookie) => cookie.name === pair.slice(0, index));
    if (original) await page.context().addCookies([{ ...original, value: pair.slice(index + 1) }]);
  }
  await page.reload();
  const identify = await t.waitFor(() => t.posthog.events.slice(start).find((event) =>
    event.event === "$identify" && event.properties.distinct_id === second.userId));
  t.assert.equal(identify.$set?.email ?? identify.properties.$set?.email, second.email);
  t.assert.notEqual(identify.properties.$anon_distinct_id, first.userId);
  const view = await t.waitFor(() => t.posthog.events.slice(start).find((event) =>
    event.event === "$pageview" && event.properties.distinct_id === second.userId));
  t.assert.ok(!JSON.stringify(view).includes(first.email));
});


test("web: entry analytics follows the rendered link without sending prompt text", async t => {
  const user = await t.user("Landing visitor");
  await t.team(user, "Entry examples");
  for (const signedIn of [true, false]) {
    const page = await visitorPage(t, signedIn ? user : null);
    await page.route("**/eve/v1/web*", route => route.fulfill({ json: { messages: [
      { id: "hello", role: "assistant", parts: [{ type: "text", text: "Ready." }] },
    ] } }));
    const events = t.posthog.events;
    const start = events.length;
    await page.goto("/");
    const link = page.locator(signedIn ? 'a[href="/chat"]:visible' : 'a[href^="/login?next=%2Fchat%3Fprompt"]:visible').first();
    await link.waitFor({ timeout: 30_000 });
    const href = new URL(await link.getAttribute("href"), t.base);
    await link.click();
    await page.waitForURL(url => url.pathname === href.pathname);
    const entry = await t.waitFor(() => events.slice(start).find(e => e.event === "waka_entry_clicked" && e.properties.signed_in === signedIn),
      { timeout: 20_000, message: "entry click for the selected link" });
    t.assert.equal(entry.properties.destination, href.pathname);
    t.assert.equal(entry.properties.post_login_destination, signedIn ? undefined : "/chat");
    if (signedIn) {
      t.assert.equal(href.pathname, "/chat");
      await page.goto("/setup?source=private-setup-source");
    } else {
      t.assert.equal(href.pathname, "/login");
      const prefill = new URL(href.searchParams.get("next"), t.base);
      t.assert.ok(prefill.searchParams.get("prompt"));
      t.assert.ok(!JSON.stringify(entry).includes(prefill.searchParams.get("prompt")));
    }
    const view = await t.waitFor(() => events.slice(start).find(e => e.event === "$pageview" &&
      e.properties.$pathname === (signedIn ? "/setup" : "/login")), { timeout: 20_000, message: "safe page category" });
    t.assert.ok(!JSON.stringify(view).includes("private-setup-source"));
    t.assert.deepEqual(page.errors, []);
  }
}, { timeout: 100_000 });
