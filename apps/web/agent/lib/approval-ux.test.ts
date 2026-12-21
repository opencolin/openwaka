import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  APPROVAL_COPY,
  inferApprovalLocale,
  isApprovalOptionPair,
  localizeApprovalOptionLabel,
  localizeApprovalOutcome,
  parseTypedApprovalDecision,
} from "../../lib/approval-copy";
import { parseApprovalCardContent, parseChatPromptOptions } from "../../lib/web-chat";
import { selectedIndices, webBatchCard } from "../../lib/batch-selection";
import { slackBatchSelection, telegramBatchControls, telegramBudgetSelection, whatsappBudgetSelection } from "./batch-channel-controls";
import { batchPrompt, singlePrompt } from "./connector-approval-copy";
import { formatScheduleSummary } from "../tools/reminders";
import {
  buildLocalizedChatSdkApproval,
  buildLocalizedTelegramApproval,
  clearTrackedInteractions,
  extractChatSdkCardInteractionId,
  extractPlainMessageText,
  formatTelegramSettledApproval,
  isRedirectedSlackDecision,
  localizeSlackApprovalCard,
  resolveTypedApprovalInput,
  shouldKeepSlackInteractionOpen,
  stripSlackBotMention,
  trackOpenedInteraction,
  trackSettledInteraction,
  wrapChatSdkCommitted,
  type ApprovalUxState,
  type TelegramHitlState,
} from "./approval-ux";

const STD_OPTIONS = [
  { id: "approve", label: "Approve", style: "primary" as const },
  { id: "deny", label: "Deny", style: "default" as const },
];

describe("approval-copy", () => {
  it("parses standalone localized confirmation and cancellation words only", () => {
    for (const word of ["同意", "同意。", "确认！", "批准", "可以", "好", "好的", "yes", "ok", "Approve", "sim", "confirmo"]) {
      assert.equal(parseTypedApprovalDecision(word), "approve", `expected approve for ${word}`);
    }
    for (const word of ["取消", "不要。", "拒绝", "不同意", "算了", "no", "deny", "cancel", "não", "nao", "recusar"]) {
      assert.equal(parseTypedApprovalDecision(word), "deny", `expected deny for ${word}`);
    }
    for (const nonMatch of ["你好", "hello", "hi", "我不想连接我的 Gmail 了", "我同意取消", "同意吗？", "谢谢", ""]) {
      assert.equal(parseTypedApprovalDecision(nonMatch), null, `expected null for ${nonMatch}`);
    }
  });

  it("parses German confirmation and cancellation only as whole messages", () => {
    for (const word of ["ja", "Ja.", "jawohl", "Freigeben", "freigegeben", "gebe frei", "genehmige", "in Ordnung", "alles klar", "einverstanden!", "bestätigt", "bestätige", "bestaetigen", "bestaetigt", "bestaetige"]) {
      assert.equal(parseTypedApprovalDecision(word), "approve", `expected approve for ${word}`);
    }
    for (const word of ["nein", "Nein.", "nee", "nö", "noe", "ablehnen", "lehne ab", "abgebrochen", "stopp"]) {
      assert.equal(parseTypedApprovalDecision(word), "deny", `expected deny for ${word}`);
    }
    for (const nonMatch of ["ja, aber nur die Hälfte", "ja?", "nein danke, später", "Freigabe heute nicht", "nicht freigeben"]) {
      assert.equal(parseTypedApprovalDecision(nonMatch), null, `expected null for ${nonMatch}`);
    }
  });

  it("infers locale from prompt text before falling back to account locale", () => {
    assert.equal(inferApprovalLocale("断开 Gmail 连接「tom's Gmail」（个人）？", "en"), "zh");
    assert.equal(inferApprovalLocale("Desconectar a conta pessoal do Gmail?", "en"), "pt-BR");
    assert.equal(inferApprovalLocale("Disconnect Gmail account?", "en"), "en");
    assert.equal(inferApprovalLocale("Run delete_record?", "zh"), "zh");
    assert.equal(inferApprovalLocale("Run this paid request for an estimated US$0.06?\n• Web search — 手机", "pt-BR"), "pt-BR");
    assert.equal(inferApprovalLocale("Run this data lookup for an estimated US$0.06?\n• Web search — 手机", "de"), "de");
    assert.equal(inferApprovalLocale("Executar esta chamada paga por cerca de US$0.06?\n• Web search — Berlin", "en"), "pt-BR");
    assert.equal(inferApprovalLocale("Executar 2 chamadas pagas por cerca de US$0.06?", "en"), "pt-BR");
    assert.equal(inferApprovalLocale("Diesen kostenpflichtigen Aufruf für voraussichtlich US$0.06 ausführen?\n• Web search — São Paulo", "en"), "de");
    assert.equal(inferApprovalLocale("2 kostenpflichtige Aufrufe für voraussichtlich US$0.06 ausführen?", "en"), "de");
  });

  it("recognizes localized confirmation button pairs", () => {
    assert.equal(isApprovalOptionPair(["Approve", "Deny"]), true);
    assert.equal(isApprovalOptionPair(["批准", "拒绝"]), true);
    assert.equal(isApprovalOptionPair(["Aprovar", "Recusar"]), true);
    assert.equal(isApprovalOptionPair(["批准", "停止"]), true);
    assert.equal(isApprovalOptionPair(["Option A", "Option B"]), false);
  });

  it("localizes option labels and outcomes", () => {
    assert.equal(localizeApprovalOptionLabel({ id: "approve", label: "Approve" }, "zh"), "批准");
    assert.equal(localizeApprovalOptionLabel({ id: "deny", label: "Deny" }, "zh"), "拒绝");
    assert.equal(localizeApprovalOptionLabel({ id: "approve", label: "Approve" }, "pt-BR"), "Aprovar");
    assert.equal(localizeApprovalOutcome("accepted", "zh"), "已批准");
    assert.equal(localizeApprovalOutcome("declined", "zh"), "已取消");
    assert.equal(localizeApprovalOutcome("withdrawn", "zh"), "已失效");
    assert.equal(localizeApprovalOutcome("accepted", "zh", "<@U1>"), "已批准（<@U1>）");
    assert.equal(localizeApprovalOutcome("withdrawn", "pt-BR"), "Não é mais necessário");
  });
});

describe("approval-ux typed resolution", () => {
  it("resolves typed confirmation/denial when exactly one approval is open and ignores greetings", () => {
    const state: ApprovalUxState = {};
    trackOpenedInteraction(
      state,
      { interactionId: "int_1", kind: "approval", prompt: "断开 Gmail 连接「tom's Gmail」（个人）？", options: STD_OPTIONS },
      "zh",
    );

    assert.deepEqual(resolveTypedApprovalInput(state, "同意"), {
      kind: "answer",
      answer: { interactionId: "int_1", optionId: "approve" },
      locale: "zh",
    });
    assert.deepEqual(resolveTypedApprovalInput(state, "取消"), {
      kind: "answer",
      answer: { interactionId: "int_1", optionId: "deny" },
      locale: "zh",
    });
    assert.deepEqual(resolveTypedApprovalInput(state, "你好"), { kind: "passthrough" });

    trackSettledInteraction(state, "int_1");
    assert.deepEqual(resolveTypedApprovalInput(state, "同意"), { kind: "passthrough" });
  });

  it("returns an ambiguous hint when two or more approvals are open", () => {
    const state: ApprovalUxState = {};
    trackOpenedInteraction(
      state,
      { interactionId: "int_1", kind: "approval", prompt: "断开 Gmail 连接？", options: STD_OPTIONS },
      "zh",
    );
    trackOpenedInteraction(
      state,
      { interactionId: "int_2", kind: "approval", prompt: "断开 Linear 连接？", options: STD_OPTIONS },
      "zh",
    );

    const res = resolveTypedApprovalInput(state, "同意");
    assert.equal(res.kind, "ambiguous");
    if (res.kind === "ambiguous") {
      assert.equal(res.locale, "zh");
      assert.match(res.hint, /多个待确认/);
    }

    // Unrelated message still passes through normally.
    assert.deepEqual(resolveTypedApprovalInput(state, "你好"), { kind: "passthrough" });
  });

  it("does not hijack typed text when a non-approval prompt (question) is open", () => {
    const state: ApprovalUxState = {};
    trackOpenedInteraction(
      state,
      { interactionId: "int_1", kind: "approval", prompt: "断开 Gmail 连接？", options: STD_OPTIONS },
      "zh",
    );
    trackOpenedInteraction(
      state,
      { interactionId: "q_1", kind: "question", prompt: "要继续吗？", options: [{ id: "a", label: "好" }] },
      "zh",
    );
    assert.deepEqual(resolveTypedApprovalInput(state, "好"), { kind: "passthrough" });

    clearTrackedInteractions(state);
    assert.equal(state.wakaPendingApprovals, undefined);
    assert.equal(state.wakaOpenOtherPrompts, undefined);
  });

  it("ignores messages containing file attachments and strips Slack bot mentions", () => {
    assert.equal(extractPlainMessageText("同意"), "同意");
    assert.equal(extractPlainMessageText([{ type: "text", text: "同意" }]), "同意");
    assert.equal(
      extractPlainMessageText([{ type: "text", text: "同意" }, { type: "file", url: "https://example.com/a.pdf" }]),
      null,
    );
    assert.equal(stripSlackBotMention("<@U01BOT> <@U01PEER> yes", "U01BOT"), "<@U01PEER> yes");
    assert.equal(stripSlackBotMention("<@U01BOT> 同意", "U01BOT"), "同意");
    assert.equal(stripSlackBotMention("<@U01BOT|waka>   取消！", "U01BOT"), "取消！");
    assert.equal(isRedirectedSlackDecision("<@W01PEER|colleague> sim"), true);
    assert.equal(isRedirectedSlackDecision("<@U01PEER> 取消"), true);
    assert.equal(isRedirectedSlackDecision("同意"), false);
    assert.equal(isRedirectedSlackDecision("Summarize <@U01PEER>'s comments"), false);
  });

  it("keeps Slack cards open for unmentioned assent and messages addressed to others", () => {
    for (const text of [
      "<@UOTHER> check this", "Please ask <@W01PEER|colleague>", "<@UBOT> and <@UOTHER>",
      "<!here> look", "<!channel>", "<!everyone>", "<!subteam^S123|@eng>", "<!SUBTEAM^S123>", "<!HERE>",
      "yes", " OK! ", "approve", "好", "批准", "sim", "ja",
    ]) assert.equal(shouldKeepSlackInteractionOpen(text, "UBOT"), true, text);
    assert.equal(shouldKeepSlackInteractionOpen("<@UOTHER>"), true);
  });

  it("lets revisions, cancellations and attachment-only Slack replies reach the session", () => {
    for (const text of [
      "Shorten this email into bullet points", "请把这封邮件改成要点", "OK, make it shorter",
      "cancel", "never mind", "算了", "<@UBOT|waka> revise this", "Post to <#C123|sales>",
      "", "  ", null, undefined,
    ]) assert.equal(shouldKeepSlackInteractionOpen(text, "UBOT"), false, String(text));
  });
});

describe("connector approval text", () => {
  const item = { actionId: "mailbox.send_email", account: "Sales", input: { to: "nina@example.test", subject: "Desk lamps", body: "8 lamps at $45 each." } };

  it("names the action, recipient and mailbox, with separate subject and body lines", () => {
    assert.equal(singlePrompt(item, "waka-telegram"),
      "Send an email to nina@example.test from the Sales mailbox?\nSubject: Desk lamps\n8 lamps at $45 each.");
    assert.equal(singlePrompt(item, "waka-web").split("\n\n").length, 3);
    assert.match(singlePrompt({ ...item, language: "zh" }), /^用 Sales 邮箱向 nina@example.test 发送邮件？\n主题: Desk lamps/);
    assert.match(singlePrompt({ ...item, language: "pt-BR" }), /^Enviar um e-mail para nina@example.test pela caixa de e-mail Sales\?\nAssunto: Desk lamps/);
    assert.match(singlePrompt({ ...item, language: "de" }), /^E-Mail über das Postfach Sales an nina@example.test senden\?\nBetreff: Desk lamps/);
    assert.equal(
      singlePrompt({ actionId: "mail.forward_message", account: "Sales", language: "de", input: { to: "nina@example.test", body: "FYI" } }),
      "Diese Nachricht über das Konto Sales an nina@example.test weiterleiten?\nFYI",
    );
    assert.equal(inferApprovalLocale(singlePrompt({ ...item, input: { ...item.input, body: "中文" } }), "zh"), "en");
    assert.equal(inferApprovalLocale(singlePrompt({ ...item, language: "pt-BR", input: { ...item.input, body: "中文" } }), "en"), "pt-BR");
    assert.equal(inferApprovalLocale(singlePrompt({ ...item, language: "de", input: { ...item.input, body: "中文" } }), "en"), "de");
  });

  it("describes destructive and unknown operations without tool or action identifiers", () => {
    const opaque = { actionId: "store.operation_77", input: { id: "order-17" } };
    assert.equal(singlePrompt(opaque, "waka-slack", { name: "Delete order" }), "Delete this item?\nItem: order-17");
    assert.equal(singlePrompt(opaque), "Make this change?\nItem: order-17");
    assert.equal(singlePrompt({ ...opaque, language: "zh" }), "执行这项更改？\n项目: order-17");
    assert.equal(singlePrompt({ ...opaque, language: "pt-BR" }), "Fazer esta alteração?\nItem: order-17");
    assert.equal(singlePrompt({ ...opaque, language: "de" }, "waka-slack", { name: "Cancel order" }), "Dieses Element abbrechen?\nElement: order-17");
    const mixed = { service: "store", account: "Sales", scope: "team" as const,
      items: [opaque, { actionId: "store.share_file", input: { recipient: "Ada", file: "Prices" } }] };
    const prompt = batchPrompt(mixed);
    assert.equal(prompt, "Proceed with these 2 actions using the Sales account?\n• Make this change — Item: order-17\n• Share access — Ada — file: Prices");
    assert.doesNotMatch(prompt, /store|operation_77|share_file|connector_execute/);
    const mixedDe = batchPrompt({ ...mixed, language: "de" }, "waka-web");
    assert.ok(mixedDe.startsWith("Diese 2 Aktionen mit dem Konto Sales ausführen?\n\n"));
    assert.equal(inferApprovalLocale(mixedDe, "en"), "de");
    assert.equal(webBatchCard("<!--waka-batch:de1-->\n" + mixedDe)?.rows.length, 2);
  });

  it("shortens the body by Unicode character and preserves copy recipients", () => {
    const long = "📧".repeat(1200);
    const nested = { ...item, input: { message: { toRecipients: [{ emailAddress: { address: "nina@example.test" } }],
      bccRecipients: [{ emailAddress: { address: "copy@example.test" } }], subject: "Quote", body: { content: long } } } };
    const prompt = singlePrompt(nested);
    assert.match(prompt, /📧… \(preview\)/);
    assert.ok(prompt.length <= 1024 && prompt.length > 1000 && prompt.isWellFormed());
    assert.ok(!prompt.includes(long));
    assert.match(prompt, /Bcc: copy@example\.test/);
  });

  it("keeps the complete body when possible and reserves both localized numbered choices", () => {
    for (const language of ["en", "zh", "pt-BR", "de"] as const) {
      const body = "📧".repeat(180);
      const short = { ...item, language, input: { ...item.input, body } };
      for (const channel of ["waka-imessage", "waka-whatsapp", "waka-web", "waka-slack"]) {
        assert.ok(singlePrompt(short, channel).includes(body));
      }
      const long = { ...short, input: { ...short.input, body: body.repeat(10) } };
      const prompt = singlePrompt(long, "waka-imessage");
      const { fallbackText } = buildLocalizedChatSdkApproval({ interactionId: "review", request: {
        prompt, options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }],
      } }, "input", language);
      assert.ok(fallbackText.length <= 3000 && fallbackText.length >= 2999);
      assert.ok(fallbackText.includes("1. ") && fallbackText.includes("2. ") && fallbackText.includes("…"));
      assert.ok(singlePrompt(long, "waka-web").includes(long.input.body));
    }
  });

  it("keeps each phrase on one list row and fits all destinations on the selected channel", () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ ...item, input: { ...item.input, to: "person" + i, body: "First line\n- another line " + "x".repeat(90) } }));
    const batch = { service: "mailbox", account: "Sales", scope: "team" as const, items };
    const web = batchPrompt(batch, "waka-web").split("\n");
    assert.equal(web[0], "Send 6 emails from the Sales mailbox?");
    assert.equal(web[1], "");
    assert.equal(web.length, 8);
    const batchDe = batchPrompt({ ...batch, language: "de" }, "waka-web");
    assert.ok(batchDe.startsWith("6 E-Mails über das Postfach Sales senden?\n\n"));
    assert.equal(inferApprovalLocale(batchDe, "en"), "de");
    assert.equal(webBatchCard("<!--waka-batch:de2-->\n" + batchDe)?.rows.length, 6);
    items.forEach(({ input }, i) => assert.equal(web[i+2], "- " + input.to + " — Desk lamps — " + input.body.replace("\n", " ")));
    for (const channel of ["waka-whatsapp", "waka-slack", "waka-telegram"]) {
      assert.deepEqual(batchPrompt(batch, channel).split("\n").slice(1), web.slice(2).map(line => line.replace(/^- /, "• ")));
    }
    assert.throws(() => batchPrompt({ ...batch, items: items.map(i => ({ ...i, input: { ...i.input, to: "a".repeat(800) } })) }), /full target list/);
  });
});

describe("usage-limit continuation", () => {
  const request = { kind: "budget", prompt: "This session has hit its usage limit.", options: [
    { id: "approve", label: "Approve", style: "primary" },
    { id: "deny", label: "Stop", style: "danger" },
  ] } as const;
  const interactionId = "session:1:limit:usage:0";

  for (const [locale, start, approve, stop, approved, stopped, resume] of [
    ["en", "Waka paused", "Approve", "Stop", "Approved", "Stopped", "continue"],
    ["zh", "当前会话", "批准", "停止", "已批准", "已停止", "继续"],
    ["pt-BR", "Esta conversa", "Aprovar", "Parar", "Aprovado", "Parado", "continuar"],
    ["de", "Diese Unterhaltung", "Freigeben", "Stoppen", "Freigegeben", "Gestoppt", "fortfahren"],
  ] as const) {
    it(`localizes the prompt, choices and outcome in ${locale} while preserving Eve IDs`, () => {
      const prompt = APPROVAL_COPY[locale].usageLimitPrompt;
      assert.ok(prompt.startsWith(start));
      const state: TelegramHitlState = {};
      const card = buildLocalizedTelegramApproval(state, interactionId, request, locale);
      assert.equal(card.text, prompt);
      assert.deepEqual(card.reply_markup.inline_keyboard.flat().map(b => b.text), [approve, stop]);
      assert.deepEqual(state.hitlCallbacks?.["eve:1"], { interactionId, optionId: "deny" });

      const sdk = buildLocalizedChatSdkApproval({ interactionId, request }, "eve_input:", locale);
      assert.equal(sdk.prompt, prompt);
      assert.deepEqual(sdk.buttons.map(b => [b.label, b.value]), [[approve, "approve"], [stop, "deny"]]);
      assert.equal(sdk.fallbackText, [prompt, "", "1. " + approve, "2. " + stop, "", APPROVAL_COPY[locale].replyWithNumberHint].join("\n"));

      const actions = request.options.map(o => ({ type: "button", action_id: "eve_input:" + o.id, value: o.id, text: { type: "plain_text", text: o.label } }));
      const parts = { controls: { text: request.prompt, blocks: [{ type: "card", body: { text: request.prompt }, actions }] } };
      const slack = localizeSlackApprovalCard({ interaction: { status: "open", request } }, parts, locale);
      assert.equal(slack.controls.text, prompt);
      const block = slack.controls.blocks[0] as { body: { text: string }; actions: typeof actions };
      assert.equal(block.body.text, prompt);
      assert.deepEqual(block.actions.map(b => [b.text.text, b.value]), [[approve, "approve"], [stop, "deny"]]);

      trackOpenedInteraction(state, { interactionId, ...request }, locale);
      for (const [word, optionId] of [[approve, "approve"], [resume, "approve"], [stop, "deny"]]) {
        assert.deepEqual(resolveTypedApprovalInput(state, word), { kind: "answer", answer: { interactionId, optionId }, locale });
      }
      assert.equal(resolveTypedApprovalInput(state, "continue with a different task").kind, "passthrough");
      assert.equal(trackSettledInteraction(state, interactionId)?.kind, "budget");
      assert.equal(state.wakaPromptOrder, undefined);
      for (const [outcome, label] of [["accepted", approved], ["declined", stopped]] as const) {
        assert.equal(formatTelegramSettledApproval(prompt, outcome, locale, undefined, request.kind), prompt + "\n\n" + label);
        const settled = localizeSlackApprovalCard({ interaction: { status: "settled", request, outcome } }, parts, locale);
        assert.equal(settled.controls.text, label);
        assert.ok(JSON.stringify(settled).includes(prompt));
        assert.doesNotMatch(JSON.stringify(settled), /eve_input:/);
      }
    });
  }

  it("never treats a standalone continuation as permission for an unrelated tool", () => {
    const state: ApprovalUxState = {};
    trackOpenedInteraction(state, { interactionId: "tool", kind: "approval", options: STD_OPTIONS }, "zh");
    assert.equal(resolveTypedApprovalInput(state, "继续").kind, "passthrough");
    trackOpenedInteraction(state, { interactionId, ...request }, "zh");
    assert.equal(resolveTypedApprovalInput(state, "批准").kind, "ambiguous");
    assert.equal(isRedirectedSlackDecision("<@UOTHER> 继续"), true);
  });
});

describe("approval-ux channel card rendering", () => {
  it("renders an English AIsa summary and keeps binary approval controls on all four channels", () => {
    const heading = "Run 2 paid requests for an estimated US$0.2165?";
    const details = ["• Domain overview — example.com · US$0.10", "• Backlinks summary — example.org · US$0.1165"];
    const prompt = [heading, ...details].join("\n");
    const request = { kind: "approval", prompt, options: STD_OPTIONS };
    const interaction = { interactionId: "lookup", status: "open", call: { name: "aisa_run" }, request };
    const actions = { type: "actions", elements: STD_OPTIONS.map(({ label, id }, i) => ({
      type: "button", action_id: "eve_input:tool-approval:lookup:button:" + i, value: id, text: { type: "plain_text", text: label },
    })) };
    const raw = { type: "rich_text", elements: [{ type: "rich_text_section", elements: [
      { type: "text", text: 'calls  [{"tool":"get_semrush_domain_overview","arguments":{"domain":"example.com"}}]' },
    ] }] };
    const blocks = [{ type: "container", title: { type: "plain_text", text: "Raw preview" }, child_blocks: [raw, actions] }];
    const parts = { controls: { text: prompt, blocks } };
    const slack = localizeSlackApprovalCard({ interaction }, parts);
    assert.deepEqual(slack.controls.blocks[0]?.title, { type: "plain_text", text: heading });
    assert.deepEqual(slack.controls.blocks[0]?.child_blocks, [
      { type: "section", text: { type: "plain_text", text: details.join("\n") } }, actions,
    ]);
    const settled = localizeSlackApprovalCard({ interaction: { ...interaction, status: "settled", outcome: "accepted" } }, parts);
    assert.doesNotMatch(JSON.stringify([slack, settled]), /rich_text|calls|semrush|arguments/);

    const telegram = buildLocalizedTelegramApproval({}, "lookup", request, "en");
    assert.equal(telegram.text, prompt);
    assert.deepEqual(telegram.reply_markup.inline_keyboard[0].map(b => b.text), ["Approve", "Deny"]);
    const whatsapp = buildLocalizedChatSdkApproval(interaction, "eve_input:", "en");
    assert.equal(whatsapp.prompt, prompt);
    assert.ok(whatsapp.fallbackText.startsWith(prompt + "\n\n1. Approve\n2. Deny"));
    assert.deepEqual(whatsapp.buttons.map(b => b.value), ["approve", "deny"]);
    const web = parseChatPromptOptions([heading, ...details].join("  \n") + "\n\n1. Approve\n2. Deny");
    assert.equal(web?.kind, "approval");
    assert.deepEqual(parseApprovalCardContent(web.body), { intro: "", heading, details });
  });

  it("renders every destination and the batch selection controls on all four channels", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      actionId: "mail.send_email", input: { to: `customer${i}@example.test`, body: `Quote ${i}` },
    }));
    const input = { service: "mail", account: "Work", scope: "team" as const, items };
    const prompt = batchPrompt(input, "waka-whatsapp");
    const request = { kind: "approval", prompt, options: STD_OPTIONS };
    const web = parseChatPromptOptions("<!--waka-batch:batch-->\n" + batchPrompt(input, "waka-web") + "\n1. Approve\n2. Deny");
    const card = webBatchCard(web!.body)!;
    assert.equal(card.id, "batch");
    const wa = buildLocalizedChatSdkApproval({ interactionId: "batch", request }, "eve_input:", "en");
    assert.deepEqual(wa.buttons, []);
    assert.ok(wa.prompt.endsWith("Reply with the numbers to send, e.g. 1,3,5, or ALL / NONE."));
    const tg = telegramBatchControls(prompt, "batch", "en", selectedIndices("ALL", items.length)!)!;
    assert.equal(tg.reply_markup.inline_keyboard.length, 21);
    const buttons = STD_OPTIONS.map(o => ({ type: "button", action_id: "eve_input:tool-approval:batch:button:" + (o.id === "approve" ? 0 : 1),
      value: o.id, text: { type: "plain_text", text: o.label } }));
    const blocks = [{ type: "container", title: { type: "plain_text", text: "batch" }, child_blocks: [
      { type: "rich_text", elements: [] }, { type: "actions", elements: buttons },
    ] }];
    const slack = localizeSlackApprovalCard({ interaction: { interactionId: "batch", status: "open", call: { name: "connector_execute_batch" }, request } },
      { controls: { text: prompt, blocks } });
    for (const [i, item] of items.entries()) {
      const row = item.input.to + " — " + item.input.body;
      assert.equal(card.rows[i], row);
      assert.ok(wa.prompt.includes((i + 1) + ". " + row + "\n"));
      assert.ok(tg.text.includes(row));
      assert.match(tg.reply_markup.inline_keyboard[i]![0]!.text, /^✓ /);
      assert.ok(JSON.stringify(slack.controls.blocks).includes(row));
    }
    const children = slack.controls.blocks[0]!.child_blocks as {
      block_id: string; elements: { type: string; action_id: string; options?: unknown[]; initial_options?: unknown[]; text: { text: string } }[];
    }[];
    const groups = children.filter(c => c.elements?.[0]?.type === "checkboxes");
    assert.equal(groups.length, 2);
    for (const group of groups) {
      const control = group.elements[0]!;
      assert.equal(control.options?.length, 10);
      assert.deepEqual(control.options, control.initial_options);
    }
    const final = children.at(-1)!.elements;
    assert.deepEqual(final.map(e => e.text.text), ["Send selected", "Deny all"]);
    assert.deepEqual(final.map(e => e.action_id), buttons.map(b => b.action_id));
    const payload = { message: { blocks: slack.controls.blocks }, actions: [{ action_id: buttons[0]!.action_id }] };
    const state = { values: Object.fromEntries(groups.map((g, i) => [g.block_id, {
      waka_batch_pick: { selected_options: [{ value: String(i * 10 + 1) }] },
    }])) };
    assert.deepEqual(slackBatchSelection({ ...payload, state }), { batchInteraction: "batch", batchSelection: "1,11" });
    delete state.values[groups[0]!.block_id];
    assert.equal(slackBatchSelection({ ...payload, state }), null);
    for (const group of groups) state.values[group.block_id] = { waka_batch_pick: { selected_options: [] } };
    assert.equal(slackBatchSelection({ ...payload, state })?.batchSelection, "NONE");
  });

  it("accepts explicit numbered choices, ALL and NONE, and rejects an invalid selection in full", () => {
    assert.deepEqual(selectedIndices("1,3,5", 6), [1,3,5]);
    assert.deepEqual(selectedIndices(" 5，3, 1 ", 6), [1,3,5]);
    assert.deepEqual(selectedIndices(" all ", 6), [1,2,3,4,5,6]);
    assert.deepEqual(selectedIndices("None", 6), []);
    for (const invalid of ["", "0", "7", "1,1", "1,,3", "1,3,", "1-3", "1 3", "yes", "3.5"]) {
      assert.equal(selectedIndices(invalid, 6), null, invalid);
    }
  });

  it("removes the default raw Slack arguments even for a single header-only fallback", () => {
    const prompt = "Make this change?";
    const actions = { type: "actions", elements: [] };
    const blocks = [{ type: "container", title: { type: "plain_text", text: "Connector execute action" },
      child_blocks: [{ type: "rich_text", text: "actionId: crm.internal_operation" }, actions] }];
    const parts = localizeSlackApprovalCard({
      interaction: { status: "open", call: { name: "connector_execute_action" }, request: { kind: "approval", prompt } },
    }, { controls: { text: prompt, blocks } });
    assert.deepEqual(parts.controls.blocks[0]?.title, { type: "plain_text", text: prompt });
    assert.deepEqual(parts.controls.blocks[0]?.child_blocks, [actions]);
  });

  it("builds localized Telegram approval cards with Eve-compatible callbacks and settled copy", () => {
    const state: TelegramHitlState = {};
    const card = buildLocalizedTelegramApproval(
      state,
      "int_tg_1",
      { prompt: "断开 Gmail 连接「tom's Gmail」（个人）？\n确认后将撤销 Waka 对该账号的访问授权。", options: STD_OPTIONS },
      "zh",
    );

    assert.equal(card.reply_markup.inline_keyboard.length, 1);
    assert.deepEqual(
      card.reply_markup.inline_keyboard[0]!.map((btn) => btn.text),
      ["批准", "拒绝"],
    );
    assert.deepEqual(state.hitlCallbacks, {
      "eve:0": { interactionId: "int_tg_1", optionId: "approve" },
      "eve:1": { interactionId: "int_tg_1", optionId: "deny" },
    });
    assert.equal(
      formatTelegramSettledApproval(card.text, "accepted", "zh"),
      `${card.text}\n\n已批准`,
    );
    assert.equal(
      formatTelegramSettledApproval(card.text, "withdrawn", "zh"),
      `${card.text}\n\n已失效`,
    );
  });

  it("renders Slack DM previews as mrkdwn before and after approval without pinging recipients", () => {
    const prompt = "Send a Slack DM to Alice?\nRecipient: Alice (@alex)\n_From Kim via Waka_\n\n" +
      "**Weekly sales**\n- [Report](https://example.test/sales)\n- Done <!here> <@U123456789>";
    const parts = { controls: { text: "Approve", blocks: [
      { type: "container", child_blocks: [{ type: "rich_text" }, { type: "actions", elements: [] }] },
    ] } };
    for (const status of ["open", "settled"]) {
      const { controls } = localizeSlackApprovalCard({ interaction: {
        status, call: { name: "send_slack_dm" }, request: { kind: "approval", prompt },
      } }, parts);
      const blocks = JSON.stringify(controls.blocks);
      assert.match(blocks, /"type":"mrkdwn"/);
      assert.ok(blocks.includes("Recipient: Alice (@alex)") && blocks.includes("_From Kim via Waka_"));
      assert.ok(blocks.includes("*Weekly sales*") && blocks.includes("• <https://example.test/sales|Report>"));
      assert.doesNotMatch(blocks, /\*\*|<!here>|<@U123456789>|<@alex>/);
    }
  });

  it("localizes Slack approval cards while preserving Eve action_id and value", () => {
    const defaultParts = {
      controls: {
        text: "安排「喝水提醒」吗？",
        blocks: [
          {
            type: "container",
            title: { type: "plain_text", text: "安排「喝水提醒」吗？ 2026/12/10 13:37..." },
            subtitle: { type: "mrkdwn", text: "I've paused until someone approves or denies." },
            child_blocks: [
              { type: "rich_text", elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "kind interval" }] }] },
              {
                type: "actions",
                elements: [
                  {
                    type: "button",
                    action_id: "eve_input:tool-approval:int_sl_1:button:0",
                    value: "approve",
                    style: "primary",
                    text: { type: "plain_text", text: "Approve", emoji: false },
                  },
                  {
                    type: "button",
                    action_id: "eve_input:tool-approval:int_sl_1:button:1",
                    value: "deny",
                    text: { type: "plain_text", text: "Deny", emoji: false },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const localizedOpen = localizeSlackApprovalCard(
      {
        interaction: {
          status: "open",
          request: {
            kind: "approval",
            prompt: "安排「喝水提醒」吗？\n2026/12/10 13:37 (Asia/Shanghai)\n提醒我喝水",
          },
        },
      },
      defaultParts,
    );
    const container = localizedOpen.controls.blocks[0] as {
      title: { text: string };
      subtitle: { text: string };
      child_blocks: [
        { type: string; text: { text: string } },
        { elements: { action_id: string; value: string; text: { text: string } }[] },
      ];
    };
    assert.equal(container.title.text, "安排「喝水提醒」吗？");
    assert.equal(container.subtitle.text, "已暂停，等待你的确认。");
    assert.equal(container.child_blocks[0].type, "section");
    assert.equal(
      container.child_blocks[0].text.text,
      "2026/12/10 13:37 (Asia/Shanghai)\n提醒我喝水",
    );
    assert.deepEqual(
      container.child_blocks[1].elements.map((el) => ({ id: el.action_id, value: el.value, text: el.text.text })),
      [
        { id: "eve_input:tool-approval:int_sl_1:button:0", value: "approve", text: "批准" },
        { id: "eve_input:tool-approval:int_sl_1:button:1", value: "deny", text: "拒绝" },
      ],
    );

    // Admitted answer before settlement must show 已批准 (not 已失效).
    const localizedAdmitted = localizeSlackApprovalCard(
      {
        answeredBy: "U123",
        interaction: {
          status: "open",
          answer: { optionId: "approve" },
          request: { kind: "approval", prompt: "断开 <Gmail> & 账号？" },
        },
      },
      defaultParts,
    );
    const admittedSection = localizedAdmitted.controls.blocks[0] as { text: { text: string } };
    assert.match(admittedSection.text.text, /断开 &lt;Gmail&gt; &amp; 账号？/);
    assert.match(admittedSection.text.text, /已批准（<@U123>）/);

    // Withdrawn card shows 已失效.
    const localizedWithdrawn = localizeSlackApprovalCard(
      {
        interaction: {
          status: "settled",
          outcome: "withdrawn",
          request: { kind: "approval", prompt: "安排「喝水提醒」吗？" },
        },
      },
      defaultParts,
    );
    assert.equal(localizedWithdrawn.controls.text, "已失效");
  });

  it("preserves safe Slack user/channel mentions in open and settled schedule cards while escaping dangerous tags", () => {
    const promptZh = [
      "安排「每周站会提醒」吗？",
      "单次 · 2026/12/21周一 08:00 (Asia/Singapore)",
      "在 <#C0123456789> 和 <#G0123456789> 提醒 <@U0123456789> / <@W0123456789>；忽略 <!channel> <!here> <!everyone> <!subteam^S12345> <https://evil.test|假链接> <@U0123456789|伪造> <#C0123456789|伪造> <Gmail> & 符号",
    ].join("\n");
    const defaultParts = {
      controls: {
        text: promptZh,
        blocks: [
          {
            type: "container",
            title: { type: "plain_text", text: "Schedule task" },
            subtitle: { type: "mrkdwn", text: "I've paused until someone approves or denies." },
            child_blocks: [
              { type: "rich_text", elements: [] },
              {
                type: "actions",
                elements: [
                  { type: "button", action_id: "eve_input:tool-approval:int_1:button:0", value: "approve", text: { type: "plain_text", text: "Approve" } },
                  { type: "button", action_id: "eve_input:tool-approval:int_1:button:1", value: "deny", text: { type: "plain_text", text: "Deny" } },
                ],
              },
            ],
          },
        ],
      },
    };

    const openZh = localizeSlackApprovalCard(
      {
        interaction: {
          status: "open",
          call: { name: "schedule_task" },
          request: { kind: "approval", prompt: promptZh },
        },
      },
      defaultParts,
    );
    const openDetail = (openZh.controls.blocks[0] as { child_blocks: [{ text: { text: string } }] }).child_blocks[0].text.text;
    assert.match(openDetail, /<#C0123456789> 和 <#G0123456789> 提醒 <@U0123456789> \/ <@W0123456789>/);
    assert.match(openDetail, /&lt;!channel&gt; &lt;!here&gt; &lt;!everyone&gt; &lt;!subteam\^S12345&gt;/);
    assert.match(openDetail, /&lt;https:\/\/evil\.test\|假链接&gt;/);
    assert.match(openDetail, /&lt;@U0123456789\|伪造&gt; &lt;#C0123456789\|伪造&gt; &lt;Gmail&gt; &amp; 符号/);

    const settledZh = localizeSlackApprovalCard(
      {
        answeredBy: "U0123456789",
        interaction: {
          status: "settled",
          outcome: "accepted",
          call: { name: "schedule_task" },
          request: { kind: "approval", prompt: promptZh },
        },
      },
      defaultParts,
    );
    assert.match(settledZh.controls.text, /<@U0123456789>/);
    const settledText = (settledZh.controls.blocks[0] as { text: { text: string } }).text.text;
    assert.match(settledText, /提醒 <@U0123456789> \/ <@W0123456789>/);
    assert.match(settledText, /&lt;!channel&gt;/);
    assert.match(settledText, /已批准（<@U0123456789>）/);

    // English schedule_task cards also format mrkdwn cleanly and preserve safe user/channel tags.
    const promptEn = "Schedule Weekly standup?\nEvery Mon 09:00\nRemind <@U0123456789> in <#C0123456789> (not <!here>)";
    const openEn = localizeSlackApprovalCard(
      {
        interaction: {
          status: "open",
          call: { name: "schedule_task" },
          request: { kind: "approval", prompt: promptEn },
        },
      },
      defaultParts,
      "en",
    );
    const openEnBlock = openEn.controls.blocks[0] as { title: { text: string }; child_blocks: [{ type: string; text: { type: string; text: string } }] };
    assert.equal(openEnBlock.title.text, "Schedule Weekly standup?");
    assert.equal(openEnBlock.child_blocks[0].type, "section");
    assert.equal(openEnBlock.child_blocks[0].text.type, "mrkdwn");
    assert.match(openEnBlock.child_blocks[0].text.text, /Remind <@U0123456789> in <#C0123456789> \(not &lt;!here&gt;\)/);

    // Truncation near 2900 chars never cuts a Slack mention tag or single leading `<`/`&` in half.
    for (const nearLimit of [`${"a".repeat(2895)}<@U0123456789> tail`, `${"a".repeat(2898)}<@U0123456789>`, `${"a".repeat(2898)}& tail`]) {
      const settledLong = localizeSlackApprovalCard(
        {
          answeredBy: "U0123456789",
          interaction: {
            status: "settled",
            outcome: "accepted",
            call: { name: "schedule_task" },
            request: { kind: "approval", prompt: nearLimit },
          },
        },
        defaultParts,
      );
      const longText = (settledLong.controls.blocks[0] as { text: { text: string } }).text.text;
      assert.doesNotMatch(longText, /(?:<[@#]?[A-Z0-9]*|&[a-z]*)…/);
    }
  });

  it("builds localized WhatsApp Chat SDK approval cards with Eve action IDs", () => {
    const rendered = buildLocalizedChatSdkApproval(
      {
        interactionId: "int_wa_1",
        request: { prompt: "断开 Gmail 连接「tom's Gmail」（个人）？", options: STD_OPTIONS },
      },
      "eve_input:",
      "zh",
    );
    assert.deepEqual(
      rendered.buttons.map((button) => ({ id: button.id, label: button.label, value: button.value })),
      [
        { id: "eve_input:int_wa_1:approve", label: "批准", value: "approve" },
        { id: "eve_input:int_wa_1:deny", label: "拒绝", value: "deny" },
      ],
    );
    assert.match(rendered.fallbackText, /1\. 批准/);
    assert.match(rendered.fallbackText, /2\. 拒绝/);
    assert.match(rendered.fallbackText, /回复序号或确认词/);

    assert.equal(
      extractChatSdkCardInteractionId(
        {
          card: {
            type: "card",
            children: [
              { type: "text", content: "prompt" },
              { type: "actions", children: [{ type: "button", id: "eve_input:int_wa%3A1:approve" }] },
            ],
          },
        },
        "eve_input:",
      ),
      "int_wa:1",
    );
    assert.equal(extractChatSdkCardInteractionId({ markdown: "plain" }, "eve_input:"), null);
  });

  it("resolves FIFO head approval in Web mode even when multiple approvals are open, unless a non-approval prompt is ahead", () => {
    const state: ApprovalUxState = {};
    trackOpenedInteraction(state, { interactionId: "int_1", kind: "approval", prompt: "断开 Gmail？", options: STD_OPTIONS }, "zh");
    trackOpenedInteraction(state, { interactionId: "int_2", kind: "approval", prompt: "安排提醒？", options: STD_OPTIONS }, "zh");

    // Default mode (Telegram/Slack/WhatsApp) returns ambiguous so neither card is silently withdrawn.
    assert.equal(resolveTypedApprovalInput(state, "批准").kind, "ambiguous");

    // Web mode resolves the displayed FIFO head approval instead of deadlocking on button clicks.
    assert.deepEqual(resolveTypedApprovalInput(state, "批准", { multiApproval: "head" }), {
      kind: "answer",
      answer: { interactionId: "int_1", optionId: "approve" },
      locale: "zh",
    });

    // After head settles, next click resolves the second approval.
    trackSettledInteraction(state, "int_1");
    assert.deepEqual(resolveTypedApprovalInput(state, "拒绝", { multiApproval: "head" }), {
      kind: "answer",
      answer: { interactionId: "int_2", optionId: "deny" },
      locale: "zh",
    });

    // If a non-approval question is at the head, Web mode passes through; if an approval is ahead of a later question, Web resolves the head approval.
    const qFirst: ApprovalUxState = {};
    trackOpenedInteraction(qFirst, { interactionId: "q_1", kind: "question", prompt: "选哪个？" }, "zh");
    trackOpenedInteraction(qFirst, { interactionId: "a_1", kind: "approval", prompt: "断开 Gmail？", options: STD_OPTIONS }, "zh");
    assert.deepEqual(resolveTypedApprovalInput(qFirst, "同意", { multiApproval: "head" }), { kind: "passthrough" });

    const aFirst: ApprovalUxState = {};
    trackOpenedInteraction(aFirst, { interactionId: "a_1", kind: "approval", prompt: "断开 Gmail？", options: STD_OPTIONS }, "zh");
    trackOpenedInteraction(aFirst, { interactionId: "q_1", kind: "question", prompt: "选哪个？" }, "zh");
    assert.deepEqual(resolveTypedApprovalInput(aFirst, "批准", { multiApproval: "head" }), {
      kind: "answer",
      answer: { interactionId: "a_1", optionId: "approve" },
      locale: "zh",
    });
  });

  it("wraps compiled chatSdkChannel committed without touching raw projection tables and localizes only approvals", async () => {
    const posted: unknown[] = [];
    class FakeThread {
      #channel = "whatsapp:1";
      get id() {
        return this.#channel;
      }
      async post(payload: unknown) {
        posted.push({ id: this.#channel, payload });
        return { id: `msg_${posted.length}` };
      }
    }
    const rawThread = new FakeThread();
    const channelState: ApprovalUxState & { shownPromptId?: string } = {};
    trackOpenedInteraction(
      channelState,
      { interactionId: "int_wa_raw", kind: "approval", prompt: "断开 Gmail？", options: STD_OPTIONS },
      "zh",
    );

    // Simulate Eve's compiled adapter["committed"] which receives raw projection tables (NOT a SessionView)
    // and calls thread.post with Eve's default English Chat SDK card.
    const seenViews: unknown[] = [];
    const fakeCompiledCommitted = async (_event: unknown, ctx: { state: typeof channelState; thread?: FakeThread | null; view?: unknown }) => {
      seenViews.push(ctx.view);
      const raw = ctx.view as { interactions: Record<string, { interactionId: string; request: { kind: string; prompt: string; options: { id: string; label: string }[] } }> };
      const next = Object.values(raw.interactions)[0];
      if (!next || !ctx.thread) return;
      await ctx.thread.post({
        card: {
          type: "card",
          children: [
            { type: "text", content: next.request.prompt },
            {
              type: "actions",
              children: next.request.options.map((opt) => ({
                type: "button",
                id: `eve_input:${encodeURIComponent(next.interactionId)}:${encodeURIComponent(opt.id)}`,
                label: opt.label,
                value: opt.id,
              })),
            },
          ],
        },
        fallbackText: `${next.request.prompt}\n\n1. ${next.request.options[0]?.label ?? ""}`,
      });
      ctx.state.shownPromptId = next.interactionId;
    };

    const wrappedCommitted = wrapChatSdkCommitted(
      fakeCompiledCommitted,
      "eve_input:",
      (loc) => ({ localized: true, prompt: loc.prompt, buttons: loc.buttons, fallbackText: loc.fallbackText }),
    );

    const approvalRawView = {
      interactions: {
        int_wa_raw: {
          interactionId: "int_wa_raw",
          request: { kind: "approval", prompt: "断开 Gmail？", options: STD_OPTIONS },
        },
      },
    };
    await wrappedCommitted({ facts: [] }, { state: channelState, thread: rawThread, view: approvalRawView });
    assert.equal(seenViews[0], approvalRawView);
    assert.equal(posted.length, 1);
    assert.equal((posted[0] as { id: string }).id, "whatsapp:1");
    assert.deepEqual(
      ((posted[0] as { payload: { buttons: { label: string }[] } }).payload.buttons).map((b) => b.label),
      ["批准", "拒绝"],
    );
    assert.equal(channelState.shownPromptId, "int_wa_raw");

    // Non-approval question passes through untouched.
    const questionRawView = {
      interactions: {
        int_q_raw: {
          interactionId: "int_q_raw",
          request: { kind: "question", prompt: "Which account?", options: [{ id: "a", label: "Work" }] },
        },
      },
    };
    await wrappedCommitted({ facts: [] }, { state: channelState, thread: rawThread, view: questionRawView });
    assert.equal(seenViews[1], questionRawView);
    assert.equal(posted.length, 2);
    assert.equal((posted[1] as { payload: { localized?: boolean } }).payload.localized, undefined);
    assert.match((posted[1] as { payload: { fallbackText: string } }).payload.fallbackText, /Which account\?/);
    assert.equal(channelState.shownPromptId, "int_q_raw");

    const id = "session:1:limit:usage:0";
    const request = { kind: "budget", prompt: "Usage limit", options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Stop" }] };
    trackOpenedInteraction(channelState, { interactionId: id, ...request }, "de");
    const view = { interactions: { [id]: { interactionId: id, request } } };
    await wrappedCommitted({ facts: [] }, { state: channelState, thread: rawThread, view });
    const { payload } = posted[2] as { payload: { prompt: string; fallbackText: string } };
    assert.equal(payload.prompt, APPROVAL_COPY.de.usageLimitPrompt);
    assert.match(payload.fallbackText, /1\. Freigeben\n2\. Stoppen/);
  });

  it("formats readable schedule recurrence summaries in zh, en, and pt-BR for approval cards", () => {
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 60, start: "2026-12-10T16:00" }, "zh"), "每 1 小时");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 45, start: "2026-12-10T16:00" }, "zh"), "每 45 分钟");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 60, start: "2026-12-10T16:00" }, "en"), "Every 1h");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 45, start: "2026-12-10T16:00" }, "en"), "Every 45 min");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 60, start: "2026-12-10T16:00" }, "pt-BR"), "A cada 1h");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 45, start: "2026-12-10T16:00" }, "pt-BR"), "A cada 45 min");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 60, start: "2026-12-10T16:00" }, "de"), "Stündlich");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 120, start: "2026-12-10T16:00" }, "de"), "Alle 2 Std.");
    assert.equal(formatScheduleSummary({ kind: "interval", everyMinutes: 45, start: "2026-12-10T16:00" }, "de"), "Alle 45 Min.");

    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [1, 2, 3, 4, 5, 6, 7] }, "zh"), "每天 09:00");
    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [1, 2, 3, 4, 5] }, "zh"), "每个工作日 09:00");
    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [5, 1] }, "zh"), "每周一、周五 09:00");
    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [1, 2, 3, 4, 5] }, "en"), "Every weekday 09:00");
    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [1, 3] }, "pt-BR"), "Toda semana: seg., qua. às 09:00");
    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [1, 2, 3, 4, 5] }, "de"), "Montag bis Freitag um 09:00 Uhr");
    assert.equal(formatScheduleSummary({ kind: "weekly", minuteOfDay: 540, weekdays: [1, 3] }, "de"), "Wöchentlich: Mo, Mi um 09:00 Uhr");

    assert.equal(formatScheduleSummary({ kind: "monthly", minuteOfDay: 570, dayOfMonth: 15 }, "zh"), "每月 15 日 09:30");
    assert.equal(formatScheduleSummary({ kind: "monthly", minuteOfDay: 570, dayOfMonth: 15 }, "en"), "Monthly on day 15 09:30");
    assert.equal(formatScheduleSummary({ kind: "monthly", minuteOfDay: 570, dayOfMonth: 15 }, "pt-BR"), "Todo mês no dia 15 às 09:30");
    assert.equal(formatScheduleSummary({ kind: "monthly", minuteOfDay: 570, dayOfMonth: 15 }, "de"), "Monatlich am 15. um 09:30 Uhr");

    assert.equal(formatScheduleSummary({ kind: "once", at: "2026-12-11T09:00" }, "zh"), "2026-12-11 09:00 一次");
    assert.equal(formatScheduleSummary({ kind: "once", at: "2026-12-11T09:00" }, "en"), "Once at 2026-12-11 09:00");
    assert.equal(formatScheduleSummary({ kind: "once", at: "2026-12-11T09:00" }, "pt-BR"), "Uma vez em 2026-12-11 09:00");
  });
});

it("shows localized three-way AIsa choices and maps the extra button to the same native approval", () => {
  for (const [locale, line, labels] of [
    ["en", "Optional conversation budget (7 days)", ["Approve", "Approve up to US$1", "Deny"]],
    ["zh", "可选话题预算（7 天）", ["批准", "本话题 $1 内放行", "拒绝"]],
    ["pt-BR", "Orçamento opcional da conversa (7 dias)", ["Aprovar", "Aprovar até US$1", "Recusar"]],
  ] as const) {
    const prompt = "Run?\n• Lookup\n" + line + " · US$1";
    const request = { kind: "approval", prompt, options: STD_OPTIONS };
    const interaction = { interactionId: "lookup", status: "open", call: { name: "aisa_run" }, request };
    const attrs = { budgetInteraction: "lookup", budgetMicros: "1000000" };
    const telegram = buildLocalizedTelegramApproval({}, "lookup", request, locale);
    const buttons = telegram.reply_markup.inline_keyboard.flat();
    assert.deepEqual(buttons.map(button => button.text), labels);
    assert.deepEqual(telegramBudgetSelection(buttons[1].callback_data), attrs);
    assert.equal(telegramBudgetSelection(buttons[0].callback_data), null);
    const whatsapp = buildLocalizedChatSdkApproval(interaction, "eve_input:", locale);
    assert.deepEqual(whatsapp.buttons.map(button => button.label), labels);
    assert.deepEqual(whatsappBudgetSelection(whatsapp.buttons[1].id, whatsapp.buttons[1].value), attrs);
    assert.equal(whatsappBudgetSelection(whatsapp.buttons[0].id, whatsapp.buttons[0].value), null);
    const actions = { type: "actions", elements: STD_OPTIONS.map(({ label, id }, i) => ({
      type: "button", action_id: "eve_input:tool-approval:lookup:button:" + i, value: id, text: { type: "plain_text", text: label },
    })) };
    const parts = { controls: { text: prompt, blocks: [{ type: "container", child_blocks: [actions] }] } };
    const slack = localizeSlackApprovalCard({ interaction }, parts, locale);
    const children = slack.controls.blocks[0].child_blocks as typeof actions[];
    assert.deepEqual(children[0].elements.map(button => button.text.text), labels);
    const compact = localizeSlackApprovalCard({ interaction }, { controls: {
      text: prompt, blocks: [{ type: "card", actions: actions.elements }],
    } }, locale);
    assert.deepEqual(compact.controls.blocks[0].actions, children[0].elements);
    const settled = localizeSlackApprovalCard({ interaction: { ...interaction, status: "settled", outcome: "accepted" } }, parts, locale);
    assert.doesNotMatch(JSON.stringify(settled), /action_id|waka_budget/);
  }
});
