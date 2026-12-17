import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BatchApprovalChoices, ChatApprovalCard, ChatApprovalChoices } from "@/components/chat-approval-choices";
import { ChatFilesMenu } from "@/components/chat-reply-parts";
import { ChatSignInCard } from "@/components/chat-sign-in-card";
import { LocaleProvider } from "@/lib/i18n";
import type { ChatPromptOption } from "@/lib/web-chat";

const APPROVAL_OPTIONS: ChatPromptOption[] = [
  { index: 1, label: "Approve", tone: "primary" },
  { index: 2, label: "Deny", tone: "default" },
];

describe("ChatApprovalChoices", () => {
  it("renders active native buttons with theme tokens and sends the chosen label on click", () => {
    const selected: string[] = [];
    const element = ChatApprovalChoices({
      options: APPROVAL_OPTIONS,
      disabled: false,
      groupLabel: "Response options",
      onSelect: (option) => selected.push(option.label),
    });
    assert.ok(element);

    const html = renderToStaticMarkup(element);
    assert.match(html, /role="group"/);
    assert.match(html, /aria-label="Response options"/);
    assert.match(html, /data-option-index="1"[^>]*data-option-tone="primary"/);
    assert.match(html, /data-option-index="2"[^>]*data-option-tone="default"/);
    assert.equal(html.includes("disabled"), false);
    assert.equal(/#[0-9a-fA-F]{3,6}/.test(html), false, "uses theme tokens instead of hardcoded hex colors");

    const children = React.Children.toArray(element.props.children) as React.ReactElement<{
      onClick?: () => void;
    }>[];
    assert.equal(children.length, 2);
    children[0]!.props.onClick?.();
    children[1]!.props.onClick?.();
    assert.deepEqual(selected, ["Approve", "Deny"]);
  });

  it("shows six labeled and initially checked items with one submit and one deny button", () => {
    const rows = Array.from({ length: 6 }, (_, i) => `Customer ${i + 1} — Quote`);
    const card = { id: "batch", heading: "Send 6 emails?", rows, intro: "" };
    const html = renderToStaticMarkup(<BatchApprovalChoices card={card} disabled={false} onSelect={() => {}} />);
    assert.equal((html.match(/type="checkbox"/g) ?? []).length, 6);
    assert.equal((html.match(/checked=""/g) ?? []).length, 6);
    assert.equal((html.match(/<button /g) ?? []).length, 2);
    assert.match(html, /Send selected \(6\)/);
    assert.match(html, /Deny all/);
    for (const row of rows) assert.ok(html.includes(row));
  });

  it("styles the first bullet row like the others", () => {
    const render = (details: string[]) => renderToStaticMarkup(
      <ChatApprovalCard heading="Run 2 data lookups?" details={details} options={APPROVAL_OPTIONS} disabled={false} groupLabel="Response options" onSelect={() => {}} />,
    );
    assert.doesNotMatch(render(["• SEO history — example.com", "• SEO history — example.org"]), /tabular-nums/);
    assert.match(render(["Account: Sales", "Quote"]), /tabular-nums/);
  });

  it("locks all buttons when disabled, marks the chosen option, and ignores clicks", () => {
    const selected: string[] = [];
    const element = ChatApprovalChoices({
      options: APPROVAL_OPTIONS,
      disabled: true,
      selectedLabel: "Approve",
      groupLabel: "Response options",
      onSelect: (option) => selected.push(option.label),
    });
    assert.ok(element);

    const html = renderToStaticMarkup(element);
    assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
    assert.match(html, /data-option-index="1"[^>]*data-selected="true"/);
    assert.equal(/data-option-index="2"[^>]*data-selected="true"/.test(html), false);

    const children = React.Children.toArray(element.props.children) as React.ReactElement<{
      onClick?: () => void;
    }>[];
    children[0]!.props.onClick?.();
    children[1]!.props.onClick?.();
    assert.deepEqual(selected, []);
  });
});

describe("ChatApprovalCard", () => {
  const ZH_OPTIONS: ChatPromptOption[] = [
    { index: 1, label: "批准", tone: "primary" },
    { index: 2, label: "拒绝", tone: "default" },
  ];

  it("renders a bordered confirmation card with localized waiting status, stacked detail lines, and embedded buttons", () => {
    const html = renderToStaticMarkup(
      <ChatApprovalCard
        heading="安排「QA107 网页批准」吗？"
        details={["每 1 小时 · 首次：2026/12/10周四 23:07 (Asia/Shanghai)", "该补水了"]}
        options={ZH_OPTIONS}
        disabled={false}
        groupLabel="操作选项"
        onSelect={() => {}}
      />,
    );

    assert.match(html, /data-slot="chat-approval-card"/);
    assert.match(html, /data-state="open"/);
    assert.match(html, /安排「QA107 网页批准」吗？/);
    assert.match(html, /已暂停，等待你的确认。/);
    assert.match(html, /data-slot="chat-approval-details"/);
    assert.match(html, /<p[^>]*>每 1 小时 · 首次：2026\/12\/10周四 23:07 \(Asia\/Shanghai\)<\/p>/);
    assert.match(html, /<p[^>]*>该补水了<\/p>/);
    assert.match(html, /data-slot="chat-approval-choices"/);
    assert.equal(/#[0-9a-fA-F]{3,6}/.test(html), false, "uses theme tokens instead of hardcoded hex colors");
  });

  it("replaces buttons with a single localized outcome status when approved, denied, stopped, or superseded", () => {
    const approvedHtml = renderToStaticMarkup(
      <ChatApprovalCard
        heading="安排「QA107 网页批准」吗？"
        details={["每 1 小时 · 首次：2026/12/10周四 23:07 (Asia/Shanghai)", "该补水了"]}
        options={ZH_OPTIONS}
        disabled={true}
        selectedLabel="批准"
        groupLabel="操作选项"
        onSelect={() => {}}
      />,
    );
    assert.match(approvedHtml, /data-state="settled"/);
    assert.match(approvedHtml, /data-outcome="approved"/);
    assert.match(approvedHtml, /data-slot="chat-approval-status"[^>]*data-outcome="approved"/);
    assert.match(approvedHtml, /已批准/);
    assert.match(approvedHtml, /data-slot="chat-approval-details"/);
    assert.equal(approvedHtml.includes('data-slot="chat-approval-choices"'), false);
    assert.equal(approvedHtml.includes("<button"), false);
    assert.equal(approvedHtml.includes("已暂停，等待你的确认。"), false);
    assert.equal(/#[0-9a-fA-F]{3,6}/.test(approvedHtml), false);

    const declinedHtml = renderToStaticMarkup(
      <ChatApprovalCard
        heading="安排「QA107 网页拒绝」吗？"
        details={[]}
        options={ZH_OPTIONS}
        disabled={true}
        selectedLabel="拒绝"
        groupLabel="操作选项"
        onSelect={() => {}}
      />,
    );
    assert.match(declinedHtml, /data-state="settled"/);
    assert.match(declinedHtml, /data-slot="chat-approval-status"[^>]*data-outcome="declined"/);
    assert.match(declinedHtml, /已拒绝/);
    assert.equal(declinedHtml.includes('data-slot="chat-approval-details"'), false);
    assert.equal(declinedHtml.includes("<button"), false);

    const stoppedHtml = renderToStaticMarkup(
      <ChatApprovalCard
        heading="本轮已达到单次对话上限，是否继续？"
        details={[]}
        options={[
          { index: 1, label: "批准", tone: "primary" },
          { index: 2, label: "停止", tone: "default" },
        ]}
        disabled={true}
        selectedLabel="停止"
        groupLabel="操作选项"
        onSelect={() => {}}
      />,
    );
    assert.match(stoppedHtml, /data-slot="chat-approval-status"[^>]*data-outcome="declined"/);
    assert.match(stoppedHtml, /已停止/);
    assert.equal(stoppedHtml.includes("<button"), false);

    const enDeniedHtml = renderToStaticMarkup(
      <ChatApprovalCard
        heading="Cancel order?"
        details={[]}
        options={APPROVAL_OPTIONS}
        disabled={true}
        selectedLabel="Deny"
        groupLabel="Response options"
        onSelect={() => {}}
      />,
    );
    assert.match(enDeniedHtml, /data-slot="chat-approval-status"[^>]*data-outcome="declined"/);
    assert.match(enDeniedHtml, /Denied/);

    const expiredHtml = renderToStaticMarkup(
      <ChatApprovalCard
        heading="Cancel order?"
        details={[]}
        options={APPROVAL_OPTIONS}
        disabled={true}
        selectedLabel={null}
        groupLabel="Response options"
        onSelect={() => {}}
      />,
    );
    assert.match(expiredHtml, /data-slot="chat-approval-status"[^>]*data-outcome="expired"/);
    assert.match(expiredHtml, /No longer needed/);
    assert.equal(expiredHtml.includes("<button"), false);
  });
});

describe("MessageResponse", () => {
  it("renders same-origin links as native anchors while keeping Streamdown safety buttons for external links", async (t) => {
    // tsx runs tests as CommonJS; @streamdown/* exposes only its import condition.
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

    const { DocsPublicOriginProvider, MessageResponse } = await import("@/components/ai-elements/message");
    const previousWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: { location: { origin: "https://openwaka.com" } },
      configurable: true,
    });
    try {
      const markdown = [
        "Download [report.xlsx](https://openwaka.com/api/orgs/org_1/files/abc/report.xlsx)",
        "or check [Billing](/billing)",
        "or visit [Example](https://example.com/docs).",
      ].join(" ");
      const html = renderToStaticMarkup(<MessageResponse mode="static">{markdown}</MessageResponse>);

      assert.match(
        html,
        /<a[^>]*data-streamdown="link"[^>]*href="https:\/\/openwaka\.com\/api\/orgs\/org_1\/files\/abc\/report\.xlsx"[^>]*>report\.xlsx<\/a>/,
      );
      assert.match(html, /<a[^>]*data-streamdown="link"[^>]*href="\/billing"[^>]*>Billing<\/a>/);
      assert.match(html, /<button[^>]*data-streamdown="link"[^>]*type="button"[^>]*>Example<\/button>/);

      const table = renderToStaticMarkup(<MessageResponse mode="static">{"| A | B | C |\n|---|---|---|\n| 12 | **雨伞**批发 | a long cell that should wrap at some point |"}</MessageResponse>);
      assert.deepEqual([...table.matchAll(/min-width:calc\((\d+)ch/g)].map(match => match[1]), ["2", "8", "24"], "each cell reserves a readable width");
      assert.doesNotMatch(table, /max-height/, "tables grow with their rows");

      const file = `https://openwaka.com/api/orgs/org_1/files/${"a".repeat(64)}`;
      const reply = [
        `Here is the list, also as [leads.csv](${file}/leads.csv) inline.`,
        "",
        `[leads.csv](${file}/leads.csv)`,
        `[notes.pdf](${file}/notes.pdf)`,
        "",
        "[Launch notes](https://openwaka.com/p/doc_1)",
        "",
        "Read [Launch notes](/p/doc_1) first, then see [the chart](" + file + "/chart.png).",
        "",
        "`[code.csv](" + file + "/code.csv)`",
      ].join("\n");
      const cards = renderToStaticMarkup(<MessageResponse mode="static">{reply}</MessageResponse>);
      const cardList = cards.slice(cards.indexOf("data-chat-cards"));
      const fileCards = [...cardList.matchAll(/<a[^>]*data-chat-card="file"[^>]*>/g)].map(match => match[0]);
      assert.equal(fileCards.length, 2, "one card per file at the end, the same file linked twice counts once");
      assert.match(fileCards[0]!, /download="leads\.csv"/);
      assert.match(fileCards[1]!, /download="notes\.pdf"/);
      assert.match(cardList, /CSV<\/span>/);
      assert.match(cardList, /PDF<\/span>/);
      const docCards = [...cardList.matchAll(/<a[^>]*data-chat-card="doc"[^>]*>/g)].map(match => match[0]);
      assert.equal(docCards.length, 1, "the same Doc linked absolute and relative counts once");
      assert.match(docCards[0]!, /href="https:\/\/openwaka\.com\/p\/doc_1"[^>]*target="_blank"/);
      assert.ok(cardList.indexOf("leads.csv") < cardList.indexOf("notes.pdf") && cardList.indexOf("notes.pdf") < cardList.indexOf("Launch notes"), "cards follow first appearance");
      assert.doesNotMatch(cardList, /chart\.png|code\.csv/, "images and links in code get no card");
      const body = cards.slice(0, cards.indexOf("data-chat-cards"));
      assert.doesNotMatch(body, /data-chat-card=/, "no card stays in the text");
      assert.match(body, /<a[^>]*data-chat-link="file"[^>]*download="leads\.csv"[^>]*><svg[^>]*chat-file-link-icon[^>]*>.*?<\/svg>leads\.csv<\/a> inline/, "a file link in a sentence carries its icon");
      assert.match(body, /Read <a[^>]*data-chat-link="doc"[^>]*href="\/p\/doc_1"[^>]*target="_blank"[^>]*><svg[^>]*chat-file-link-icon/, "a Doc link in a sentence carries the Doc icon");
      assert.doesNotMatch(body, /<a[^>]*data-chat-link[^>]*>[^<]*the chart/, "an image is not a file link");
      assert.doesNotMatch(html, /data-chat-link|chat-file-link-icon/, "ordinary links get no icon");
      const streaming = renderToStaticMarkup(<MessageResponse isAnimating mode="streaming">{reply}</MessageResponse>);
      assert.doesNotMatch(streaming, /data-chat-cards/, "cards wait until the reply has finished");

      const publicDoc = <MessageResponse mode="static">{"[Launch notes](https://share.example.test/p/doc_1)"}</MessageResponse>;
      assert.match(
        renderToStaticMarkup(<DocsPublicOriginProvider origin="https://share.example.test">{publicDoc}</DocsPublicOriginProvider>),
        /<a[^>]*data-chat-card="doc"[^>]*href="https:\/\/share\.example\.test\/p\/doc_1"/,
        "a Doc on the configured public origin gets a card",
      );
      assert.doesNotMatch(renderToStaticMarkup(publicDoc), /data-chat-card|data-chat-link/, "other hosts stay external links");

      const emails = renderToStaticMarkup(<MessageResponse mode="static">{"Write to vendas@example.com.br or [sales](mailto:sales@example.com?subject=Hi)."}</MessageResponse>);
      assert.doesNotMatch(emails, /mailto:/, "email addresses do not open a mail app");
      assert.match(emails, /<button[^>]*aria-label="Copy vendas@example\.com\.br"[^>]*data-streamdown="email"[^>]*type="button"[^>]*>vendas@example\.com\.br<\/button>/);
      assert.match(emails, /aria-label="Copy sales@example\.com"[^>]*>sales<\/button>/);
    } finally {
      if (previousWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", { value: previousWindow, configurable: true });
      }
    }
  });
});

describe("ChatFilesMenu", () => {
  it("shows nothing without files and a localized count pill otherwise", () => {
    assert.equal(renderToStaticMarkup(<ChatFilesMenu refs={[]} />), "");
    const refs = [
      { kind: "doc" as const, href: "/p/doc_1", title: "Weekly report" },
      { kind: "file" as const, href: "/api/orgs/o/files/x/leads.csv", filename: "leads.csv", ext: "csv" },
    ];
    assert.match(renderToStaticMarkup(<LocaleProvider initialLocale="en"><ChatFilesMenu refs={refs} /></LocaleProvider>), /data-slot="chat-files-trigger"[^>]*>.*2 files<\/button>/);
    assert.match(renderToStaticMarkup(<LocaleProvider initialLocale="en"><ChatFilesMenu refs={refs.slice(1)} /></LocaleProvider>), />1 file<\/button>/);
    assert.match(renderToStaticMarkup(<LocaleProvider initialLocale="zh"><ChatFilesMenu refs={refs} /></LocaleProvider>), />2 个文件<\/button>/);
  });
});

describe("ChatSignInCard", () => {
  const url = "https://openwaka.com/connect/token123";

  it("shows an active link button while open and replaces it with settled status once finished", () => {
    const openHtml = renderToStaticMarkup(
      <LocaleProvider initialLocale="en">
        <ChatSignInCard service="PostHog" url={url} />
      </LocaleProvider>,
    );
    assert.match(openHtml, /data-slot="chat-sign-in-card"[^>]*data-state="open"/);
    assert.match(openHtml, /<a[^>]*href="https:\/\/openwaka\.com\/connect\/token123"/);
    assert.match(openHtml, /Continue to PostHog/);

    const connectedHtml = renderToStaticMarkup(
      <LocaleProvider initialLocale="en">
        <ChatSignInCard
          service="PostHog"
          url={url}
          settled={{ ending: "connected", account: "tom's PostHog", scope: "personal" }}
        />
      </LocaleProvider>,
    );
    assert.match(connectedHtml, /data-slot="chat-sign-in-card"[^>]*data-state="connected"/);
    assert.match(connectedHtml, /PostHog connected/);
    assert.match(connectedHtml, /tom&#x27;s PostHog · Personal account/);
    assert.equal(connectedHtml.includes("<a "), false);

    const zhCancelledHtml = renderToStaticMarkup(
      <LocaleProvider initialLocale="zh">
        <ChatSignInCard
          service="PostHog"
          url={url}
          settled={{ ending: "cancelled" }}
        />
      </LocaleProvider>,
    );
    assert.match(zhCancelledHtml, /data-slot="chat-sign-in-card"[^>]*data-state="cancelled"/);
    assert.match(zhCancelledHtml, /已取消连接 PostHog/);
    assert.equal(zhCancelledHtml.includes("<a "), false);
  });
});

it("settles either AIsa approval as approved and only the last choice as denied", () => {
  for (const [yes, budget, no] of [
    ["Approve", "Approve up to US$1", "Deny"],
    ["批准", "本话题 $1 内放行", "拒绝"],
    ["Aprovar", "Aprovar até US$1", "Recusar"],
  ]) {
    const options: ChatPromptOption[] = [
      { index: 1, label: yes, tone: "primary" },
      { index: 2, label: budget, tone: "default", budget: { budgetInteraction: "session.card", budgetMicros: "1000000" } },
      { index: 3, label: no, tone: "default" },
    ];
    const render = (selectedLabel?: string) => renderToStaticMarkup(<ChatApprovalCard heading="Lookup?" details={[]}
      options={options} disabled={!!selectedLabel} selectedLabel={selectedLabel} groupLabel="Choices" onSelect={() => {}} />);
    assert.equal(render().match(/<button /g)?.length, 3);
    for (const label of [yes, budget, no]) {
      assert.doesNotMatch(render(label), /<button /);
      assert.ok(render(label).includes(`data-outcome="${label === no ? "declined" : "approved"}"`));
    }
  }
});
