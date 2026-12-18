import Image from "next/image";
import type { LandingCopy } from "@/components/landing/copy";
import { LANDING_FRAME, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/landing/palette";
import { OPENWAKA_REPOSITORY_URL } from "@/lib/landing-path";

/** The hosted and self-managed editions have separate entry paths. */
export function OpenSource({ copy }: { copy: LandingCopy["source"] }) {
  return (
    <section aria-labelledby="open-source" className="paper-tint">
      <div className={`${LANDING_FRAME} grid items-center gap-8 py-14 md:grid-cols-[36%_1fr] md:gap-16 lg:gap-28`}>
        <Image src="/editorial/delivery.webp" width={740} height={740} alt="" unoptimized
          className="mx-auto w-full max-w-96 mix-blend-multiply max-md:max-w-56" />
        <div>
          <h2 id="open-source" className="scroll-mt-28">{copy.title}</h2>
          <p className="my-6 max-w-[54ch] text-lg leading-relaxed">{copy.body}</p>
          <div className="flex flex-wrap items-center gap-6">
            {/* /deploy and /deploy/wasmer record the click and redirect. Keep them full navigations with no prefetch. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/deploy" className={`${PRIMARY_BUTTON} h-12 px-6`}>{copy.deploy} ↗</a>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/deploy/wasmer" className={`${SECONDARY_BUTTON} h-12 px-6`}>{copy.deployWasmer} ↗</a>
            <a href={OPENWAKA_REPOSITORY_URL} className="font-semibold hover:underline">GitHub ↗</a>
            <a href={`${OPENWAKA_REPOSITORY_URL}/releases`} className="font-semibold hover:underline">{copy.releases} ↗</a>
          </div>
        </div>
      </div>
    </section>
  );
}
