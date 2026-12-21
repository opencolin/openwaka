import type { Metadata } from "next";
import localFont from "next/font/local";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { MetaPixelRouteTracker } from "@/components/meta-pixel";
import { metaPixelId, metaPixelInitScript, metaPixelNoScriptUrl } from "@/lib/analytics/meta-pixel";
import { cn } from "@/lib/utils";
import { SITE_ORIGIN } from "@/lib/site";
import { speedInsightsEnabled } from "@/lib/telemetry";

// Inter covers Latin text. Use system fonts for Chinese and skip preloading to prioritize the initial HTML on slow connections.
const inter = localFont({
  src: "./fonts/inter.woff2",
  weight: "100 900",
  variable: "--font-sans",
  preload: false,
});

/** Metadata every root layout starts from. */
export const ROOT_METADATA: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION || undefined },
};

/**
 * Collect real-user page-load metrics with Vercel Speed Insights only when WAKA_SPEED_INSIGHTS=1.
 * Serve the script and submit reports through this site's /_vercel/speed-insights/* endpoints. The deployment
 * owner chooses whether to enable it and the sampling rate under their Vercel plan.
 */
const speedInsights = speedInsightsEnabled(process.env.WAKA_SPEED_INSIGHTS);

/**
 * Mount the Meta Pixel base snippet only when NEXT_PUBLIC_META_PIXEL_ID is set to a valid numeric pixel ID.
 * Inlined at build time; leave unset for self-hosted deployments.
 */
const pixelId = metaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID);

export type MetaPixelMode = "full" | "script" | false;

/**
 * The `<html>` and `<body>` of every root layout, without a stylesheet: each root layout's module brings its own
 * (components/root-document.tsx imports app/globals.css; the product documentation imports app/docs.css).
 */
export function HtmlDocument({
  lang,
  bodyClassName,
  publicDocs,
  metaPixel = "full",
  children,
}: Readonly<{
  lang?: string;
  publicDocs?: boolean;
  metaPixel?: MetaPixelMode;
  bodyClassName?: string;
  children: React.ReactNode;
}>) {
  const pixelMode = pixelId && !publicDocs ? metaPixel : false;
  // Missing server credentials must never switch a consent-gated Pixel back to automatic tracking.
  const standalone = pixelMode && process.env.WAKA_META_ADS_ATTRIBUTION !== "1";
  return (
    <html lang={lang} data-public-docs={publicDocs || undefined} suppressHydrationWarning className={cn("font-sans", inter.variable)}>
      {standalone && pixelId ? (
        // eslint-disable-next-line @next/next/no-head-element -- App Router root layout mounts Meta Pixel inside <head>.
        <head>
          <script id="meta-pixel" dangerouslySetInnerHTML={{ __html: metaPixelInitScript(pixelId) }} />
        </head>
      ) : null}
      <body className={bodyClassName}>
        {children}
        {standalone && pixelMode === "full" && pixelId ? (
          <noscript>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img height="1" width="1" style={{ display: "none" }} src={metaPixelNoScriptUrl(pixelId)} alt="" />
          </noscript>
        ) : null}
        {pixelMode ? <MetaPixelRouteTracker /> : null}
        {speedInsights && !publicDocs ? <SpeedInsights /> : null}
      </body>
    </html>
  );
}
