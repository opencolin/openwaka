import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeInviteEmail, parseInviteEmails } from "./invite-emails";

describe("normalizeInviteEmail", () => {
  it("trims and lowercases valid addresses and rejects malformed or channel placeholder emails", () => {
    assert.equal(normalizeInviteEmail("  Alice@Example.COM "), "alice@example.com");
    assert.equal(normalizeInviteEmail("nope"), null);
    assert.equal(normalizeInviteEmail("  channel@WhatsApp.Invalid "), null);
    assert.equal(normalizeInviteEmail("slack-t1-u1@slack.invalid"), null);
  });
});

describe("parseInviteEmails", () => {
  it("splits on commas, semicolons, spaces and new lines, lowercases and de-duplicates", () => {
    assert.deepEqual(parseInviteEmails("A@x.com, b@x.com;c@x.com\n a@X.com\tD@y.org，e@z.cn"), {
      emails: ["a@x.com", "b@x.com", "c@x.com", "d@y.org", "e@z.cn"],
      invalid: [],
    });
  });

  it("accepts pasted Name <email> entries and reports pieces that are not emails", () => {
    assert.deepEqual(parseInviteEmails("Ann Lee <ann@x.com>, bob@, carol@x"), { emails: ["ann@x.com"], invalid: ["bob@", "carol@x"] });
    assert.deepEqual(parseInviteEmails("   "), { emails: [], invalid: [] });
  });
});
