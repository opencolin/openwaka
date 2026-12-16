import { workspaceFileCall } from "../workspace-file.mjs";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

import { test, waitFor } from "../harness.mjs";

const model = "anthropic/claude-sonnet-5.5";
const line = "+14155550100";
const sender = "+14155550123";
const linqSecret = `whsec_${Buffer.from("e2e-linq-webhook-secret").toString("base64")}`;
// A one-pixel PNG: the photo the member sends.
const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("Chat apps explains iMessage setup to admins and members when no provider is configured", async (t) => {
  const admin = await t.user("iMessage setup admin");
  const team = await t.team(admin, "iMessage setup");
  const member = await t.member(admin, team, "iMessage setup member");
  for (const [person, guidance, caption] of [
    [admin, "Not set up · Once it's on, your team can text Waka from iMessage.",
      "An admin sees that iMessage is not set up, what it would give the team, and a link to the setup guide."],
    [member, "Not available yet — ask your admin", "A member only learns that iMessage is not available yet and to ask their admin."],
  ]) {
    const page = await t.page(person);
    await page.goto(t.stack.webUrl + "/channels");
    const card = page.getByRole("region", { name: "Not set up" }).getByRole("region", { name: "iMessage" });
    await card.getByText(guidance, { exact: true }).waitFor();
    // The other apps' cards load on their own; wait for them so the page is complete.
    await page.locator("main [data-slot=skeleton]").first().waitFor({ state: "detached" });
    t.assert.equal(await page.getByRole("region", { name: "Personal chat apps" }).getByRole("region", { name: "iMessage" }).count(), 0);
    t.assert.equal(await page.getByRole("button", { name: "Link iMessage", exact: true }).count(), 0);
    // Only admins get the setup guide; the page never names environment variables.
    const guide = card.getByRole("link", { name: "Setup guide" });
    t.assert.equal(await guide.count(), person === admin ? 1 : 0);
    if (person === admin) t.assert.match(await guide.getAttribute("href"), /self-host-on-vercel\.md#imessage$/);
    t.assert.equal(await page.getByText(/LINQ_|PHOTON_/).count(), 0);
    await t.screenshot(page, person === admin ? "admin-setup" : "member-setup", { caption });
    t.assert.deepEqual(page.errors, []);
  }
});

test("iMessage through Linq links a member, answers, reads a file, approves and delivers a task, and requires linking after unlink", async (t) => {
  const admin = await t.user("iMessage admin");
  const team = await t.team(admin, "iMessage shop");
  const member = await t.member(admin, team, "iMessage member");
  const [{ id: memberId }] = await t.query('SELECT id FROM member WHERE "organizationId" = $1 AND "userId" = $2', [team.id, member.userId]);
  const sent = [];
  const uploads = [];
  const modelCalls = [];
  // One server plays Linq (its API and the media it hosts) and the AI Gateway.
  const fake = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const input = body.length && req.headers["content-type"]?.startsWith("application/json") ? JSON.parse(body.toString()) : {};
    const path = req.url ?? "";
    const json = (value) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (path === "/v1/models/catalog") {
      json({
        models: [{ slug: model, providers: [{ provider: "anthropic", providerModelId: "claude-sonnet-5.5", contextWindowTokens: 200_000 }] }],
        providerAliases: {},
      });
    } else if (path.endsWith("/language-model")) {
      modelCalls.push(input);
      const prompt = JSON.stringify(input.prompt);
      // What the member said last; the tool results of the same turn come after it.
      const said = JSON.stringify(input.prompt.findLast(({ role }) => role === "user"));
      const file = workspaceFileCall(prompt);
      const schedule = said.includes("Schedule iMessage test") && !prompt.includes("imessage-task");
      const reply = said.includes("[Scheduled task") ? "Scheduled iMessage reply."
        : said.includes("Schedule iMessage test") ? "iMessage task saved."
        : said.includes("#e2e workspace file") ? "Workspace file delivered."
        : said.includes("What is on this receipt?") ? "One coffee, 12 reais."
        : said.includes("Book the meeting room") ? "The meeting room is booked."
        : said.includes("for Friday at 10") ? "Friday at 10 it is." : "Hello from iMessage.";
      const output = file ? [file] : schedule ? [{
        type: "tool-call", toolCallId: "imessage-task", toolName: "schedule_task",
        input: JSON.stringify({ title: "iMessage test", instruction: "Run the iMessage test", kind: "interval", everyMinutes: 30 }),
      }] : [
        { type: "text-start", id: "reply" },
        { type: "text-delta", id: "reply", delta: reply },
        { type: "text-end", id: "reply" },
      ];
      output.push({
        type: "finish", finishReason: { unified: file || schedule ? "tool-calls" : "stop" },
        providerMetadata: { gateway: { cost: "0.000080" } },
        usage: { inputTokens: { total: 10, noCache: 10 }, outputTokens: { total: 5, text: 5 } },
      });
      res.writeHead(200, { "content-type": "text/event-stream" }).end(output.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(""));
    } else if (path === "/media/receipt.png") {
      res.writeHead(200, { "content-type": "image/png" }).end(photo);
    } else if (path === "/v3/attachments") {
      // Linq takes a file in two steps: Waka registers it, then uploads the bytes to the address it gets back.
      const upload = { id: `attachment-${uploads.length + 1}`, ...input };
      uploads.push(upload);
      json({ attachment_id: upload.id, upload_url: `${fakeOrigin}/uploads/${upload.id}`, http_method: "PUT", required_headers: { "content-type": input.content_type } });
    } else if (path.startsWith("/uploads/")) {
      uploads.find(({ id }) => path === `/uploads/${id}`).bytes = body.toString();
      res.end();
    } else if (/^\/v3\/chats\/[^/]+\/messages$/.test(path)) {
      const chatId = path.split("/")[3];
      sent.push({ chatId, parts: input.message.parts });
      json({ chat_id: chatId, message: { id: randomUUID(), parts: input.message.parts, created_at: new Date().toISOString() } });
    } else if (/^\/v3\/chats\/[^/]+\/(typing|read)$/.test(path)) {
      res.writeHead(204).end();
    } else {
      res.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await once(fake, "listening");
  const fakeOrigin = `http://127.0.0.1:${fake.address().port}`;
  const { PORT, BETTER_AUTH_URL, WAKA_NEXT_DIST_DIR, ...stackEnv } = t.stack.env;
  let web;
  try {
    web = await t.stack.startWeb("web-imessage", {
      ...stackEnv,
      LINQ_PHONE_NUMBER: line,
      LINQ_API_KEY: "e2e-linq-api-key",
      LINQ_WEBHOOK_SECRET: linqSecret,
      LINQ_API_BASE_URL: fakeOrigin,
      WAKA_E2E_GATEWAY_ORIGIN: fakeOrigin,
      WAKA_MODEL: model,
      AI_GATEWAY_API_KEY: "test-gateway-key",
      WAKA_E2E_BASE_SANDBOX: "1",
      AISA_API_KEY: "",
    }, { cleanEnv: true });
    const chatId = randomUUID();
    /** A Linq webhook, signed as Standard Webhooks sign it; `key` null sends it unsigned. */
    function webhook(event, key = linqSecret) {
      const body = JSON.stringify(event);
      const id = `msg_${randomUUID()}`;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = key && createHmac("sha256", Buffer.from(key.slice("whsec_".length), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
      return fetch(web.url + "/eve/v1/imessage", {
        method: "POST", body,
        headers: { "content-type": "application/json", ...(key && { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` }) },
      });
    }
    function text(value, { chat = chatId, isGroup = false, media = [] } = {}) {
      return {
        api_version: "v3", event_type: "message.received", event_id: randomUUID(), created_at: new Date().toISOString(),
        data: {
          id: randomUUID(), direction: "inbound", service: "iMessage", sent_at: new Date().toISOString(),
          chat: { id: chat, is_group: isGroup, owner_handle: { id: randomUUID(), handle: line, is_me: true, service: "iMessage" } },
          sender_handle: { id: randomUUID(), handle: sender, is_me: false, service: "iMessage" },
          parts: [{ type: "text", value }, ...media],
        },
      };
    }
    function findReply(snippet) {
      return waitFor(() => sent.find((message) => message.chatId === chatId &&
        message.parts.some((part) => part.type === "text" && part.value.includes(snippet))),
      { timeout: 60_000, message: `iMessage reply containing "${snippet}"` });
    }

    const page = await t.page(member);
    await page.goto(web.url + "/channels");
    // Once set up, iMessage is a personal chat app: each member links their own number.
    const card = page.getByRole("region", { name: "Personal chat apps" }).getByRole("region", { name: "iMessage" });
    await card.getByRole("button", { name: "Link iMessage", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "iMessage" });
    const open = dialog.getByRole("link", { name: "Open Messages" });
    await open.waitFor();
    const code = await dialog.locator("code").textContent();
    t.assert.match(code, /^IMSG(?:-[0-9A-Z]{4}){4}$/);
    t.assert.equal(await open.getAttribute("href"), `sms:${line}?&body=${code}`);
    await dialog.getByRole("img", { name: "Scan to open Messages with your link code to Waka" }).waitFor();
    await dialog.getByText(`Or text this code to ${line} yourself:`).waitFor();
    await dialog.getByText(/^Waiting for your text\s*·\s*Expires in \d+:\d\d$/).waitFor();
    await t.screenshot(page, "link-dialog", { caption: "The member sees a one-time code to text to Waka's number, a button that opens Messages with it, and a QR code for their phone." });

    t.assert.equal((await webhook(text(code), null)).status, 401);
    t.assert.equal((await webhook(text(code), `whsec_${Buffer.from("another secret").toString("base64")}`)).status, 401);
    const groupChat = randomUUID();
    t.assert.equal((await webhook(text(code, { chat: groupChat, isGroup: true }))).status, 200);
    t.assert.equal((await webhook(text(code))).status, 200);
    // A code alone links nothing: Waka names the team and waits for YES.
    await findReply(`Link this number to Waka for ${team.name}? Reply YES to link it, or NO to cancel.`);
    t.assert.deepEqual(await t.query('SELECT handle FROM imessage_binding WHERE "memberId" = $1', [memberId]), [{ handle: null }]);
    t.assert.equal((await webhook(text("YES"))).status, 200);
    await findReply(`Linked to Waka for ${team.name}. You can chat here now.`);
    t.assert.deepEqual(sent.filter((message) => message.chatId === groupChat), []);
    t.assert.deepEqual(await t.query('SELECT handle, "threadId" FROM imessage_binding WHERE "memberId" = $1', [memberId]),
      [{ handle: sender, threadId: `linq:${chatId}` }]);
    await dialog.getByText("Text Waka from Messages to start chatting.").waitFor();
    await page.keyboard.press("Escape");
    await card.getByText(sender).waitFor();
    t.assert.equal(await card.getByRole("link", { name: "Open chat", exact: true }).getAttribute("href"), `sms:${line}`);
    const unlink = card.getByRole("button", { name: "Unlink", exact: true });
    await unlink.waitFor();
    await t.screenshot(page, "linked", { caption: "After the member texts the code and replies YES, the iMessage card shows their number, Open chat and Unlink." });

    // Two bubbles sent in a row reach Waka together, and each gets its answer.
    const pair = await Promise.all([webhook(text("Book the meeting room")), webhook(text("for Friday at 10"))]);
    t.assert.deepEqual(pair.map(({ status }) => status), [200, 200]);
    await findReply("The meeting room is booked.");
    await findReply("Friday at 10 it is.");

    const media = { type: "media", id: randomUUID(), url: `${fakeOrigin}/media/receipt.png`, filename: "receipt.png", mime_type: "image/png", size_bytes: photo.length };
    t.assert.equal((await webhook(text("What is on this receipt?", { media: [media] }))).status, 200);
    await findReply("One coffee, 12 reais.");
    const photoTurn = JSON.stringify(modelCalls.find((call) => JSON.stringify(call.prompt).includes("What is on this receipt?")).prompt);
    t.assert.ok(photoTurn.includes(photo.toString("base64")), "the photo reaches the model");
    t.assert.ok(!photoTurn.includes("was not retrieved"));

    t.assert.equal((await webhook(text("#e2e workspace file"))).status, 200);
    await findReply("Workspace file delivered.");
    t.assert.deepEqual(uploads.map(({ filename, bytes }) => ({ filename, bytes })), [{ filename: "vendas.csv", bytes: "produto,total\ncafé,12" }]);
    t.assert.ok(sent.some((message) => message.chatId === chatId && message.parts.some((part) => part.attachment_id === uploads[0].id)));

    // No buttons: the approval is numbered text, answered by typing.
    t.assert.equal((await webhook(text("Schedule iMessage test"))).status, 200);
    const approval = await findReply("Schedule iMessage test?");
    t.assert.match(approval.parts[0].value, /\n1\. Approve\n2\. Deny\n/);
    t.assert.equal((await t.query('SELECT id FROM reminder WHERE "organizationId" = $1', [team.id])).length, 0);
    t.assert.equal((await webhook(text("1"))).status, 200);
    await findReply("iMessage task saved.");
    const [task] = await t.query(
      'SELECT r.id, c.platform FROM reminder r JOIN chat c ON c.id = r."chatId" WHERE r."organizationId" = $1 AND r.title = $2', [team.id, "iMessage test"],
    );
    t.assert.equal(task?.platform, "imessage");
    await t.query(
      `UPDATE reminder SET "timeZone" = 'UTC', "localStart" = date_trunc('minute', now()),
         "nextRunAt" = date_trunc('minute', now()) WHERE id = $1`, [task.id],
    );
    const tick = await fetch(web.url + "/eve/v1/dev/schedules/reminders", { method: "POST" });
    t.assert.equal(tick.status, 200, await tick.text());
    await findReply("Scheduled iMessage reply.");

    await unlink.click();
    const confirm = page.getByRole("alertdialog", { name: "Unlink iMessage?" });
    await confirm.getByText("this chat's history with Waka is deleted too").waitFor();
    await t.screenshot(page, "unlink-confirm", { caption: "Unlinking asks first, because it also deletes this chat's history with Waka." });
    await confirm.getByRole("button", { name: "Unlink", exact: true }).click();
    await card.getByRole("button", { name: "Link iMessage", exact: true }).waitFor();
    t.assert.equal(await card.getByRole("link", { name: "Open chat", exact: true }).count(), 0);
    t.assert.deepEqual(await t.query('SELECT handle FROM imessage_binding WHERE "memberId" = $1', [memberId]), []);
    const before = { model: modelCalls.length, sent: sent.length };
    t.assert.equal((await webhook(text("Are you still there?"))).status, 200);
    const signIn = await findReply("To chat with Waka, sign in or create an account and link iMessage:");
    t.assert.equal(signIn.parts[0].value,
      `To chat with Waka, sign in or create an account and link iMessage:\n${web.url}/login?next=%2Fchannels%3Fconnect%3Dimessage`);
    t.assert.deepEqual(sent.slice(before.sent), [signIn]);
    t.assert.equal(modelCalls.length, before.model);
    t.assert.deepEqual(page.errors, []);
  } finally {
    await web?.stop();
    await new Promise((resolve) => fake.close(resolve));
  }
}, { timeout: 300_000 });

test("iMessage through Photon shows only a code on a shared line, links the member and answers", async (t) => {
  const admin = await t.user("Photon admin");
  const team = await t.team(admin, "Photon shop");
  const member = await t.member(admin, team, "Photon member");
  const [{ id: memberId }] = await t.query('SELECT id FROM member WHERE "organizationId" = $1 AND "userId" = $2', [team.id, member.userId]);
  const photonId = (kind) => `pho_${kind}_${randomUUID().replaceAll("-", "").slice(0, 26)}`;
  const project = photonId("prj");
  const apiKey = "pho_sk_e2e-photon-api-key";
  const secret = `whsec_${Buffer.from("e2e-photon-webhook-secret").toString("base64")}`;
  const handle = "+14155550177";
  // The member as a Photon User, the Agent User that answers on Photon's shared line, and the direct Space they share.
  const sender = photonId("usr");
  const agent = photonId("usr");
  const space = photonId("spc");
  const photonRequests = [];
  const sent = [];
  const modelCalls = [];
  // One server plays Photon's API and the AI Gateway.
  const fake = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const input = body.length && req.headers["content-type"]?.startsWith("application/json") ? JSON.parse(body.toString()) : {};
    const path = req.url ?? "";
    const json = (status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (path === "/v1/models/catalog") {
      json(200, {
        models: [{ slug: model, providers: [{ provider: "anthropic", providerModelId: "claude-sonnet-5.5", contextWindowTokens: 200_000 }] }],
        providerAliases: {},
      });
    } else if (path.endsWith("/language-model")) {
      modelCalls.push(input);
      const said = JSON.stringify(input.prompt.findLast(({ role }) => role === "user"));
      const reply = said.includes("What is on today?") ? "Nothing is on the calendar today." : "Hello from iMessage.";
      res.writeHead(200, { "content-type": "text/event-stream" }).end([
        { type: "text-start", id: "reply" },
        { type: "text-delta", id: "reply", delta: reply },
        { type: "text-end", id: "reply" },
        {
          type: "finish", finishReason: { unified: "stop" }, providerMetadata: { gateway: { cost: "0.000080" } },
          usage: { inputTokens: { total: 10, noCache: 10 }, outputTokens: { total: 5, text: 5 } },
        },
      ].map((part) => `data: ${JSON.stringify(part)}\n\n`).join(""));
    } else if (path.startsWith("/v1/projects/")) {
      photonRequests.push(`${req.method} ${path}`);
      const at = new Date().toISOString();
      if (req.headers.authorization !== `Bearer ${apiKey}`) {
        json(401, { title: "Unauthorized", status: 401, code: "UNAUTHENTICATED" });
      } else if (req.method === "POST" && path === `/v1/projects/${project}/messages`) {
        if (input.content.type !== "typing") sent.push(input);
        json(202, {
          id: photonId("msg"), platform: "imessage", projectId: project, status: "accepted", content: input.content,
          createdAt: at, updatedAt: at, deletedAt: null, timestamps: {}, metadata: {},
          sentBy: { id: input.senderId, kind: "agent", platform: "imessage", projectId: project, details: {}, metadata: {} },
          space: { id: input.spaceId, kind: "direct", platform: "imessage", participantIds: [], projectId: project, details: {}, metadata: {} },
        });
      } else if (req.method === "POST" && path === `/v1/projects/${project}/spaces/${space}/read`) {
        res.writeHead(204).end();
      } else {
        res.writeHead(404).end();
      }
    } else {
      res.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await once(fake, "listening");
  const fakeOrigin = `http://127.0.0.1:${fake.address().port}`;
  const { PORT, BETTER_AUTH_URL, WAKA_NEXT_DIST_DIR, ...stackEnv } = t.stack.env;
  let web;
  try {
    // No PHOTON_PHONE_NUMBER: the project answers on a shared line, whose number its admin hands out.
    web = await t.stack.startWeb("web-imessage-photon", {
      ...stackEnv,
      PHOTON_PROJECT_ID: project,
      PHOTON_API_KEY: apiKey,
      PHOTON_WEBHOOK_SECRET: secret,
      PHOTON_API_BASE_URL: fakeOrigin,
      WAKA_E2E_GATEWAY_ORIGIN: fakeOrigin,
      WAKA_MODEL: model,
      AI_GATEWAY_API_KEY: "test-gateway-key",
      WAKA_E2E_BASE_SANDBOX: "1",
      AISA_API_KEY: "",
    }, { cleanEnv: true });
    /** A message from `handle` on the shared line, signed as Photon signs webhooks (Standard Webhooks) unless told otherwise. */
    function webhook(text, { key = secret, signed = true } = {}) {
      const at = new Date().toISOString();
      const event = {
        id: photonId("evt"), type: "message.received", apiVersion: "2026-07-01", source: "imessage.photon", timestamp: at,
        data: {
          projectId: project,
          object: {
            id: photonId("msg"), platform: "imessage", projectId: project, status: "received", content: { type: "text", format: "plain", text },
            createdAt: at, updatedAt: at, deletedAt: null, timestamps: { receivedAt: at }, metadata: { transport: "imessage" },
            sentBy: { id: sender, kind: "human", handle, platform: "imessage", details: {}, metadata: {}, projectId: project },
            receivedBy: { id: agent, kind: "agent", handle: "+14155550188", platform: "imessage", details: { type: "shared" }, metadata: {}, projectId: project },
            space: { id: space, kind: "direct", platform: "imessage", details: {}, metadata: {}, participantIds: [sender, agent], projectId: project },
          },
        },
      };
      const body = JSON.stringify(event);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac("sha256", Buffer.from(key.slice("whsec_".length), "base64")).update(`${event.id}.${timestamp}.${body}`).digest("base64");
      return fetch(web.url + "/eve/v1/imessage", {
        method: "POST", body,
        headers: { "content-type": "application/json", ...(signed && { "webhook-id": event.id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` }) },
      });
    }
    function findReply(snippet) {
      return waitFor(() => sent.find((message) => message.spaceId === space && message.senderId === agent && message.content.text?.includes(snippet)),
        { timeout: 60_000, message: `iMessage reply containing "${snippet}"` });
    }

    const page = await t.page(member);
    await page.goto(web.url + "/channels");
    const card = page.getByRole("region", { name: "Personal chat apps" }).getByRole("region", { name: "iMessage" });
    await card.getByRole("button", { name: "Link iMessage", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "iMessage" });
    await dialog.getByText("Text this code from iMessage to the number your admin gave you:").waitFor();
    const code = await dialog.locator("code").textContent();
    t.assert.match(code, /^IMSG(?:-[0-9A-Z]{4}){4}$/);
    // The code is valid for ten minutes, and the dialog counts them down.
    await dialog.getByText(/^Waiting for your text\s*·\s*Expires in \d+:\d\d$/).waitFor();
    t.assert.equal(await dialog.getByRole("link", { name: "Open Messages" }).count(), 0);
    t.assert.equal(await dialog.getByRole("img", { name: "Scan to open Messages with your link code to Waka" }).count(), 0);
    await t.screenshot(page, "photon-code", { caption: "When Photon hands out the numbers, the member gets the code alone, with no button or QR code, to text to the number their admin gave them." });

    t.assert.equal((await webhook(code, { signed: false })).status, 401);
    t.assert.equal((await webhook(code, { key: `whsec_${Buffer.from("forged").toString("base64")}` })).status, 401);
    t.assert.deepEqual(photonRequests, []);
    t.assert.equal((await webhook(code)).status, 200);
    // A code alone links nothing: Waka names the team and waits for YES.
    await findReply(`Link this number to Waka for ${team.name}? Reply YES to link it, or NO to cancel.`);
    t.assert.deepEqual(await t.query('SELECT handle FROM imessage_binding WHERE "memberId" = $1', [memberId]), [{ handle: null }]);
    t.assert.equal((await webhook("YES")).status, 200);
    await findReply(`Linked to Waka for ${team.name}. You can chat here now.`);
    t.assert.deepEqual(await t.query('SELECT handle, "threadId", line FROM imessage_binding WHERE "memberId" = $1', [memberId]),
      [{ handle, threadId: `photon:${space}:${agent}:direct`, line: project }]);
    await dialog.getByText("Text Waka from Messages to start chatting.").waitFor();
    await page.keyboard.press("Escape");
    await card.getByText(handle).waitFor();
    await card.getByRole("button", { name: "Unlink", exact: true }).waitFor();
    t.assert.equal(await card.getByRole("link", { name: "Open chat", exact: true }).count(), 0);
    await t.screenshot(page, "photon-linked", { caption: "Once linked, the card shows the member's number and Unlink, but no Open chat: Waka has no number of its own to open." });

    t.assert.equal((await webhook("What is on today?")).status, 200);
    await findReply("Nothing is on the calendar today.");
    t.assert.ok(modelCalls.some((call) => JSON.stringify(call.prompt).includes("What is on today?")), "the member's text reaches the model");
    t.assert.deepEqual(page.errors, []);
  } finally {
    await web?.stop();
    await new Promise((resolve) => fake.close(resolve));
  }
}, { timeout: 300_000 });
