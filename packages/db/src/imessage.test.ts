import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  e164Number,
  hashImessageBindCode,
  imessageBindCodeIn,
  imessageKeyPrefix,
  newImessageBindCode,
  normalizeImessageHandle,
} from "./imessage.ts";
import { readImessageSettings } from "./imessage-settings.ts";

describe("imessage link codes", () => {
  it("issues codes in the documented shape and finds them in a short message", () => {
    const code = newImessageBindCode();
    assert.match(code, /^IMSG(?:-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
    assert.equal(imessageBindCodeIn(code), code);
    assert.equal(imessageBindCodeIn(`  link ${code.toLowerCase()} please `), code);
    assert.equal(imessageBindCodeIn("hello"), null);
    // Letters outside the alphabet (I, L, O, U) do not form a code.
    assert.equal(imessageBindCodeIn("IMSG-ILOU-1234-1234-1234"), null);
    // A code that is cut short or has a part too many is not a code.
    assert.equal(imessageBindCodeIn("IMSG-7K2M-Q9XD"), null);
    assert.equal(imessageBindCodeIn(`${code}-7K2M`), null);
    // A WhatsApp link code is not an iMessage link code.
    assert.equal(imessageBindCodeIn("WAKA-7K2M-Q9XD-4T6W-8HPN"), null);
    // A long message that quotes a code is a normal message, not a link attempt.
    assert.equal(imessageBindCodeIn(`${"x".repeat(200)} ${code}`), null);
  });

  it("hashes the normalized code", () => {
    assert.equal(hashImessageBindCode("imsg-7k2m-q9xd-4t6w-8hpn"), hashImessageBindCode("IMSG-7K2M-Q9XD-4T6W-8HPN"));
    assert.match(hashImessageBindCode("IMSG-7K2M-Q9XD-4T6W-8HPN"), /^[0-9a-f]{64}$/);
  });
});

describe("imessage handles and line", () => {
  it("keeps E.164 numbers and lower-cases Apple ID emails", () => {
    assert.equal(normalizeImessageHandle(" +1 (415) 555-1234 "), "+14155551234");
    assert.equal(normalizeImessageHandle("Ana.Souza@Example.com"), "ana.souza@example.com");
  });

  it("refuses senders that cannot be linked", () => {
    for (const raw of ["", "12345", "4155551234", "+0123456789", "BRAND", "a@b", "a b@example.com", "+1415555123456789"]) {
      assert.equal(normalizeImessageHandle(raw), null, raw);
    }
  });

  it("writes a deployment number in E.164, and keys the chat state by the line", () => {
    assert.equal(e164Number("+1 202-555-0147"), "+12025550147");
    assert.equal(e164Number(" +1 (415) 555.0100 "), "+14155550100");
    assert.equal(e164Number(""), null);
    assert.equal(e164Number("line@example.com"), null);
    assert.equal(e164Number("2025550147"), null);
    assert.equal(imessageKeyPrefix("+12025550147"), "imessage:+12025550147");
  });
});

describe("imessage settings", () => {
  const linq = { LINQ_API_KEY: "key", LINQ_WEBHOOK_SECRET: "whsec_l", LINQ_PHONE_NUMBER: "+1 202-555-0147" };
  const read = (env: Record<string, string>) => readImessageSettings(env as NodeJS.ProcessEnv);

  it("reads the Linq line in E.164, the API key and the webhook secret", () => {
    assert.deepEqual(read(linq), { line: "+12025550147", apiKey: "key", webhookSecret: "whsec_l" });
    assert.deepEqual(read({ ...linq, LINQ_API_BASE_URL: "http://127.0.0.1:1" }), {
      line: "+12025550147", apiKey: "key", webhookSecret: "whsec_l", baseURL: "http://127.0.0.1:1",
    });
  });

  it("stays off when a variable is missing or the line is not a number", () => {
    assert.equal(read({ ...linq, LINQ_API_KEY: "" }), null);
    assert.equal(read({ ...linq, LINQ_WEBHOOK_SECRET: " " }), null);
    assert.equal(read({ ...linq, LINQ_PHONE_NUMBER: "line" }), null);
  });
});
