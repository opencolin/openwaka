// Check the lean initial bundles: the mobile drawer opens and closes after loading on demand, and the root 404 follows the locale without the workbench dictionary.
// Mount toasts only on auth and workbench routes. The landing page omits them.
import { test } from "../harness.mjs";

const NOTIFICATIONS = "section[aria-label^='Notifications']";

test("web: landing mobile menu loads on demand and still opens, closes and switches language", async (t) => {
  const page = await t.page(null, { locale: "zh", viewport: { width: 390, height: 844 } });
  await page.goto("/zh");
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 60_000 });

  // Opening the menu makes the rest of the page inert via Base UI. Locate the button by selector.
  const button = page.locator('header button[aria-haspopup="dialog"]');
  await button.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 60_000 });
  t.assert.equal(await button.getAttribute("aria-expanded"), "true");
  await dialog.getByRole("button", { name: "关闭" }).waitFor();
  await t.screenshot(page, "mobile-menu");

  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  t.assert.ok(await button.evaluate((el) => document.activeElement === el), "focus returns to the menu button");

  await button.click();
  // The drawer lists the Product, Solutions and Resources menus under their headings: Product has the product page and its
  // sections, Solutions the audiences and playbooks, Resources the homepage sections.
  t.assert.equal(await dialog.getByRole("link", { name: "认识 Waka", exact: true }).getAttribute("href"), "/zh/product");
  t.assert.equal(await dialog.getByRole("link", { name: "如何交代任务", exact: true }).getAttribute("href"), "/zh/product#ask");
  t.assert.equal(await dialog.getByRole("link", { name: "竞品广告库拆解", exact: true }).getAttribute("href"), "/zh/solutions/ad-library-spy");
  t.assert.equal(await dialog.getByRole("link", { name: "广告代理与投放团队", exact: true }).getAttribute("href"), "/zh/solutions/agencies");
  await dialog.getByRole("link", { name: "常见问题" }).click();
  await dialog.waitFor({ state: "hidden" });
  t.assert.ok(page.url().endsWith("#faq"), page.url());

  await button.click();
  const language = dialog.getByRole("combobox", { name: "语言" });
  await language.click();
  await page.getByRole("option", { name: "简体中文", selected: true }).waitFor();
  await t.screenshot(page, "mobile-language-menu", { caption: "The mobile language list opens inside the navigation drawer and marks the current language.", locator: dialog });
  await page.keyboard.press("Escape");
  await page.getByRole("listbox").waitFor({ state: "hidden" });
  t.assert.ok(await language.evaluate(el => el === document.activeElement), "Escape returns focus to the language control inside the open drawer");
  await language.click();
  await page.getByRole("option", { name: "English" }).click();
  await page.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 60_000 });
  t.assert.equal(new URL(page.url()).pathname, "/", "English is the unprefixed address");
  t.assert.equal(await page.locator(NOTIFICATIONS).count(), 0, "landing mounts no toaster");
  t.assert.deepEqual(page.errors, []);
}, { timeout: 120_000 });

// Homepage (redesign): illustrated panorama, the app demo that replays chat by chat in each app's skin, integrations, the rotating headline,
// collaboration, why Waka, the comparison, setup, safety, chat apps, FAQ and the closing CTA, in zh and en.
test("web: the homepage plays the workspace demo, switches comparisons and shows the FAQ in zh and en", async (t) => {
  const page = await t.page(null, { locale: "zh" });
  await page.goto("/zh");
  // The title is two block spans; the accessible name gets a space between them.
  await page.getByRole("heading", { level: 1, name: /介绍一下，\s*新同事 Waka。/ }).waitFor({ timeout: 60_000 });
  t.assert.equal(await page.getByRole("link", { name: "免费使用" }).first().getAttribute("href"), "/login");
  const hero = page.locator('section[aria-labelledby="landing-hero"]');
  const repository = hero.getByRole("link", { name: "Viktor 的开源替代方案 GitHub", exact: true });
  t.assert.equal(await repository.getAttribute("href"), "https://github.com/openwaka/openwaka");
  t.assert.equal(await repository.locator('img[src="/brands/integrations/github.svg"]').count(), 1);
  t.assert.equal(await repository.locator('svg[aria-hidden="true"]').count(), 1);
  t.assert.equal(await repository.getByText("GitHub", { exact: true }).count(), 1);
  const channels = hero.locator("p > span").filter({ has: page.locator("svg") });
  t.assert.equal(await channels.locator('svg[aria-hidden="true"]').count(), 3);
  t.assert.deepEqual(await channels.locator("[data-hero-channel]").allTextContents(), ["Slack", "WhatsApp", "Telegram"]);
  for (const badge of await channels.locator("[data-hero-channel]").all()) {
    t.assert.equal(await badge.evaluate((el) => getComputedStyle(el).opacity), "1");
    t.assert.equal(await badge.evaluate((el) => getComputedStyle(el).animationName), "none");
  }
  t.assert.equal(await channels.locator(".sr-only").textContent(), "Slack、WhatsApp、Telegram");
  const panorama = hero.locator(".panorama");
  const heroTitle = page.getByRole("heading", { level: 1 });
  const heroViewport = page.viewportSize();
  for (const width of [1440, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    const art = await panorama.boundingBox();
    const title = await heroTitle.boundingBox();
    t.assert.ok(art.y + art.height <= title.y, `at ${width}px the panorama is above the title`);
    t.assert.equal(art.width, width);
    t.assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no horizontal scroll at ${width}px`);
  }
  await page.setViewportSize(heroViewport);
  await t.screenshot(page, "landing-zh-hero", { caption: "The meeting panorama, message, launch film and entry button.", locator: hero });
  const video = hero.locator("video");
  t.assert.equal(await video.getAttribute("src"), null);
  await hero.getByRole("button").click();
  await hero.getByRole("dialog").waitFor();
  t.assert.equal(await video.getAttribute("src"), "/editorial/launch.mp4");
  await page.keyboard.press("Escape");
  await hero.getByRole("dialog").waitFor({ state: "hidden" });

  t.assert.equal(await page.getByText("即将支持").count(), 0, "no chat app is marked as coming soon");
  const surfaces = page.locator("#channels").getByRole("listitem");
  t.assert.deepEqual(await surfaces.getByRole("heading", { level: 3 }).allTextContents(), ["WhatsApp", "Telegram", "Slack"]);
  // Each card opens the demo on its app's tab.
  t.assert.deepEqual(await surfaces.evaluateAll((items) => items.map((item) => item.querySelector("a").getAttribute("href"))), ["#demo-whatsapp", "#demo-telegram", "#demo-slack"]);
  t.assert.equal(await surfaces.locator("svg").count(), 3, "each surface shows its mark");
  // Every card fits its cell at phone and tablet widths (the page's overflow-x-hidden would hide a spill).
  const viewport = page.viewportSize();
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    const spills = await surfaces.evaluateAll((items) => items.filter((item) => item.scrollWidth > item.clientWidth).length);
    t.assert.equal(spills, 0, `the surface cards fit at ${width}px`);
  }
  await page.setViewportSize(viewport);
  await t.screenshot(page, "landing-zh", { caption: "首页 · 中文 · 桌面：首屏、工作台示意、集成、轮换大标题、群里协作、像同事的三点、对比、上手、安全、聊天应用、常见问题、结尾" });

  // The app demo: one window with a tab per app, Slack first. It replays once on screen: Mia's @mention starts a thread,
  // Waka replies in it and Leo follows up there without a mention. Each app and scene fits its own messages cleanly.
  const demo = page.locator("#what");
  await demo.scrollIntoViewIfNeeded();
  const tabs = demo.getByRole("tablist", { name: "选择聊天应用查看演示" });
  t.assert.deepEqual(await tabs.getByRole("tab").allTextContents(), ["Slack", "WhatsApp", "Telegram"]);
  t.assert.equal(await tabs.getByRole("tab", { name: "Slack" }).getAttribute("aria-selected"), "true");
  const figure = demo.getByRole("figure");
  await figure.waitFor();
  const played = (panel, text) => page.waitForFunction(([panel, text]) => [...document.querySelectorAll(`#demo-panel-${panel} ol:not([aria-hidden]) li`)].some((li) => li.textContent.includes(text) && !li.classList.contains("invisible")), [panel, text], { timeout: 20_000 });
  await played("slack", "哪条投得最久");
  await t.screenshot(page, "landing-zh-demo-slack", { caption: "示意 · Slack：Mia @Waka 开出线程，Waka 在线程里回复表格，Leo 不用 @ 直接追问", locator: figure });
  // Picking another channel: the email waits for Slack's Approve and Deny buttons.
  await demo.getByRole("button", { name: /店铺运营/ }).click();
  t.assert.equal(await demo.getByRole("button", { name: /店铺运营/ }).getAttribute("aria-pressed"), "true");
  await played("slack", "邮件已发出");
  // Once the result arrives, the approval card is the answered card, as Eve updates it in Slack.
  t.assert.ok(await demo.locator("#demo-panel-slack ol:not([aria-hidden])").getByText("已批准（@Mia）").isVisible(), "the card shows who answered");
  // Arrow keys move between the tabs; each re-skins the window as that app and starts at its first chat.
  await tabs.getByRole("tab", { name: "Slack" }).focus();
  await page.keyboard.press("ArrowRight");
  t.assert.equal(await tabs.getByRole("tab", { name: "WhatsApp" }).getAttribute("aria-selected"), "true");
  await played("whatsapp", "哪条投得最久");
  await t.screenshot(page, "landing-zh-demo-whatsapp", { caption: "示意 · WhatsApp：米色聊天背景，自己的消息是绿色气泡带蓝色双勾", locator: figure });
  await tabs.getByRole("tab", { name: "Telegram" }).click();
  await played("telegram", "坎皮纳斯");
  await t.screenshot(page, "landing-zh-demo-telegram", { caption: "示意 · Telegram：蓝绿背景，表格作为附件发回", locator: figure });
  t.assert.ok((await figure.evaluate((el) => el.getBoundingClientRect().height)) > 200, "demo remains visible");
  await demo.getByRole("button", { name: "暂停演示" }).click();
  await demo.getByRole("button", { name: "播放演示" }).waitFor();
  // A chat-app card opens the demo on its tab.
  await page.locator("#channels").getByRole("link", { name: "查看 Telegram 演示" }).click();
  await tabs.getByRole("tab", { name: "Telegram", selected: true }).waitFor();

  // Integrations wall and the rotating headline: the whole sentence is readable, only the moving word is decorative.
  t.assert.equal(await page.locator("#integrations ul:not([aria-hidden]) img").count(), 28);
  t.assert.equal(await page.locator("#integrations").getByRole("link", { name: /查看全部集成/ }).getAttribute("href"), "/zh/integrations");
  const rotate = page.getByRole("heading", { name: "把每周的销售报告、竞品广告分析、潜在客户名单整理和库存检查交给 Waka。" });
  await rotate.waitFor();
  // Every word shares one grid cell, so the headline keeps one height while the word changes on screen.
  await rotate.scrollIntoViewIfNeeded();
  const initialWord = await rotate.evaluate((el) => [...el.querySelectorAll("[aria-hidden].inline-grid > span")].find((s) => !s.classList.contains("invisible"))?.textContent ?? "");
  const rotateHeight = await rotate.evaluate((el) => el.getBoundingClientRect().height);
  await page.waitForFunction(
    (before) => {
      const spans = [...document.querySelectorAll("#landing-rotate [aria-hidden].inline-grid > span")];
      const current = spans.find((s) => !s.classList.contains("invisible"))?.textContent ?? "";
      return current !== "" && current !== before;
    },
    initialWord,
    { timeout: 6_000 },
  );
  t.assert.equal(await rotate.evaluate((el) => el.getBoundingClientRect().height), rotateHeight, "the rotating headline keeps one height");

  // The comparison: personal AI tools on the left, Waka on the right; the task buttons switch both sides.
  const compare = page.locator("section", { has: page.getByRole("heading", { name: "有了 Waka，团队少做哪几步？" }) });
  await compare.getByText("结果：周一上班，周报已经在群里了").waitFor();
  await compare.getByRole("button", { name: "给供应商发邮件" }).click();
  t.assert.equal(await compare.getByRole("button", { name: "给供应商发邮件" }).getAttribute("aria-pressed"), "true");
  t.assert.ok(await compare.getByText("结果：在群里确认，邮件就能发出").isVisible());
  t.assert.equal(await compare.getByText("结果：周一上班，周报已经在群里了").isVisible(), false);
  await compare.scrollIntoViewIfNeeded();
  await t.screenshot(page, "landing-zh-compare", { caption: "对比 · 给供应商发邮件：个人 AI 工具 vs Waka", locator: compare });

  // Safety: what runs alone and what waits; the deletion sample asks on a card.
  const trust = page.locator("#trust");
  await trust.getByText("删除商品不能撤销").waitFor();
  t.assert.equal(await trust.getByText(/MIT|开源/).count(), 0, "no open-source claim while the repository is private");

  // FAQ: four show, the rest behind "show all"; every answer is in the HTML and in FAQPage data.
  await page.getByText("Waka 能处理哪些文件？").click();
  await page.getByText("在 WhatsApp、Telegram 或 Slack 里，可以把图片、PDF 和其他文件发给 Waka。", { exact: false }).waitFor();
  t.assert.equal(await page.getByText("谁能看到我的对话和私人文件？").isVisible(), false);
  await page.getByText("查看全部 7 个问题").click();
  await page.getByText("谁能看到我的对话和私人文件？").waitFor();
  // The toggle retains its position and keyboard focus and now shows the localized collapse label.
  t.assert.ok(await page.locator("#faq summary", { hasText: "收起" }).isVisible(), "the open toggle reads 收起");
  await page.locator("#faq").scrollIntoViewIfNeeded();
  await t.screenshot(page, "landing-zh-faq", { caption: "常见问题：展开一条，再点「查看全部 7 个问题」" });
  // Structured data: the site's name for search results, and the same FAQ in the page's language.
  const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const site = ld["@graph"].find((node) => node["@type"] === "WebSite");
  const faqPage = ld["@graph"].find((node) => node["@type"] === "FAQPage");
  t.assert.deepEqual([site.name, site.alternateName, site.inLanguage], ["Waka", "OpenWaka", "zh-Hans"]);
  t.assert.equal(faqPage.mainEntity.length, 7);
  t.assert.equal(site.url, new URL("/", t.base).href);
  t.assert.equal(faqPage.url, new URL("/zh", t.base).href);
  t.assert.ok((await page.locator("#start .night-sky").evaluate(el => getComputedStyle(el).backgroundImage)).includes("night.webp"));

  // English.
  const en = await t.page(null, { locale: "en" });
  await en.goto("/");
  const enHeroTitle = en.getByRole("heading", { level: 1, name: /Meet Waka,\s*your AI coworker\./ });
  await enHeroTitle.waitFor({ timeout: 60_000 });
  await en.getByRole("link", { name: "The Open Source Alternative to Viktor GitHub", exact: true }).waitFor();
  t.assert.deepEqual(await enHeroTitle.locator(":scope > span").allTextContents(), ["Meet Waka,", "your AI coworker."]);
  await en.getByRole("heading", { name: "FAQ" }).waitFor();
  await en.getByRole("heading", { name: "What can you take off your plate?" }).waitFor();
  await t.screenshot(en, "landing-en", { caption: "Homepage · English · desktop" });
  const enDemo = en.locator("#what").getByRole("figure", { name: /Slack channel sample/ });
  await enDemo.getByText("Rival Shoes has 14 active ads", { exact: false }).first().waitFor({ state: "attached" });
  await en.getByRole("heading", { name: "In the chat apps you already use" }).waitFor();
  t.assert.deepEqual(await en.locator("#channels").getByRole("heading", { level: 3 }).allTextContents(), ["WhatsApp", "Telegram", "Slack"]);
  // The closing period stays on the rotating word's line instead of a line of its own.
  const enRotate = en.getByRole("heading", { name: /^Let Waka handle weekly sales reports/ });
  t.assert.equal(await enRotate.locator("br").count(), 1, "English breaks once, after the opening words");
  t.assert.match(await enRotate.locator("[aria-hidden].inline-grid > span").first().textContent(), /the weekly sales report\.$/);
  // The old per-language address moves to the page's one address; the section links stay on the page.
  await en.goto("/landing/en");
  await en.getByRole("heading", { level: 1, name: /your AI coworker\./ }).waitFor({ timeout: 60_000 });
  t.assert.equal(new URL(en.url()).pathname, "/");
  t.assert.equal(await en.getByRole("banner").locator('#nav-resources a[href="#faq"]').count(), 1, "the FAQ link stays on the page");
  t.assert.equal(await en.getByRole("contentinfo").getByRole("link", { name: "FAQ" }).getAttribute("href"), "#faq");
  t.assert.equal(await en.getByRole("contentinfo").getByRole("link", { name: "Asking Waka" }).getAttribute("href"), "/product#ask");
  t.assert.equal(await en.getByRole("contentinfo").getByRole("link", { name: "B2B & Local Lead Finder" }).getAttribute("href"), "/solutions/b2b-lead-finder");

  // Phone width: no chat list, no horizontal scroll.
  const phone = await t.page(null, { locale: "zh", viewport: { width: 390, height: 844 } });
  await phone.goto("/zh");
  await phone.getByRole("heading", { level: 1 }).waitFor({ timeout: 60_000 });
  await t.screenshot(phone, "landing-zh-phone", { caption: "首页 · 中文 · 手机 390px" });
  // The channel list is hidden on a phone; the same channels are chips above the conversation, so every scene is reachable.
  await phone.locator("#what").getByRole("button", { name: "# 周报" }).click();
  await phone.locator("#what").getByRole("figure", { name: /Leo 在 Slack 里请 Waka 每周一/ }).waitFor();
  await phone.waitForFunction(() => [...document.querySelectorAll("#demo-panel-slack ol:not([aria-hidden]) li")].some((li) => li.textContent.includes("上周共 298 单") && !li.classList.contains("invisible")), null, { timeout: 20_000 });
  await phone.locator("#what").getByRole("tab", { name: "Telegram" }).waitFor();
  await t.screenshot(phone, "landing-zh-phone-demo", { caption: "手机 390px · 示意：顶部只显示应用图标，频道变成对话上方的一排按钮，切到 # 周报", locator: phone.locator("#what") });
  t.assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no horizontal scroll on a phone");

  // Portuguese at 1024px: the three menus and direct links fit the header on one line.
  const pt = await t.page(null, { locale: "pt-BR", viewport: { width: 1024, height: 800 } });
  await pt.goto("/pt-br");
  await pt.getByRole("heading", { level: 1, name: /Conheça a Waka,\s*sua colega de IA\./ }).waitFor({ timeout: 60_000 });
  await pt.getByRole("link", { name: "A alternativa de código aberto ao Viktor GitHub", exact: true }).waitFor();
  const wrapped = await pt.getByRole("banner").getByRole("navigation").locator(":scope > a, :scope > div > button").evaluateAll((links) => links.filter((link) => link.getBoundingClientRect().height > 24).map((link) => link.textContent));
  t.assert.deepEqual(wrapped, [], "no Portuguese header link wraps at 1024px");
  t.assert.ok(await pt.getByRole("banner").evaluate((el) => el.getBoundingClientRect().height <= 64), "the header stays one row");
  const ptHeaderOverlap = await pt.getByRole("banner").evaluate((header) => {
    const row = header.firstElementChild;
    const [logoEl, navEl, actionsEl] = [...row.children];
    const logo = logoEl.getBoundingClientRect();
    const actions = actionsEl.getBoundingClientRect();
    const navItems = [...navEl.querySelectorAll(":scope > a, :scope > div > button")].map((el) => el.getBoundingClientRect());
    const navLeft = Math.min(...navItems.map((r) => r.left));
    const navRight = Math.max(...navItems.map((r) => r.right));
    return { logoRight: Math.round(logo.right), navLeft: Math.round(navLeft), navRight: Math.round(navRight), actionsLeft: Math.round(actions.left) };
  });
  t.assert.ok(ptHeaderOverlap.logoRight <= ptHeaderOverlap.navLeft, `Portuguese nav clears logo at 1024px: ${JSON.stringify(ptHeaderOverlap)}`);
  t.assert.ok(ptHeaderOverlap.navRight <= ptHeaderOverlap.actionsLeft, `Portuguese nav clears community/actions at 1024px: ${JSON.stringify(ptHeaderOverlap)}`);
  // The Portuguese title fits under the panorama at 1024px and at phone width.
  const ptTitle = pt.getByRole("heading", { level: 1 });
  const ptFits = () => ptTitle.evaluate((el) => [...el.children].every((line) => line.scrollWidth <= el.parentElement.clientWidth));
  t.assert.ok(await ptFits(), "the Portuguese title fits below the panorama at 1024px");
  await pt.setViewportSize({ width: 390, height: 844 });
  t.assert.ok(await ptFits(), "the Portuguese title fits at 390px");
  await t.screenshot(pt, "landing-pt-phone-hero", { caption: "Hero · Portuguese · 390px: the meeting above the title", locator: pt.locator("main > section").first() });

  // The favicon is the same mark.
  const icon = await page.request.get(new URL("/icon.svg", page.url()).href);
  t.assert.match(await icon.text(), /#1029D6/);

  t.assert.deepEqual([...page.errors, ...en.errors, ...phone.errors, ...pt.errors], []);
}, { timeout: 240_000 });

test("web: the public language picker fits the header and tablet drawer, and the footer links every language", async (t) => {
  const page = await t.page(null, { locale: "en", viewport: { width: 1280, height: 800 } });
  await page.goto("/");
  const header = page.getByRole("banner");
  const picker = header.getByRole("combobox");
  const list = page.getByRole("listbox");
  await picker.waitFor();
  const englishWidth = (await picker.boundingBox()).width;
  await picker.press("ArrowDown");
  await list.getByRole("option", { name: "English", selected: true }).waitFor();
  t.assert.deepEqual(await list.getByRole("option").allTextContents(), ["English", "简体中文", "Português (Brasil)", "Deutsch"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { level: 1, name: /Conheça a Waka,\s*sua colega de IA\./ }).waitFor();
  t.assert.equal(new URL(page.url()).pathname, "/pt-br", "picking a language opens that language's address");
  t.assert.ok((await picker.boundingBox()).width > englishWidth + 20, "the trigger width follows the selected label");
  await picker.click();
  await list.getByRole("option", { name: "Português (Brasil)", selected: true }).waitFor();
  await t.screenshot(page, "desktop-language-menu", { caption: "The desktop header shows the full Portuguese label and marks it in the open list." });
  await page.mouse.click(10, 80);
  await list.waitFor({ state: "hidden" });

  await page.setViewportSize({ width: 768, height: 900 });
  await header.getByRole("button", { name: "Menu" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("combobox", { name: "Idioma" }).waitFor();
  await drawer.getByRole("button", { name: "Fechar" }).click();
  await drawer.waitFor({ state: "hidden" });

  // The footer lists every language as a plain link that crawlers follow, marking the current one.
  await page.setViewportSize({ width: 320, height: 640 });
  const footerLanguages = page.getByRole("contentinfo").getByRole("navigation", { name: "Idioma" });
  await footerLanguages.scrollIntoViewIfNeeded();
  t.assert.deepEqual(
    await footerLanguages.getByRole("link").evaluateAll((links) => links.map((link) => [link.textContent, link.getAttribute("href"), link.hreflang, link.getAttribute("aria-current")])),
    [["English", "/", "en", null], ["简体中文", "/zh", "zh-Hans", null], ["Português (Brasil)", "/pt-br", "pt-BR", "page"], ["Deutsch", "/de", "de", null]],
  );
  t.assert.ok(await footerLanguages.evaluate((el) => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth), "the language links fit at 320px");
  await t.screenshot(page, "footer-language-links", { caption: "At 320px the footer lists English, 简体中文, Português (Brasil) and Deutsch as links, with the current language marked.", locator: page.getByRole("contentinfo") });
  await footerLanguages.getByRole("link", { name: "English" }).click();
  await page.getByRole("heading", { level: 1, name: /your AI coworker\./ }).waitFor();
  t.assert.equal(new URL(page.url()).pathname, "/");
  t.assert.equal(await page.evaluate(() => localStorage.getItem("waka_locale_preference")), "en", "a footer link saves the choice");
  t.assert.deepEqual(page.errors, []);
}, { timeout: 120_000 });

test("web: signed in, the landing entry buttons open the console", async (t) => {
  const user = await t.user("Ada");
  await t.team(user, "Ada Team");
  const page = await t.page(user, { locale: "zh" });
  await page.goto("/zh");
  await page.getByRole("link", { name: "进入控制台" }).first().waitFor({ timeout: 60_000 });
  t.assert.equal(await page.getByRole("link", { name: "进入控制台" }).first().getAttribute("href"), "/chat");
  t.assert.equal(await page.getByRole("banner").getByRole("link", { name: "登录" }).count(), 0, "no sign-in link once signed in");
  await t.screenshot(page, "landing-signed-in", { caption: "介绍页 · 已登录：顶栏和首屏按钮变成「进入控制台」" });
  t.assert.deepEqual(page.errors, []);
}, { timeout: 120_000 });

test("web: root 404 follows the saved language and toggles it", async (t) => {
  const page = await t.page(null, { locale: "zh" });
  await page.goto("/does-not-exist");
  await page.getByRole("heading", { name: "页面不存在" }).waitFor({ timeout: 60_000 });
  t.assert.equal(await page.getByRole("link", { name: "返回工作台" }).getAttribute("href"), "/chat");
  t.assert.equal(await page.getByRole("link", { name: "回到首页" }).getAttribute("href"), "/");
  t.assert.equal(await page.getByRole("link", { name: "联系支持" }).getAttribute("href"), "/support");
  await t.screenshot(page, "root-404-zh", { caption: "统一的 404 页：「4 Waka 标志 4」、标题、一句说明，「返回工作台」和「回到首页」，下面是联系支持。" });

  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English" }).click();
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
  await t.screenshot(page, "root-404-en", { caption: "切换到英文后的 404 页。" });
  t.assert.equal(await page.evaluate(() => localStorage.getItem("waka_locale_preference")), "en");
  t.assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  t.assert.deepEqual(page.errors.filter((e) => !/404/.test(e)), []);
}, { timeout: 120_000 });

test("web: sign-in and workbench pages still mount the toaster", async (t) => {
  const page = await t.page(null);
  await page.goto("/login");
  await page.getByText("Continue to Waka").first().waitFor({ timeout: 60_000 });
  await page.locator(NOTIFICATIONS).waitFor({ state: "attached" });
  t.assert.deepEqual(page.errors, []);
}, { timeout: 120_000 });

test("web: landing navigation and social links match the homepage metadata", async (t) => {
  const page = await t.page(null, { viewport: { width: 1440, height: 900 } });
  await page.goto("/");
  const header = page.getByRole("banner");
  const footer = page.getByRole("contentinfo");
  const profiles = ["https://x.com/openwaka", "https://www.linkedin.com/company/openwaka/"];
  t.assert.equal(await header.getByRole("link", { name: "Integrations", exact: true }).getAttribute("href"), "/integrations");
  const resources = header.getByRole("button", { name: "Resources" });
  await resources.click();
  for (const [label, href] of [["Chat apps", "#channels"], ["Integrations", "#integrations"], ["FAQ", "#faq"]]) {
    t.assert.equal(await header.locator(`#nav-resources a[href="${href}"]`).locator("strong").textContent(), label);
  }
  t.assert.equal(await header.getByRole("link", { name: "Join Discord" }).getAttribute("href"), "https://discord.gg/2gqB7tdAzh");
  t.assert.equal(await header.getByRole("link", { name: "OpenWaka on GitHub" }).getAttribute("href"), "https://github.com/openwaka/openwaka");
  await t.screenshot(page, "header-social", { caption: "Direct homepage navigation and icon-only Discord and GitHub links.", locator: header });
  const follow = footer.getByText("Follow us", { exact: true }).locator("..");
  t.assert.deepEqual(await follow.getByRole("link").evaluateAll(links => links.map(link => link.href)), profiles);
  await t.screenshot(page, "footer-social", { caption: "The Follow us column lists X and LinkedIn with external-link arrows.", locator: follow });
  const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent())["@graph"];
  t.assert.deepEqual(graph.find(node => node["@type"] === "WebSite").about.sameAs, profiles);
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  t.assert.equal(new URL(image).pathname, "/og/en/home.jpg");
  t.assert.equal(await page.locator('meta[name="twitter:image"]').getAttribute("content"), image);
  await header.locator('#nav-resources a[href="#faq"]').click();
  await page.waitForURL("**/#faq");

  await page.goto("/zh/product");
  const product = header.getByRole("button", { name: "产品", exact: true });
  await product.focus();
  await page.keyboard.press("Enter");
  const panel = page.locator("#nav-product");
  await panel.waitFor();
  t.assert.match(await panel.getByRole("link", { name: /^文档/ }).getAttribute("href"), /^(\/zh)?\/docs$/);
  t.assert.equal(await panel.getByRole("link", { name: /^帮助与支持/ }).getAttribute("href"), "/zh/support");
  await page.keyboard.press("Escape");
  t.assert.equal(await product.getAttribute("aria-expanded"), "false");
  t.assert.ok(await product.evaluate(el => document.activeElement === el));
  t.assert.equal(await header.locator('#nav-resources a[href$="#faq"]').getAttribute("href"), "/zh#faq");
  const footerDocs = page.getByRole("contentinfo").getByRole("link", { name: "文档", exact: true });
  t.assert.match(await footerDocs.getAttribute("href"), /^(\/zh)?\/docs$/, "the footer's Resources column links the Docs");

  t.assert.deepEqual(page.errors, []);

  // Phone, for a Chinese visitor (no language bar over the header): the drawer lists Resources under its heading.
  const phone = await t.page(null, { locale: "zh", viewport: { width: 390, height: 844 } });
  await phone.goto("/zh/product");
  await phone.getByRole("heading", { level: 1 }).waitFor({ timeout: 60_000 });
  await phone.getByRole("banner").getByRole("button", { name: "菜单" }).click();
  const drawer = phone.getByRole("dialog");
  await drawer.getByText("资源", { exact: true }).waitFor();
  t.assert.equal(await drawer.getByRole("link", { name: "帮助与支持", exact: true }).getAttribute("href"), "/zh/support");
  await t.screenshot(phone, "resources-drawer", { caption: "On a phone, Resources is a section of the menu drawer." });
  t.assert.deepEqual(phone.errors, []);
}, { timeout: 120_000 });
