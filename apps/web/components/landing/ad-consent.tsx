"use client";

import { useEffect, useState } from "react";
import { type AdChannel, CLICK_COOKIES, CLICK_PATH, CLICK_SECONDS, consentedClick, landingClick } from "@/lib/analytics/ad-click";
import { startConsentedPixel } from "@/lib/analytics/meta-pixel";
import { PRIVATE_LINK_NEXT } from "@/lib/analytics/private-links";
import { readBrowserSessionUser } from "@/lib/auth/browser-session";

type Copy = { text: string; privacy: string; decline: string; allow: string };

/** Only the initial landing URL matters. Keep the click in memory until the visitor chooses. */
export function AdConsent({ channels, copy, privacyHref }: { channels: Record<AdChannel, boolean>; copy: Copy; privacyHref: string }) {
  const [pending, setPending] = useState<{ channel: AdChannel; value: string }>();
  useEffect(() => {
    const click = landingClick(new URLSearchParams(location.search));
    if (!click || PRIVATE_LINK_NEXT.test(location.search)) return;
    const channel = click.key === "fbclid" ? "meta" : "google";
    if (!channels[channel]) return;
    if (navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return;
    let active = true;
    const value = consentedClick(click, performance.timeOrigin);
    void readBrowserSessionUser().then(user => {
      if (active && !user) setPending({ channel, value });
    });
    return () => { active = false; };
  }, [channels]);
  if (!pending) return null;
  const { channel, value } = pending;
  const platform = channel === "meta" ? "Meta Ads" : "Google Ads";

  function choose(allow: boolean) {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${CLICK_COOKIES[channel]}=${allow ? value : ""}; Path=${CLICK_PATH}; Max-Age=${allow ? CLICK_SECONDS : 0}; SameSite=Lax${secure}`;
    setPending(undefined);
    if (allow && channel === "meta") startConsentedPixel();
  }

  const button = "min-h-10 flex-1 cursor-pointer rounded-md border border-[#827e73] px-4 font-medium transition-colors hover:bg-[#f4f1e9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1029D6]";
  return (
    <aside aria-label={platform} className="border-b border-[#dcd6c9] bg-[#fffefa] px-5 py-3 text-sm leading-5 text-[#25241e]">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 md:flex-row md:items-center md:gap-6">
        <p>{copy.text.replace("{platform}", platform)}{" "}<a className="text-[#1029D6] underline underline-offset-2" href={privacyHref} target="_blank" rel="noopener noreferrer">{copy.privacy}</a></p>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={button} onClick={() => choose(false)}>{copy.decline}</button>
          <button type="button" className={button} onClick={() => choose(true)}>{copy.allow}</button>
        </div>
      </div>
    </aside>
  );
}
