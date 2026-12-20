import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { WakaMark } from "@/components/waka-mark";
import { LanguageLinks } from "@/components/landing/language-links";
import { LEGAL_ADDRESS, LEGAL_ENTITY } from "@/components/landing/legal-content";
import { getLandingMessages } from "@/components/landing/messages";
import { LANDING_FRAME as FRAME, MUTED } from "@/components/landing/palette";
import { PRODUCT_SECTIONS } from "@/components/landing/product-copy";
import { localePath, type PublicPath } from "@/i18n/metadata";
import { showPartnerProgram } from "@/lib/partner-program";
import { EXPERTS_PATH, DOCS_LOCALES, DOCS_PATH, PLAYBOOKS_PATH, PRICING_PATH, PRIVACY_PATH, PRODUCT_OVERVIEW, SECURITY_PATH, SOLUTION_PAGES, solutionHref, SUPPORT_PATH, TERMS_PATH } from "@/lib/landing-path";
import { LOCALES, type Locale } from "@/lib/locale";
import { OPENWAKA_SOCIAL_PROFILES } from "@/lib/site";
import { SKILL_SOLUTIONS, skillSolutionHref } from "@/lib/skill-solutions";

/** The public catalog the "more services" link opens. */
export const CONNECTOR_CATALOG_URL = "https://aisa.one/catalog/connectors";
const AISA_URL = "https://aisa.one";

/**
 * Service icons for the integrations wall: the OOMOL catalog's own files from https://static.oomol.com/logo/third-party/,
 * the same icons the console's Integrations page shows, copied into public/brands/integrations/.
 */
export const INTEGRATIONS = [
  ["Gmail", "gmail.svg"], ["Linear", "linear.svg"], ["PostHog", "posthog.svg"], ["Attio", "attio.svg"],
  ["Google Search Console", "google-search-console.svg"], ["Grafana", "grafana.svg"], ["17TRACK", "17track.svg"], ["Adobe Commerce", "adobe-commerce.svg"],
  ["AfterShip", "aftership.svg"], ["ASIN Data API", "asin-data-api.png"], ["BaseLinker", "baselinker.svg"], ["BigCommerce", "bigcommerce.svg"],
] as const;

/** Two opposing marquee rows of verified OOMOL catalog connectors for the homepage integrations wall. */
export const INTEGRATION_ROWS: readonly (readonly (readonly [string, string])[])[] = [
  [
    ["Shopify", "shopify.svg"], ["Stripe", "stripe.svg"], ["Gmail", "gmail.svg"], ["Klaviyo", "klaviyo.svg"],
    ["WooCommerce", "woocommerce.svg"], ["PayPal", "paypal.svg"], ["BigCommerce", "bigcommerce.svg"], ["AfterShip", "aftership.svg"],
    ["Adobe Commerce", "adobe-commerce.svg"], ["17TRACK", "17track.svg"], ["BaseLinker", "baselinker.svg"], ["Google Analytics", "google-analytics.svg"],
    ["YouTube", "youtube.svg"], ["ASIN Data API", "asin-data-api.png"],
  ],
  [
    ["Salesforce", "salesforce.svg"], ["GitHub", "github.svg"], ["Figma", "figma.svg"], ["Linear", "linear.svg"],
    ["Intercom", "intercom.svg"], ["LinkedIn", "linkedin.svg"], ["Google Search Console", "google-search-console.svg"], ["PostHog", "posthog.svg"],
    ["Attio", "attio.svg"], ["ClickUp", "clickup.svg"], ["Trello", "trello.svg"], ["Datadog", "datadog.png"],
    ["Mixpanel", "mixpanel.png"], ["Amplitude", "amplitude.svg"],
  ],
];

/**
 * Footer shared by every public page: link columns (product sections, solutions, resources, company), then the
 * large Waka wordmark with "Made by AIsa", the legal entity copyright notice, links to this page (`path`) in every
 * language it exists in (`locales`, default all), and sign-in. Every link to a public page stays in the page's language.
 */
export async function LandingFooter({ locale, path, locales = LOCALES }: { locale: Locale; path: PublicPath; locales?: readonly Locale[] }) {
  const { landing: home, product } = await getLandingMessages();
  const homePath = localePath("/", locale);
  // On the homepage the section links stay on the page; elsewhere they go back to it.
  const base = path === "/" ? "" : homePath;
  const link = `transition-colors hover:text-[#111111] ${MUTED}`;
  const columns: { title: string; showArrow?: boolean; links: { href: string; label: string; external?: boolean }[] }[] = [
    {
      title: product.shared.menu.product,
      links: [
        { href: localePath(PRODUCT_OVERVIEW, locale), label: product.shared.menu.overview.menu },
        ...PRODUCT_SECTIONS.map((id) => ({ href: `${localePath(PRODUCT_OVERVIEW, locale)}#${id}`, label: product.shared.menu.sections[id].menu })),
        { href: localePath(SECURITY_PATH, locale), label: product.shared.menu.trust.menu },
        { href: `${base}#compare`, label: home.compare.title },
        { href: `${base}#open-source`, label: home.source.deploy },
        { href: localePath(PRICING_PATH, locale), label: home.nav.pricing },
      ],
    },
    {
      title: product.shared.menu.solutions,
      links: [
        ...SOLUTION_PAGES.map((page) => ({ href: localePath(solutionHref(page), locale), label: product.solutions[page].menu })),
        { href: localePath(PLAYBOOKS_PATH, locale), label: product.shared.playbooks.library.title },
        ...SKILL_SOLUTIONS.map((solution) => ({ href: localePath(skillSolutionHref(solution.slug), locale), label: solution.locales[locale].title })),
      ],
    },
    {
      title: home.footer.resources,
      links: [
        { href: (DOCS_LOCALES as readonly Locale[]).includes(locale) ? localePath(DOCS_PATH, locale) : DOCS_PATH, label: product.shared.menu.resources.docs.menu },
        { href: localePath("/integrations", locale), label: home.nav.integrations },
        { href: `${base}#faq`, label: home.nav.faq },
        { href: localePath(SUPPORT_PATH, locale), label: home.footer.support },
        { href: CONNECTOR_CATALOG_URL, label: home.footer.catalog, external: true },
        { href: "/login", label: home.footer.console },
      ],
    },
    {
      title: home.footer.company,
      links: [
        { href: AISA_URL, label: "AIsa", external: true },
        ...(showPartnerProgram ? [{ href: localePath(EXPERTS_PATH, locale), label: product.shared.menu.resources.partners.menu }] : []),
        { href: localePath(PRIVACY_PATH, locale), label: home.footer.privacy },
        { href: localePath(TERMS_PATH, locale), label: home.footer.terms },
      ],
    },
    {
      title: home.footer.followUs,
      showArrow: true,
      links: OPENWAKA_SOCIAL_PROFILES.map((profile) => ({ ...profile, external: true })),
    },
  ];
  return (
    <footer className={`${FRAME} flex flex-col gap-14 pt-[72px] pb-10 text-sm`}>
      <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:grid-cols-[1fr_1.4fr_1fr_1fr_1fr] lg:gap-6">
        {columns.map((column) => (
          <div key={column.title} className="flex flex-col gap-3">
            <b className="font-semibold">{column.title}</b>
            {column.links.map((item) =>
              item.external ? (
                <a key={item.href} href={item.href} className={link}>
                  {item.label}{column.showArrow && <ArrowUpRight aria-hidden="true" className="ml-1 inline-block size-3 align-[-1px]" />}
                </a>
              ) : (
                <Link key={item.href} href={item.href} className={link}>{item.label}</Link>
              ),
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-6 border-t border-[#E5E5E5] pt-8">
        <Link href={homePath} className="flex items-center gap-4">
          <WakaMark aria-hidden className="size-12 sm:size-16" />
          <span className="text-[48px] leading-none font-bold tracking-[-0.04em] sm:text-[64px]">Waka</span>
        </Link>
        <span className={`flex flex-wrap items-center gap-6 ${MUTED}`}>
          <a href={AISA_URL} className="underline-offset-4 transition-colors hover:text-[#111111] hover:underline">{home.byAisa}</a>
          {/* Registered legal entity and address behind openwaka.com (matches /terms, /privacy, and business verification). */}
          <span>{`© ${LEGAL_ENTITY} · ${LEGAL_ADDRESS}`}</span>
          <LanguageLinks locale={locale} hrefs={Object.fromEntries(locales.map((value) => [value, localePath(path, value)]))} />
          <Link href="/login" className="transition-colors hover:text-[#111111]">{home.signIn}</Link>
        </span>
      </div>
    </footer>
  );
}
