import { PRIVATE_LINK_NEXT, PRIVATE_LINK_PATH } from "./private-links";

const META_PIXEL_ID_PATTERN = /^\d{5,20}$/;

/** Private routes, and Google or partner click IDs or referral keys, never reach Meta Pixel. */
const META_PIXEL_EXCLUDED_PATH = PRIVATE_LINK_PATH;
const META_PIXEL_EXCLUDED_QUERY = new RegExp(`(?:^|[?&])(?:dub_id|via|gclid|gbraid|wbraid)=|${PRIVATE_LINK_NEXT.source}`, "i");

/**
 * Validate NEXT_PUBLIC_META_PIXEL_ID. Meta Pixel IDs are numeric strings; blank or non-numeric values keep the pixel
 * off and prevent script injection when interpolated into the `<head>` snippet.
 */
export function metaPixelId(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && META_PIXEL_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/** Short-lived one-shot cookie set on public sign-up responses so the browser fires CompleteRegistration once. */
export const META_PIXEL_REGISTRATION_COOKIE = "waka_meta_reg";

/** Return true when the path or query carries a private link, token, or OAuth callback. */
export function isMetaPixelExcludedUrl(pathname: string, search = ""): boolean {
  const cleanPath = pathname.split(/[?#]/)[0] || "/";
  return META_PIXEL_EXCLUDED_PATH.test(cleanPath) || META_PIXEL_EXCLUDED_QUERY.test(search);
}

/** Standalone Pixel sends a flag. Consented PostHog conversions share their UUID with the browser for deduplication. */
export function metaPixelRegistration(cookieHeader: string) {
  return /(?:^|;\s*)waka_meta_reg=(1|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:;|$)/.exec(cookieHeader)?.[1];
}

/** Run the same guarded snippet only after Allow or on the return from a consented registration. */
export function startConsentedPixel() {
  const pixelId = metaPixelId(process.env.NEXT_PUBLIC_META_PIXEL_ID);
  if (!pixelId || window.fbq || isMetaPixelExcludedUrl(location.pathname, location.search)) return;
  if (navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return;
  const script = document.createElement("script");
  script.textContent = metaPixelInitScript(pixelId);
  document.head.appendChild(script);
}

/**
 * Official Meta Pixel base snippet, wrapped in a runtime check so token-bearing routes never load fbevents.js or send
 * their URL to Meta.
 */
export function metaPixelInitScript(pixelId: string): string {
  const validated = metaPixelId(pixelId);
  if (!validated) throw new Error("Invalid Meta Pixel ID");
  return [
    `if(!${META_PIXEL_EXCLUDED_PATH.toString()}.test(location.pathname)&&!${META_PIXEL_EXCLUDED_QUERY.toString()}.test(location.search)){`,
    `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');`,
    `fbq('init','${validated}');`,
    `fbq('track','PageView');`,
    `}`,
  ].join("");
}

/** Fallback `<noscript>` beacon URL for the Meta Pixel base code. */
export function metaPixelNoScriptUrl(pixelId: string): string {
  const validated = metaPixelId(pixelId);
  if (!validated) throw new Error("Invalid Meta Pixel ID");
  return `https://www.facebook.com/tr?id=${validated}&ev=PageView&noscript=1`;
}
