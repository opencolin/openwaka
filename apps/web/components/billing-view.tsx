"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { PageHeader, PageLoadError } from "@/components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkbenchOrg } from "@/components/workbench-state";
import type { StarterStage } from "@waka/db/credits";
import type { BillingReport } from "@/lib/api/billing";
import { isOrgAdminRole } from "@/lib/api/org-role";
import { requestOrgCredits } from "@/lib/api/real-client";
import { moneyFormatter, declinedOn, defaultUpgradePlan, returnSettled, runwayOf, savedAutoTopUpLimit, SEGMENTS, stripeBilling, type Runway, type RunwaySetup, type StripeBilling } from "@/lib/billing-model";
import { orgResources, useOrgResource } from "@/lib/org-data";
import { capitalize, runwayText, useBillingFormat, type BillingFormat } from "./billing-format";
import { BillingUsageView } from "./billing-usage-view";
import { BillingInvoices } from "./billing-invoices";
import { MemberPlanCard, PlanCard, PlanDialog, TeamTrialSummary } from "./billing-plan";
import { AutoTopUpSection, TopUpDialog } from "./billing-top-ups";

const RETURN_REFRESHES = 10;

export function BillingView({ checkoutReturned, expectedPlan, preferredValueMicros, creditUsd }: {
  checkoutReturned: boolean;
  expectedPlan?: string;
  preferredValueMicros?: string;
  creditUsd: string;
}) {
  const { orgId, role } = useWorkbenchOrg();
  const admin = isOrgAdminRole(role);
  const usage = useSearchParams().get("tab") === "usage";
  function changeTab(tab: unknown) {
    const url = new URL(window.location.href);
    if (tab === "usage") url.searchParams.set("tab", "usage");
    else url.searchParams.delete("tab");
    window.history.pushState(null, "", url);
  }
  const { data, error, reload } = useOrgResource(orgId ? orgResources.billing(orgId) : null);
  const report = data as BillingReport | undefined;
  const stripe = report ? stripeBilling(report) : null;
  const format = useBillingFormat(stripe?.currency ?? report?.subscription?.price?.currency ?? report?.unpaid?.currency ?? "usd", creditUsd);
  const { copy } = format;
  const [refreshes, setRefreshes] = useState(0);
  const [dialog, setDialog] = useState<"topUp" | "plan" | null>(null);
  // Bumped when the browser restores the page from its cache: remounts the plan card and dialogs to clear `pending`.
  const [restored, setRestored] = useState(0);
  const [target, setTarget] = useState<string>();
  const [planOpenedAt, setPlanOpenedAt] = useState(0);
  const subscription = stripe?.subscription;
  // Back from Checkout or a plan change: show the waiting status and read the billing data again until it shows the
  // outcome, at most RETURN_REFRESHES times.
  const waiting = admin && (checkoutReturned || Boolean(expectedPlan)) && refreshes < RETURN_REFRESHES
    && !(report && returnSettled(report, stripe, checkoutReturned ? undefined : expectedPlan));

  useEffect(() => {
    if (!waiting || !orgId) return;
    const timer = window.setTimeout(() => {
      void reload().catch(() => undefined).finally(() => setRefreshes((count) => count + 1));
    }, 1_500);
    return () => window.clearTimeout(timer);
  }, [reload, orgId, refreshes, waiting]);

  // A hosted Stripe page returns with the browser's Back button: close dialogs, re-enable buttons, read the balance again.
  useEffect(() => {
    const refreshRestoredPage = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setDialog(null);
      setRestored((count) => count + 1);
      void reload().catch(() => undefined);
    };
    window.addEventListener("pageshow", refreshRestoredPage);
    return () => window.removeEventListener("pageshow", refreshRestoredPage);
  }, [reload]);

  const free = Boolean(stripe && !subscription);
  const trialPlan = subscription ? undefined : report?.teamTrial;
  const selectedPlan = (target && stripe?.plans.some((plan) => plan.name === target) ? target : undefined)
    ?? (stripe ? defaultUpgradePlan(stripe.plans, free ? preferredValueMicros : undefined)?.name : undefined);
  // A free team in BRL pays its first plan in Checkout, where Pix comes first.
  const pix = stripe?.paymentMethod === "pix" || (free && stripe?.currency === "brl");
  const packs = stripe?.topUpPacks;
  const canTopUp = Boolean(admin && !free && packs?.length && subscription?.status === "active");
  const auto = stripe?.autoTopUp;
  const autoLimit = savedAutoTopUpLimit(auto);
  // Automatic top-up (card only) is on and the next pack would pass this period's limit.
  const capped = Boolean(!pix && autoLimit?.capped);
  const openPlan = (plan: string) => {
    setTarget(plan);
    setPlanOpenedAt(Date.now());
    setDialog("plan");
  };

  return (
    <div className="mx-auto w-full max-w-[896px] space-y-9">
      <div className="space-y-5">
        <PageHeader title={copy.title} actions={
          <Tabs value={usage ? "usage" : "overview"} onValueChange={changeTab}>
            <TabsList aria-label={copy.title}>
              <TabsTrigger value="overview">{copy.overview}</TabsTrigger>
              <TabsTrigger value="usage">{copy.usage}</TabsTrigger>
            </TabsList>
          </Tabs>
        } />
        {error ? <PageLoadError message={copy.loadError} onRetry={() => void reload()} /> : null}
        {!usage && report && BigInt(report.balanceMicros) <= BigInt(0) ? (
          <PausedBanner
            format={format} admin={admin} stripe={stripe} pix={pix} limit={capped ? autoLimit?.limit : undefined}
            onTopUp={canTopUp ? () => setDialog("topUp") : undefined}
            onUpgrade={free && selectedPlan ? () => openPlan(selectedPlan) : undefined}
          />
        ) : null}
        {!usage && report?.unpaid ? <UnpaidBanner format={format} unpaid={report.unpaid} stripe={stripe} admin={admin} pix={pix} /> : null}
      </div>
      {usage && orgId ? (
        <BillingUsageView key={orgId} orgId={orgId} admin={admin} report={report} creditUsd={creditUsd} />
      ) : report && orgId ? (
        <>
          <div className={stripe || (!admin && report.subscription) ? "grid gap-5 md:grid-cols-2" : "grid gap-5"}>
            <CreditsCard
              format={format} report={report} stripe={stripe} admin={admin} free={free} pix={pix} orgId={orgId} capped={capped}
              onTopUp={canTopUp ? () => setDialog("topUp") : undefined}
            />
            {stripe ? (
              <PlanCard
                key={`${orgId}-${restored}`} orgId={orgId} format={format} data={stripe} pix={pix} waiting={waiting} reload={reload}
                starterMicros={report.starter?.totalMicros} teamTrial={trialPlan}
                target={selectedPlan ?? undefined} onTarget={setTarget} onChange={openPlan}
              />
            ) : !admin && report.subscription ? <MemberPlanCard format={format} subscription={report.subscription} /> : null}
          </div>
          {stripe && !trialPlan && (stripe.autoTopUp || free) ? (
            <AutoTopUpSection
              key={`${orgId}-${restored}-${auto?.mode ?? "free"}-${subscription?.plan ?? ""}`}
              orgId={orgId} format={format} data={stripe} pix={pix} reload={reload} creditUsd={creditUsd}
            />
          ) : null}
          {stripe?.invoices.length ? <BillingInvoices orgId={orgId} format={format} data={stripe} /> : null}
          {dialog === "topUp" && packs && canTopUp ? (
            <TopUpDialog
              key={`topUp-${restored}`} open={dialog === "topUp"} onOpenChange={(open) => setDialog(open ? "topUp" : null)}
              orgId={orgId} format={format} data={stripe!} packs={packs} pix={pix} balanceMicros={report.balanceMicros} reload={reload}
            />
          ) : null}
          {stripe && target ? (
            <PlanDialog
              key={`plan-${restored}`} open={dialog === "plan"} onOpenChange={(open) => setDialog(open ? "plan" : null)}
              orgId={orgId} format={format} data={stripe} pix={pix} target={target} onTarget={setTarget}
              freeMicros={report.breakdown.freeMicros} openedAt={planOpenedAt}
            />
          ) : null}
        </>
      ) : error ? null : (
        <div className="grid gap-5 md:grid-cols-2">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}
    </div>
  );
}

function Banner({ tone, title, children, action }: { tone: "warning" | "danger"; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div
      role="alert"
      className={tone === "warning"
        ? "flex flex-wrap items-center gap-x-4 gap-y-3 border border-warning-dot/45 bg-warning-bg px-4 py-3.5"
        : "flex flex-wrap items-center gap-x-4 gap-y-3 border border-destructive/30 bg-destructive/5 px-4 py-3.5"}
    >
      <div className="flex min-w-0 flex-[1_1_420px] items-start gap-4">
        <span aria-hidden className={tone === "warning" ? "mt-1.5 size-2 shrink-0 rounded-full bg-warning-dot" : "mt-1.5 size-2 shrink-0 rounded-full bg-destructive"} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-semibold text-foreground">{title}</span>
          <span className={tone === "warning" ? "text-[13px] text-warning" : "text-[13px] text-destructive"}>{children}</span>
        </div>
      </div>
      {action}
    </div>
  );
}

/** `limit`: the automatic top-up limit in minor units, when automatic top-up stopped at it. */
function PausedBanner({ format, admin, stripe, pix, limit, onTopUp, onUpgrade }: {
  format: BillingFormat; admin: boolean; stripe: StripeBilling | null; pix: boolean; limit?: number; onTopUp?: () => void; onUpgrade?: () => void;
}) {
  const { copy, fill, money } = format;
  let why = copy.pausedMember;
  if (admin) {
    const code = pix ? stripe?.invoices.find((invoice) => invoice.kind === "auto_top_up" && invoice.status === "open") : undefined;
    const cause = limit !== undefined ? fill(copy.pausedCapped, { limit: money(limit) })
      : code ? fill(copy.pausedPixCode, { date: format.day(code.date), time: format.time(code.date) }) : null;
    why = format.sentences(cause, copy.pausedAdmin);
  }
  const action = onTopUp
    ? <Button onClick={onTopUp}>{copy.topUp}</Button>
    : onUpgrade
      ? <Button onClick={onUpgrade}>{copy.upgradeToTeam}</Button>
      : undefined;
  return (
    <Banner tone="warning" title={copy.pausedTitle} action={action}>
      {why}
    </Banner>
  );
}

function UnpaidBanner({ format, unpaid, stripe, admin, pix }: {
  format: BillingFormat; unpaid: NonNullable<BillingReport["unpaid"]>; stripe: StripeBilling | null; admin: boolean; pix: boolean;
}) {
  const { copy, fill } = format;
  const amount = unpaid.amountMinor === undefined ? null : moneyFormatter(format.locale, unpaid.currency)(unpaid.amountMinor);
  const deadline = format.day(unpaid.deadline);
  const card = stripe?.card
    ? fill(copy.cardDigits, { brand: capitalize(stripe.card.brand), last4: stripe.card.last4 })
    : copy.cardFallback;
  const why = admin
    ? format.sentences(
      amount && stripe ? fill(pix ? copy.unpaidPix : copy.unpaidCard, { amount, card, date: format.day(declinedOn(unpaid.deadline)) }) : "",
      fill(copy.unpaidAdmin, { deadline }),
    )
    : amount ? fill(copy.unpaidMember, { amount, deadline }) : fill(copy.unpaidMemberWithoutAmount, { deadline });
  const url = admin && "invoiceUrl" in unpaid ? unpaid.invoiceUrl : null;
  return (
    <Banner
      tone="danger" title={copy.unpaidTitle}
      action={url && amount ? <a href={url} className={buttonVariants()}>{fill(pix ? copy.payPix : copy.pay, { amount })}</a> : undefined}
    >
      {why}
    </Banner>
  );
}

function CreditsCard({ format, report, stripe, admin, free, pix, orgId, capped, onTopUp }: {
  format: BillingFormat; report: BillingReport; stripe: StripeBilling | null; admin: boolean; free: boolean; pix: boolean; orgId: string;
  capped: boolean; onTopUp?: () => void;
}) {
  const { copy, fill, locale } = format;
  const subscription = report.subscription;
  const renewal = subscription?.periodEnd ?? null;
  const total = BigInt(report.balanceMicros);
  const segments = SEGMENTS.flatMap((segment) => {
    const amount = BigInt(report.breakdown[segment.key] ?? "0");
    if (amount <= BigInt(0) || total <= BigInt(0)) return [];
    const rule = segment.key === "topUpMicros" ? copy.neverExpires
      : segment.key === "trialMicros" && report.teamTrial ? fill(copy.expires, { date: format.day(report.teamTrial.expiresAt) })
      : segment.key === "freeMicros" ? (report.freeExpiresAt ? fill(copy.expires, { date: format.day(report.freeExpiresAt) }) : copy.neverExpires)
        : !renewal ? null
          : fill(segment.key === "rolledOverMicros" ? copy.expires : subscription?.cancelAt ? copy.ends : copy.resets, { date: format.day(renewal) });
    return [{
      ...segment, label: copy[segment.label], rule, amount: format.credits(amount.toString()),
      width: `${(Number(amount * BigInt(10_000) / total) / 100).toFixed(2)}%`,
    }];
  });
  const barLabel = fill(copy.barLabel, { total: format.credits(report.balanceMicros) })
    + (segments.length ? (locale === "zh" ? "：" : ": ") + format.list(segments.map((segment) => `${segment.amount} ${locale === "de" ? segment.label : segment.label.toLocaleLowerCase(locale)}`)) : "");
  const auto = stripe?.autoTopUp;
  const nextRenewal = subscription?.cancelAt ? null : renewal;
  const setup: RunwaySetup = !admin || !stripe ? { role: "member", renewal: nextRenewal } : free ? { role: "free" } : {
    role: "team", pix, renewal: nextRenewal, canTopUp: Boolean(onTopUp), capped,
    // Automatic top-up and the reminder run only while the plan is paid.
    topUpOn: Boolean(auto?.settings) && subscription?.status === "active",
  };
  // Without Stripe an admin has no plan to change or top-up to buy: the paused line would only say to ask an admin.
  const runway: Runway = admin && !stripe && total <= BigInt(0) ? { kind: "none" } : runwayOf(report, setup);
  const [asking, setAsking] = useState(false);

  async function askAdmins() {
    setAsking(true);
    const { status, body } = await requestOrgCredits(orgId);
    setAsking(false);
    const admins = Array.isArray(body.admins) ? body.admins.filter((name): name is string => typeof name === "string") : [];
    if (status === 200 && admins.length) toast.success(fill(copy.askedAdmins, { names: format.list(admins) }));
    else toast.error(body.error === "no_admin_email" ? copy.askNoAdmin : copy.askError);
  }

  return (
    <section aria-labelledby="billing-credits" className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-5">
      <h2 id="billing-credits" className="text-sm font-medium text-muted-foreground">{copy.credits}</h2>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <span className="text-[32px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{format.credits(report.balanceMicros)}</span>
        {onTopUp ? <Button onClick={onTopUp}><Plus aria-hidden />{copy.topUp}</Button> : null}
        {!admin ? <Button variant="outline" disabled={asking} onClick={() => void askAdmins()}>{copy.askAdmin}</Button> : null}
      </div>
      <div role="img" aria-label={barLabel} className="flex h-2.5 bg-muted">
        {segments.map((segment) => (
          <span key={segment.key} title={`${segment.label}: ${segment.amount}`} className={`block h-full shadow-[inset_-2px_0_0_var(--card)] ${segment.color}`} style={{ width: segment.width }} />
        ))}
      </div>
      <div className="flex flex-col">
        {segments.map((segment) => (
          <div key={segment.key} className="grid min-h-[30px] grid-cols-[12px_minmax(0,1fr)_auto] items-center gap-2.5 text-[13px]">
            <span aria-hidden className={`size-2.5 ${segment.color}`} />
            <span className="truncate text-foreground">
              {segment.label}{segment.rule ? <span className="text-subtle-foreground"> · {segment.rule}</span> : null}
            </span>
            <span className="text-foreground tabular-nums">{segment.amount}</span>
          </div>
        ))}
        {segments.length === 0 ? <span className="text-[13px] text-muted-foreground">{copy.noCredits}</span> : null}
      </div>
      {!stripe && !subscription && report.teamTrial ? <TeamTrialSummary format={format} trial={report.teamTrial} /> : null}
      {report.starter?.locked.length ? <StarterUnlocks format={format} locked={report.starter.locked} /> : null}
      <RunwayLine runway={runway} format={format} threshold={auto?.settings?.thresholdMicros} />
    </section>
  );
}

/** Where each later starter stage (STARTER_STAGE_CONFIG in @waka/db/credits) is unlocked. */
const UNLOCK_LINKS = {
  slack: { href: "/channels", label: "unlockSlack" },
  chat_app: { href: "/channels", label: "unlockChatApp" },
  team: { href: "/members", label: "unlockTeam" },
} as const satisfies Record<Exclude<StarterStage, "signup">, { href: string; label: string }>;

/** The starter credits a team can still unlock, each linking to the page where it does so. */
function StarterUnlocks({ format, locked }: { format: BillingFormat; locked: NonNullable<BillingReport["starter"]>["locked"] }) {
  const { copy, fill } = format;
  return (
    <div className="flex flex-col gap-1 border-t border-border pt-3.5">
      <h3 className="text-[13px] font-medium text-foreground">{copy.unlockTitle}</h3>
      <ul className="flex flex-col">
        {locked.map(({ stage, amountMicros }) => (
          <li key={stage}>
            <Link
              href={UNLOCK_LINKS[stage].href}
              className="grid min-h-[30px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 text-[13px] text-foreground underline-offset-4 hover:underline"
            >
              <span className="truncate">{copy[UNLOCK_LINKS[stage].label]}</span>
              <span className="text-muted-foreground tabular-nums">{fill(copy.unlockAmount, { credits: format.credits(amountMicros) })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RunwayLine({ runway, format, threshold }: { runway: Runway; format: BillingFormat; threshold?: string }) {
  const text = runwayText(runway, format, threshold);
  return text ? <p className="border-t border-border pt-3.5 text-[13px] leading-normal text-muted-foreground">{text}</p> : null;
}
