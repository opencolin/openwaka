import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { chatFileRef, chatFileRefs, conversationFileRefs } from "./chat-file-links";

const ORIGIN = "https://waka.example";
const FILES = `${ORIGIN}/api/orgs/org_1/files/${"a".repeat(64)}`;

describe("chatFileRef", () => {
  it("names Docs and downloadable files, but not images, videos or other links", () => {
    assert.deepEqual(chatFileRef(`${FILES}/leads.csv`, "leads", null, ORIGIN), { kind: "file", href: `${FILES}/leads.csv`, filename: "leads.csv", ext: "csv" });
    assert.deepEqual(chatFileRef("/p/doc_1", " Weekly report ", null, ORIGIN), { kind: "doc", href: "/p/doc_1", title: "Weekly report" });
    assert.deepEqual(chatFileRef("/p/doc_1", "", null, ORIGIN), { kind: "doc", href: "/p/doc_1", title: "/p/doc_1" });
    assert.equal(chatFileRef(`${FILES}/chart.png`, "chart", null, ORIGIN), null);
    assert.equal(chatFileRef(`${FILES}/demo.mp4`, "demo", null, ORIGIN), null);
    assert.equal(chatFileRef("https://example.com/report.pdf", "report", null, ORIGIN), null);
    assert.equal(chatFileRef("/billing", "Billing", null, ORIGIN), null);
  });

  it("counts a Doc on the public Docs origin only when that origin is configured", () => {
    assert.equal(chatFileRef("https://share.example/p/doc_1", "Notes", null, ORIGIN), null);
    assert.equal(chatFileRef("https://share.example/p/doc_1", "Notes", "https://share.example", ORIGIN)?.kind, "doc");
  });
});

describe("chatFileRefs", () => {
  it("lists each Doc and file once, in the order they first appear, wherever they are written", () => {
    const reply = [
      `The report is in [Weekly report](/p/doc_1), the data in [leads.csv](${FILES}/leads.csv).`,
      "",
      `[leads.csv](${FILES}/leads.csv)`,
      `[notes.pdf](${FILES}/notes.pdf)`,
      "",
      `Comment in [the report](${ORIGIN}/p/doc_1/) and see ![chart](${FILES}/chart.png).`,
      "",
      "```",
      `[old.csv](${FILES}/old.csv)`,
      "```",
      "",
      `Inline code: \`[code.csv](${FILES}/code.csv)\`, a [site](https://example.com).`,
    ].join("\n");
    assert.deepEqual(chatFileRefs(reply, null, ORIGIN).map((ref) => (ref.kind === "doc" ? `doc:${ref.title}` : `file:${ref.filename}`)), [
      "doc:Weekly report",
      "file:leads.csv",
      "file:notes.pdf",
    ]);
  });

  it("treats Doc versions as different Docs and returns nothing for plain text", () => {
    assert.equal(chatFileRefs("[v1](/p/doc_1?version=1) and [v2](/p/doc_1?version=2)", null, ORIGIN).length, 2);
    assert.deepEqual(chatFileRefs("Nothing to see here.", null, ORIGIN), []);
  });
});

describe("conversationFileRefs", () => {
  it("lists the newest reply's files first, each once", () => {
    const replies = [
      `Pricing: [pricing.pdf](${FILES}/pricing.pdf) and [leads.csv](${FILES}/leads.csv)`,
      `New report: [Weekly report](/p/doc_1), data again in [leads.csv](${FILES}/leads.csv)`,
    ];
    assert.deepEqual(conversationFileRefs(replies, null, ORIGIN).map((ref) => (ref.kind === "doc" ? ref.title : ref.filename)), [
      "Weekly report",
      "leads.csv",
      "pricing.pdf",
    ]);
  });
});
