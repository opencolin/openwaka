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
import { imessageProvidersConflict, readImessageSettings } from "./imessage-settings.ts";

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

describe("imessage provider settings", () => {
  const linq = { LINQ_API_KEY: "key", LINQ_WEBHOOK_SECRET: "whsec_l", LINQ_PHONE_NUMBER: "+1 202-555-0147" };
  const photon = { PHOTON_PROJECT_ID: "pho_prj_1", PHOTON_API_KEY: "pho_sk_1", PHOTON_WEBHOOK_SECRET: "whsec_p" };
  const read = (env: Record<string, string>) => readImessageSettings(env as NodeJS.ProcessEnv);
  const conflict = (env: Record<string, string>) => imessageProvidersConflict(env as NodeJS.ProcessEnv);

  it("reads Linq and Photon, with or without a dedicated Photon line", () => {
    assert.deepEqual(read(linq), {
      provider: "linq", line: "+12025550147", phoneNumber: "+12025550147", apiKey: "key", webhookSecret: "whsec_l",
    });
    assert.deepEqual(read({ ...photon, PHOTON_PHONE_NUMBER: "+1 (415) 555-0100" }), {
      provider: "photon", line: "+14155550100", phoneNumber: "+14155550100", projectId: "pho_prj_1", apiKey: "pho_sk_1", webhookSecret: "whsec_p",
    });
    assert.deepEqual(read({ ...photon, PHOTON_API_BASE_URL: "http://127.0.0.1:1" }), {
      provider: "photon", line: "pho_prj_1", phoneNumber: null, projectId: "pho_prj_1", apiKey: "pho_sk_1",
      webhookSecret: "whsec_p", baseURL: "http://127.0.0.1:1",
    });
    assert.equal(conflict(photon), false);
  });

  it("stays off when a variable is missing, the line is not a number, or both providers are set", () => {
    assert.equal(read({ ...photon, PHOTON_PROJECT_ID: "" }), null);
    assert.equal(read({ ...photon, PHOTON_API_KEY: "" }), null);
    assert.equal(read({ ...photon, PHOTON_WEBHOOK_SECRET: " " }), null);
    assert.equal(read({ ...photon, PHOTON_PHONE_NUMBER: "line" }), null);
    assert.equal(read({ ...linq, PHOTON_PHONE_NUMBER: "+14155550100" }), null);
    assert.equal(read({ ...photon, LINQ_API_KEY: "key" }), null);
    assert.equal(conflict({ ...photon, LINQ_PHONE_NUMBER: "+14155550100" }), true);
  });
});
