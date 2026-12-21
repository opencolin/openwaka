import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { db, tables } from "@waka/db";
import { dropTestOrgs, dropTestUsers, makeTestOrg, makeTestUser } from "@waka/db/testing";
import { eq } from "drizzle-orm";
import { APPROVAL_COPY } from "../../lib/approval-copy";
import telegram from "../channels/telegram";
import { signInInstructions } from "./connector-sign-in";

test("Telegram delivers an Eve callback only for the message that opened the prompt", async () => {
  const adapter = Reflect.get(telegram, "adapter");
  assert.equal(typeof adapter.deliver, "function");
  const answer = { interactionId: "approval", optionId: "approve" };
  const context = {
    state: { hitlCallbacks: { "eve:0": answer }, hitlPrompts: { approval: { messageId: "20" } } },
    session: { auth: { current: null } },
  };
  const callback = (messageId: string, embeddedMessageId = messageId) => ({
    answers: [{ interactionId: `telegram_callback:${embeddedMessageId}:eve:0` }],
    state: { callbackMessageId: messageId },
  });
  assert.equal(await adapter.deliver(callback("19"), context), undefined);
  // Mismatched webhook messageId vs Eve-embedded messageId is rejected.
  assert.equal(await adapter.deliver(callback("19", "20"), context), undefined);
  assert.equal(await adapter.deliver(callback("20", "19"), context), undefined);
  assert.deepEqual((await adapter.deliver(callback("20"), context)).answers, [answer]);
  // Also resolves when Eve embeds messageId without a separate webhook callbackMessageId.
  assert.deepEqual(
    (await adapter.deliver({ answers: [{ interactionId: "telegram_callback:20:eve:0" }] }, context)).answers,
    [answer],
  );
});

test("Telegram updates the original batch keyboard, ignores stale callbacks and submits only its displayed selection", async () => {
  const adapter = Reflect.get(telegram, "adapter");
  type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };
  let keyboard: Keyboard = { inline_keyboard: [] };
  let editedId: string | undefined;
  const context = {
    state: {}, session: { auth: { current: null } },
    telegram: {
      chatId: "test-batch",
      async post(card: { reply_markup: Keyboard }) { keyboard = card.reply_markup; return { id: "20" }; },
      async editMessageText(edit: { messageId: string; replyMarkup: Keyboard }) {
        editedId = edit.messageId;
        keyboard = edit.replyMarkup;
      },
    },
  };
  const id = "int_123";
  const prompt = "Send 3 emails from the Work mailbox?\n• Ada — A\n• Ben — B\n• Cara — C";
  await adapter["interaction.opened"]({ data: { interactionId: id, request: { kind: "approval", prompt,
    options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }] } } }, context);
  // A toggle never answers the approval. Eve may resume the next click with the original channel snapshot.
  const opened = structuredClone(context.state);
  const click = (data: string, messageId = "20") => adapter.deliver({
    answers: [{ interactionId: `telegram_callback:${messageId}:${data}` }], state: { callbackMessageId: messageId },
  }, { ...context, state: structuredClone(opened) });
  const toggle = keyboard.inline_keyboard[1]![0]!.callback_data;
  const oldSend = keyboard.inline_keyboard[3]![0]!.callback_data;
  assert.equal(await click(toggle, "19"), undefined);
  assert.equal(editedId, undefined);
  assert.equal(await click(toggle), undefined);
  assert.equal(editedId, "20");
  assert.match(keyboard.inline_keyboard[1]![0]!.text, /^✗ 2/);
  assert.equal(keyboard.inline_keyboard[3]![0]!.text, "Send selected (2)");
  assert.equal(await click(oldSend), undefined);
  assert.equal(await click(toggle), undefined);
  for (const [index, optionId] of ["approve", "deny"].entries()) {
    const data = keyboard.inline_keyboard[3]![index]!.callback_data;
    assert.ok(Buffer.byteLength(data) <= 64);
    assert.deepEqual((await click(data)).answers, [{ interactionId: id, optionId }]);
  }
});

test("Telegram shows a connector sign-in as Waka's card and edits it when the account is connected", async () => {
  const adapter = Reflect.get(telegram, "adapter");
  const posts: unknown[] = [];
  const requests: [string, Record<string, unknown>][] = [];
  const context = {
    state: {} as Record<string, unknown>,
    session: { auth: { current: { attributes: { orgId: "org_none", userId: "user_none" } } } },
    telegram: {
      chatId: "42",
      chatType: "private",
      async post(body: unknown) { posts.push(body); return { id: "7", raw: null }; },
      async request(method: string, body: Record<string, unknown>) { requests.push([method, body]); return { ok: true, status: 200, body: {} }; },
      async startTyping() {},
    },
  };
  const signIn = { name: "connector:github:personal:new:0123456789abcdef", displayName: "GitHub", url: "https://example.test/connect/t" };
  // The chat was in Chinese: the instructions say so, whatever the account setting.
  const zhSignIn = { ...signIn, name: "connector:github:personal:new:fedcba9876543210", instructions: signInInstructions({ locale: "zh", scope: "personal", serviceName: "GitHub" }) };
  await adapter["interaction.opened"]({ data: { interactionId: "i0", subject: {}, request: { kind: "sign-in", prompt: "", signIn: zhSignIn } } }, context);
  assert.match((posts.shift() as { text: string }).text, /^🔗 <b>连接你的 GitHub 账号<\/b>/);
  await adapter["interaction.opened"]({ data: { interactionId: "i1", subject: {}, request: { kind: "sign-in", prompt: "", signIn } } }, context);
  assert.equal(posts.length, 1);
  assert.match((posts[0] as { text: string }).text, /^🔗 <b>Connect your GitHub account<\/b>/);
  assert.deepEqual((posts[0] as { reply_markup: unknown }).reply_markup, { inline_keyboard: [[{ text: "🔐 Connect GitHub", url: signIn.url }]] });
  // The same interaction opened again (a replay) posts nothing new.
  await adapter["interaction.opened"]({ data: { interactionId: "i1", subject: {}, request: { kind: "sign-in", prompt: "", signIn } } }, context);
  assert.equal(posts.length, 1);

  await adapter["interaction.settled"]({ data: { interactionId: "i1", outcome: "accepted" } }, context);
  assert.equal(requests.length, 1);
  const [method, body] = requests[0]!;
  assert.equal(method, "editMessageText");
  assert.equal(body.message_id, 7);
  assert.equal(body.text, "✅ <b>GitHub connected</b>\nPersonal account\nPicking up your request now…");
  assert.deepEqual(body.reply_markup, { inline_keyboard: [] });
  assert.deepEqual(Object.keys(context.state.connectorSignIns as object), ["i0"]);
});

async function whatsappForTest(t: TestContext, phoneNumberId: string) {
  t.mock.property(process, "env", {
    ...process.env, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId, WHATSAPP_DISPLAY_NUMBER: "100",
    WHATSAPP_ACCESS_TOKEN: "test", WHATSAPP_APP_SECRET: "test", WHATSAPP_VERIFY_TOKEN: "test",
  });
  // tsx loads this channel as CommonJS. Chat SDK exposes only its import condition.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
        return next(specifier, { ...context, conditions: [...context.conditions, "import"] });
      }
    },
  });
  t.after(() => hook.deregister());
  const { WhatsAppAdapter } = createRequire(import.meta.url)("@chat-adapter/whatsapp") as typeof import("@chat-adapter/whatsapp");
  const edit = t.mock.method(WhatsAppAdapter.prototype, "editMessage");
  const { default: whatsapp, configuredWhatsapp } = await import("../channels/whatsapp");
  const active = await configuredWhatsapp();
  assert.ok(active);
  t.after(() => active.state.disconnect());
  return { whatsapp, active, edit };
}

test("WhatsApp rebuilds Eve's delivery context with the configured Chat SDK adapter", async (t) => {
  const { whatsapp, active } = await whatsappForTest(t, "100");
  const live = Reflect.get(active.channel, "adapter");
  assert.equal(typeof live.createAdapterContext, "function");
  const deliver = t.mock.method(live, "deliver", (_payload: unknown, context: object) => context);
  const adapter = Reflect.get(whatsapp, "adapter");
  const thread = { adapterName: "whatsapp", channelId: "whatsapp:100:200", id: "whatsapp:100:200", isDM: true };
  const context = { state: { thread }, session: { auth: { current: null } }, position: { index: 1 } };
  assert.equal(adapter.createAdapterContext(context), context);
  const result = await adapter.deliver({ message: "hello" }, context);
  assert.equal(deliver.mock.callCount(), 1);
  assert.equal(result.bot, active.bot);
  assert.equal(result.thread.id, thread.id);
  assert.equal(result.position, context.position);
});

test("WhatsApp settles prompts when edits are unsupported and propagates other sign-in edit failures", async (t) => {
  const { active, edit } = await whatsappForTest(t, "101");
  const adapter = Reflect.get(active.channel, "adapter");
  const signIn = { kind: "sign-in", prompt: "Connect your account", signIn: { name: "store", displayName: "Store" } } as const;
  const approval = { kind: "approval", prompt: "Approve?" } as const;
  const interactions = [{ interactionId: "login", request: signIn }, { interactionId: "approval", request: approval }];
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels"));
  const { ContextContainer, contextStorage } = requireEve("#context/container.js");
  const { SessionKey } = requireEve("#context/keys.js");
  const { emptySessionView, foldLine } = requireEve("#protocol/session-projection/fold.js");
  const context = new ContextContainer();
  context.set(SessionKey, { sessionId: "test", auth: { current: null } });
  const view = emptySessionView();
  for (const interaction of interactions) {
    const fact = { type: "interaction.opened", data: { ...interaction, subject: { turnId: "turn" } } };
    foldLine(view, { facts: [fact] }, view.position, { retention: "operational" });
  }
  const post = t.mock.fn(async () => ({ id: "new-message" }));
  const state = {
    pendingAuthMessageIds: { store: "sign-in-message" },
    pendingInputCards: { "approval-message": { requests: [{ request: approval, interactionId: "approval" }], resolved: {} } },
    wakaPromptOrder: ["approval"],
    editSupported: true,
  };
  const thread = { id: "whatsapp:101:200", adapter: active.whatsapp, post, async startTyping() {} };
  const settle = (interactionId: string) => contextStorage.run(context, () => adapter["interaction.settled"](
    { type: "interaction.settled", data: { interactionId, outcome: "accepted" } }, { state, thread, view },
  ));
  await settle("approval");
  assert.deepEqual(state.pendingInputCards, {});
  assert.equal(state.wakaPromptOrder, undefined);
  assert.equal(state.editSupported, false);
  await settle("login");
  assert.deepEqual(state.pendingAuthMessageIds, {});
  assert.deepEqual(post.mock.calls.map(call => call.arguments), [[{ markdown: "Store connected." }]]);
  assert.equal(edit.mock.callCount(), 2);

  const failure = new Error("Unexpected edit failure");
  edit.mock.mockImplementationOnce(async () => { throw failure; });
  state.pendingAuthMessageIds = { store: "another-message" };
  await assert.rejects(() => settle("login"), (error: unknown) => error === failure);
  assert.equal(post.mock.callCount(), 1);
});

test("Telegram only accepts the offered budget on its own message and removes all buttons on settlement", async () => {
  const adapter = Reflect.get(telegram, "adapter");
  type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };
  let keyboard: Keyboard = { inline_keyboard: [] };
  const context = {
    state: {}, session: { auth: { current: null } },
    telegram: {
      async post(card: { reply_markup: Keyboard }) { keyboard = card.reply_markup; return { id: "20" }; },
      async editMessageText(edit: { messageId: string; replyMarkup: Keyboard }) {
        assert.equal(edit.messageId, "20");
        keyboard = edit.replyMarkup;
      },
    },
  };
  const prompt = "Run this paid request for an estimated US$0.11?\nOptional conversation budget (7 days) · US$1";
  await adapter["interaction.opened"]({ data: { interactionId: "card", request: { kind: "approval", prompt,
    options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }] } } }, context);
  const data = keyboard.inline_keyboard.flat()[1].callback_data;
  const click = (value: string, messageId = "20") => adapter.deliver({
    answers: [{ interactionId: `telegram_callback:${messageId}:${value}` }], state: { callbackMessageId: messageId },
  }, context);
  assert.equal(await click(data, "19"), undefined);
  assert.equal(await click(data + "0"), undefined);
  assert.deepEqual((await click(data)).answers, [{ interactionId: "card", optionId: "approve" }]);
  await adapter["interaction.settled"]({ data: { interactionId: "card", outcome: "accepted" } }, context);
  assert.deepEqual(keyboard.inline_keyboard, []);
  assert.equal(await click(data), undefined);
});

test("Telegram uses the member language for a budget check and retires its Stop callback", async t => {
  const adapter = Reflect.get(telegram, "adapter");
  const orgId = await makeTestOrg();
  const userId = await makeTestUser();
  t.after(async () => { await dropTestOrgs([orgId]); await dropTestUsers([userId]); });
  await db.update(tables.user).set({ locale: "pt-BR" }).where(eq(tables.user.id, userId));
  const posts: unknown[] = [];
  const ctx = {
    state: {}, session: { auth: { current: { attributes: { orgId, userId } } } },
    telegram: {
      async post(message: unknown) { posts.push(message); return { id: "42" }; },
      async editMessageText(message: unknown) { posts.push(message); },
    },
  };
  const request = { kind: "budget", prompt: "Continue?", options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Stop" }] };
  await adapter["interaction.opened"]({ data: { interactionId: "limit", request } }, ctx);
  const prompt = APPROVAL_COPY["pt-BR"].usageLimitPrompt;
  assert.deepEqual(posts[0], { text: prompt, reply_markup: { inline_keyboard: [[
    { text: "Aprovar", callback_data: "eve:0" }, { text: "Parar", callback_data: "eve:1" },
  ]] } });
  const stop = { answers: [{ interactionId: "telegram_callback:42:eve:1" }] };
  assert.deepEqual((await adapter.deliver(stop, ctx)).answers, [{ interactionId: "limit", optionId: "deny" }]);
  await adapter["interaction.settled"]({ data: { interactionId: "limit", outcome: "declined" } }, ctx);
  assert.deepEqual(posts[1], { messageId: "42", text: prompt + "\n\nParado", replyMarkup: { inline_keyboard: [] } });
  assert.equal(await adapter.deliver(stop, ctx), undefined);
});

test("the Chat SDK skips the usage prompt only for a scheduled run", async t => {
  const { active } = await whatsappForTest(t, "104");
  const adapter = Reflect.get(active.channel, "adapter");
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels"));
  const { ContextContainer, contextStorage } = requireEve("#context/container.js");
  const { SessionKey } = requireEve("#context/keys.js");
  const { emptySessionView, foldLine } = requireEve("#protocol/session-projection/fold.js");
  const view = emptySessionView();
  const orgId = await makeTestOrg();
  t.after(() => dropTestOrgs([orgId]));
  await db.update(tables.organization).set({ replyLanguage: "de" }).where(eq(tables.organization.id, orgId));
  const { createSessionLimitContinuationRequest } = requireEve("#harness/hitl/budget-request.js");
  const { request } = createSessionLimitContinuationRequest({ sessionId: "test", turnSequence: 1, windowIndex: 0 });
  const line = { facts: [{ type: "interaction.opened", data: { interactionId: "limit", subject: { turnId: "turn" }, request } }] };
  foldLine(view, line, view.position, { retention: "operational" });
  const post = t.mock.fn(async (message: { fallbackText: string }) => {
    assert.equal(message.fallbackText, [
      APPROVAL_COPY.de.usageLimitPrompt, "", "1. Freigeben", "2. Stoppen", "", APPROVAL_COPY.de.replyWithNumberHint,
    ].join("\n"));
    return { id: "prompt" };
  });
  const thread = { id: "whatsapp:104:200", adapter: active.whatsapp, post };
  for (const scheduledOccurrenceId of ["occurrence", undefined]) {
    const context = new ContextContainer();
    const session = { sessionId: "test", auth: { current: { attributes: { orgId, scheduledOccurrenceId } } } };
    context.set(SessionKey, session);
    const ctx = { state: {}, thread, view, session };
    await contextStorage.run(context, async () => {
      await adapter["interaction.opened"](line.facts[0], ctx);
      await adapter.committed(line, ctx);
      await adapter.committed({ facts: [{ type: "turn.paused", data: { turnId: "turn", awaiting: [{ interactionId: "limit" }] } }] }, ctx);
    });
    assert.equal(post.mock.callCount(), scheduledOccurrenceId ? 0 : 1);
  }
});

test("WhatsApp numbered budget replies require the displayed offer and keep denial in third position", async t => {
  const { active } = await whatsappForTest(t, "103");
  const adapter = Reflect.get(active.channel, "adapter");
  const prompt = "Run this paid request for an estimated US$0.11?\nOptional conversation budget (7 days) · US$1";
  const state = { shownPromptId: "card", wakaPendingApprovals: { card: { interactionId: "card", prompt } } };
  const answer = (message: string, budgetMicros?: string) => adapter.deliver({
    message, auth: { attributes: { budgetInteraction: "card", budgetMicros } },
  }, { state });
  assert.equal(await answer("2"), undefined);
  assert.equal(await answer("2", "2000000"), undefined);
  assert.deepEqual((await answer("2", "1000000")).answers, [{ interactionId: "card", optionId: "approve" }]);
  assert.deepEqual((await answer("3")).answers, [{ interactionId: "card", optionId: "deny" }]);
});

test("Telegram deliver resolves Eve's real telegramCallbackAnswer format including pre-upgrade 1.6.1 approval state", async () => {
  const adapter = Reflect.get(telegram, "adapter");
  const requireEve = createRequire(createRequire(import.meta.url).resolve("eve/channels/telegram"));
  const { telegramCallbackAnswer } = requireEve("#channels/telegram/hitl.js");

  // State persisted by eve@1.6.1 before upgrade (no settledHitlMessageIds, plain hitlCallbacks + hitlPrompts).
  const preUpgradeState = {
    hitlCallbacks: { "eve:0": { interactionId: "pre-upgrade-approval", optionId: "approve" } },
    hitlPrompts: { "pre-upgrade-approval": { messageId: "55", text: "Approve?", options: [{ id: "approve", label: "Approve" }] } },
  };
  const encoded = telegramCallbackAnswer("eve:0", "55");
  const ctx = { state: preUpgradeState, session: { auth: { current: null } } };
  assert.deepEqual(
    (await adapter.deliver({ answers: [encoded], state: { callbackMessageId: "55" } }, ctx)).answers,
    [{ interactionId: "pre-upgrade-approval", optionId: "approve" }],
  );
  // Stale button from another message is rejected even when encoded by Eve.
  const staleEncoded = telegramCallbackAnswer("eve:0", "54");
  assert.equal(await adapter.deliver({ answers: [staleEncoded], state: { callbackMessageId: "54" } }, ctx), undefined);
});
