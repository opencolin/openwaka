// A scheduled task can run separately each time: a fresh session with its own task memory and recent run outcomes.
import { createServer } from "node:http";
import { once } from "node:events";

import { test, waitFor } from "../harness.mjs";

const modelId = "anthropic/claude-sonnet-5.5";
const sse = (part) => `data: ${JSON.stringify(part)}\n\n`;
const finish = (toolCalls) => ({
  type: "finish",
  finishReason: { unified: toolCalls ? "tool-calls" : "stop" },
  providerMetadata: { gateway: { cost: "0.000080" } },
  usage: { inputTokens: { total: 10, noCache: 10 }, outputTokens: { total: 5, text: 5 } },
});
const reply = (id, text) => sse({ type: "text-start", id }) + sse({ type: "text-delta", id, delta: text }) + sse({ type: "text-end", id }) + sse(finish(false));

function lastUserText(prompt) {
  const user = prompt.filter((message) => message.role === "user").at(-1);
  const content = Array.isArray(user?.content) ? user.content : [{ type: "text", text: String(user?.content ?? "") }];
  return content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
}

const INTRO = "Hi, I'm Waka.";
const SECRET = "ORBIT-7421";
const INSTRUCTION = "Check the vendor release notes.";
const NOTE = "The vendor moved its release day to Wednesday.";
const FIRST = "First run saved the vendor note.";
const SECOND = "Second run sees the task note and the last run.";

test("web: console tasks default to personal task mode with simplified form, show target selector only for multi-channel, and preserve existing metadata on edit", async (t) => {
  const owner = await t.user("Task Mode Owner");
  const team = await t.team(owner, "Task Mode Team");
  const requests = [];
  let saved = false;
  let gap = null;

  const gateway = createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/v1/models/catalog") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        models: [{ slug: modelId, providers: [{ provider: "anthropic", providerModelId: "claude-sonnet-5.5", contextWindowTokens: 200_000 }] }],
        providerAliases: {},
      }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.method !== "POST" || !req.url?.endsWith("/language-model")) return void res.writeHead(404).end();
    const input = JSON.parse(Buffer.concat(chunks).toString());
    const said = lastUserText(input.prompt);
    const full = JSON.stringify(input.prompt);
    res.setHeader("content-type", "text/event-stream");
    if (said.includes("opened web chat with you for the first time")) return void res.end(reply("intro", INTRO));
    if (!said.includes(INSTRUCTION)) return void res.end(reply("chat", said.includes(SECRET) ? `Noted ${SECRET}.` : `echo: ${said}`));
    requests.push({ input, tools: (input.tools ?? []).map((tool) => tool.name) });
    // #e2e A delivered message may be reporting a gap, not a successful check.
    if (gap) {
      const id = "gap-" + gap;
      if (input.prompt.some((message) => message.role === "tool" && message.content.some((part) => part.toolCallId === id))) {
        return void res.end(reply(id + "-reply", gap === "blocked" ? "Could not check the vendor file." : "Checked release notes. Could not check the vendor file."));
      }
      return void res.end(sse({ type: "tool-call", toolCallId: id, toolName: "report_problem",
        input: JSON.stringify({ problem: "source_unavailable", outcome: gap, what: "Missing vendor file" }) }) + sse(finish(true)));
    }
    // #e2e task-memory: the first run saves a finding to task memory, the second must recall it.
    const result = input.prompt.some((message) => message.role === "tool" && message.content.some((part) => part.toolCallId === "task-note"));
    if (!saved && !result) {
      saved = true;
      return void res.end(sse({ type: "tool-call", toolCallId: "task-note", toolName: "task__save_memory", input: JSON.stringify({ text: NOTE }) }) + sse(finish(true)));
    }
    if (result) return void res.end(reply("first", FIRST));
    const sees = full.includes(NOTE) && /Recent runs of this task, newest first[^"]*succeeded/.test(full) && !full.includes(SECRET);
    res.end(reply("second", sees ? SECOND : "Second run missed its context."));
  }).listen(0, "127.0.0.1");
  await once(gateway, "listening");

  let web;
  try {
    const { PORT, BETTER_AUTH_URL, WAKA_NEXT_DIST_DIR, ...stackEnv } = t.stack.env;
    web = await t.stack.startWeb("web-schedule", {
      ...stackEnv,
      WAKA_E2E_GATEWAY_ORIGIN: `http://127.0.0.1:${gateway.address().port}`,
      WAKA_MODEL: modelId,
      AI_GATEWAY_API_KEY: "test-gateway-key",
      RESEND_API_KEY: "",
    }, { cleanEnv: true });

    // The member's chat holds something the separate run must not see.
    const page = await t.page(owner);
    await page.goto(web.url + "/chat");
    const input = page.getByRole("textbox", { name: "Message Waka" });
    const replies = page.locator(".is-assistant");
    await replies.filter({ hasText: INTRO }).waitFor({ timeout: 90_000 });
    await page.getByRole("button", { name: "Send" }).waitFor();
    await input.fill(`Remember code ${SECRET} for later.`);
    await input.press("Enter");
    await replies.filter({ hasText: `Noted ${SECRET}.` }).waitFor({ timeout: 60_000 });

    // Create the task in the console: single channel hides Send to, Who can see it, and How it runs,
    // and saves as a personal task running separately each time (task mode).
    await page.goto(web.url + "/reminders");
    await page.getByRole("button", { name: "New task", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill("Vendor watch");
    await dialog.getByLabel("What should Waka do?").fill(INSTRUCTION);
    t.assert.equal(await dialog.getByText("Send to", { exact: true }).count(), 0);
    t.assert.equal(await dialog.getByText("Who can see it", { exact: true }).count(), 0);
    t.assert.equal(await dialog.getByText("How it runs", { exact: true }).count(), 0);
    await t.screenshot(page, "form-web-only-en", { caption: "英文界面（仅网页聊天）：新建定时任务弹窗只保留标题、指令与重复时间，隐藏发到哪里、谁能看到与运行方式。" });
    await dialog.getByRole("button", { name: "Create task" }).click();
    await page.getByRole("button", { name: "Open Vendor watch", exact: true }).waitFor({ timeout: 30_000 });
    const tasksPath = `/api/orgs/${team.id}/reminders`;
    const task = (await t.api(owner, tasksPath)).items.find((item) => item.title === "Vendor watch");
    t.assert.equal(task.channel, "web");
    t.assert.equal(task.contextMode, "task");
    t.assert.equal(task.visibility, "personal");

    // Two due runs: each starts a fresh session. Each run turns the task into an hourly interval whose only due slot is a
    // distinct minute fixed from one base, so the second run never reuses the first run's occurrence. Both slots stay
    // inside the interval catch-up window (half the interval). The whole schedule changes in one UPDATE so the row
    // satisfies reminder_schedule_check after every statement.
    const [{ base }] = await t.query(`SELECT date_trunc('minute', now()) AS base`);
    const run = async (count, minutesAgo) => {
      const slot = new Date(base.getTime() - minutesAgo * 60_000);
      await t.query(`UPDATE reminder SET kind = 'interval', "everyMinutes" = 60, weekdays = '{}', "minuteOfDay" = NULL, "dayOfMonth" = NULL,
        "localStart" = $2::timestamptz AT TIME ZONE "timeZone", "nextRunAt" = $2::timestamptz AT TIME ZONE 'UTC' WHERE id = $1`, [task.id, slot]);
      const tick = await fetch(web.url + "/eve/v1/dev/schedules/reminders", { method: "POST" });
      t.assert.equal(tick.status, 200, await tick.text());
      await waitFor(async () => {
        const runs = (await t.api(owner, tasksPath)).items.find((item) => item.id === task.id)?.runs ?? [];
        return runs.length === count && runs.every((item) => item.status === "delivered");
      }, { timeout: 90_000, message: `scheduled run ${count} to be delivered` });
    };
    await run(1, 10);
    await run(2, 5);
    // scheduledAt is stored as UTC without a zone; compare in SQL so the runner's time zone does not matter.
    const slots = await t.query(`SELECT round(extract(epoch FROM ($2::timestamptz AT TIME ZONE 'UTC') - "scheduledAt") / 60)::int AS "minutesAgo"
      FROM reminder_occurrence WHERE "reminderId" = $1 ORDER BY "scheduledAt"`, [task.id, base]);
    t.assert.deepEqual(slots.map((row) => row.minutesAgo), [10, 5]);

    const [first, , second] = requests;
    t.assert.ok(first.tools.includes("task__save_memory"), "a task-mode run can write its task memory");
    t.assert.ok(!first.tools.includes("personal__save_memory"), "a scheduled run cannot change personal memory");
    t.assert.ok(!JSON.stringify(first.input.prompt).includes(SECRET), "the separate run does not see the chat's history");
    t.assert.match(JSON.stringify(first.input.prompt), /none finished yet/);
    t.assert.ok(second, "the second run called the model");

    await page.goto(web.url + "/chat");
    await replies.filter({ hasText: SECOND }).waitFor({ timeout: 30_000 });
    t.assert.equal(await replies.filter({ hasText: "missed its context" }).count(), 0);
    await t.screenshot(page, "second-run-result", { caption: "第二次独立运行读到了第一次存进任务记忆的结论和上次运行成功的状态，但看不到聊天里提过的口令。" });

    await page.goto(`${web.url}/reminders/${task.id}`);
    await page.getByText("Separately each time", { exact: true }).waitFor();
    await page.getByText("Private", { exact: true }).waitFor();
    await t.screenshot(page, "detail-mode", { caption: "任务详情页确认网页端新建的任务默认私有且每次独立运行。" });

    gap = "blocked";
    await run(3, 3);
    gap = "partial";
    await run(4, 1);
    gap = null;
    t.assert.match(JSON.stringify(requests.at(-1).input.prompt), /Recent runs of this task, newest first[^"]*blocked/);
    await page.goto(`${web.url}/reminders/${task.id}?tab=runs`);
    const runs = page.getByRole("tabpanel");
    for (const label of ["Task blocked", "Partially completed", "Completed"]) {
      await runs.getByText(label, { exact: true }).first().waitFor();
    }
    t.assert.equal(await runs.getByText("Sent", { exact: true }).count(), 0);
    t.assert.equal(await runs.getByText("Completed", { exact: true }).count(), 2);
    t.assert.match(await runs.getByText("Partially completed", { exact: true }).getAttribute("class"), /text-orange/);
    t.assert.match(await runs.getByText("Task blocked", { exact: true }).getAttribute("class"), /text-destructive/);
    await t.screenshot(page, "task-outcomes", { caption: "All four messages arrived. The two latest runs report a partial check and a blocked check." });
    await page.goto(web.url + "/chat");
    await replies.getByText("Checked release notes. Could not check the vendor file.", { exact: true }).waitFor();
    await replies.getByText("Could not check the vendor file.", { exact: true }).waitFor();
    t.assert.equal(await replies.filter({ hasText: /Partially completed|Task blocked/i }).count(), 0);
    await replies.getByText("Checked release notes. Could not check the vendor file.", { exact: true }).evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await t.screenshot(page, "task-gaps", { caption: "The notifications identify what Waka could not check." });

    // Link WhatsApp so the member has 2 target channels: Send to appears on create, while Who can see it and How it runs remain hidden.
    const [{ id: memberId }] = await t.query(
      `SELECT id FROM member WHERE "organizationId" = $1 AND "userId" = $2`,
      [team.id, owner.userId],
    );
    await t.query(
      `INSERT INTO whatsapp_binding ("memberId", "waUserId", "boundAt") VALUES ($1, $2, now())`,
      [memberId, `wa-e2e-${owner.userId}`],
    );
    await page.goto(web.url + "/reminders");
    await page.getByRole("button", { name: "New task", exact: true }).first().click();
    const multiDialog = page.getByRole("dialog");
    await multiDialog.getByText("Send to", { exact: true }).waitFor();
    t.assert.equal(await multiDialog.getByText("Who can see it", { exact: true }).count(), 0);
    t.assert.equal(await multiDialog.getByText("How it runs", { exact: true }).count(), 0);
    await multiDialog.getByLabel("Title").fill("WhatsApp digest");
    await multiDialog.getByLabel("What should Waka do?").fill("Send the weekly digest.");
    await multiDialog.getByRole("combobox", { name: "Send to" }).click();
    await page.getByRole("option", { name: "My WhatsApp" }).click();
    await t.screenshot(page, "form-multi-channel-en", { caption: "关联 WhatsApp 后（2 个可选渠道），新建弹窗自动显示「Send to」下拉框并可切换到 WhatsApp；其余两项仍隐藏。" });
    await multiDialog.getByRole("button", { name: "Create task" }).click();
    await page.getByRole("button", { name: "Open WhatsApp digest", exact: true }).waitFor({ timeout: 30_000 });
    const waTask = (await t.api(owner, tasksPath)).items.find((item) => item.title === "WhatsApp digest");
    t.assert.equal(waTask.channel, "whatsapp");
    t.assert.equal(waTask.visibility, "personal");
    t.assert.equal(waTask.contextMode, "task");

    // Seed an existing personal conversation-mode task and an org team task, then verify Edit hides all three
    // sections (even with 2 channels linked) and preserves visibility & contextMode on save.
    const convoCreated = await t.api(owner, tasksPath, {
      method: "POST",
      body: {
        title: "Chat follow-up",
        instruction: "Follow up in the chat.",
        schedule: { kind: "weekly", time: "10:00", weekdays: [1, 2, 3, 4, 5] },
        platform: "web",
        visibility: "personal",
        contextMode: "conversation",
      },
    });
    const teamCreated = await t.api(owner, tasksPath, {
      method: "POST",
      body: {
        title: "Team weekly",
        instruction: "Post team summary.",
        schedule: { kind: "weekly", time: "11:00", weekdays: [1] },
        platform: "web",
        visibility: "org",
        contextMode: "task",
      },
    });

    await page.goto(`${web.url}/reminders/${convoCreated.reminder.id}`);
    await page.getByText("In the chat", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const editConvoDialog = page.getByRole("dialog");
    await editConvoDialog.getByLabel("Title").fill("Chat follow-up renamed");
    t.assert.equal(await editConvoDialog.getByText("Send to", { exact: true }).count(), 0);
    t.assert.equal(await editConvoDialog.getByText("Who can see it", { exact: true }).count(), 0);
    t.assert.equal(await editConvoDialog.getByText("How it runs", { exact: true }).count(), 0);
    await editConvoDialog.getByRole("button", { name: "Save task" }).click();
    await page.getByRole("heading", { name: "Chat follow-up renamed" }).waitFor({ timeout: 30_000 });
    const convoAfter = (await t.api(owner, `${tasksPath}/${convoCreated.reminder.id}`)).reminder;
    t.assert.equal(convoAfter.visibility, "personal");
    t.assert.equal(convoAfter.contextMode, "conversation");

    await page.goto(`${web.url}/reminders/${teamCreated.reminder.id}`);
    await page.getByText("Team", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const editTeamDialog = page.getByRole("dialog");
    await editTeamDialog.getByLabel("Title").fill("Team weekly renamed");
    t.assert.equal(await editTeamDialog.getByText("Send to", { exact: true }).count(), 0);
    t.assert.equal(await editTeamDialog.getByText("Who can see it", { exact: true }).count(), 0);
    t.assert.equal(await editTeamDialog.getByText("How it runs", { exact: true }).count(), 0);
    await editTeamDialog.getByRole("button", { name: "Save task" }).click();
    await page.getByRole("heading", { name: "Team weekly renamed" }).waitFor({ timeout: 30_000 });
    const teamAfter = (await t.api(owner, `${tasksPath}/${teamCreated.reminder.id}`)).reminder;
    t.assert.equal(teamAfter.visibility, "org");
    t.assert.equal(teamAfter.contextMode, "task");
    t.assert.deepEqual(page.errors, []);

    // Chinese UI walkthrough: multi-channel create, single-channel create, and edit.
    await t.query(`update "user" set locale = 'zh' where id = $1`, [owner.userId]);
    const zh = await t.page(owner, { locale: "zh" });
    await zh.goto(web.url + "/reminders");
    await zh.getByRole("button", { name: "新建任务", exact: true }).first().click();
    const zhMultiDialog = zh.getByRole("dialog");
    await zhMultiDialog.getByText("发到", { exact: true }).waitFor();
    t.assert.equal(await zhMultiDialog.getByText("谁能看到", { exact: true }).count(), 0);
    t.assert.equal(await zhMultiDialog.getByText("运行方式", { exact: true }).count(), 0);
    await t.screenshot(zh, "form-zh-multi", { caption: "中文界面（多渠道）：关联 WhatsApp 时显示「发到」下拉框，不显示「谁能看到」和「运行方式」。" });
    await zhMultiDialog.getByRole("button", { name: "取消", exact: true }).click();

    await t.query(`DELETE FROM whatsapp_binding WHERE "memberId" = $1`, [memberId]);
    await zh.reload();
    await zh.getByRole("button", { name: "新建任务", exact: true }).first().click();
    const zhSingleDialog = zh.getByRole("dialog");
    await zhSingleDialog.getByLabel("标题").waitFor();
    t.assert.equal(await zhSingleDialog.getByText("发到", { exact: true }).count(), 0);
    t.assert.equal(await zhSingleDialog.getByText("谁能看到", { exact: true }).count(), 0);
    t.assert.equal(await zhSingleDialog.getByText("运行方式", { exact: true }).count(), 0);
    await t.screenshot(zh, "form-zh-single", { caption: "中文界面（仅网页聊天）：新建弹窗只保留标题、指令和重复时间，三项冗余控件均已隐藏。" });
    await zhSingleDialog.getByRole("button", { name: "取消", exact: true }).click();

    await zh.goto(`${web.url}/reminders/${task.id}`);
    await zh.getByText("每次独立运行", { exact: true }).waitFor();
    await zh.getByRole("button", { name: "编辑", exact: true }).click();
    const zhEditDialog = zh.getByRole("dialog");
    await zhEditDialog.getByLabel("标题").waitFor();
    t.assert.equal(await zhEditDialog.getByText("发到", { exact: true }).count(), 0);
    t.assert.equal(await zhEditDialog.getByText("谁能看到", { exact: true }).count(), 0);
    t.assert.equal(await zhEditDialog.getByText("运行方式", { exact: true }).count(), 0);
    await t.screenshot(zh, "form-zh-edit", { caption: "中文界面：编辑定时任务弹窗同样不显示发到、谁能看到与运行方式。" });
    t.assert.deepEqual(zh.errors, []);
  } finally {
    await web?.stop();
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
  }
}, { timeout: 300_000 });
