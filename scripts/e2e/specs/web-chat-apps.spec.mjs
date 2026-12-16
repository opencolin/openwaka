import { once } from "node:events";
import { createServer } from "node:http";

import { test } from "../harness.mjs";

// The shared stack has WhatsApp configured; these clear it so a web can start without it.
const NO_WHATSAPP = { WHATSAPP_ACCESS_TOKEN: "", WHATSAPP_PHONE_NUMBER_ID: "", WHATSAPP_APP_SECRET: "", WHATSAPP_VERIFY_TOKEN: "" };
// iMessage through Photon. The page only reads these settings; the API address is a closed port all the same.
const IMESSAGE = {
  PHOTON_PROJECT_ID: "pho_prj_e2echatappsgroups", PHOTON_API_KEY: "pho_sk_e2e-chat-apps", PHOTON_PHONE_NUMBER: "+14155550100",
  PHOTON_WEBHOOK_SECRET: `whsec_${Buffer.from("e2e-chat-apps-webhook-secret").toString("base64")}`, PHOTON_API_BASE_URL: "http://127.0.0.1:9",
};

/**
 * The team's Slack routes as the shared API contract defines them, answered in the browser with Playwright's
 * `page.route`, so these specs show every state of the card without a real Slack app or the backend's OAuth routes:
 *
 * - `GET /api/orgs/{orgId}/channels/slack` returns `{ configured, connected, workspaceName, connectedAt, canManage,
 *   installUrl, openUrl }`; `installUrl` is the install route for admins of a configured deployment, otherwise null,
 *   and `openUrl` is the Slack app_redirect link for all members when connected.
 * - `DELETE` (admins) disconnects and returns the same shape.
 * - `GET …/channels/slack/install` stands in for the whole round trip through Slack: the admin approves, Slack's
 *   callback stores the workspace and sends the browser to `/channels?slack=connected`.
 *
 * `state` is one team's connection, shared by every page mocked with it, so a change on one page shows on the others
 * after a reload. Returns the methods the page sent to the status route.
 */
async function mockSlack(page, team, state, { admin }) {
  const install = `/api/orgs/${team.id}/channels/slack/install`;
  const status = () => ({
    configured: state.configured,
    connected: state.connected,
    workspaceName: state.connected ? state.workspaceName : null,
    connectedAt: state.connected ? state.connectedAt : null,
    canManage: admin,
    installUrl: state.configured && admin ? install : null,
    openUrl: state.connected ? state.openUrl : null,
  });
  const methods = [];
  await page.route(`**/api/orgs/${team.id}/channels/slack`, async (route) => {
    const method = route.request().method();
    methods.push(method);
    if (method === "DELETE" && admin) state.connected = false;
    else if (method !== "GET") return route.fulfill({ status: method === "DELETE" ? 403 : 405, json: { error: "forbidden" } });
    await route.fulfill({ json: status() });
  });
  await page.route(`**${install}`, async (route) => {
    Object.assign(state, {
      connected: true,
      workspaceName: "Acme Inc",
      connectedAt: new Date().toISOString(),
      openUrl: "https://slack.com/app_redirect?app=AACME&team=TACME",
    });
    await route.fulfill({ status: 302, headers: { location: "/channels?slack=connected" } });
  });
  return methods;
}

const slackState = (overrides = {}) => ({ configured: true, connected: false, workspaceName: null, connectedAt: null, openUrl: null, ...overrides });
const CONNECTED = {
  connected: true,
  workspaceName: "Groups Inc",
  connectedAt: "2026-12-01T10:00:00.000Z",
  openUrl: "https://slack.com/app_redirect?app=AGROUPS&team=TGROUPS",
};

/** The group headings on the page, in order, and the apps listed under each. */
async function groups(page) {
  // A card still loading is a placeholder without a heading; wait until every card has its own.
  await page.locator("main [data-slot=skeleton]").first().waitFor({ state: "detached" });
  const result = [];
  for (const section of await page.locator("main section[aria-labelledby]").all()) {
    const title = await section.getByRole("heading", { level: 2 }).textContent();
    result.push([title, await section.getByRole("heading", { level: 3 }).allTextContents()]);
  }
  return result;
}

async function openChatApps(t, web, person, { slack, path = "/channels", ...options }) {
  const page = await t.page(person, options);
  web.pages.push(page);
  page.slackRequests = await mockSlack(page, slack.team, slack.state, { admin: slack.admin });
  await page.goto(web.url + path);
  await page.getByRole("heading", { level: 2 }).first().waitFor({ timeout: 60_000 });
  return page;
}

test("Chat apps redirects old bookmarks before rendering the workbench", async (t) => {
  for (const query of ["", "?connect=whatsapp", "?slack=connected&tag=one&tag=two"]) {
    const response = await fetch(`${t.base}/bots${query}`, { redirect: "manual" });
    t.assert.equal(response.status, 308);
    t.assert.equal(new URL(response.headers.get("location"), t.base).href, `${t.base}/channels${query}`);
  }
});

test("Chat apps groups apps into personal, team and not set up, hiding empty groups", async (t) => {
  const admin = await t.user("Chat apps admin");
  const team = await t.team(admin, "Chat apps team");
  const member = await t.member(admin, team, "Chat apps member");
  // Telegram's Bot API, so the Telegram row can read the bot and register the webhook.
  const telegram = createServer((req, res) => {
    req.resume();
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: true, result: req.url.endsWith("/getMe") ? { id: 1, is_bot: true, first_name: "Waka", username: "WakaE2eBot" } : true }));
  }).listen(0, "127.0.0.1");
  await once(telegram, "listening");
  const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123456:e2e-groups-token", WAKA_E2E_TELEGRAM_ORIGIN: `http://127.0.0.1:${telegram.address().port}` };
  const as = (person, state) => ({ team, state, admin: person === admin });

  async function withWeb(name, env, run) {
    const web = { ...(await t.stack.startWeb(name, env)), pages: [] };
    try {
      await run(web);
    } finally {
      // Close this web's pages first, so Next's dev reload socket doesn't log refused reconnects after it stops.
      for (const page of web.pages) await page.close().catch(() => {});
      await web.stop();
    }
  }

  try {
    await withWeb("chat-apps-all", { ...TELEGRAM, ...IMESSAGE }, async (web) => {
      const state = slackState(CONNECTED);
      const page = await openChatApps(t, web, admin, { slack: as(admin, state) });
      await page.getByRole("button", { name: "Link Telegram", exact: true }).waitFor();
      t.assert.deepEqual(await groups(page), [["Personal chat apps", ["WhatsApp", "Telegram", "iMessage"]], ["Team chat apps", ["Slack"]]]);
      await page.getByText("Each member links their own account to Waka, so Waka knows who is talking.", { exact: true }).waitFor();
      await page.getByText("Anyone in the connected Slack workspace can DM or @mention Waka.", { exact: true }).waitFor();
      await t.screenshot(page, "all-configured", { caption: "WhatsApp、Telegram、iMessage 在「Personal chat apps」，已接入的 Slack 在「Team chat apps」，每组标题下一行说明；没有「Not set up」组。" });
      t.assert.deepEqual(page.errors, []);

      await t.query('UPDATE "user" SET locale=$1 WHERE id=$2', ["zh", member.userId]);
      const zh = await openChatApps(t, web, member, { locale: "zh", slack: as(member, state) });
      await zh.getByRole("button", { name: "关联 Telegram", exact: true }).waitFor();
      t.assert.deepEqual(await groups(zh), [["个人渠道", ["WhatsApp", "Telegram", "iMessage"]], ["团队渠道", ["Slack"]]]);
      await zh.getByText("Waka 加入团队的 Slack 工作区。工作区里的成员可以直接私聊或 @Waka。", { exact: true }).waitFor();
      await t.screenshot(zh, "all-configured-zh", { caption: "中文界面（成员）：「个人渠道」放 WhatsApp、Telegram、iMessage，「团队渠道」放 Slack，说明文字同样是一行。" });
      t.assert.deepEqual(zh.errors, []);
      await t.query('UPDATE "user" SET locale=$1 WHERE id=$2', ["en", member.userId]);

      const phone = await openChatApps(t, web, member, { viewport: { width: 390, height: 844 }, slack: as(member, state) });
      await phone.getByRole("button", { name: "Link Telegram", exact: true }).waitFor();
      await phone.getByRole("button", { name: "Link iMessage", exact: true }).waitFor();
      await t.screenshot(phone, "all-configured-390", { caption: "手机宽度 390：分组标题和说明换行正常，卡片里的按钮排到状态下面。" });
      t.assert.deepEqual(phone.errors, []);
    });

    await withWeb("chat-apps-telegram", { ...NO_WHATSAPP, ...TELEGRAM }, async (web) => {
      for (const person of [admin, member]) {
        const page = await openChatApps(t, web, person, { slack: as(person, slackState()) });
        await page.getByRole("button", { name: "Link Telegram", exact: true }).waitFor();
        t.assert.deepEqual(await groups(page), [["Personal chat apps", ["Telegram"]], ["Team chat apps", ["Slack"]], ["Not set up", ["WhatsApp", "iMessage"]]]);
        const notSetUp = page.getByRole("region", { name: "Not set up" });
        t.assert.equal(await notSetUp.getByRole("link", { name: "Setup guide" }).count(), person === admin ? 2 : 0);
        await t.screenshot(page, person === admin ? "telegram-only-admin" : "telegram-only-member", {
          caption: person === admin
            ? "没配置 WhatsApp 和 iMessage（管理员）：Telegram 在「Personal chat apps」，部署配好了 Slack 应用，Slack 在「Team chat apps」（未接入，可「Add to Slack」），WhatsApp、iMessage 在最后的「Not set up」，各带设置指南。"
            : "没配置 WhatsApp 和 iMessage（成员）：Slack 提示请管理员把 Waka 添加到 Slack；「Not set up」里的 WhatsApp、iMessage 提示请管理员开通，没有设置指南。",
        });
        t.assert.deepEqual(page.errors, []);
      }
    });

    // A deployment without a Slack app: Slack joins WhatsApp, Telegram and iMessage under "Not set up".
    await withWeb("chat-apps-none", NO_WHATSAPP, async (web) => {
      for (const person of [admin, member]) {
        const page = await openChatApps(t, web, person, { slack: as(person, slackState({ configured: false })) });
        t.assert.deepEqual(await groups(page), [["Not set up", ["WhatsApp", "Telegram", "iMessage", "Slack"]]]);
        const slack = page.getByRole("region", { name: "Not set up" }).getByRole("region", { name: "Slack" });
        if (person === admin) {
          await slack.getByText("Once it's on, your team can add Waka to Slack.").waitFor();
          const guide = new URL(await slack.getByRole("link", { name: "Setup guide" }).getAttribute("href"));
          t.assert.equal(guide.hash, "#slack");
          t.assert.equal(await slack.getByRole("link", { name: "Add to Slack" }).count(), 0);
        } else {
          await slack.getByText("Not available yet — ask your admin", { exact: true }).waitFor();
          t.assert.equal(await slack.getByRole("link").count(), 0);
        }
        await t.screenshot(page, person === admin ? "none-admin" : "none-member", {
          caption: person === admin
            ? "部署里一个聊天应用都没配置（管理员）：Slack 也没有配应用，和 WhatsApp、Telegram、iMessage 一起在「Not set up」，各带一个设置指南链接，没有「Add to Slack」。"
            : "一个都没配置（成员）：WhatsApp、Telegram、iMessage、Slack 都提示请管理员开通。",
        });
        t.assert.deepEqual(page.errors, []);
      }
    });
  } finally {
    telegram.close();
  }
}, { timeout: 600_000 });

test("Slack: an admin adds Waka to Slack in one click, sees what came back, and disconnects; members see the state", async (t) => {
  const admin = await t.user("Slack connect admin");
  const team = await t.team(admin, "Slack connect team");
  const member = await t.member(admin, team, "Slack connect member");
  const web = { url: t.base, pages: [] };
  const state = slackState();
  const slack = (person) => ({ team, state, admin: person === admin });
  const card = (page, group = "Team chat apps") => page.getByRole("region", { name: group }).getByRole("region", { name: "Slack" });
  const atChannels = (page) => page.waitForURL((url) => url.pathname === "/channels" && !url.search);
  const install = `/api/orgs/${team.id}/channels/slack/install`;
  // The notice from coming back from Slack (every line names Slack), apart from other live regions on the page.
  const notices = (page) => page.locator("[role=status], [role=alert]").filter({ hasText: /Slack/ });
  try {
    // Not connected: an admin gets "Add to Slack" and one line on what happens; no form, no secrets.
    const page = await openChatApps(t, web, admin, { slack: slack(admin) });
    const addToSlack = card(page).getByRole("link", { name: "Add to Slack", exact: true });
    await addToSlack.waitFor();
    t.assert.equal(await addToSlack.getAttribute("href"), install);
    t.assert.equal(await addToSlack.getAttribute("target"), null, "a full-page navigation, not a new tab");
    await card(page).getByText("Not connected", { exact: true }).waitFor();
    await card(page).getByText("You'll approve Waka in Slack, then come back here.", { exact: true }).waitFor();
    t.assert.equal(await page.getByRole("textbox").count(), 0);
    t.assert.equal(await page.getByText(/Bot User OAuth Token|Signing Secret|Create the Slack app/).count(), 0);
    await page.getByRole("button", { name: "Link WhatsApp", exact: true }).waitFor();
    await t.screenshot(page, "slack-admin-not-connected", { caption: "管理员、未接入：Slack 卡片只有一个带 Slack 标志的「Add to Slack」按钮，下面一句说明「去 Slack 里批准 Waka，然后会回到这里」。没有弹窗、没有要复制的 token 和密钥。" });

    const memberPage = await openChatApps(t, web, member, { slack: slack(member) });
    await card(memberPage).getByText("Ask a team admin to add Waka to Slack.", { exact: true }).waitFor();
    t.assert.equal(await card(memberPage).getByRole("link").count(), 0);
    t.assert.equal(await card(memberPage).getByRole("button").count(), 0);
    await t.screenshot(memberPage, "slack-member-not-connected", { caption: "成员、未接入：只有一句「Ask a team admin to add Waka to Slack.」，没有按钮。" });

    // One click: the browser leaves for Slack and comes back with ?slack=connected (mocked round trip).
    await addToSlack.click();
    const success = page.getByRole("status").filter({ hasText: "Slack is connected." });
    await success.waitFor();
    await atChannels(page);
    await card(page).getByText("Connected to Acme Inc", { exact: true }).waitFor();
    await card(page).getByText(/^· [A-Z][a-z]{2} \d{1,2}, \d{4}$/).waitFor();
    await card(page).getByText("DM Waka or @mention it in a channel it has joined.", { exact: true }).waitFor();
    const adminOpen = card(page).getByRole("link", { name: "Open chat", exact: true });
    await adminOpen.waitFor();
    t.assert.equal(await adminOpen.getAttribute("href"), "https://slack.com/app_redirect?app=AACME&team=TACME");
    await t.screenshot(page, "slack-connected-notice", { caption: "点「Add to Slack」→ 在 Slack 里批准 → 回到这里：顶部一条绿色提示「Slack is connected.」，地址栏里的 ?slack=connected 已经去掉；卡片变成「Connected to Acme Inc」和接入日期，主按钮为「Open chat」，次要按钮为「Disconnect」。" });
    await page.reload();
    await card(page).getByText("Connected to Acme Inc", { exact: true }).waitFor();
    t.assert.equal(await success.count(), 0, "the notice shows once; a reload doesn't bring it back");

    await memberPage.reload();
    await card(memberPage).getByText("Connected to Acme Inc", { exact: true }).waitFor();
    const memberOpen = card(memberPage).getByRole("link", { name: "Open chat", exact: true });
    await memberOpen.waitFor();
    t.assert.equal(await memberOpen.getAttribute("href"), "https://slack.com/app_redirect?app=AACME&team=TACME");
    t.assert.equal(await card(memberPage).getByRole("button").count(), 0);
    await t.screenshot(memberPage, "slack-member-connected", { caption: "成员看到已接入的工作区和主按钮「Open chat」，没有「Disconnect」。" });

    // Disconnect asks first and says Waka leaves that Slack workspace.
    await card(page).getByRole("button", { name: "Disconnect", exact: true }).click();
    const confirm = page.getByRole("alertdialog", { name: "Disconnect Slack?" });
    await confirm.getByText("Waka will be removed from this Slack workspace and stop replying there. An admin can add it again.", { exact: true }).waitFor();
    await t.screenshot(page, "slack-disconnect-confirm", { caption: "「Disconnect」先确认：说明断开后 Waka 会从这个 Slack 工作区移除、不再在那里回复，管理员可以重新添加。" });
    await confirm.getByRole("button", { name: "Disconnect", exact: true }).click();
    await addToSlack.waitFor();
    await card(page).getByText("Not connected", { exact: true }).waitFor();
    t.assert.deepEqual(page.slackRequests.filter((method) => method === "DELETE"), ["DELETE"]);
    await t.screenshot(page, "slack-admin-disconnected", { caption: "断开后卡片回到「Not connected」和「Add to Slack」，可以重新添加。" });
    t.assert.deepEqual(memberPage.slackRequests.filter((method) => method !== "GET"), []);

    // Every result Slack's callback can send back gets its own line; an unknown one is just dropped from the address.
    for (const [result, message] of [
      ["denied", "You cancelled in Slack, so Slack isn't connected."],
      ["invalid_state", "That Slack approval expired or was opened in another browser. Click Add to Slack again."],
      ["forbidden", "Only team admins can add Waka to Slack."],
      ["workspace_taken", "That Slack workspace is already connected to another Waka team. Disconnect it there first."],
      ["exchange_failed", "Slack didn't finish connecting. Try again."],
      ["not_configured", "Slack isn't set up for Waka yet."],
    ]) {
      await page.goto(`${web.url}/channels?slack=${result}`);
      await page.getByRole("alert").filter({ hasText: message }).waitFor();
      await atChannels(page);
      await addToSlack.waitFor();
      if (result === "denied" || result === "workspace_taken") {
        await t.screenshot(page, `slack-result-${result}`, {
          caption: result === "denied"
            ? "在 Slack 里点了取消：回来后顶部红色提示「你在 Slack 里取消了，Slack 没有接入」，卡片还是「Add to Slack」，可以再试。"
            : "这个 Slack 工作区已经接到别的 Waka 团队：提示说清楚原因和做法（先去那个团队解除）。其余几种结果（授权过期、不再是管理员、Slack 换取失败、部署没配 Slack）也各有一句。",
        });
      }
    }
    await notices(page).getByRole("button", { name: "Close", exact: true }).click();
    t.assert.equal(await notices(page).count(), 0, "the notice can be dismissed");
    await page.goto(`${web.url}/channels?slack=bogus`);
    await atChannels(page);
    await addToSlack.waitFor();
    t.assert.equal(await notices(page).count(), 0);
    t.assert.deepEqual(page.errors, []);
    t.assert.deepEqual(memberPage.errors, []);

    // Chinese, coming back from a refused workspace.
    await t.query('UPDATE "user" SET locale=$1 WHERE id=$2', ["zh", admin.userId]);
    const zh = await openChatApps(t, web, admin, { locale: "zh", slack: slack(admin), path: "/channels?slack=workspace_taken" });
    await zh.getByRole("alert").filter({ hasText: "这个 Slack 工作区已接入另一个 Waka 团队，请先在那个团队里解除接入。" }).waitFor();
    const zhCard = card(zh, "团队渠道");
    await zhCard.getByRole("link", { name: "添加到 Slack", exact: true }).waitFor();
    await zhCard.getByText("在 Slack 里批准 Waka 后，会回到这里。", { exact: true }).waitFor();
    await atChannels(zh);
    await t.screenshot(zh, "slack-zh", { caption: "中文界面：按钮是「添加到 Slack」，下面一句「在 Slack 里批准 Waka 后，会回到这里」；从 Slack 回来时的提示也是中文。" });
    t.assert.deepEqual(zh.errors, []);
    await t.query('UPDATE "user" SET locale=$1 WHERE id=$2', ["en", admin.userId]);

    // Phone width, just back from Slack.
    state.connected = false;
    const phone = await openChatApps(t, web, admin, { viewport: { width: 390, height: 844 }, slack: slack(admin) });
    await card(phone).getByRole("link", { name: "Add to Slack", exact: true }).click();
    await phone.getByRole("status").filter({ hasText: "Slack is connected." }).waitFor();
    await card(phone).getByText("Connected to Acme Inc", { exact: true }).waitFor();
    await atChannels(phone);
    t.assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal scroll");
    await t.screenshot(phone, "slack-connected-390", { caption: "手机宽度 390：添加成功的提示和已接入的 Slack 卡片，按钮排到状态下面，不出现横向滚动。" });
    t.assert.deepEqual(phone.errors, []);
  } finally {
    for (const p of web.pages) await p.close().catch(() => {});
  }
}, { timeout: 300_000 });
