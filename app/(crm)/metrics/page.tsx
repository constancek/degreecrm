import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MetricCard } from "@/components/metrics/metric-card";
import { PrintButton } from "@/components/ui/print-button";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { PERIODS, isAllTime, metricsSpan, reportHref } from "@/lib/metrics";
import { formatCents } from "@/lib/money";
import { easternYmd } from "@/lib/services/dispatch";
import { salesMetrics } from "@/lib/services/metrics";

export const metadata: Metadata = { title: "Metrics" };

const tab = (on: boolean) => `px-3 py-2 ${on ? "bg-gray-900 font-semibold text-white" : "hover:bg-gray-100"}`;

/** Bulldog's sales figures (DripJobs "Metrics"). */
export default async function MetricsPage({ searchParams }: PageProps<"/metrics">) {
  const { user, current } = await companyScope();
  if (user.role !== "owner") redirect("/home");
  if (current.kind !== "remodel") redirect("/reports");
  const span = metricsSpan(await searchParams, easternYmd(new Date()));
  const m = await salesMetrics(user, current.id, span);
  const dates = isAllTime(span) ? "Since the beginning" : span.from === span.to ? formatYmd(span.from) : `${formatYmd(span.from)} to ${formatYmd(span.to)}`;
  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Metrics</h1>
          <p className="text-sm text-gray-600">{dates}</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Link href="/metrics/reports" className="btn-secondary">
            Sales reports
          </Link>
          <PrintButton label="Print or save as PDF" />
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <nav aria-label="Period" className="flex flex-wrap border border-gray-300 text-sm">
          <Link href="/metrics" aria-current={span.period === "" ? "page" : undefined} className={tab(span.period === "")}>
            Last 30 days
          </Link>
          {PERIODS.map(([k, label]) => (
            <Link key={k} href={`/metrics?period=${k}`} aria-current={span.period === k ? "page" : undefined} className={tab(span.period === k)}>
              {label}
            </Link>
          ))}
        </nav>
        <form key={`${span.from}${span.to}`} aria-label="Custom dates" className="flex flex-wrap items-end gap-2">
          <label>
            <span className="label">From</span>
            <input type="date" name="from" required defaultValue={isAllTime(span) ? "" : span.from} className="input" />
          </label>
          <label>
            <span className="label">To</span>
            <input type="date" name="to" required defaultValue={span.to} className="input" />
          </label>
          <button className="btn-secondary">Show</button>
        </form>
      </div>

      <section aria-label="Overview">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Figure label="Sales" value={formatCents(m.sums.salesCents)} note="Approved proposals and change orders, and invoices for work without a proposal." href={reportHref("sales", span)} />
          <Figure label="Jobs won" value={String(m.sums.won)} note="Approved proposals, and jobs billed without one." href={reportHref("sales", span)} />
          <Figure label="Average job size" value={formatCents(m.sums.averageCents)} note="Sales for each job won." href={reportHref("sales", span)} />
          <Figure label="Closing ratio" value={`${m.sums.closeRate}%`} note={`Proposals sent in this period that were approved (${m.sums.proposals} sent). Jobs won counts by the day of approval, so the two can differ.`} href={reportHref("proposals", span)} />
          <Figure label="Set rate" value={`${m.sums.setRate}%`} note={`New contacts that were booked (${m.sums.leads} new).`} href={reportHref("leads", span)} />
          <Figure
            label="Appointments"
            value={String(m.appointments.total)}
            note={`On the calendar in this period${m.appointments.kinds.length ? `: ${m.appointments.kinds.map((k) => `${k.value} ${k.label.toLowerCase()}`).join(", ")}` : ""}.`}
            href="/appointments"
          />
        </dl>
      </section>

      {m.insights.length > 0 && (
        <section aria-label="Key insights" className="card p-4">
          <h2 className="text-lg font-semibold">Key insights</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {m.insights.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {m.cards.map((c) => (
          <MetricCard key={c.id} card={c} />
        ))}
      </div>
    </div>
  );
}

function Figure({ label, value, note, href }: { label: string; value: string; note: string; href: string }) {
  return (
    <div className="card flex flex-col p-4">
      <dt className="text-sm text-gray-600">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold">{value}</dd>
      <dd className="mt-1 text-sm text-gray-600">{note}</dd>
      <dd className="mt-auto pt-2 text-sm print:hidden">
        <Link href={href} aria-label={`${label}: see details`} className="text-brand underline">
          See details
        </Link>
      </dd>
    </div>
  );
}
