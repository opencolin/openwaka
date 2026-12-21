import "@/components/landing/editorial.css";
import { AdConsent } from "@/components/landing/ad-consent";
import { adChannels } from "@/lib/analytics/config";
import { DubReferralScript } from "@/components/landing/dub-referral-script";
import type { Metadata } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { notFound } from "next/navigation";
import { LanguageSuggestion, type LanguageOffer } from "@/components/landing/language-suggestion";
import { ROOT_METADATA } from "@/components/html-document";
import { RootDocument } from "@/components/root-document";
import { localePrefix, routing } from "@/i18n/routing";
import { htmlLanguage, type Locale } from "@/lib/locale";

/**
 * Root layout of the public pages, one prerendered tree per language under `/` (English), `/zh` and
 * `/pt-br`. The language is the `[locale]` segment (next/root-params; i18n/request.ts), so `<html lang>`
 * is right in the HTML. proxy.ts maps the public addresses onto this segment with next-intl.
 */
export const dynamicParams = false;

export function generateStaticParams(): { locale: Locale }[] {
  return routing.locales.map((locale) => ({ locale }));
}

// Same-origin navigation must not carry a landing URL with a click ID into a subsequent page's referrer.
export const metadata: Metadata = { ...ROOT_METADATA, referrer: "strict-origin" };

export default async function LandingLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const channels = adChannels();
  // The suggestion bar speaks the language it offers, so it gets each language's own sentence.
  const offers = Object.fromEntries(
    await Promise.all(routing.locales.map(async (value) => [value, (await getMessages({ locale: value })).LanguageBar] as const)),
  ) as Record<Locale, LanguageOffer>;
  return (
    <RootDocument lang={htmlLanguage(locale)}>
      {/* Client components here get their copy as props; the provider only carries the locale for i18n/navigation.ts. */}
      <NextIntlClientProvider messages={null}>
        {channels.enabled && (
          <AdConsent channels={channels} copy={(await getMessages({ locale })).AdConsent} privacyHref={`${localePrefix(locale)}/privacy`} />
        )}
        <DubReferralScript />
        <LanguageSuggestion locale={locale} offers={offers} />
        {children}
      </NextIntlClientProvider>
    </RootDocument>
  );
}
