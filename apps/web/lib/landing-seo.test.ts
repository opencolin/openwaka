import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { hreflang, localePath, publicPageMetadata } from "@/i18n/metadata";
import { validateDocImageBytes } from "@/lib/docs-renderer/image-meta";
import { applicationUrl, dubApplication, showPartnerProgram } from "@/lib/partner-program";
import { EXPERTS_PATH, INFO_PATHS, PLAYBOOKS_PATH, PRICING_PATH, PRODUCT_OVERVIEW, SLACK_PATH, SOLUTION_PAGES, solutionHref } from "@/lib/landing-path";
import { getInfoDocument, LEGAL_ADDRESS, LEGAL_ENTITY, SUPPORT_EMAIL } from "@/components/landing/legal-content";
import { SLACK_BOT_SCOPES } from "@/lib/slack-app-manifest";
import { LOCALES, type Locale } from "@/lib/locale";
import { SITE_ORIGIN, siteOrigin } from "@/lib/site";
import { SKILL_SOLUTIONS, SKILL_SOLUTION_SLUGS, skillSolutionHref, skillSolutionMetaTitle } from "@/lib/skill-solutions";
import en from "@/messages/en.json";
import de from "@/messages/de.json";
import ptBR from "@/messages/pt-BR.json";
import zh from "@/messages/zh.json";

const MESSAGES: Record<Locale, typeof en> = { en, zh, "pt-BR": ptBR, de };
const PATHS = [
  "/",
  PRODUCT_OVERVIEW,
  PRICING_PATH,
  EXPERTS_PATH,
  SLACK_PATH,
  "/integrations",
  ...SOLUTION_PAGES.map(solutionHref),
  PLAYBOOKS_PATH,
  ...SKILL_SOLUTION_SLUGS.map(skillSolutionHref),
  ...INFO_PATHS,
] as const;

describe("public page addresses", () => {
  it("uses the OpenWaka channel by default and validates optional Dub overrides", () => {
    assert.equal(dubApplication(undefined), "https://partners.dub.co/openwaka/channel");
    const url = "https://partners.dub.co/example/apply";
    assert.equal(dubApplication(url), url);
    for (const invalid of ["", " ", "https://user@partners.dub.co/x", "blob:https://partners.dub.co/x", "https://partners.dub.co", "http://partners.dub.co/x", "https://partners.dub.co.example.org/x"]) {
      assert.equal(dubApplication(invalid), undefined);
    }
    assert.equal(showPartnerProgram, !!applicationUrl);
  });

  it("uses the configured public origin and defaults to the official site", () => {
    assert.equal(siteOrigin({}), "https://openwaka.com");
    assert.equal(siteOrigin({ BETTER_AUTH_URL: " https://self-host.example:8443/ " }), "https://self-host.example:8443");
    assert.equal(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "self-host.vercel.app" }), "https://self-host.vercel.app");
  });

  it("keep English unprefixed and give the other languages their own prefix", () => {
    assert.deepEqual(
      LOCALES.map((locale) => [localePath("/", locale), localePath("/solutions/agencies", locale)]),
      [["/", "/solutions/agencies"], ["/zh", "/zh/solutions/agencies"], ["/pt-br", "/pt-br/solutions/agencies"], ["/de", "/de/solutions/agencies"]],
    );
  });

  it("list every language version and x-default (English) as alternates", () => {
    assert.deepEqual(hreflang("/solutions/agencies"), {
      en: "/solutions/agencies",
      "zh-Hans": "/zh/solutions/agencies",
      "pt-BR": "/pt-br/solutions/agencies",
      de: "/de/solutions/agencies",
      "x-default": "/solutions/agencies",
    });
  });

  it("make each version its own canonical, with the same alternates", () => {
    for (const path of PATHS) {
      for (const locale of LOCALES) {
        const metadata = publicPageMetadata({ path, locale, title: "t", description: "d" });
        assert.equal(metadata.alternates?.canonical, localePath(path, locale));
        assert.deepEqual(metadata.alternates?.languages, hreflang(path));
        assert.equal(metadata.openGraph?.url, localePath(path, locale));
      }
    }
  });
});

describe("share cards", () => {
  it("publishes a readable, localized large image for each card on both networks", () => {
    for (const path of [...PATHS, "/docs"] as const) {
      for (const locale of LOCALES) {
        const { openGraph, twitter } = publicPageMetadata({ path, locale, title: "t", description: "d" });
        const slug = path === "/" ? "/home" : path;
        const url = `/og/${locale.toLowerCase()}${slug}.jpg`;
        assert.ok(Array.isArray(openGraph?.images));
        const [image] = openGraph.images;
        assert.ok(typeof image === "object" && "alt" in image && image.alt && !image.alt.includes("\n"));
        assert.ok(!image.alt.includes("- "), `${locale}${path} alt has broken hyphen: ${image.alt}`);
        assert.deepEqual(image, { url, width: 1200, height: 630, type: "image/jpeg", alt: image.alt });
        assert.ok(twitter && "card" in twitter && twitter.card === "summary_large_image");
        assert.deepEqual(twitter.images, openGraph.images);
        const file = readFileSync(new URL(`../public${url}`, import.meta.url));
        assert.deepEqual(validateDocImageBytes(file, "jpg"), { format: "jpeg", width: image.width, height: image.height }, url);
      }
    }
  });

  it("keeps the article title with the guide cover, and honors a playbook's custom image", () => {
    const options = { locale: "zh", title: "记忆", description: "d" } as const;
    const article = publicPageMetadata({ ...options, path: "/docs/memory" });
    const docs = publicPageMetadata({ ...options, path: "/docs" });
    assert.equal(article.openGraph?.title, options.title);
    assert.deepEqual(article.openGraph?.images, docs.openGraph?.images);
    const path = "/solutions/new-playbook";
    const playbook = publicPageMetadata({ ...options, path });
    const library = publicPageMetadata({ ...options, path: "/playbooks" });
    assert.deepEqual(playbook.openGraph?.images, library.openGraph?.images);
    const ogImage = "/solutions/new-playbook/cover.png";
    const custom = publicPageMetadata({ ...options, path, ogImage });
    assert.deepEqual(custom.openGraph?.images, [{ url: ogImage, alt: options.title }]);
    assert.deepEqual(custom.twitter?.images, custom.openGraph?.images);
  });
});

describe("sitemap", () => {
  it("lists each language version once, with absolute alternates that point back at each other", () => {
    // The Docs exist in fewer languages; lib/product-docs.test.ts checks their entries.
    const entries = sitemap().filter((entry) => !/\/docs(\/|$)/.test(entry.url));
    const urls = entries.map((entry) => entry.url);
    const indexed = PATHS.filter((path) => path !== EXPERTS_PATH || applicationUrl);
    assert.equal(new Set(urls).size, indexed.length * LOCALES.length);
    assert.equal(urls.includes(SITE_ORIGIN + EXPERTS_PATH), !!applicationUrl);
    for (const entry of entries) {
      assert.equal(new URL(entry.url).origin, SITE_ORIGIN);
      const languages = entry.alternates?.languages as Record<string, string>;
      assert.deepEqual(Object.keys(languages).sort(), ["de", "en", "pt-BR", "x-default", "zh-Hans"]);
      // Reciprocal: the entry is one of its own alternates, and every alternate has its own entry.
      assert.ok(Object.values(languages).includes(entry.url), `${entry.url} lists itself`);
      for (const href of Object.values(languages)) assert.ok(urls.includes(href), `${href} has an entry`);
    }
    assert.ok(urls.includes(SITE_ORIGIN));
    assert.ok(urls.includes(`${SITE_ORIGIN}/pt-br/product`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/pt-br/solutions/b2b-lead-finder`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/zh/solutions/agencies`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/solutions/amazon-category-report`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/zh/solutions/amazon-category-report`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/pt-br/solutions/amazon-category-report`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/playbooks`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/zh/playbooks`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/pt-br/playbooks`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/pricing`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/zh/pricing`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/pt-br/pricing`));
    for (const locale of LOCALES) assert.ok(urls.includes(SITE_ORIGIN + localePath(SLACK_PATH, locale)));
    assert.ok(urls.includes(`${SITE_ORIGIN}/privacy`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/terms`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/support`));
    assert.ok(urls.includes(`${SITE_ORIGIN}/zh/privacy`));
    assert.ok(!urls.some((url) => /\/landing\/|\/en(\/|$)|\/pt-BR|\/integrations\/|\/product\/|\/p(\/|$)/.test(url)), "no internal, shared-doc, or redirecting addresses");
  });
});

describe("robots.txt", () => {
  it("keeps search engines and preview bots able to read noindex on /p/ while blocking AI training bots from /p/", () => {
    const config = robots();
    assert.equal(config.sitemap, `${SITE_ORIGIN}/sitemap.xml`);
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];

    const wildcard = rules.find((rule) => rule.userAgent === "*");
    assert.ok(wildcard, "expected wildcard rule");
    assert.equal(wildcard.allow, "/");
    const wildcardDisallow = Array.isArray(wildcard.disallow) ? wildcard.disallow : [wildcard.disallow];
    assert.ok(wildcardDisallow.includes("/api/"));
    assert.ok(!wildcardDisallow.includes("/p/"), "wildcard must not disallow /p/ so search engines read X-Robots-Tag: noindex and chat unfurlers keep link previews");

    const aiRule = rules.find((rule) => Array.isArray(rule.userAgent));
    assert.ok(aiRule && Array.isArray(aiRule.userAgent), "expected explicit AI crawler rule");
    const aiDisallow = Array.isArray(aiRule.disallow) ? aiRule.disallow : [aiRule.disallow];
    assert.deepEqual(aiDisallow, ["/api/", "/p/"]);
    for (const bot of ["GPTBot", "CCBot", "ClaudeBot", "Bytespider", "Google-Extended", "PerplexityBot"]) {
      assert.ok(aiRule.userAgent.includes(bot), `expected ${bot} in AI crawler disallow rule`);
    }
    for (const preserved of ["Googlebot", "Bingbot", "Slackbot", "WhatsApp", "facebookexternalhit"]) {
      assert.ok(!aiRule.userAgent.includes(preserved), `${preserved} must not be blocked in robots.txt`);
    }
  });
});

describe("search snippets", () => {
  // Search results cut titles and descriptions by width; CJK characters are about twice as wide as Latin ones.
  const width = (text: string) => [...text].reduce((sum, char) => sum + (/[　-鿿＀-￯]/.test(char) ? 2 : 1), 0);

  it("fit a localized title and description for every page", () => {
    for (const locale of LOCALES) {
      const meta = MESSAGES[locale].Meta;
      const pages = [
        ["home", meta.home],
        ["product", meta.product.overview],
        ...Object.entries(meta.solutions).map(([page, entry]) => [`solutions/${page}`, entry] as const),
        ["playbooks", meta.playbooks],
        ["pricing", meta.pricing],
        ["slack", meta.slack],
        ["experts", meta.experts],
        ...SKILL_SOLUTIONS.map(
          (solution) =>
            [`solutions/${solution.slug}`, { title: skillSolutionMetaTitle(solution, locale), description: solution.locales[locale].tagline }] as const,
        ),
        ...Object.entries(meta.info).map(([page, entry]) => [page, entry] as const),
      ] as const;
      for (const [name, { title, description }] of pages) {
        assert.ok(width(title) <= 60, `${locale}/${name} title is ${width(title)} wide`);
        // The pricing description names the hosted starter total (starter-offer-copy.ts fills it per deployment).
        const shown = description.replace("{freeCredits}", locale === "pt-BR" || locale === "de" ? "20.000" : "20,000");
        assert.ok(width(shown) >= 70 && width(shown) <= 165, `${locale}/${name} description is ${width(shown)} wide`);
        assert.match(title, /Waka/, `${locale}/${name} title names Waka`);
      }
    }
  });

  it("exist for every Product and Solutions page the site routes", () => {
    for (const locale of LOCALES) {
      const meta = MESSAGES[locale].Meta;
      assert.deepEqual(Object.keys(meta.product), ["overview"], `${locale} product pages`);
      assert.deepEqual(Object.keys(meta.solutions), [...SOLUTION_PAGES], `${locale} solution pages`);
    }
  });

  it("offer each language in that language", () => {
    assert.match(MESSAGES.zh.LanguageBar.action, /简体中文/);
    assert.match(MESSAGES["pt-BR"].LanguageBar.action, /português/);
    assert.match(MESSAGES.en.LanguageBar.action, /English/);
  });
});

describe("legal and support pages", () => {
  it("matches the exact Slack bot scope set in the Privacy Policy and includes support contact in every language", () => {
    const expectedScopes = [...SLACK_BOT_SCOPES].sort();
    for (const locale of LOCALES) {
      const privacyDoc = getInfoDocument("privacy", locale);
      const slackSection = privacyDoc.sections.find((section) => section.id === "slack-data-practices");
      assert.ok(slackSection?.table, `${locale} privacy policy has a Slack scope table`);
      const listedScopes = slackSection.table.rows
        .flatMap(([cell]) => cell.split(",").map((scope) => scope.trim()).filter(Boolean))
        .sort();
      assert.deepEqual(listedScopes, expectedScopes, `${locale} privacy policy Slack scopes match SLACK_BOT_SCOPES exactly`);

      const historyRow = slackSection.table.rows.find(([cell]) => cell.includes("channels:history"));
      assert.ok(historyRow, `${locale} privacy policy has a Slack history scope row`);
      assert.match(
        historyRow[1],
        /recent messages and earlier threads|近期消息和更早的话题|mensagens recentes e tópicos anteriores/,
        `${locale} privacy policy says Waka can read recent channel messages and earlier threads`,
      );

      const privacy = JSON.stringify(privacyDoc);
      const terms = JSON.stringify(getInfoDocument("terms", locale));
      const support = JSON.stringify(getInfoDocument("support", locale));
      assert.ok(privacy.includes(SUPPORT_EMAIL), `${locale} privacy policy names support email`);
      assert.ok(terms.includes(SUPPORT_EMAIL), `${locale} terms name support email`);
      assert.ok(support.includes(SUPPORT_EMAIL), `${locale} support page names support email`);
      assert.ok(privacy.includes(LEGAL_ENTITY), `${locale} privacy policy names legal entity`);
      assert.ok(privacy.includes(LEGAL_ADDRESS), `${locale} privacy policy names registered address`);
      assert.ok(!privacy.includes("AIPAY INC"), `${locale} privacy policy does not use legacy uppercase entity spelling`);
      assert.ok(terms.includes(LEGAL_ENTITY), `${locale} terms name legal entity`);
      assert.ok(!terms.includes("AIPAY INC"), `${locale} terms do not use legacy uppercase entity spelling`);
    }

    const footerSource = readFileSync(new URL("../components/landing/channel-links.tsx", import.meta.url), "utf8");
    assert.match(
      footerSource,
      /<span>\{`© \$\{LEGAL_ENTITY\} · \$\{LEGAL_ADDRESS\}`\}<\/span>/,
      "public landing footer renders the legal entity copyright and registered address",
    );
  });
});
