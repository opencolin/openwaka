import { randomUUID } from "node:crypto";
import { test } from "../harness.mjs";

test("billing: team and personal usage, date ranges and the mobile layout", async t => {
  const admin = await t.user("Alex Chen");
  const team = await t.team(admin, "Studio");
  const member = await t.member(admin, team, "Maya Silva");

  async function seed(user, platform, task) {
    const chat = randomUUID();
    const reminder = randomUUID();
    await t.query(`INSERT INTO chat (id, "organizationId", platform, "channelId", "chatType") VALUES ($1,$2,$3,$1,'p2p')`,
      [chat, team.id, platform]);
    if (task) await t.query(`INSERT INTO reminder
      (id, "organizationId", "chatId", "createdByUserId", title, instruction, visibility, kind, "timeZone", "localStart", "updatedAt")
      VALUES ($1,$2,$3,$4,$5,'Update report',$6,'once','UTC',now(),now())`,
      [reminder, team.id, chat, user.userId, task, user === admin ? "org" : "personal"]);
    for (let i = 0; i < 30; i++) {
      if (task ? i % 7 !== 0 : i % 4 === 1) continue;
      const turn = randomUUID();
      const anchor = task ? "eve-" + turn : turn;
      const at = new Date(Date.now() - (i * 86_400_000 + 2_000)).toISOString();
      if (task) {
        await t.query(`INSERT INTO message (id, "organizationId", "chatId", role, parts, "turnId", "createdAt")
          VALUES ($1,$2,$3,'user','[]',$1,$4)`, [turn, team.id, chat, at]);
        await t.query(`INSERT INTO reminder_occurrence (id, "reminderId", "messageId", "scheduledAt", status)
          VALUES ($1,$2,$3,$4,'executed')`, [randomUUID(), reminder, turn, at]);
      }
      const cost = (5 + (i * 17 + platform.length * 7) % 31) * (user === admin ? 5000 : 2500);
      await t.query(`INSERT INTO message (id, "organizationId", "chatId", role, parts, "turnId", "createdAt", "createdByUserId")
        VALUES ($1,$2,$3,'user','[]',$1,$4,$5)`, [anchor, team.id, chat, at, task && user === admin ? null : user.userId]);
      await t.query(`INSERT INTO message (id, "organizationId", "chatId", role, parts, "turnId", "createdAt", status, "costMicrosUsd")
        VALUES ($1,$2,$3,'assistant','[]',$4,$5,'done',$6)`, [randomUUID(), team.id, chat, anchor, at, cost]);
    }
  }

  await seed(admin, "slack");
  await seed(member, "web");
  await seed(admin, "web", "Weekly sales report");
  await seed(member, "web", "Personal forecast");

  const page = await t.page(admin, { viewport: { width: 1440, height: 1100 } });
  const requests = [];
  page.on("request", req => {
    if (new URL(req.url()).pathname.endsWith("/billing")) requests.push(req.url());
  });
  await page.goto("/billing");
  await page.getByRole("heading", { name: "Credits", exact: true }).waitFor();
  const initialReads = requests.length;
  await page.getByRole("tab", { name: "Usage" }).click();
  await page.getByRole("heading", { name: "Team usage" }).waitFor();
  await page.getByRole("heading", { name: "By member" }).waitFor();
  t.assert.equal(new URL(page.url()).searchParams.get("tab"), "usage");
  t.assert.equal(requests.length, initialReads);
  await page.reload();
  await page.getByRole("region", { name: "By member" }).getByText("Maya Silva").waitFor();
  await page.getByRole("region", { name: "By scheduled task" }).getByText("Weekly sales report").waitFor();
  await page.getByRole("region", { name: "By channel" }).getByText("Slack").waitFor();
  t.assert.equal(await page.getByText("Personal forecast").count(), 0);
  const bars = page.getByRole("group", { name: /Daily credits/ }).getByRole("button");
  await t.waitFor(async () => await bars.count() === 30);
  await t.waitFor(async () => !await page.locator("dl").getByText("—").count());
  t.assert.doesNotMatch(await page.locator("dl").innerText(), /\$/);
  await t.screenshot(page, "admin-30d", { caption: "Admins see team spend by member, scheduled task and channel. Other members’ personal tasks share one row." });
  await page.getByRole("button", { name: "7d", exact: true }).click();
  await t.waitFor(async () => await bars.count() === 7);
  await bars.first().focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  t.assert.ok(await bars.nth(2).evaluate(el => el === document.activeElement));
  const focusedDay = await bars.nth(2).getAttribute("aria-label");
  t.assert.match(focusedDay, /credits/);
  await page.getByRole("tooltip", { name: focusedDay, exact: true }).waitFor();
  await t.screenshot(page, "admin-7d", { caption: "Keyboard focus shows the date and daily cost for the seven-day view." });
  await bars.last().hover();
  await page.getByRole("tooltip", { name: await bars.last().getAttribute("aria-label"), exact: true }).waitFor();
  await page.getByRole("button", { name: "30d", exact: true }).click();
  await t.waitFor(async () => await bars.count() === 30);
  await page.getByRole("button", { name: "90d", exact: true }).click();
  await t.waitFor(async () => await bars.count() === 90);
  await page.getByRole("button", { name: "Current cycle" }).click();
  await page.getByText("No current billing cycle. Showing the last 30 days.").waitFor();
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("heading", { name: "Credits", exact: true }).waitFor();
  t.assert.equal(new URL(page.url()).searchParams.has("tab"), false);

  const self = await t.page(member);
  await self.goto("/billing?tab=usage");
  await self.getByRole("heading", { name: "Your usage" }).waitFor();
  await self.getByText("Personal forecast").waitFor();
  t.assert.doesNotMatch(await self.locator("body").innerText(), /By member|Alex Chen|Weekly sales report/);
  await t.waitFor(async () => !await self.locator("dl").getByText("—").count());
  await t.screenshot(self, "member", { caption: "Members see their own costs and personal task names alongside the shared balance." });

  await t.query('UPDATE "user" SET locale=$1 WHERE id=$2', ["zh", admin.userId]);
  const mobile = await t.page(admin, { locale: "zh", viewport: { width: 375, height: 812 } });
  await mobile.goto("/billing?tab=usage");
  await mobile.getByRole("heading", { name: "团队用量" }).waitFor();
  await mobile.getByRole("heading", { name: "按渠道" }).waitFor();
  t.assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth &&
    [...document.querySelectorAll("figure, section, table")].every(el => el.getBoundingClientRect().right <= window.innerWidth)));
  await t.waitFor(async () => !await mobile.locator("dl").getByText("—").count());
  await t.screenshot(mobile, "mobile-zh", { caption: "The Chinese usage page stacks the breakdowns at 375 pixels." });
  for (const screen of [page, self, mobile]) t.assert.deepEqual(screen.errors, []);
}, { billing: true, timeout: 240_000 });
