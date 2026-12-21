import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  metaPixelRegistration,
  isMetaPixelExcludedUrl,
  META_PIXEL_REGISTRATION_COOKIE,
  metaPixelId,
  metaPixelInitScript,
  metaPixelNoScriptUrl,
} from "./meta-pixel";
import { isPublicRegistration } from "./private-links";

describe("metaPixelId", () => {
  it("accepts trimmed numeric pixel IDs", () => {
    assert.equal(metaPixelId("123456789012345"), "123456789012345");
    assert.equal(metaPixelId("  1234567890123456  "), "1234567890123456");
  });

  it("rejects empty, short, non-numeric, or script-injection values", () => {
    for (const invalid of [
      undefined,
      "",
      "   ",
      "1234",
      "123456789012345678901",
      "pixel_12345",
      "123456789');alert(1);//",
      "<script>alert(1)</script>",
    ]) {
      assert.equal(metaPixelId(invalid), null, `expected ${JSON.stringify(invalid)} to be rejected`);
    }
  });
});

describe("isMetaPixelExcludedUrl", () => {
  it("allows marketing, product docs, auth, and console pages", () => {
    for (const [pathname, search] of [
      ["/", ""],
      ["/pt-br/pricing", "?utm_source=meta&fbclid=abc123"],
      ["/zh/solutions/agencies", ""],
      ["/docs/getting-started", ""],
      ["/login", "?next=%2Fchannels"],
      ["/sign-up", ""],
      ["/billing", ""],
      ["/connector", ""],
      ["/pricing", ""],
    ]) {
      assert.equal(isMetaPixelExcludedUrl(pathname, search), false, `${pathname}${search}`);
    }
  });

  it("excludes secret token-bearing, document, and OAuth callback URLs", () => {
    for (const [pathname, search] of [
      ["/", "?gclid=google"],
      ["/zh/pricing", "?utm_source=google&gbraid=click"],
      ["/", "?wbraid=click"],
      ["/experts", "?dub_id=partnerClick"],
      ["/pricing", "?utm_source=demo&via=partner"],
      ["/invite/inv_secret_123", ""],
      ["/join/tok_secret_456", ""],
      ["/connect/sealed_token", ""],
      ["/p/550e8400-e29b-41d4-a716-446655440000", ""],
      ["/p/550e8400-e29b-41d4-a716-446655440000/raw", ""],
      ["/connector/callback", "?code=abc&state=xyz"],
      ["/login", "?next=%2Fconnect%2Fsealed_token"],
      ["/login", "?foo=1&next=/invite/inv_secret_123"],
      ["/login", "?next=%2Fjoin%2Ftok_secret_456"],
      ["/login", "?next=%2Fconnector%2Fcallback%3Fcode%3D1"],
      ["/login", "?next=%2Fp%2Fdoc_123"],
    ]) {
      assert.equal(isMetaPixelExcludedUrl(pathname, search), true, `${pathname}${search}`);
    }
  });
});

describe("metaPixelInitScript and metaPixelNoScriptUrl", () => {
  it("renders the official fbevents loader and PageView with runtime exclusion guard", () => {
    const script = metaPixelInitScript("123456789012345");
    assert.match(script, /https:\/\/connect\.facebook\.net\/en_US\/fbevents\.js/);
    assert.match(script, /fbq\('init','123456789012345'\);fbq\('track','PageView'\);/);
    assert.match(script, /location\.pathname/);
    assert.match(script, /location\.search/);
    assert.equal(
      metaPixelNoScriptUrl("123456789012345"),
      "https://www.facebook.com/tr?id=123456789012345&ev=PageView&noscript=1",
    );
  });

  it("throws when passed an invalid pixel ID", () => {
    assert.throws(() => metaPixelInitScript("bad');alert(1)//"), /Invalid Meta Pixel ID/);
    assert.throws(() => metaPixelNoScriptUrl("not-numeric"), /Invalid Meta Pixel ID/);
  });
});

describe("Meta Pixel CompleteRegistration and Dub sign-up helpers", () => {
  it("allows public sign-up referers and OAuth callbacks without referer", () => {
    assert.equal(isPublicRegistration(undefined), true);
    assert.equal(isPublicRegistration(new Headers()), true);
    assert.equal(isPublicRegistration(new Headers({ referer: "https://openwaka.com/login" })), true);
    assert.equal(isPublicRegistration(new Headers({ referer: "https://openwaka.com/sign-up?utm_source=meta" })), true);
    assert.equal(isPublicRegistration(new Headers({ referer: "https://accounts.google.com/" })), true);
    // Partner parameters stay out of page views, but a sign-up that starts on such a page is still public.
    assert.equal(isPublicRegistration(new Headers({ referer: "https://openwaka.com/pricing?dub_id=partnerClick" })), true);
    assert.equal(isPublicRegistration(new Headers({ referer: "https://openwaka.com/?via=partner" })), true);
  });

  it("blocks private invite, join, connect, doc, and OAuth callback referers", () => {
    for (const referer of [
      "https://openwaka.com/invite/inv_secret_123",
      "https://openwaka.com/join/tok_secret_456",
      "https://openwaka.com/connect/sealed_token",
      "https://openwaka.com/p/550e8400-e29b-41d4-a716-446655440000",
      "https://openwaka.com/login?next=%2Finvite%2Finv_secret_123",
      "https://openwaka.com/login?next=%2Fconnect%2Fsealed_token",
      "not-a-valid-url",
    ]) {
      assert.equal(isPublicRegistration(new Headers({ referer })), false, referer);
    }
  });

  it("accepts only the standalone flag or an exact registration event UUID", () => {
    assert.equal(META_PIXEL_REGISTRATION_COOKIE, "waka_meta_reg");
    const id = "4fa5ec68-60ba-87ff-856a-f6c27321e045";
    assert.equal(metaPixelRegistration(`foo=bar; waka_meta_reg=${id}; baz=2`), id);
    assert.equal(metaPixelRegistration("waka_meta_reg=1"), "1");
    for (const value of ["", "waka_meta_reg=0", "other_waka_meta_reg=1", "waka_meta_reg=12", `waka_meta_reg=${id}x`]) {
      assert.equal(metaPixelRegistration(value), undefined);
    }
  });
});
