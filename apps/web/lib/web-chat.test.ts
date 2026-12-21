import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { APPROVAL_COPY } from "./approval-copy";
import { LOCALES } from "./locale";
import {
  SCHEDULED_HEADING,
  canRestoreDraft,
  stopWebSend,
  chatSignInMarkdown,
  chatSignInSettledMarkdown,
  isSameOriginUrl,
  matchTypedPromptOption,
  narrationEnd,
  narrationStart,
  parseApprovalCardContent,
  parseChatSignIn,
  parseChatPromptOptions,
  resolveChatMessagePrompt,
  scheduledReply,
  splitLeadingSkillCommand,
  usageLimitText,
  withoutNarration,
} from "@/lib/web-chat";

it("restores a rejected message only into an empty composer", () => {
  assert.ok(canRestoreDraft("", 0, 0));
  assert.ok(!canRestoreDraft("new", 0, 0));
  assert.ok(!canRestoreDraft("", 1, 0));
  assert.ok(!canRestoreDraft("", 0, 1));
});

it("retries only a conflict while the same Stop target is current", async () => {
  const urls: string[] = [];
  assert.ok(await stopWebSend("first", () => true, async url => {
    urls.push(String(url));
    return new Response(null, { status: urls.length === 1 ? 409 : 202 });
  }));
  assert.deepEqual(urls, Array(2).fill("/eve/v1/web?messageId=first"));
  let attempts = 0;
  assert.equal(await stopWebSend("old", () => attempts === 0, async () => {
    attempts++;
    return new Response(null, { status: 409 });
  }), false);
  assert.equal(attempts, 1);
  await assert.rejects(stopWebSend("unknown", () => true, async () => { attempts++; throw new Error("offline"); }));
  assert.equal(attempts, 2);
});

/** The reply as the history returns it: heading paragraph first, through markdown (agent/channels/web.ts). */
async function stored(heading: string, reply: string) {
  // The chat package is ESM only; tsx runs these tests as CommonJS.
  const { parseMarkdown, stringifyMarkdown } = await import("chat");
  const formatted = parseMarkdown(reply);
  formatted.children.unshift({ type: "paragraph", children: [{ type: "text", value: heading }] });
  return stringifyMarkdown(formatted).trimEnd();
}

describe("scheduledReply", () => {
  it("finds the heading in every language and keeps the reply under it", async () => {
    for (const heading of Object.values(SCHEDULED_HEADING)) {
      const text = await stored(heading("Stock *check* [v2]"), "One item is **backordered**.\n\n* SKU 17");
      assert.deepEqual(scheduledReply(text), {
        heading: heading("Stock *check* [v2]"),
        body: "One item is **backordered**.\n\n* SKU 17",
      });
    }
  });

  it("leaves other replies alone", () => {
    assert.equal(scheduledReply("Scheduled task “Morning check” is set up for 9:00."), null);
    assert.equal(scheduledReply("Hello from **Waka**."), null);
    assert.equal(scheduledReply(""), null);
  });
});

describe("splitLeadingSkillCommand", () => {
  const known = ["ad-library-spy", "aisa", "b2b-lead-finder", "v2-sales"] as const;
  const knownSet = new Set<string>(known);

  it("matches a known leading skill command and preserves the exact remainder", () => {
    assert.deepEqual(splitLeadingSkillCommand("/ad-library-spy Audit Meta ads", knownSet), {
      command: "/ad-library-spy",
      name: "ad-library-spy",
      rest: " Audit Meta ads",
    });
    assert.deepEqual(splitLeadingSkillCommand("/ad-library-spy", known), {
      command: "/ad-library-spy",
      name: "ad-library-spy",
      rest: "",
    });
    assert.deepEqual(splitLeadingSkillCommand("/b2b-lead-finder\nFind 20 distributors", knownSet), {
      command: "/b2b-lead-finder",
      name: "b2b-lead-finder",
      rest: "\nFind 20 distributors",
    });
    assert.deepEqual(splitLeadingSkillCommand("/v2-sales\t  Q4 summary", knownSet), {
      command: "/v2-sales",
      name: "v2-sales",
      rest: "\t  Q4 summary",
    });
    assert.deepEqual(splitLeadingSkillCommand("/ad-library-spy 拆解竞品广告", knownSet), {
      command: "/ad-library-spy",
      name: "ad-library-spy",
      rest: " 拆解竞品广告",
    });
  });

  it("ignores unknown commands, prefixes, and extended hyphenated names", () => {
    for (const text of [
      "/unknown Audit",
      "/ad-library Audit",
      "/ad-library-spy-extra Audit",
      "/ad-library-spy.md",
      "/ad-library-spy/sub",
      "/ad-library-spy拆解",
      "/",
      "/ ",
      "",
    ]) {
      assert.equal(splitLeadingSkillCommand(text, knownSet), null, text);
    }
    assert.equal(splitLeadingSkillCommand("/ad-library-spy Audit", []), null);
  });

  it("only matches at the start of the message", () => {
    for (const text of [
      "Please run /ad-library-spy Audit",
      " /ad-library-spy Audit",
      "\n/ad-library-spy Audit",
      "Use /aisa then /ad-library-spy",
    ]) {
      assert.equal(splitLeadingSkillCommand(text, knownSet), null, text);
    }
  });

  it("enforces lowercase skill-name syntax and rejects uppercase or malformed hyphens", () => {
    const looseList = ["ad-library-spy", "AD-LIBRARY-SPY", "-bad", "bad-", "bad--name"];
    for (const text of [
      "/AD-LIBRARY-SPY Audit",
      "/Ad-Library-Spy Audit",
      "/-bad test",
      "/bad- test",
      "/bad--name test",
    ]) {
      assert.equal(splitLeadingSkillCommand(text, looseList), null, text);
    }
  });
});

describe("parseChatPromptOptions", () => {
  it("keeps localized usage approvals and the chosen answer after a Markdown reload", async () => {
    const { parseMarkdown, stringifyMarkdown } = await import("chat");
    const options = [{ id: "approve", label: "Approve" }, { id: "deny", label: "Stop" }];
    for (const locale of LOCALES) {
      const copy = APPROVAL_COPY[locale];
      const live = usageLimitText(options, locale);
      const reloaded = stringifyMarkdown(parseMarkdown(live)).trimEnd();
      assert.deepEqual(parseChatPromptOptions(live), {
        kind: "approval", body: copy.usageLimitPrompt,
        options: [
          { index: 1, label: copy.approve, tone: "primary" },
          { index: 2, label: copy.stop, tone: "default" },
        ],
      });
      assert.deepEqual(parseChatPromptOptions(reloaded), parseChatPromptOptions(live));
      for (const label of [copy.approve, copy.stop]) {
        const messages = [{ id: "1", role: "assistant", text: reloaded }, { id: "2", role: "user", text: label }];
        const resolved = resolveChatMessagePrompt({ messages, index: 0, busy: false, waiting: false, promptHistory: {} });
        assert.equal(resolved?.selectedLabel, label);
        assert.equal(resolved.disabled, true);
      }
    }
    assert.equal(matchTypedPromptOption("继续", parseChatPromptOptions(usageLimitText(options, "zh"))!.options), "批准");
  });

  it("parses AIsa approval prompts", () => {
    const aisaWithNarration =
      "I quoted the batch at US$0.3600.\n\nRun these AIsa requests for an estimated US$0.3600?\n1. Approve\n2. Deny";
    assert.deepEqual(parseChatPromptOptions(aisaWithNarration), {
      kind: "approval",
      body: "I quoted the batch at US$0.3600.\n\nRun these AIsa requests for an estimated US$0.3600?",
      options: [
        { index: 1, label: "Approve", tone: "primary" },
        { index: 2, label: "Deny", tone: "default" },
      ],
    });
  });

  it("parses multi-line scheduled task approvals in multiple languages", () => {
    const schedulePrompt = [
      "安排「每日库存检查」吗？",
      "每天 09:00 · 首次：2026/12/07周一 09:00 (Asia/Shanghai)",
      "检查库存",
      "",
      "1. 批准",
      "2. 拒绝",
    ].join("\n");
    assert.deepEqual(parseChatPromptOptions(schedulePrompt), {
      kind: "approval",
      body: [
        "安排「每日库存检查」吗？",
        "每天 09:00 · 首次：2026/12/07周一 09:00 (Asia/Shanghai)",
        "检查库存",
      ].join("\n"),
      options: [
        { index: 1, label: "批准", tone: "primary" },
        { index: 2, label: "拒绝", tone: "default" },
      ],
    });
  });

  it("parses question prompts with concise choices and unescapes reloaded markdown punctuation", async () => {
    const { parseMarkdown, stringifyMarkdown } = await import("chat");
    const raw = [
      "Which format would you prefer?",
      "1. Excel [v2] (Recommended)",
      "2. PDF report",
      "3. Both",
    ].join("\n");
    const reloaded = stringifyMarkdown(parseMarkdown(raw)).trimEnd();
    assert.deepEqual(parseChatPromptOptions(reloaded), {
      kind: "choice",
      body: "Which format would you prefer?",
      options: [
        { index: 1, label: "Excel [v2] (Recommended)", tone: "recommended" },
        { index: 2, label: "PDF report", tone: "default" },
        { index: 3, label: "Both", tone: "default" },
      ],
    });

    const zhChoice = "你希望先看哪一部分？\n1. 竞品广告拆解（推荐）\n2. 受众画像分析";
    assert.deepEqual(parseChatPromptOptions(zhChoice), {
      kind: "choice",
      body: "你希望先看哪一部分？",
      options: [
        { index: 1, label: "竞品广告拆解（推荐）", tone: "recommended" },
        { index: 2, label: "受众画像分析", tone: "default" },
      ],
    });
  });

  it("ignores ordinary numbered lists, code blocks, non-trailing lists, and formatted prose lists", () => {
    for (const text of [
      "Here are 3 things I can help you with:\n1. Researching competitors\n2. Building spreadsheets\n3. Scheduling weekly checks",
      "Run these AIsa requests?\n1. Approve\n2. Deny\n\nActually, cancelled.",
      "Example:\n```\nRun these AIsa requests?\n1. Approve\n2. Deny\n```",
      "Confirm?\n1. Approve",
      "1. Approve\n2. Deny",
      "Which one?\n1. First\n3. Third",
      "Want to improve conversion?\n1. **Tighten the headline**: make the benefit clearer\n2. **Simplify checkout**: remove optional fields",
      "Which doc should I open?\n1. [Q3 Report](https://openwaka.com/docs/1)\n2. [Q4 Report](https://openwaka.com/docs/2)",
      "",
    ]) {
      assert.equal(parseChatPromptOptions(text), null, text);
    }
  });
});

describe("parseApprovalCardContent", () => {
  it("splits hard-break approval lines cleanly both live and after markdown history roundtrip", async () => {
    const live = [
      "安排「QA107 网页批准」吗？  ",
      "每 1 小时 · 首次：2026/12/10周四 23:07 (Asia/Shanghai)  ",
      "提醒我喝水 [v2]",
    ].join("\n");
    assert.deepEqual(parseApprovalCardContent(live), {
      intro: "",
      heading: "安排「QA107 网页批准」吗？",
      details: ["每 1 小时 · 首次：2026/12/10周四 23:07 (Asia/Shanghai)", "提醒我喝水 [v2]"],
    });

    const { parseMarkdown, stringifyMarkdown } = await import("chat");
    const reloaded = stringifyMarkdown(parseMarkdown(`${live}\n\n1. 批准\n2. 拒绝`)).trimEnd();
    const parsed = parseChatPromptOptions(reloaded);
    assert.ok(parsed);
    assert.equal(parsed.kind, "approval");
    assert.deepEqual(parseApprovalCardContent(parsed.body), {
      intro: "",
      heading: "安排「QA107 网页批准」吗？",
      details: ["每 1 小时 · 首次：2026/12/10周四 23:07 (Asia/Shanghai)", "提醒我喝水 [v2]"],
    });
  });

  it("keeps leading narration above the approval card when separated by a blank line", () => {
    const withNarration =
      "I quoted the batch at US$0.3600.\n\nRun these AIsa requests for an estimated US$0.3600?";
    assert.deepEqual(parseApprovalCardContent(withNarration), {
      intro: "I quoted the batch at US$0.3600.",
      heading: "Run these AIsa requests for an estimated US$0.3600?",
      details: [],
    });
  });
});

describe("matchTypedPromptOption", () => {
  const options = [
    { index: 1, label: "Approve", tone: "primary" as const },
    { index: 2, label: "Deny", tone: "default" as const },
  ];

  it("matches by label (case-insensitive), 1-based number, or localized confirmation word", () => {
    assert.equal(matchTypedPromptOption("approve", options), "Approve");
    assert.equal(matchTypedPromptOption(" Deny ", options), "Deny");
    assert.equal(matchTypedPromptOption("1", options), "Approve");
    assert.equal(matchTypedPromptOption("2", options), "Deny");
    assert.equal(matchTypedPromptOption("同意", options), "Approve");
    assert.equal(matchTypedPromptOption("取消", options), "Deny");
    assert.equal(matchTypedPromptOption("3", options), null);
    assert.equal(matchTypedPromptOption("你好", options), null);
    assert.equal(matchTypedPromptOption("something else", options), null);

    const zhPrompt = parseChatPromptOptions("断开 Gmail 连接「tom's Gmail」（个人）？\n1. 批准\n2. 拒绝");
    assert.ok(zhPrompt);
    assert.deepEqual(zhPrompt.options, [
      { index: 1, label: "批准", tone: "primary" },
      { index: 2, label: "拒绝", tone: "default" },
    ]);
    assert.equal(matchTypedPromptOption("同意", zhPrompt.options), "批准");
    assert.equal(matchTypedPromptOption("不要", zhPrompt.options), "拒绝");
    assert.equal(matchTypedPromptOption("你好", zhPrompt.options), null);
  });
});

describe("resolveChatMessagePrompt", () => {
  const approval = "Run these AIsa requests for an estimated US$0.3600?\n1. Approve\n2. Deny";

  it("keeps settled binary approval cards rendered in history while leaving older choice prompts as markdown", () => {
    const messages = [
      { id: "m1", role: "assistant", text: approval },
      { id: "m2", role: "user", text: "Approve" },
      { id: "m3", role: "assistant", text: "Done." },
    ];
    const settledFromHistory = resolveChatMessagePrompt({ messages, index: 0, busy: false, waiting: false, promptHistory: {} });
    assert.ok(settledFromHistory);
    assert.equal(settledFromHistory.disabled, true);
    assert.equal(settledFromHistory.selectedLabel, "Approve");

    // Reloaded Chinese denial and intervening scheduled replies still resolve to the chosen outcome.
    const zhApproval = "安排「QA107 网页拒绝」吗？  \n每 1 小时  \n该补水了\n\n1. 批准\n2. 拒绝";
    const withScheduled = [
      { id: "h1", role: "assistant", text: zhApproval },
      { id: "h2", role: "assistant", text: `${SCHEDULED_HEADING.zh("早报")}\n今天晴。` },
      { id: "h3", role: "user", text: "拒绝" },
      { id: "h4", role: "assistant", text: "好的，未创建定时任务。" },
    ];
    const settledZh = resolveChatMessagePrompt({ messages: withScheduled, index: 0, busy: false, waiting: false, promptHistory: {} });
    assert.ok(settledZh);
    assert.equal(settledZh.disabled, true);
    assert.equal(settledZh.selectedLabel, "拒绝");

    // General multi-choice questions and batch approvals in older loaded history still stay plain markdown.
    const choiceMessages = [
      { id: "c1", role: "assistant", text: "Which report format?\n1. PDF (recommended)\n2. CSV" },
      { id: "c2", role: "user", text: "PDF" },
      { id: "c3", role: "assistant", text: "Generated PDF." },
    ];
    assert.equal(
      resolveChatMessagePrompt({ messages: choiceMessages, index: 0, busy: false, waiting: false, promptHistory: {} }),
      null,
    );
    const batchHistory = [
      { id: "b1", role: "assistant", text: "<!--waka-batch:b_1-->\nSend 2 emails?\n- A\n- B\n\n1. Approve\n2. Deny" },
      { id: "b2", role: "user", text: "Send items 1, 2" },
    ];
    assert.equal(
      resolveChatMessagePrompt({ messages: batchHistory, index: 0, busy: false, waiting: false, promptHistory: {} }),
      null,
    );

    const awaiting = [{ id: "m4", role: "assistant", text: approval }];
    const active = resolveChatMessagePrompt({ messages: awaiting, index: 0, busy: false, waiting: false, promptHistory: {} });
    assert.ok(active);
    assert.equal(active.disabled, false);
    assert.equal(active.selectedLabel, null);
    assert.deepEqual(active.prompt.options.map((o) => o.label), ["Approve", "Deny"]);

    // Never shows buttons or flashes a settled card while the last message is still streaming or waiting.
    assert.equal(
      resolveChatMessagePrompt({ messages: awaiting, index: 0, busy: true, waiting: false, promptHistory: {} }),
      null,
    );
    assert.equal(
      resolveChatMessagePrompt({ messages: awaiting, index: 0, busy: false, waiting: true, promptHistory: {} }),
      null,
    );
  });

  it("locks buttons once clicked or once the conversation moves on, and re-enables after send error rollback", () => {
    const awaiting = [{ id: "m1", role: "assistant", text: approval }];

    // Immediately locked on click even before the user bubble arrives.
    const clicked = resolveChatMessagePrompt({
      messages: awaiting,
      index: 0,
      busy: false,
      waiting: false,
      promptHistory: { m1: { selectedLabel: "Approve" } },
    });
    assert.ok(clicked);
    assert.equal(clicked.disabled, true);
    assert.equal(clicked.selectedLabel, "Approve");

    // Conversation moved on via typed reply ("1"): locked with inferred selection.
    const movedOn = [
      { id: "m1", role: "assistant", text: approval },
      { id: "m2", role: "user", text: "1" },
    ];
    const typedAnswer = resolveChatMessagePrompt({
      messages: movedOn,
      index: 0,
      busy: false,
      waiting: false,
      promptHistory: { m1: { selectedLabel: null } },
    });
    assert.ok(typedAnswer);
    assert.equal(typedAnswer.disabled, true);
    assert.equal(typedAnswer.selectedLabel, "Approve");

    // Conversation moved on via unrelated user text: locked with no selected option.
    const superseded = [
      { id: "m1", role: "assistant", text: approval },
      { id: "m2", role: "user", text: "Never mind, do something else" },
    ];
    const locked = resolveChatMessagePrompt({
      messages: superseded,
      index: 0,
      busy: false,
      waiting: false,
      promptHistory: { m1: { selectedLabel: null } },
    });
    assert.ok(locked);
    assert.equal(locked.disabled, true);
    assert.equal(locked.selectedLabel, null);

    // Send failure rolled back user bubble and cleared selectedLabel: re-enabled.
    const rolledBack = resolveChatMessagePrompt({
      messages: awaiting,
      index: 0,
      busy: false,
      waiting: false,
      promptHistory: { m1: { selectedLabel: null } },
    });
    assert.ok(rolledBack);
    assert.equal(rolledBack.disabled, false);
    assert.equal(rolledBack.selectedLabel, null);
  });

  it("never activates buttons on scheduled task replies", () => {
    const scheduled = `${SCHEDULED_HEADING.en("Daily check")}\nProceed?\n1. Approve\n2. Deny`;
    assert.equal(
      resolveChatMessagePrompt({
        messages: [{ id: "s1", role: "assistant", text: scheduled }],
        index: 0,
        busy: false,
        waiting: false,
        promptHistory: {},
      }),
      null,
    );
  });
});

describe("isSameOriginUrl", () => {
  const origin = "https://openwaka.com";

  it("accepts same-origin download paths, console pages, and normalized absolute URLs", () => {
    for (const href of [
      "/billing",
      "/p/doc_123",
      "/api/orgs/org_1/files/abcd1234/report.xlsx",
      "/api/docs/doc_123/pdf?version=1",
      "#section",
      "https://openwaka.com/api/orgs/org_1/files/abcd1234/report.xlsx",
      "https://openwaka.com:443/p/doc_123",
    ]) {
      assert.equal(isSameOriginUrl(href, origin), true, href);
    }
    // Relative paths are recognized even without a browser origin (SSR/Node).
    assert.equal(isSameOriginUrl("/api/orgs/org_1/files/abcd1234/report.xlsx"), true);
    assert.equal(isSameOriginUrl("/billing"), true);
  });

  it("rejects external origins, spoofed prefixes, protocol-relative URLs, scheme mismatches, and unsafe schemes", () => {
    for (const href of [
      "https://example.com/report.xlsx",
      "https://openwaka.com.evil.com/api/orgs/org_1/files/abcd1234/report.xlsx",
      "https://docs.openwaka.com/report.xlsx",
      "http://openwaka.com/api/orgs/org_1/files/abcd1234/report.xlsx",
      "https://openwaka.com:8443/billing",
      "//evil.com/report.xlsx",
      "/\\evil.com/report.xlsx",
      "javascript:alert(1)",
      "data:text/html,hi",
      "mailto:hi@openwaka.com",
      "streamdown:incomplete-link",
      "",
    ]) {
      assert.equal(isSameOriginUrl(href, origin), false, href);
    }
    // Without a browser origin, absolute URLs safely default to external.
    assert.equal(isSameOriginUrl("https://openwaka.com/report.xlsx"), false);
  });
});

describe("chat sign-in link", () => {
  const url = "https://openwaka.com/connect/m7cDKLTXud-Mk_jF";
  const origin = "https://openwaka.com";

  it("round-trips the instructions, the service and the link", () => {
    const text = chatSignInMarkdown("打开链接，连接你自己的 GitHub 账号。", "GitHub", url);
    assert.deepEqual(parseChatSignIn(text, origin), { body: "打开链接，连接你自己的 GitHub 账号。", service: "GitHub", url, settled: null });
    // The history returns the reply through markdown, with a trailing newline.
    assert.deepEqual(parseChatSignIn(`${text}\n`, origin), { body: "打开链接，连接你自己的 GitHub 账号。", service: "GitHub", url, settled: null });
  });

  it("round-trips settled sign-in states alongside the service link", () => {
    const open = chatSignInMarkdown("打开链接，连接你自己的 PostHog 账号。", "PostHog", url);
    const connected = chatSignInSettledMarkdown(open, { ending: "connected", account: "tom's PostHog", scope: "personal" });
    assert.deepEqual(parseChatSignIn(connected, origin), {
      body: "打开链接，连接你自己的 PostHog 账号。",
      service: "PostHog",
      url,
      settled: { ending: "connected", account: "tom's PostHog", scope: "personal" },
    });
    const cancelled = chatSignInSettledMarkdown(connected, { ending: "cancelled" });
    assert.deepEqual(parseChatSignIn(cancelled, origin), {
      body: "打开链接，连接你自己的 PostHog 账号。",
      service: "PostHog",
      url,
      settled: { ending: "cancelled" },
    });
  });

  it("keeps brackets in a service name", () => {
    const text = chatSignInMarkdown("Open the link.", "Acme [EU]", url);
    assert.equal(parseChatSignIn(text, origin)?.service, "Acme [EU]");
  });

  it("ignores other links and replies", () => {
    for (const text of [
      "Here is the report.",
      "[GitHub](https://openwaka.com/integrations)",
      "[GitHub](https://openwaka.com/connect/abc?x=1)",
      "[GitHub](javascript:alert(1))",
      "See [GitHub](https://openwaka.com/connect/abc) for details.",
      "[GitHub](https://openwaka.com/connect/abc)\n\nMore text after the link.",
      // Another site's /connect/ page stays an ordinary external link.
      "[Gmail](https://evil.example/connect/abc123)",
      "[Gmail](https://openwaka.com.evil.example/connect/abc123)",
    ]) {
      assert.equal(parseChatSignIn(text, origin), null, text);
    }
  });
});

it("keeps conversation approvals bound to the displayed session, interaction and amount after history reload", () => {
  for (const [offer, yes, tier, no] of [
    ["Optional conversation budget (7 days)", "Approve", "Approve up to US$1", "Deny"],
    ["可选话题预算（7 天）", "批准", "本话题 $1 内放行", "拒绝"],
    ["Orçamento opcional da conversa (7 dias)", "Aprovar", "Aprovar até US$1", "Recusar"],
  ]) {
    const text = `<!--waka-aisa:session.card-->  \nLookup?  \n${offer} · US$1\n\n1. ${yes}\n2. ${tier}\n3. ${no}`;
    const prompt = parseChatPromptOptions(text);
    assert.equal(prompt?.kind, "approval");
    assert.deepEqual(prompt.options.map(o => o.budget), [undefined, { budgetInteraction: "session.card", budgetMicros: "1000000" }, undefined]);
    assert.doesNotMatch(prompt.body, /waka-aisa/);
    assert.equal(matchTypedPromptOption("no", prompt.options), no);
    assert.equal(parseChatPromptOptions(text.replace(tier, tier + "0")), null);
    const settled = resolveChatMessagePrompt({
      messages: [{ id: "a", role: "assistant", text }, { id: "b", role: "user", text: tier }],
      index: 0, busy: false, waiting: false, promptHistory: {},
    });
    assert.equal(settled?.disabled, true);
    assert.equal(settled?.selectedLabel, tier);
  }
});

describe("withoutNarration", () => {
  // As agent/channels/web.ts replyText streams them: parts joined by a blank line, each text part opening with a marker.
  const part = (id: string, value: string, narration = false) =>
    `${narrationStart(id)}\n\n${value}${narration ? `\n\n${narrationEnd(id)}` : ""}`;

  it("drops narration parts and keeps the reply, files and prompts", () => {
    const streamed = [
      part("t1.0", "Found the model lister. Checking which video models are available.", true),
      part("t1.1", "Checking pricing.", true),
      part("t1.2", "不是，没有全部试过。\n\n| 模型 | 状态 |\n| --- | --- |\n| wan | 不可用 |"),
      "[clip.mp4](/api/orgs/o/files/" + "a".repeat(64) + "/clip.mp4)",
    ].join("\n\n");
    assert.equal(
      withoutNarration(streamed),
      "不是，没有全部试过。\n\n| 模型 | 状态 |\n| --- | --- |\n| wan | 不可用 |\n\n[clip.mp4](/api/orgs/o/files/" + "a".repeat(64) + "/clip.mp4)",
    );
  });

  it("keeps an acknowledgment left open and joins it to the reply with one blank line", () => {
    const streamed = [part("t1.0", "我先查一下手册。"), part("t1.1", "Checking the chat apps.", true), part("t1.2", "可以在网页和 Slack 里聊。")]
      .join("\n\n");
    assert.equal(withoutNarration(streamed), "我先查一下手册。\n\n可以在网页和 Slack 里聊。");
  });

  it("shows a part while it streams, before Eve says whether it is narration", () => {
    assert.equal(withoutNarration(part("t1.0", "Checking the man")), "Checking the man");
    assert.equal(withoutNarration(part("t1.0", "Checking the manual.", true)), "");
  });

  it("keeps narration between replies of the same id apart and leaves history text unchanged", () => {
    const id = "turn:1.0/x";
    assert.equal(withoutNarration(`${part(id, "a", true)}\n\n${part("turn:1.1", "b")}`), "b");
    const history = "Plain reply\n\n<!--waka-batch:abc-->\nrows  ";
    assert.equal(withoutNarration(history), history);
  });
});
