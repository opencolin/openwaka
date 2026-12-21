"use client";

import { useState } from "react";

import { PageLoadError } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { BillingReport } from "@/lib/api/billing";
import type { UsageBreakdown } from "@/lib/api/billing-usage";
import { usageRanges, type UsageRange } from "@/lib/billing-model";
import { formatCredits } from "@/lib/credits";
import { orgResources, useOrgResource } from "@/lib/org-data";
import { useBillingFormat, type BillingFormat } from "./billing-format";

function spend(micros: string, format: BillingFormat) {
  return formatCredits(micros, format.locale, format.creditUsd, { rounding: "nearest" });
}

function DailySpend({ usage, format }: { usage: UsageBreakdown; format: BillingFormat }) {
  const { copy, fill } = format;
  const { daily, totals } = usage;
  const peak = Math.max(...daily.map(row => Number(row.totalMicros)));
  // These are calendar labels, not instants in the browser's local time zone.
  const day = (index: number) => daily[index].date + "T12:00:00";
  const last = daily.length - 1;
  const ticks = Array.from(new Set([0, Math.round(last / 2), last]));
  const range = fill(copy.rangeSub, { from: format.day(day(0)), to: format.day(day(last)) });
  const total = fill(copy.creditsTotal, { credits: spend(totals.totalMicros, format) });
  return (
    <figure className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <figcaption className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-medium">{copy.dailySpend}</h3>
        <span className="text-xs text-muted-foreground">{range} · UTC</span>
      </figcaption>
      {peak ? (
        <div role="group" aria-label={fill(copy.chartLabel, { range, total })} className="text-xs text-muted-foreground tabular-nums">
          <div className="relative flex h-36 items-end border-y">
            <div aria-hidden className="absolute inset-x-0 top-1/2 border-t border-dashed" />
            {daily.map(({ date, totalMicros }, index) => {
              const tip = fill(copy.dayTip, { date: format.day(day(index)), credits: spend(totalMicros, format) });
              return (
                <Tooltip key={date}>
                  <TooltipTrigger
                    aria-label={tip}
                    tabIndex={index === 0 ? 0 : -1}
                    onKeyDown={event => {
                      const next = event.key === "ArrowRight" ? event.currentTarget.nextElementSibling
                        : event.key === "ArrowLeft" ? event.currentTarget.previousElementSibling : null;
                      if (next instanceof HTMLButtonElement) next.focus();
                    }}
                    className="group relative flex h-full min-w-0 flex-1 items-end justify-center focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="w-3/4 max-w-12 rounded-t-sm bg-chart-1/75 group-hover:bg-chart-1 group-focus-visible:bg-chart-1"
                      style={{ height: `${100 * Number(totalMicros) / peak}%`, minHeight: totalMicros === "0" ? 0 : 2 }} />
                  </TooltipTrigger>
                  <TooltipContent role="tooltip">{tip}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
          <div aria-hidden className="mt-2 flex justify-between">
            {ticks.map(i => <span key={i}>{format.shortDay(day(i))}</span>)}
          </div>
        </div>
      ) : <p className="py-10 text-center text-sm text-muted-foreground">{copy.emptyUsage}</p>}
    </figure>
  );
}

type UsageRow = { key: string; label: string; totalMicros: string; count: number };

function Breakdown({ title, rows, total, format }: {
  title: string; rows: UsageRow[]; total: string; format: BillingFormat;
}) {
  const { copy } = format;
  const percent = new Intl.NumberFormat(format.locale, { style: "percent", maximumFractionDigits: 1 });
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border bg-card px-4 py-5 sm:px-5">
      <h3 className="mb-3 font-medium">{title}</h3>
      {rows.length ? (
        <table className="w-full table-fixed text-left text-sm tabular-nums">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-[43%] font-normal"><span className="sr-only">{title}</span></th>
              <th scope="col" className="text-right font-normal">{copy.turns}</th>
              <th scope="col" className="text-right font-normal">{copy.share}</th>
              <th scope="col" className="w-[23%] text-right font-normal">{copy.credits}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const fraction = Number(row.totalMicros) / Number(total);
              return (
                <tr key={row.key} className="border-t first:border-0">
                  <th scope="row" className="py-3 pr-2 font-normal">
                    <div className="line-clamp-2 wrap-anywhere" title={row.label}>{row.label}</div>
                    <div aria-hidden className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-chart-1" style={{ width: `${fraction * 100}%` }} />
                    </div>
                  </th>
                  <td className="text-right text-muted-foreground">{format.number(row.count)}</td>
                  <td className="text-right text-muted-foreground">{percent.format(fraction)}</td>
                  <td className="text-right font-medium wrap-anywhere">{spend(row.totalMicros, format)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <p className="py-4 text-sm text-muted-foreground">{copy.emptyTasks}</p>}
    </section>
  );
}

export function BillingUsageView({ orgId, creditUsd, admin, report }: {
  orgId: string; creditUsd: string; admin: boolean; report?: BillingReport;
}) {
  const [range, setRange] = useState<UsageRange>("30d");
  const format = useBillingFormat("usd", creditUsd);
  const { copy, fill } = format;
  const { data, error, reload } = useOrgResource(orgResources.billingUsage(orgId, range, admin));
  const usage = data as UsageBreakdown | undefined;
  const total = usage?.totals.totalMicros ?? "0";
  const names: Record<string, string> = {
    web: copy.web, imessage: "iMessage", slack: "Slack", telegram: "Telegram", whatsapp: "WhatsApp", scheduled: copy.scheduled,
  };
  const runOut = report?.runway.runOutAt;
  const metrics = [
    { label: copy.periodSpend, value: spend(total, format) },
    { label: copy.turns, value: format.number(usage?.totals.turnCount ?? 0) },
    { label: copy.teamBalance, value: report ? format.credits(report.balanceMicros) : "—",
      detail: runOut && report.balanceMicros !== "0" && format.creditCount(report.runway.dailyMicros) >= 1
        ? fill(copy.runout, { date: format.day(runOut) }) : null },
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight">{(usage ? usage.scope === "team" : admin) ? copy.teamUsage : copy.yourUsage}</h2>
        <div role="group" aria-label={copy.range} className="flex flex-wrap gap-1">
          {usageRanges.map(option => (
            <button key={option} type="button" aria-pressed={range === option} onClick={() => setRange(option)}
              className="rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-primary/10 aria-pressed:text-primary">
              {option === "cycle" ? copy.cycle : fill(copy.shortDays, { days: parseInt(option, 10) })}
            </button>
          ))}
        </div>
      </div>
      {usage?.scope === "self" ? <p className="text-sm text-muted-foreground">{copy.selfNote}</p> : null}
      {error ? <PageLoadError message={copy.usageError} onRetry={() => void reload()} /> : !usage ? <Skeleton className="h-60" /> : (
        <>
          {usage.effectiveRange !== range ? <p className="text-sm text-muted-foreground">{copy.cycleFallback}</p> : null}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {metrics.map(({ label, value, detail }) => (
              <div key={label} className="min-w-0 rounded-xl border bg-card p-4 last:col-span-2 sm:p-5 sm:last:col-span-1">
                <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
                <dd className="mt-2 text-2xl font-semibold tracking-tight tabular-nums wrap-anywhere">{value}</dd>
                {detail ? <dd className="mt-1 text-xs text-muted-foreground">{detail}</dd> : null}
              </div>
            ))}
          </dl>
          <DailySpend usage={usage} format={format} />
          {total !== "0" ? (
            <>
              {usage.scope === "team" ? (
                <Breakdown title={copy.byMember} format={format} total={total} rows={usage.byMember.map(m => ({
                  key: m.userId ?? "", label: m.userId ? m.name || m.email || copy.unknownSender : copy.unattributed,
                  totalMicros: m.totalMicros, count: m.turnCount,
                }))} />
              ) : null}
              <div className="grid gap-5 lg:grid-cols-2">
                <Breakdown title={copy.byTask} format={format} total={total} rows={usage.byTask.map(task => ({
                  key: task.reminderId ?? "", label: task.reminderId ? task.title : copy.hiddenTasks,
                  totalMicros: task.totalMicros, count: task.runCount,
                }))} />
                <Breakdown title={copy.byChannel} format={format} total={total} rows={usage.byChannel.map(row => ({
                  key: row.channel, label: names[row.channel] ?? copy.other, totalMicros: row.totalMicros, count: row.turnCount,
                }))} />
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
