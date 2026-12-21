import { AUTO_TOP_UP_LIMITS, decimalRatio, MICROS_PER_USD, roundRatio } from "@waka/db/credits";

import type { BillingReport } from "@/lib/api/billing";

export const usageRanges = ["7d", "30d", "90d", "cycle"] as const;
export type UsageRange = (typeof usageRanges)[number];

type StripeReport = NonNullable<BillingReport["stripe"]>;
/** The team's subscription with the admin's Stripe details. */
export type Subscription = Omit<NonNullable<BillingReport["subscription"]>, "price"> & Pick<StripeReport, "periodStart" | "scheduledPlan">;
/** What the admin's plan and top-up sections read: the Stripe report with the team's subscription. */
export type StripeBilling = Omit<StripeReport, "periodStart" | "scheduledPlan"> & { subscription: Subscription | null };
export type Plan = StripeBilling["plans"][number];
export type Pack = NonNullable<StripeBilling["topUpPacks"]>[number];
type AutoTopUpSettings = NonNullable<NonNullable<StripeBilling["autoTopUp"]>["settings"]>;

/** The admin view of a report: null for members and without Stripe. */
export function stripeBilling(report: BillingReport): StripeBilling | null {
  if (!report.stripe) return null;
  const { periodStart, scheduledPlan, ...stripe } = report.stripe;
  const subscription = report.subscription && {
    plan: report.subscription.plan, status: report.subscription.status, periodEnd: report.subscription.periodEnd,
    cancelAt: report.subscription.cancelAt, periodStart, scheduledPlan,
  };
  return { ...stripe, subscription };
}

const DAY_MS = 86_400_000;
/** Money amounts in micro-units of the billing currency (`*Micros` money fields) per minor unit. */
export const MICROS_PER_MINOR = 10_000;

/** Formats minor units: whole amounts without decimals (R$99), others with two (R$12.38). `exact` always shows two. */
export function moneyFormatter(locale: string, currency: string) {
  const formats = new Map<number, Intl.NumberFormat>();
  return (minor: number, exact = false) => {
    const digits = exact || minor % 100 !== 0 ? 2 : 0;
    let format = formats.get(digits);
    if (!format) {
      format = new Intl.NumberFormat(locale, {
        style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: digits, maximumFractionDigits: digits,
      });
      formats.set(digits, format);
    }
    return format.format(minor / 100);
  };
}

/** Money fields in micro-units of the currency (limits, period spend) as minor units. */
export function minorOf(micros: string | number): number {
  return Math.round(Number(micros) / MICROS_PER_MINOR);
}

/** Whole credits as micro-USD at the display price. */
export function creditsToMicros(credits: number, creditUsd: string): string {
  const credit = decimalRatio(creditUsd);
  return roundRatio(BigInt(credits) * credit.numerator * MICROS_PER_USD, credit.denominator).toString();
}

export function currentPlan(data: StripeBilling): Plan | undefined {
  const name = data.subscription?.plan.toLowerCase();
  return name ? data.plans.find((plan) => plan.name.toLowerCase() === name) : undefined;
}

/** Match the allowance against the team's own catalog. Plan names and local prices can differ by deployment. */
export function defaultUpgradePlan(plans: Plan[], preferredValueMicros?: string) {
  const preferred = plans.find(plan => plan.valueMicros === preferredValueMicros);
  return preferred ?? plans.find(plan => plan.name === "40k") ?? plans[0];
}

/** Default target when an admin opens Change plan from a paid subscription: next tier up, else next tier down. */
export function defaultChangePlan(plans: Plan[], current: Plan | undefined): Plan | undefined {
  if (!current) return defaultUpgradePlan(plans);
  const index = plans.findIndex((plan) => plan.name === current.name);
  if (index < 0) return defaultUpgradePlan(plans);
  return plans[index + 1] ?? plans[index - 1] ?? current;
}

export function scheduledPlan(data: StripeBilling): Plan | undefined {
  const name = data.subscription?.scheduledPlan?.toLowerCase();
  const plan = name ? data.plans.find((item) => item.name.toLowerCase() === name) : undefined;
  return plan && plan !== currentPlan(data) ? plan : undefined;
}

/**
 * The prorated estimate of an upgrade and the days left. Like Stripe, it rounds two lines from the same fraction of the
 * period: a credit for the current price's unused time and a charge for the new price's remaining time. The credits
 * value each line at its plan's credits per minor unit and round the sum once, as `subscriptionInvoiceValue` does.
 */
export function proration(current: Plan, target: Plan, subscription: Subscription, now: number) {
  const start = subscription.periodStart ? Date.parse(subscription.periodStart) : NaN;
  const end = subscription.periodEnd ? Date.parse(subscription.periodEnd) : NaN;
  const length = end - start;
  const left = Math.min(Math.max(end - now, 0), length);
  const fraction = Number.isFinite(length) && length > 0 ? left / length : 1;
  const unused = Math.round(current.priceCents * fraction);
  const remaining = Math.round(target.priceCents * fraction);
  let numerator = BigInt(0);
  let denominator = BigInt(1);
  for (const [plan, minor] of [[target, remaining], [current, -unused]] as const) {
    if (minor === 0 || plan.priceCents <= 0) continue;
    const unit = BigInt(plan.priceCents);
    numerator = numerator * unit + BigInt(plan.valueMicros) * BigInt(minor) * denominator;
    denominator *= unit;
  }
  return {
    priceMinor: Math.max(0, remaining - unused),
    creditMicros: numerator > BigInt(0) ? roundRatio(numerator, denominator).toString() : "0",
    days: Number.isFinite(left) ? Math.ceil(left / DAY_MS) : 0,
  };
}

/** The money a credit costs in a set of prices (minor units per micro-USD). */
function rate(items: { priceCents: number; micros: string }[]): number | null {
  const micros = items.reduce((sum, item) => sum + Number(item.micros), 0);
  return micros > 0 ? items.reduce((sum, item) => sum + item.priceCents, 0) / micros : null;
}

/** "About R$12.50 per 1,000 credits": the catalog's average, rounded to half a currency unit. */
function perThousandCredits(items: { priceCents: number; micros: string }[], creditUsd: string): number | null {
  const perMicro = rate(items);
  if (perMicro === null) return null;
  const perThousand = perMicro * Number(creditsToMicros(1_000, creditUsd));
  return Math.max(50, Math.round(perThousand / 50) * 50);
}

export function packRates(packs: Pack[], plans: Plan[], creditUsd: string) {
  return {
    topUp: perThousandCredits(packs.map((pack) => ({ priceCents: pack.priceCents, micros: pack.amountMicros })), creditUsd),
    plan: perThousandCredits(plans.map((plan) => ({ priceCents: plan.priceCents, micros: plan.valueMicros })), creditUsd),
  };
}

/**
 * Suggests a larger plan only when it costs less than this cycle's plan and top-ups. The credits used are the plan's
 * credits plus this cycle's paid top-ups; a larger plan covers what it can and the rest is bought at the top-up rate.
 */
export function planHint(data: StripeBilling, packs: Pack[]) {
  const current = currentPlan(data);
  const cycleCredits = Number(data.cycleTopUpCreditMicros);
  const topUpRate = rate(packs.map((pack) => ({ priceCents: pack.priceCents, micros: pack.amountMicros })));
  // A plan change in this period restarts the cycle, so what was paid before it says nothing about the new size.
  if (!current || cycleCredits <= 0 || topUpRate === null || data.subscription?.cancelAt || scheduledPlan(data) || data.periodPlanChanged) return null;
  const usedMicros = Number(current.valueMicros) + cycleCredits;
  const paidMinor = current.priceCents + minorOf(data.cycleTopUpPaidMicros);
  let best: { plan: Plan; costMinor: number } | null = null;
  for (const plan of data.plans) {
    if (plan.priceCents <= current.priceCents) continue;
    const costMinor = Math.round(plan.priceCents + Math.max(0, usedMicros - Number(plan.valueMicros)) * topUpRate);
    if (costMinor < (best?.costMinor ?? paidMinor)) best = { plan, costMinor };
  }
  return best && { ...best, paidMinor, usedMicros: String(usedMicros) };
}

export type Runway =
  | { kind: "none" }
  | { kind: "paused"; restart: "member" | "free" | "topUpLimit" | "topUp" | "limit" | "plan" }
  | { kind: "pastRenewal"; daily: string; renewal: string }
  | { kind: "runOut"; daily: string; date: string; then: "free" | "reminder" | "auto" | "pause" | null };

/**
 * Who reads the runway line and what they can do. `renewal` is the next renewal, null when the plan ends instead.
 * `topUpOn`: automatic top-up or the reminder buys or asks for credits. `canTopUp`: one-time top-ups are available.
 * `capped`: automatic top-up is on and at its billing-period limit.
 */
export type RunwaySetup =
  | { role: "member"; renewal: string | null }
  | { role: "free" }
  | { role: "team"; pix: boolean; renewal: string | null; topUpOn: boolean; canTopUp: boolean; capped: boolean };

/** The runway line under the credit bar. Without spend in the last 7 days there is no pace to project from, so no line. */
export function runwayOf(report: BillingReport, setup: RunwaySetup): Runway {
  if (BigInt(report.balanceMicros) <= BigInt(0)) {
    if (setup.role !== "team") return { kind: "paused", restart: setup.role };
    // Name only the actions the admin has: a larger plan always, top-ups and a higher limit when they apply.
    const restart = setup.canTopUp ? (setup.capped ? "topUpLimit" : "topUp") : setup.capped ? "limit" : "plan";
    return { kind: "paused", restart };
  }
  const { runOutAt, dailyMicros } = report.runway;
  if (!runOutAt) return { kind: "none" };
  if (setup.role !== "free" && setup.renewal && Date.parse(runOutAt) > Date.parse(setup.renewal)) {
    return { kind: "pastRenewal", daily: dailyMicros, renewal: setup.renewal };
  }
  const then = setup.role === "member" ? null : setup.role === "free" ? "free" : setup.topUpOn ? (setup.pix ? "reminder" : "auto") : "pause";
  return { kind: "runOut", daily: dailyMicros, date: runOutAt, then };
}

/** Cancel plan: only for a running plan with no pending change. Stripe refuses to cancel a subscription its schedule manages. */
export function canCancel(data: StripeBilling): boolean {
  const status = data.subscription?.status;
  return Boolean(data.subscription && (status === "active" || status === "trialing") && !data.subscription.cancelAt
    && !data.subscription.scheduledPlan);
}

/** "About 2,350 credits a day": three significant digits. */
export function roughly(value: number): number {
  if (value < 100) return Math.round(value);
  const scale = 10 ** (Math.floor(Math.log10(value)) - 2);
  return Math.round(value / scale) * scale;
}

/** Balance categories. Actual spending order depends on the expiry of each grant. */
export const SEGMENTS = [
  { key: "rolledOverMicros", label: "segRolledOver", color: "bg-credit-1" },
  { key: "planMicros", label: "segPlan", color: "bg-credit-2" },
  { key: "trialMicros", label: "teamTrial", color: "bg-emerald-500" },
  { key: "topUpMicros", label: "segTopUp", color: "bg-credit-3" },
  { key: "freeMicros", label: "segFree", color: "bg-credit-4" },
] as const;

/** Auto top-up spend this period against the billing-period limit. Capped when the next pack would pass the limit. */
export function autoTopUpLimit(spentMicros: string, limitMicros: string, pack: Pack | undefined) {
  const spent = minorOf(spentMicros);
  const limit = minorOf(limitMicros);
  const capped = pack !== undefined && spent + pack.priceCents > limit;
  return { spent, limit, capped, percent: limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0 };
}

/**
 * Back from Checkout or a plan change: whether the billing data shows its outcome, which ends the waiting status and the
 * reloads. Checkout: the subscription and a subscription grant. A plan change (`expectedPlan`): the new plan, and no paid
 * plan-change invoice in this period without credits (the history values one only once Waka records its grant).
 */
export function returnSettled(report: BillingReport, data: StripeBilling | null, expectedPlan?: string): boolean {
  const subscription = data?.subscription;
  if (!subscription) return false;
  if (!expectedPlan) return Boolean(report.grants?.some((grant) => grant.source === "subscription"));
  if (subscription.plan !== expectedPlan) return false;
  const start = subscription.periodStart ? Date.parse(subscription.periodStart) : 0;
  return !data.invoices.some((invoice) => invoice.kind === "plan_change" && invoice.status === "paid"
    && invoice.valueMicros === "0" && Date.parse(invoice.date) >= start);
}

/** The auto top-up section's choices. */
export type AutoTopUpChoices = { on: boolean; threshold: string; amount: string; limit: string };

/**
 * The section's choices once the saved settings change from `last` to `saved`: the saved ones, or the last saved ones
 * when automatic top-up turns off. Either way a limit the page refused gives way to the saved one, and turning it on
 * again saves the same choices.
 */
export function syncAutoTopUp(draft: AutoTopUpChoices, last: AutoTopUpSettings | null, saved: AutoTopUpSettings | null): AutoTopUpChoices {
  const settings = saved ?? last;
  if (!settings) return { ...draft, on: false };
  return { on: Boolean(saved), threshold: settings.thresholdMicros, amount: settings.amountMicros, limit: settings.periodLimitMicros };
}

/** The billing-period limit as saved, against the saved pack: what the limit bar and the paused banner show. */
export function savedAutoTopUpLimit(auto: StripeBilling["autoTopUp"]) {
  const settings = auto?.settings;
  if (!settings) return null;
  return autoTopUpLimit(auto.periodAutoTopUpMicros, settings.periodLimitMicros, auto.packs.find((pack) => pack.amountMicros === settings.amountMicros));
}

export const THRESHOLD_CREDITS = [4_000, 10_000, 20_000, 40_000];
export const LIMIT_UNITS = [50, 100, 200, 500, 1_000, 2_000, 5_000];

export function defaultAutoTopUpChoices(plan: Plan | undefined, packs: Pack[], creditUsd: string, maxPeriodLimitMicros: string): AutoTopUpChoices {
  const monthly = Number(plan?.valueMicros ?? 0);
  const maximum = Number(maxPeriodLimitMicros);
  const affordable = packs.filter(pack => pack.priceCents * MICROS_PER_MINOR <= maximum)
    .sort((a, b) => Number(a.amountMicros) - Number(b.amountMicros));
  const standard = affordable.filter(pack => BigInt(pack.amountMicros) >= BigInt(creditsToMicros(20_000, creditUsd)));
  const choices = standard.length ? standard : affordable;
  const target = Math.min(monthly / 2, Number(creditsToMicros(200_000, creditUsd)));
  const pack = choices.findLast(pack => Number(pack.amountMicros) <= target) ?? choices[0];
  const thresholds = THRESHOLD_CREDITS.map(credits => creditsToMicros(credits, creditUsd))
    .filter(value => pack && BigInt(value) < BigInt(pack.amountMicros) && BigInt(value) <= AUTO_TOP_UP_LIMITS.maxThresholdUsd * MICROS_PER_USD);
  const nearest = thresholds.sort((a, b) => Math.abs(Number(a) - monthly / 10) - Math.abs(Number(b) - monthly / 10))[0];
  const targetCents = Math.max(2 * (plan?.priceCents ?? 0), pack?.priceCents ?? 0);
  const limitCents = LIMIT_UNITS.map(units => units * 100).find(cents => cents >= targetCents) ?? targetCents;
  return {
    on: false, threshold: nearest ?? "0", amount: pack?.amountMicros ?? "",
    limit: String(Math.min(maximum, limitCents * MICROS_PER_MINOR)),
  };
}

export function withSaved<T>(options: T[], saved: T | undefined, sort: (a: T, b: T) => number): T[] {
  return saved === undefined || options.includes(saved) ? options : [...options, saved].sort(sort);
}

/** The renewal charge day of Pix Automático in the artboard: three days after the renewal. */
export function pixChargeDate(renewal: string): Date {
  return new Date(Date.parse(renewal) + 3 * DAY_MS);
}

/** A free team's first renewal: one calendar month from now. */
export function nextMonth(now: Date): Date {
  const date = new Date(now);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + 1);
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  return date;
}

/** The failed renewal's first decline, from its grace deadline (seven days after it). */
export function declinedOn(deadline: string): Date {
  return new Date(Date.parse(deadline) - 7 * DAY_MS);
}
