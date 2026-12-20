import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { expandImessageMarkdownLinks } from "./imessage-markdown";

describe("expandImessageMarkdownLinks", () => {
  it("keeps link URLs visible so Linq does not strip them to plain labels", async (t) => {
    const { createLinqAdapter } = await import("@linqapp/chat-sdk-adapter");
    const input = [
      "[Book UA 1702 on United, Economy, $877](https://www.united.com/book?flight=UA1702)",
      "**Economy Fully Refundable**: $1,437 ([link](https://www.united.com/refundable))",
      "Check [united.com](https://united.com) or [https://www.openwaka.com](https://www.openwaka.com).",
    ].join("\n");

    const expanded = expandImessageMarkdownLinks(input);
    assert.equal(
      expanded,
      [
        "Book UA 1702 on United, Economy, $877 (https://www.united.com/book?flight=UA1702)",
        "**Economy Fully Refundable**: $1,437 (https://www.united.com/refundable)",
        "Check https://united.com or https://www.openwaka.com.",
      ].join("\n"),
    );

    const sentPayloads: Array<{ message: { parts: Array<{ value?: string; text_decorations?: Array<{ style?: string }> }> } }> = [];
    t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init?.body)));
      return Response.json({ chat_id: "chat-1", message: { id: `msg-${sentPayloads.length}` } });
    });

    const linq = createLinqAdapter({ apiKey: "test", signingSecret: "test", baseURL: "http://linq.test" });
    await linq.postMessage("linq:chat-1", { markdown: input });
    await linq.postMessage("linq:chat-1", { markdown: expanded });

    const rawPart = sentPayloads[0]?.message.parts[0];
    assert.equal(rawPart?.value?.includes("https://www.united.com/book?flight=UA1702"), false);

    const expandedPart = sentPayloads[1]?.message.parts[0];
    assert.ok(expandedPart?.value?.includes("https://www.united.com/book?flight=UA1702"));
    assert.ok(expandedPart?.value?.includes("https://www.united.com/refundable"));
    assert.ok(expandedPart?.value?.includes("https://united.com"));
    assert.ok(expandedPart?.text_decorations?.some((d) => d.style === "bold"));
  });

  it("handles balanced parentheses in URLs, titles, mailto links, and bold labels", () => {
    assert.equal(
      expandImessageMarkdownLinks("See [Genie](https://en.wikipedia.org/wiki/Genie_(animation) \"Wiki\")"),
      "See Genie (https://en.wikipedia.org/wiki/Genie_(animation))",
    );
    assert.equal(
      expandImessageMarkdownLinks("Email [Support](mailto:help@openwaka.com) or [help@openwaka.com](mailto:help@openwaka.com)"),
      "Email Support (help@openwaka.com) or help@openwaka.com",
    );
    assert.equal(
      expandImessageMarkdownLinks("[**Book now**](https://example.com/book)"),
      "**Book now** (https://example.com/book)",
    );
    assert.equal(
      expandImessageMarkdownLinks("[https://example.com/other](https://example.com)"),
      "https://example.com/other (https://example.com)",
    );
    assert.equal(
      expandImessageMarkdownLinks("[Report](<https://example.com/my report.pdf>)"),
      "Report (https://example.com/my%20report.pdf)",
    );
  });

  it("does not let escaped or unmatched backticks swallow prose links", () => {
    assert.equal(
      expandImessageMarkdownLinks("Use \\` here and [book](https://example.com/book) then `code`."),
      "Use \\` here and book (https://example.com/book) then `code`.",
    );
    assert.equal(
      expandImessageMarkdownLinks("Unmatched ` tick and [book](https://example.com/book)\n\nNext `code` paragraph."),
      "Unmatched ` tick and book (https://example.com/book)\n\nNext `code` paragraph.",
    );
  });

  it("leaves code spans, fenced code blocks, images, and non-URL links untouched", () => {
    const input = [
      "Inline `[keep](https://example.com)` stays.",
      "```md",
      "[inside fence](https://example.com)",
      "```",
      "Image ![alt](https://example.com/img.png) and [local](./file.md).",
    ].join("\n");

    assert.equal(expandImessageMarkdownLinks(input), input);
  });

  it("leaves plain markdown without links untouched", () => {
    assert.equal(expandImessageMarkdownLinks("Reminder: *standup*"), "Reminder: *standup*");
  });
});
