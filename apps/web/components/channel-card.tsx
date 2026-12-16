"use client";

import { ArrowUpRight } from "lucide-react";
import { cn } from "cn";

import { ChannelLogo, type BrandChannelId } from "@/components/brand-icons";
import { buttonVariants } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n";

/** Where self-hosting admins set each chat app up. */
const SETUP_GUIDE = "https://github.com/openwaka/openwaka/blob/main/docs/deploy/self-host-on-vercel.md";
const SETUP_ANCHORS: Record<BrandChannelId, string> = { whatsapp: "connect-whatsapp", telegram: "telegram", imessage: "imessage", slack: "slack" };
const NAMES: Record<BrandChannelId, string> = { whatsapp: "WhatsApp", telegram: "Telegram", imessage: "iMessage", slack: "Slack" };

/** One chat app on the Chat apps page: logo, name, a one-line status and the action, the same for every app. */
export function ChannelCard({
  id,
  status,
  action,
  footer,
}: {
  id: BrandChannelId;
  status: React.ReactNode;
  action?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <section aria-label={NAMES[id]} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-2.5 px-4 py-3.5 sm:min-h-[76px]">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-card">
        <ChannelLogo id={id} className="size-6" />
      </span>
      <div className="flex min-w-0 flex-col gap-[3px]">
        <h3 className="text-[15px] font-medium text-foreground">{NAMES[id]}</h3>
        <div className="text-[13px] text-muted-foreground">{status}</div>
      </div>
      {/* Beside the status on wider screens; under it on a phone, so the status keeps the width. */}
      {action ? <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:row-start-1 sm:justify-self-end">{action}</div> : null}
      {footer ? <div className="col-span-full sm:col-start-2">{footer}</div> : null}
    </section>
  );
}

/**
 * Primary external button on a connected chat-app card that jumps straight into chatting with Waka. An `sms:` link
 * opens in place: the system hands it to Messages, and a new tab would stay behind empty.
 */
export function ChannelOpenLink({ href }: { href: string }) {
  const { t } = useLocale();
  const newTab = !href.startsWith("sms:");
  return (
    <a
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener noreferrer" : undefined}
      className={cn(buttonVariants({ size: "sm" }))}
    >
      {t("chatAppOpenChat")}
      <ArrowUpRight aria-hidden data-icon="inline-end" />
    </a>
  );
}

/** The green "connected" status, with an optional detail after it. */
export function ChannelConnected({ label, detail }: { label: string; detail?: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-1.5">
      <span className="inline-flex items-center gap-1.5 font-medium text-success">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-success-dot" />
        {label}
      </span>
      {detail ? <span>· {detail}</span> : null}
    </p>
  );
}

/**
 * A chat app this deployment has no credentials for. Admins see that it isn't set up, what it gives the team, and a link
 * to the self-hosting guide (which has the technical steps); members only learn it isn't available yet.
 */
export function UnconfiguredChannelCard({ id, admin, setupHint }: { id: BrandChannelId; admin: boolean; setupHint: string }) {
  const { t } = useLocale();
  return (
    <ChannelCard
      id={id}
      status={
        admin ? (
          <p>
            <span className="font-medium">{t("chatAppNotSetUp")}</span> · {setupHint}
          </p>
        ) : (
          <p>{t("chatAppNotAvailable")}</p>
        )
      }
      action={
        admin ? (
          <a
            href={`${SETUP_GUIDE}#${SETUP_ANCHORS[id]}`}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            {t("chatAppSetupGuide")}
            <ArrowUpRight aria-hidden data-icon="inline-end" />
          </a>
        ) : null
      }
    />
  );
}
