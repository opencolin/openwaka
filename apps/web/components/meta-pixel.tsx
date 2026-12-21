"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  isMetaPixelExcludedUrl,
  META_PIXEL_REGISTRATION_COOKIE,
  metaPixelRegistration,
  startConsentedPixel,
} from "@/lib/analytics/meta-pixel";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

function clearRegistrationCookie() {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${META_PIXEL_REGISTRATION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

/**
 * Fires a Meta Pixel `PageView` on client-side App Router navigations without duplicating the initial page view
 * emitted by the `<head>` base snippet, and consumes the one-shot server registration cookie to emit a single
 * `CompleteRegistration` event after public sign-ups. Skips sensitive token-bearing and document routes.
 */
export function MetaPixelRouteTracker() {
  const pathname = usePathname();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname) return;
    const excluded = isMetaPixelExcludedUrl(pathname, window.location.search);
    const alreadyLoaded = typeof window.fbq === "function";
    const registration = metaPixelRegistration(document.cookie);
    if (registration) {
      clearRegistrationCookie();
      if (!excluded) {
        if (registration === "1") window.fbq?.("track", "CompleteRegistration");
        else {
          startConsentedPixel();
          window.fbq?.("track", "CompleteRegistration", {}, { eventID: registration });
        }
      }
    }
    // Starting Pixel for this registration already queued the page view, even on a client-side redirect.
    const previous = lastTrackedPath.current;
    lastTrackedPath.current = pathname;
    if (alreadyLoaded && previous && previous !== pathname && !excluded) window.fbq?.("track", "PageView");
  }, [pathname]);

  return null;
}
