import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { byteRange } from "./api/chat-file";
import { chatFileLink, chatMediaLink, chatMediaType, isChatDocLink } from "./chat-media";

const ORIGIN = "https://waka.example";
const HASH = "a".repeat(64);

describe("chatMediaType", () => {
  it("allows raster images and common videos, case-insensitively", () => {
    assert.deepEqual(chatMediaType("us30y-trend.PNG"), { kind: "image", contentType: "image/png" });
    assert.deepEqual(chatMediaType("photo.jpeg"), { kind: "image", contentType: "image/jpeg" });
    assert.deepEqual(chatMediaType("posespot-demo.mp4"), { kind: "video", contentType: "video/mp4" });
    assert.deepEqual(chatMediaType("clip.mov"), { kind: "video", contentType: "video/quicktime" });
  });

  it("keeps scriptable and other files as downloads", () => {
    for (const name of ["logo.svg", "page.html", "report.pdf", "data.xlsx", "png", ".png", "noext"]) {
      assert.equal(chatMediaType(name), null, name);
    }
  });
});

describe("chatMediaLink", () => {
  it("recognizes same-origin chat file links and decodes the filename", () => {
    assert.deepEqual(chatMediaLink(`${ORIGIN}/api/orgs/org-1/files/${HASH}/S%C3%A3o%20Paulo.png`, ORIGIN),
      { kind: "image", contentType: "image/png", filename: "São Paulo.png" });
    assert.equal(chatMediaLink(`/api/orgs/org-1/files/${HASH}/demo.mp4`, ORIGIN)?.kind, "video");
  });

  it("ignores other origins, other paths, queries and non-media files", () => {
    for (const href of [
      `https://evil.example/api/orgs/org-1/files/${HASH}/a.png`,
      `${ORIGIN}/api/orgs/org-1/files/notahash/a.png`,
      `${ORIGIN}/api/orgs/org-1/docs/${HASH}/a.png`,
      `${ORIGIN}/api/orgs/org-1/files/${HASH}/a.png?x=1`,
      `${ORIGIN}/api/orgs/org-1/files/${HASH}/a.svg`,
      `${ORIGIN}/api/orgs/org-1/files/${HASH}/%E0%A4%A.png`,
      "streamdown:incomplete-link",
    ]) assert.equal(chatMediaLink(href, ORIGIN), null, href);
  });
});

describe("chatFileLink", () => {
  it("names any file Waka sent, with its lower-case extension", () => {
    assert.deepEqual(chatFileLink(`${ORIGIN}/api/orgs/org-1/files/${HASH}/b2b-leads.CSV`, ORIGIN), { filename: "b2b-leads.CSV", ext: "csv" });
    assert.deepEqual(chatFileLink(`/api/orgs/org-1/files/${HASH}/README`, ORIGIN), { filename: "README", ext: "" });
    assert.equal(chatFileLink(`https://evil.example/api/orgs/org-1/files/${HASH}/a.csv`, ORIGIN), null);
    assert.equal(chatFileLink(`${ORIGIN}/billing`, ORIGIN), null);
  });
});

describe("isChatDocLink", () => {
  const PUBLIC = "https://docs.waka.example";
  it("accepts the Doc reader on this origin or on the public Docs origin, optionally pinned to a version", () => {
    assert.equal(isChatDocLink(`${ORIGIN}/p/doc_123`, ORIGIN), true);
    assert.equal(isChatDocLink("/p/doc_123?version=3", ORIGIN), true);
    assert.equal(isChatDocLink(`${PUBLIC}/p/doc_123`, ORIGIN, PUBLIC), true);
  });

  it("rejects other hosts, other paths and extra parameters", () => {
    for (const href of [
      `${PUBLIC}/p/doc_123`,
      `https://evil.example/p/doc_123`,
      `${ORIGIN}/p/doc_123/edit`,
      `${ORIGIN}/docs`,
      `${ORIGIN}/p/doc_123?next=/billing`,
      `${ORIGIN}/p/doc_123#top`,
      "streamdown:incomplete-link",
    ]) assert.equal(isChatDocLink(href, ORIGIN), false, href);
  });
});

describe("byteRange", () => {
  it("parses single ranges as inclusive offsets clamped to the file", () => {
    assert.deepEqual(byteRange("bytes=0-1", 10), [0, 1]);
    assert.deepEqual(byteRange("bytes=4-", 10), [4, 9]);
    assert.deepEqual(byteRange("bytes=5-99", 10), [5, 9]);
    assert.deepEqual(byteRange("bytes=-3", 10), [7, 9]);
    assert.deepEqual(byteRange("bytes=-30", 10), [0, 9]);
  });

  it("rejects ranges past the end and ignores ones it does not serve", () => {
    assert.equal(byteRange("bytes=10-", 10), "unsatisfiable");
    assert.equal(byteRange("bytes=-0", 10), "unsatisfiable");
    assert.equal(byteRange("bytes=0-", 0), "unsatisfiable");
    assert.equal(byteRange("bytes=5-2", 10), null);
    assert.equal(byteRange("bytes=0-1,4-5", 10), null);
    assert.equal(byteRange("items=0-1", 10), null);
    assert.equal(byteRange("bytes=-", 10), null);
  });
});
